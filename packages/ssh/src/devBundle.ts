import type { DesktopSshEnvironmentTarget } from "@t3tools/contracts/ipc";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type { SshAuthOptions } from "./auth.ts";
import { getLastNonEmptyOutputLine, runSshCommand, shellSingleQuote } from "./command.ts";
import { SshLaunchError } from "./errors.ts";

export interface DevBuild {
  readonly root: string;
  readonly node: string;
}
const hash = Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/u));
const Bundle = Schema.Struct({ runtime: hash, app: hash });
const decodeBundle = Schema.decodeSync(Bundle);
const decodeOutput = Schema.decodeUnknownEffect(Schema.fromJsonString(Bundle));
export type DevBundle = typeof Bundle.Type;

export function devRunner(bundle: DevBundle) {
  const { runtime, app } = decodeBundle(bundle);
  return `#!/bin/sh
set -eu
root="$HOME/.t3/ssh-dev/${runtime}"
export PATH="$root:$PATH"
if [ "\${1:-}" = serve ]; then echo $$ > "$root/${app}/.server-pid"; fi
exec "$root/node" "$root/${app}/bin.mjs" "$@"`;
}

const verifyScript = `digest() {
 if command -v sha256sum >/dev/null; then sha256sum "$@"; else shasum -a 256 "$@"; fi
}
valid() (
 cd "$1" 2>/dev/null || exit 1
 [ -s .install-complete ] && digest -c .install-complete >/dev/null 2>&1
)`;

// Keep the last two builds plus live servers and concurrent launches.
const pruneRemote = `
const fs=require("node:fs");
const [base,runtime,app]=process.argv.slice(1);
const dirs=path=>fs.readdirSync(path,{withFileTypes:true}).filter(d=>d.isDirectory() && /^[a-f0-9]{64}$/.test(d.name)).map(d=>path+"/"+d.name);
const time=path=>fs.statSync(path).mtimeMs;
const recent=path=>Date.now()-time(path)<600000;
const live=path=>{
 if(!fs.existsSync(path+"/.server-pid")) return false;
 const pid=Number(fs.readFileSync(path+"/.server-pid","utf8"));
 if(!Number.isSafeInteger(pid)||pid<=0)return true;
 try{process.kill(pid,0);return true}catch(e){return e.code!=="ESRCH"}
};
const roots =dirs(base);
const current=base+"/"+runtime+"/"+app;
fs.utimesSync(current,new Date(),new Date());
const apps=roots.flatMap(dirs).sort((a,b)=>time(b)-time(a));
const old=apps.slice(2).filter(path=>path!==current && !recent(path) && !live(path));
if(old.length){
 // Pre-marker builds have no PID file. If ps fails, leave them alone.
 const commands=require("node:child_process").execFileSync("ps",["-axww","-o","command="],{encoding:"utf8"});
 for(const path of old){
   if(commands.includes(path+"/") || !fs.existsSync(path+"/bin.mjs")) continue;
   fs.rmSync(path,{recursive:true,force:true});
 }
}
for(const path of roots){
 if(path!==base+"/"+runtime && !recent(path) && !dirs(path).length && fs.existsSync(path+"/.install-complete"))
   fs.rmSync(path,{recursive:true,force:true});
}
`;

