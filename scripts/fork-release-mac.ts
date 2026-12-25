#!/usr/bin/env node
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { RELEASE_REPOSITORY } from "@t3tools/shared/cliRelease";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { releasePackageFiles } from "./lib/tagged-source-version.ts";

const STABLE_VERSION_PATTERN = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const RUST_TARGET = "aarch64-apple-darwin";
const RESOURCE_KEY = "darwin-arm64";

class ForkMacReleaseError extends Schema.TaggedError<ForkMacReleaseError>()("ForkMacReleaseError", {
  detail: Schema.String,
}) {
  override get message(): string {
    return this.detail;
  }
}

const GitHubReleaseViewJson = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.String,
    targetCommitish: Schema.String,
    isDraft: Schema.Boolean,
    assets: Schema.Array(Schema.Struct({ name: Schema.String, size: Schema.Number })),
  }),
);
const decodeGitHubReleaseView = Schema.decodeUnknownEffect(GitHubReleaseViewJson);

const collectText = <E>(stream: Stream.Stream<Uint8Array, E>) =>
  stream.pipe(
    Stream.decodeText(),
    Stream.runFold(
      () => "",
      (acc, chunk) => acc + chunk,
    ),
  );

const runInherit = Effect.fn("fork-release-mac.runInherit")(function* (
  executable: string,
  args: ReadonlyArray<string>,
  options: {
    readonly cwd: string;
    readonly env?: Record<string, string | undefined>;
    readonly label: string;
  },
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* spawner.spawn(
    ChildProcess.make(executable, args, {
      cwd: options.cwd,
      ...(options.env ? { env: options.env, extendEnv: true } : {}),
      stdout: "inherit",
      stderr: "inherit",
    }),
  );
  const exitCode = Number(yield* child.exitCode);
  if (exitCode !== 0) {
    return yield* new ForkMacReleaseError({
      detail: `${options.label} exited with code ${String(exitCode)}.`,
    });
  }
});

const runCapture = Effect.fn("fork-release-mac.runCapture")(function* (
  executable: string,
  args: ReadonlyArray<string>,
  cwd: string,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* spawner.spawn(ChildProcess.make(executable, args, { cwd }));
  const [stdout, stderr, exitCode] = yield* Effect.all(
    [collectText(child.stdout), collectText(child.stderr), child.exitCode.pipe(Effect.map(Number))],
    { concurrency: "unbounded" },
  );
  return { stdout, stderr, exitCode };
});

function parseSha256Sums(content: string, assets: ReadonlySet<string>) {
  const entries = new Map<string, string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line);
    if (!match || !assets.has(match[2]!) || entries.has(match[2]!)) return null;
    entries.set(match[2]!, match[1]!.toLowerCase());
  }
  return entries.size === assets.size ? entries : null;
}

function formatSha256Sums(entries: ReadonlyMap<string, string>): string {
  return `${Array.from(entries.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([file, hash]) => `${hash}  ${file}`)
    .join("\n")}\n`;
}

const snapshotManifests = Effect.fn("fork-release-mac.snapshotManifests")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  for (const name of releasePackageFiles) {
    const file = path.join(root, name);
    yield* Effect.acquireRelease(fs.readFileString(file), (content) =>
      fs.writeFileString(file, content).pipe(
        Effect.tapError((error) => Console.error(`Failed to restore ${file}: ${error}`)),
        Effect.orDie,
      ),
    );
  }
});

