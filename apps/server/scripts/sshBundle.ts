#!/usr/bin/env node
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Clock from "effect/Clock";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { resolveSpawnCommand } from "@t3tools/shared/shell";
import { DEVELOPMENT_ICON_OVERRIDES } from "../../../scripts/lib/brand-assets.ts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Digest from "effect/crypto/Digest";
import * as Hex from "effect/encoding/Hex";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Tar from "tar";
import { stageRuntimeExternals } from "../../../scripts/build-cli-archive.ts";
import server from "../package.json" with { type: "json" };

class BundleError extends Schema.TaggedError<BundleError>()("BundleError", {
  cause: Schema.Defect(),
}) {}

const idPattern = /^[a-f0-9]{64}$/u;
const markerPattern = /^(app|(?:linux|darwin)-(?:arm64|x64))-[a-f0-9]{64}$/u;

const pruneCache = Effect.fn("sshBundle.pruneCache")(function* (dir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const files = yield* fs.readDirectory(dir);
  const now = yield* Clock.currentTimeMillis;
  const keep = new Set<string>();
  const counts = new Map<string, number>();
  const entries = yield* Effect.forEach(
    files.filter((name) => markerPattern.test(name) || /^[a-f0-9]{64}\.tgz$/u.test(name)),
    (name) =>
      Effect.gen(function* () {
        const file = path.join(dir, name);
        const info = yield* fs.stat(file);
        return { name, file, time: Option.getOrUndefined(info.mtime)?.getTime() ?? now };
      }),
  );
  for (const { file, name, time } of entries.sort((a, b) => b.time - a.time)) {
    const group = markerPattern.exec(name)?.[1];
    if (!group) continue;
    const count = counts.get(group) ?? 0;
    counts.set(group, count + 1);
    if (count < 2 || now - time < 600_000) keep.add((yield* fs.readFileString(file)) + ".tgz");
    else yield* fs.remove(file);
  }
  // An upload can still be reading an archive returned by another concurrent build.
  for (const { file, name, time } of entries) {
    if (name.endsWith(".tgz") && !keep.has(name) && now - time > 600_000) yield* fs.remove(file);
  }
});

export const packSshArchive = Effect.fn("sshBundle.archive")(function* (
  dir: string,
  cwd: string,
  files: string[],
) {
  const path = yield* Path.Path;
  const fs = yield* FileSystem.FileSystem;
  const digest = yield* Digest.Digest;
  const temp = yield* fs.makeTempDirectoryScoped({ directory: dir });
  const file = path.join(temp, "bundle.tgz");
  yield* Effect.tryPromise({
    try: () =>
      Tar.create(
        {
          file,
          cwd,
          portable: true,
          noMtime: true,
          noDirRecurse: true,
          gzip: { level: 1 },
          strict: true,
        },
        files.sort(),
      ),
    catch: (cause) => new BundleError({ cause }),
  });
  const id = Hex.encode(yield* digest.digest(Digest.sha256, yield* fs.readFile(file)));
  yield* fs.rename(file, path.join(dir, id + ".tgz"));
  return id;
});