export const prepareDevBundle = Effect.fn("ssh.prepareDevBundle")(function* (
  target: DesktopSshEnvironmentTarget,
  auth: SshAuthOptions,
  build: DevBuild,
) {
  const path = yield* Path.Path;
  const remote = (script: string, stdinFile?: string) =>
    runSshCommand(target, {
      ...auth,
      remoteCommandArgs: ["sh", "-c", shellSingleQuote(script)],
      ...(stdinFile ? { stdinFile, timeoutMs: 300000 } : {}),
    }).pipe(Effect.map((result) => getLastNonEmptyOutputLine(result.stdout)));
  const host = yield* remote('echo "$(uname -s)-$(uname -m)"');
  const platform = host === "Darwin-arm64" ? "darwin" : "linux";
  const arch = host === "Linux-x86_64" ? "x64" : "arm64";
  if (
    host !== "Linux-x86_64" &&
    host !== "Linux-aarch64" &&
    host !== "Linux-arm64" &&
    host !== "Darwin-arm64"
  ) {
    return yield* new SshLaunchError({
      message: "Unsupported SSH development host: " + host,
      stdout: host ?? "",
    });
  }
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fs = yield* FileSystem.FileSystem;
  const bundle = yield* Effect.scoped(
    Effect.gen(function* () {
      const output = yield* fs.makeTempFileScoped();
      const code = yield* spawner.exitCode(
        ChildProcess.make(
          build.node,
          [
            "apps/server/scripts/sshBundle.ts",
            "--platform",
            platform,
            "--arch",
            arch,
            "--output",
            output,
          ],
          { cwd: build.root, stdin: "ignore", stdout: "ignore", stderr: "inherit" },
        ),
      );
      if (code !== 0)
        return yield* new SshLaunchError({
          message: `SSH build for ${host} failed (exit ${code}). Check the desktop build log.`,
          stdout: "",
        });
      return yield* decodeOutput(yield* fs.readFileString(output));
    }),
  ).pipe(
    Effect.mapError((cause) =>
      cause._tag === "SshLaunchError"
        ? cause
        : new SshLaunchError({
            message: "Could not read the local SSH build manifest for " + host,
            stdout: "",
            cause,
          }),
    ),
  );
  const root = `$HOME/.t3/ssh-dev/${bundle.runtime}`;
  const state = yield* remote(`${verifyScript}
runtime=0
app=0
if [ -x "${root}/node" ] && valid "${root}"; then runtime=1; fi
if [ -f "${root}/${bundle.app}/bin.mjs" ] && valid "${root}/${bundle.app}"; then app=1; fi
echo "$runtime$app"`);
  if (!state || !/^[01]{2}$/u.test(state))
    return yield* new SshLaunchError({
      message: "Invalid SSH build cache response.",
      stdout: state ?? "",
    });
  if (state === "11") yield* Effect.logInfo("ssh.devBundle.reuse", bundle);
  const upload = Effect.fnUntraced(function* (part: keyof DevBundle) {
    const id = bundle[part];
    yield* Effect.logInfo("ssh.devBundle.upload", { part, id });
    yield* remote(
      `set -eu
umask 077
base="${part === "runtime" ? "$HOME/.t3/ssh-dev" : root}"
mkdir -p "$base"
tmp=$(mktemp -d "$base/.stage-XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/archive"
${verifyScript}
sum=$(digest "$tmp/archive")
[ "\${sum%% *}" = "${id}" ] || { echo 'SSH build checksum mismatch' >&2; exit 1; }
mkdir "$tmp/content"
tar -xzf "$tmp/archive" -C "$tmp/content"
(
 cd "$tmp/content"
 if command -v sha256sum >/dev/null; then find . -type f ! -name .install-complete -exec sha256sum {} +
 else find . -type f ! -name .install-complete -exec shasum -a 256 {} +; fi
) > "$tmp/manifest"
mv "$tmp/manifest" "$tmp/content/.install-complete"
target="$base/${id}"
exec 9>"$base/.install.lock"
if command -v flock >/dev/null; then flock 9
else perl -MFcntl=:flock -e 'flock(STDOUT,LOCK_EX) or die $!' >&9; fi
if valid "$target" && [ ${part === "runtime" ? '-x "$target/node"' : '-f "$target/bin.mjs"'} ]; then exit 0; fi
if [ ! -d "$target" ]; then
 mv "$tmp/content" "$target"
else
 # Repair only this layer. An existing runtime may contain other application builds.
 rm -f "$target/.install-complete"
 for item in "$tmp/content"/*; do
   name=\${item##*/}
   if [ -e "$target/$name" ]; then mv "$target/$name" "$tmp/$name"; fi
   mv "$item" "$target/$name"
 done
 mv "$tmp/content/.install-complete" "$target/.install-complete"
fi`,
      path.join(build.root, ".t3", "ssh-build", id + ".tgz"),
    );
  });
  if (state[0] === "0") yield* upload("runtime");
  if (state[1] === "0") yield* upload("app");
  yield* remote(
    `"${root}/node" -e ${shellSingleQuote(pruneRemote)} "$HOME/.t3/ssh-dev" "${bundle.runtime}" "${bundle.app}"`,
  ).pipe(Effect.ignore);
  return bundle;
});