const readDraft = Effect.fn("fork-release-mac.readDraft")(function* (
  root: string,
  repo: string,
  version: string,
) {
  const tag = `v${version}`;
  const status = yield* runCapture(
    "git",
    ["status", "--porcelain", "--untracked-files=normal"],
    root,
  );
  if (status.exitCode !== 0 || status.stdout.trim()) {
    return yield* new ForkMacReleaseError({ detail: "Publishing requires a clean working tree." });
  }
  const head = yield* runCapture("git", ["rev-parse", "HEAD"], root);
  const view = yield* runCapture(
    "gh",
    ["release", "view", tag, "--repo", repo, "--json", "id,isDraft,targetCommitish,assets"],
    root,
  );
  if (view.exitCode !== 0) {
    return yield* new ForkMacReleaseError({
      detail: `Cannot read draft ${tag} in ${repo}: ${view.stderr.trim()}`,
    });
  }
  const draft = yield* decodeGitHubReleaseView(view.stdout);
  if (!draft.isDraft || head.exitCode !== 0 || draft.targetCommitish !== head.stdout.trim()) {
    return yield* new ForkMacReleaseError({
      detail: `Expected a draft for ${tag} built from local HEAD. CI target: ${draft.targetCommitish}.`,
    });
  }
  const names = new Set(draft.assets.map((asset) => asset.name));
  const required = [
    "SHA256SUMS",
    "latest.yml",
    `T3-Code-${version}-x64.exe`,
    `t3-${version}-linux-x64.tar.gz`,
    `t3-${version}-linux-arm64.tar.gz`,
    `t3-${version}-win32-x64.zip`,
    `t3-${version}-android-arm64.apk`,
  ];
  const missing = required.filter((name) => !names.has(name));
  if (missing.length || draft.assets.some((asset) => asset.size <= 0)) {
    return yield* new ForkMacReleaseError({
      detail: `Draft has empty or missing assets: ${missing.join(", ")}`,
    });
  }
  names.delete("SHA256SUMS");
  const sums = yield* runCapture(
    "gh",
    ["release", "download", tag, "--repo", repo, "--pattern", "SHA256SUMS", "--output", "-"],
    root,
  );
  const hashes = parseSha256Sums(sums.stdout, names);
  if (sums.exitCode !== 0 || !hashes) {
    return yield* new ForkMacReleaseError({
      detail: `Missing, invalid or incomplete SHA256SUMS for ${tag}. ${sums.stderr.trim()}`,
    });
  }
  return { id: draft.id, hashes };
});