export const packSshBundle = Effect.fn("packSshBundle")(function* (
  platform: "linux" | "darwin",
  arch: "arm64" | "x64",
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const digest = yield* Digest.Digest;
  const root = yield* path.fromFileUrl(new URL("../../..", import.meta.url));
  const dir = path.join(root, ".t3", "ssh-build");
  yield* fs.makeDirectory(dir, { recursive: true });
  const temp = yield* fs.makeTempDirectoryScoped({ directory: dir });
  const hash = Effect.fnUntraced(function* (file: string) {
    return Hex.encode(yield* digest.digest(Digest.sha256, yield* fs.readFile(file)));
  });
  const cached = Effect.fnUntraced(function* <E, R>(
    group: string,
    inputs: ReadonlyArray<string>,
    build: () => Effect.Effect<string, E, R>,
  ) {
    const hashes = yield* Effect.forEach(
      inputs,
      (file) =>
        hash(path.join(root, file)).pipe(
          Effect.catchIf(
            (e) => e.reason._tag === "NotFound",
            () => Effect.succeed("missing"),
          ),
        ),
      { concurrency: 16 },
    );
    const key = Hex.encode(
      yield* digest.digest(
        Digest.sha256,
        new TextEncoder().encode(inputs.join("\0") + "\0" + hashes.join("\0")),
      ),
    );
    const marker = path.join(dir, group + "-" + key);
    const id = yield* fs.readFileString(marker).pipe(Effect.orElseSucceed(() => ""));
    if (
      idPattern.test(id) &&
      (yield* hash(path.join(dir, id + ".tgz")).pipe(Effect.orElseSucceed(() => ""))) === id
    ) {
      const now = yield* Clock.currentTimeMillis;
      yield* fs.utimes(marker, now / 1000, now / 1000);
      yield* fs.utimes(path.join(dir, id + ".tgz"), now / 1000, now / 1000);
      return id;
    }
    const result = yield* build();
    const next = path.join(temp, "marker");
    yield* fs.writeFileString(next, result);
    yield* fs.rename(next, marker);
    return result;
  });
  const inputs = [
    "package.json",
    "apps/server/package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "scripts/build-cli-archive.ts",
    "scripts/lib/cli-external-packages.ts",
    "apps/server/scripts/sshBundle.ts",
  ];
  const buildRuntime = Effect.fn("sshBundle.runtime")(function* () {
    const stage = path.join(temp, "runtime");
    yield* fs.makeDirectory(stage);
    yield* stageRuntimeExternals({
      repoRoot: root,
      stageDir: stage,
      platform: platform === "darwin" ? "mac" : "linux",
      arch,
      version: server.version,
      includeNode: true,
    });
    const node = path.join("node_modules", "node-" + platform + "-" + arch, "bin", "node");
    yield* fs.rename(path.join(stage, node), path.join(stage, "node"));
    yield* fs.remove(path.join(stage, path.dirname(path.dirname(node))), { recursive: true });
    return yield* packSshArchive(dir, stage, [
      "node",
      ...(yield* fs.readDirectory(path.join(stage, "node_modules"), { recursive: true })).map(
        (file) => path.join("node_modules", file),
      ),
    ]);
  });
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const sources = (yield* spawner.string(
    ChildProcess.make(
      "git",
      [
        "ls-files",
        "-z",
        "--cached",
        "--others",
        "--exclude-standard",
        "--",
        "apps/server/src",
        "apps/server/resources",
        "apps/web/src",
        "apps/web/public",
        "apps/web/vite",
        "apps/web/deps",
        "apps/web/*.html",
        "apps/web/*.json",
        "apps/web/vite.config.ts",
        "apps/server/vite.config.ts",
        "apps/server/tsconfig.json",
        "tsconfig*.json",
        "packages/*/src/**",
        "packages/*/package.json",
        "patches",
        "assets/dev",
        "scripts/lib/brand-assets.ts",
      ],
      { cwd: root },
    ),
  ))
    .split("\0")
    .filter((file) => file && !/\.(test|stories)\.[jt]sx?$/u.test(file))
    .sort();
  if (!sources.includes("apps/server/src/bin.ts"))
    return yield* new BundleError({ cause: "Could not enumerate SSH build inputs" });
  const runtime = yield* cached(
    platform + "-" + arch,
    [...inputs, ...sources.filter((file) => file.startsWith("patches/"))],
    buildRuntime,
  );
  const app = yield* cached(
    "app",
    [...inputs, ...sources],
    Effect.fn("sshBundle.app")(function* () {
      // The desktop watches dist/bin.mjs. Building in place would restart it mid-connection.
      const dist = path.join(temp, "dist");
      for (const [project, ...args] of [
        ["server", "pack", "--out-dir", dist],
        ["web", "build", "--outDir", path.join(dist, "client")],
      ] as const) {
        const cmd = yield* resolveSpawnCommand("vp", [...args]);
        const code = yield* spawner.exitCode(
          ChildProcess.make(cmd.command, cmd.args, {
            cwd: path.join(root, "apps", project),
            shell: cmd.shell,
            stdout: "ignore",
            stderr: "inherit",
          }),
        );
        if (code !== 0) return yield* new BundleError({ cause: "Failed to build " + project });
      }
      for (const icon of DEVELOPMENT_ICON_OVERRIDES)
        yield* fs.copyFile(
          path.join(root, icon.sourceRelativePath),
          path.join(temp, icon.targetRelativePath),
        );
      const files = (yield* fs.readDirectory(dist, { recursive: true })).filter(
        (file) =>
          !file.endsWith(".map") && (file.endsWith(".mjs") || file.startsWith("client" + path.sep)),
      );
      yield* fs.stat(path.join(dist, "bin.mjs"));
      yield* fs.stat(path.join(dist, "client/index.html"));
      return yield* packSshArchive(dir, dist, files);
    }),
  );
  yield* pruneCache(dir).pipe(Effect.ignore);
  return { runtime, app };
});

const command = Command.make(
  "ssh-bundle",
  {
    output: Flag.String("output"),
    platform: Flag.Literals("platform", ["darwin", "linux"]),
    arch: Flag.Literals("arch", ["arm64", "x64"]),
  },
  ({ platform, arch, output }) =>
    packSshBundle(platform, arch).pipe(
      Effect.flatMap((result) =>
        Effect.flatMap(FileSystem.FileSystem, (fs) =>
          fs.writeFileString(output, JSON.stringify(result)),
        ),
      ),
    ),
);
if (import.meta.main)
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.scoped,
    Effect.provide([NodeServices.layer, NodeCrypto.layer]),
    NodeRuntime.runMain,
  );