const buildAndCollectMacRelease = Effect.fn("fork-release-mac.run")(function* (input: {
  readonly version: string;
  readonly repo: string;
  readonly publish: boolean;
  readonly keepDraft: boolean;
  readonly skipBundle: boolean;
  readonly outputDir: Option.Option<string>;
}) {
  const platform = yield* HostProcess.Platform;
  const arch = yield* HostProcess.Architecture;
  if (platform !== "darwin" || arch !== "arm64") {
    return yield* new ForkMacReleaseError({
      detail: `Expected an Apple Silicon Mac (darwin/arm64), got ${platform}/${arch}.`,
    });
  }
  if (!STABLE_VERSION_PATTERN.test(input.version)) {
    return yield* new ForkMacReleaseError({
      detail: `Expected a stable X.Y.Z version without 'v', got '${input.version}'.`,
    });
  }

  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const digest = yield* Digest.Digest;
  const repoRoot = path.resolve(import.meta.dirname, "..");
  const outputDir = Option.match(input.outputDir, {
    onNone: () => path.join(repoRoot, "release", `fork-mac-${input.version}`),
    onSome: (dir) => path.resolve(repoRoot, dir),
  });
  const tag = `v${input.version}`;

  if (input.publish && input.skipBundle) {
    return yield* new ForkMacReleaseError({ detail: "Cannot publish with --skip-bundle." });
  }
  const draft = input.publish ? yield* readDraft(repoRoot, input.repo, input.version) : null;
  const stagingDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-fork-mac-" });
  const releaseDir = path.join(stagingDir, "desktop");
  const cliArchiveName = `t3-${input.version}-darwin-arm64.tar.gz`;
  const cliDir = path.join(stagingDir, "cli");
  const cliArchivePath = path.join(cliDir, cliArchiveName);
  const buildEnv: Record<string, string> = {
    T3CODE_TELEMETRY_CHANNEL: "dev",
    NODE_OPTIONS: "--max-old-space-size=8192",
  };

  yield* Effect.scoped(
    Effect.gen(function* () {
      yield* snapshotManifests(repoRoot);
      yield* runInherit("node", ["scripts/update-release-package-versions.ts", input.version], {
        cwd: repoRoot,
        label: "update-release-package-versions",
      });

      if (!input.skipBundle) {
        yield* runInherit("vp", ["run", "build:desktop:bundle"], {
          cwd: repoRoot,
          env: buildEnv,
          label: "build:desktop:bundle",
        });
      }

      yield* runInherit(
        "node",
        ["scripts/apply-web-brand-assets.ts", "production", "apps/server/dist/client"],
        { cwd: repoRoot, label: "apply-web-brand-assets" },
      );

      yield* runInherit(
        "cargo",
        [
          "build",
          "--locked",
          "--release",
          "--manifest-path",
          "native/resource-monitor/Cargo.toml",
          "--target",
          RUST_TARGET,
        ],
        { cwd: repoRoot, label: "cargo build resource monitor" },
      );

      yield* runInherit("node", ["apps/server/scripts/cli.ts", "build-exe", "--verbose"], {
        cwd: repoRoot,
        env: buildEnv,
        label: "cli build-exe",
      });

      const monitorDir = path.join(stagingDir, "monitor", RESOURCE_KEY);
      yield* fs.makeDirectory(monitorDir, { recursive: true });
      yield* fs.makeDirectory(cliDir, { recursive: true });
      yield* fs.copyFile(
        path.join(
          repoRoot,
          "native/resource-monitor/target",
          RUST_TARGET,
          "release/t3-resource-monitor",
        ),
        path.join(monitorDir, "t3-resource-monitor"),
      );

      yield* runInherit(
        "node",
        [
          "scripts/build-cli-archive.ts",
          "--platform",
          "mac",
          "--arch",
          "arm64",
          "--version",
          input.version,
          "--resource-monitor-dir",
          path.join(stagingDir, "monitor"),
          "--output-dir",
          cliDir,
        ],
        { cwd: repoRoot, label: "build-cli-archive" },
      );

      yield* runInherit(
        "node",
        [
          "scripts/smoke-cli-archive.ts",
          "--archive",
          cliArchivePath,
          "--expect-version",
          input.version,
        ],
        { cwd: repoRoot, label: "smoke-cli-archive" },
      );

      yield* runInherit(
        "vp",
        [
          "run",
          "dist:desktop:artifact",
          "--platform",
          "mac",
          "--target",
          "dmg",
          "--arch",
          "arm64",
          "--build-version",
          input.version,
          "--output-dir",
          releaseDir,
          "--skip-build",
          "--verbose",
        ],
        {
          cwd: repoRoot,
          env: {
            ...buildEnv,
            T3CODE_DESKTOP_REUSE_RESOURCE_MONITOR: "true",
          },
          label: "dist:desktop:artifact",
        },
      );
    }),
  );
  yield* fs.makeDirectory(outputDir, { recursive: true });

  const releaseEntries = yield* fs.readDirectory(releaseDir);
  const selectedPrimary = releaseEntries.filter(
    (name) => name.endsWith(".dmg") || name.endsWith(".zip") || name === "latest-mac.yml",
  );
  if (
    !selectedPrimary.some((name) => name.endsWith(".dmg")) ||
    !selectedPrimary.some((name) => name.endsWith(".zip")) ||
    !selectedPrimary.includes("latest-mac.yml")
  ) {
    return yield* new ForkMacReleaseError({
      detail: `Expected .dmg, .zip, and latest-mac.yml in ${releaseDir}, found: ${releaseEntries.join(", ")}`,
    });
  }

  const selectedSet = new Set(selectedPrimary);
  const selectedBlockmaps = releaseEntries.filter(
    (name) => name.endsWith(".blockmap") && selectedSet.has(name.slice(0, -".blockmap".length)),
  );
  const macFiles = [...selectedPrimary, ...selectedBlockmaps];

  for (const name of macFiles) {
    yield* fs.copyFile(path.join(releaseDir, name), path.join(outputDir, name));
  }
  yield* fs.copyFile(cliArchivePath, path.join(outputDir, cliArchiveName));

  const uploadedAssetNames = [...macFiles, cliArchiveName];
  const macHashes = new Map<string, string>();
  for (const name of uploadedAssetNames) {
    const bytes = yield* fs.readFile(path.join(outputDir, name));
    macHashes.set(name, yield* digest.digestHex(Digest.sha256, bytes));
  }

  const current = draft ? yield* readDraft(repoRoot, input.repo, input.version) : null;
  if (current?.id !== draft?.id) {
    return yield* new ForkMacReleaseError({ detail: "Draft changed during the build." });
  }
  const mergedHashes = new Map(current?.hashes);
  for (const [name, hash] of macHashes) {
    mergedHashes.set(name, hash);
  }

  const sumsPath = path.join(outputDir, "SHA256SUMS");
  yield* fs.writeFileString(sumsPath, formatSha256Sums(mergedHashes));

  yield* Console.log(`Built macOS arm64 release assets in ${outputDir}:`);
  for (const name of uploadedAssetNames) {
    yield* Console.log(`  - ${name}`);
  }

  if (input.publish) {
    const uploadPaths = [...uploadedAssetNames.map((name) => path.join(outputDir, name)), sumsPath];
    yield* runInherit(
      "gh",
      ["release", "upload", tag, ...uploadPaths, "--repo", input.repo, "--clobber"],
      { cwd: repoRoot, label: "gh release upload" },
    );
    const uploaded = yield* readDraft(repoRoot, input.repo, input.version);
    if (
      uploaded.id !== draft?.id ||
      [...mergedHashes].some(([name, hash]) => uploaded.hashes.get(name) !== hash)
    ) {
      return yield* new ForkMacReleaseError({
        detail: "Uploaded draft failed checksum manifest verification.",
      });
    }
    if (!input.keepDraft) {
      yield* runInherit("gh", ["release", "edit", tag, "--repo", input.repo, "--draft=false"], {
        cwd: repoRoot,
        label: "gh release edit --draft=false",
      });
      yield* Console.log(`Published GitHub Release ${tag} in ${input.repo}.`);
    } else {
      yield* Console.log(`Uploaded macOS assets to GitHub Release ${tag} in ${input.repo}.`);
    }
  }
});

const cli = Command.make(
  "fork-release-mac",
  {
    version: Flag.String("version").pipe(
      Flag.withDescription("Stable release version without leading 'v' (e.g. 2026.12.1)."),
    ),
    repo: Flag.String("repo").pipe(
      Flag.withDefault(RELEASE_REPOSITORY),
      Flag.withDescription(`Target GitHub repository (default: ${RELEASE_REPOSITORY}).`),
    ),
    publish: Flag.Boolean("publish").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Upload macOS assets, merge SHA256SUMS, and publish the draft release."),
    ),
    keepDraft: Flag.Boolean("keep-draft").pipe(
      Flag.withDefault(false),
      Flag.withDescription("When --publish is set, keep the GitHub Release as a draft."),
    ),
    skipBundle: Flag.Boolean("skip-bundle").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Reuse existing apps/server/dist and apps/desktop/dist-electron."),
    ),
    outputDir: Flag.optional(
      Flag.String("output-dir").pipe(
        Flag.withDescription(
          "Directory to collect macOS release artifacts (default: release/fork-mac-<version>).",
        ),
      ),
    ),
  },
  (args) => buildAndCollectMacRelease(args),
);

if (import.meta.main) {
  Command.run(cli, { version: "0.0.0" }).pipe(
    Effect.scoped,
    Effect.provide([NodeServices.layer, NodeCrypto.layer]),
    NodeRuntime.runMain,
  );
}
