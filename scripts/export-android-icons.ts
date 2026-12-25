#!/usr/bin/env node

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import sharp from "sharp";

const CANVAS = 432;
const ARTWORK = 264;
const INSET = (CANVAS - ARTWORK) / 2;
const NITRO_RES = "apps/mobile-nitro/android/app/src";

export class AndroidIconRenderError extends Schema.TaggedError<AndroidIconRenderError>()(
  "AndroidIconRenderError",
  { layer: Schema.String, cause: Schema.Defect() },
) {}

// Android tints the alpha mask. Leave open gaps between the three glass layers at notification size.
const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="384" height="384" fill="white">
  <path d="M42 6Q48 3 54 6L88 24Q96 29 88 34L54 52Q48 55 42 52L8 34Q0 29 8 24Z"/>
  <path id="edge" d="M8 42L42 60Q48 63 54 60L88 42Q96 47 88 52L54 70Q48 73 42 70L8 52Q0 47 8 42Z"/>
  <use href="#edge" y="18"/>
</svg>`;

const exportAndroidIcons = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const repositoryRoot = path.resolve(import.meta.dirname, "..");
  const glass = yield* fs.readFile(
    path.join(repositoryRoot, "assets/prod/app-icon.icon/Assets/glass.png"),
  );
  const badge = yield* fs.readFile(
    path.join(repositoryRoot, "assets/dev/app-icon.icon/Assets/dev.svg"),
  );
  const { foreground, development, monochrome, notification } = yield* Effect.tryPromise({
    try: async () => {
      // Keep the artwork in the central 66dp and extend the gradient under launcher masks.
      const foreground = await sharp(glass)
        .resize(ARTWORK)
        .extend({
          top: INSET,
          bottom: INSET,
          left: INSET,
          right: INSET,
          extendWith: "copy",
        })
        .png()
        .toBuffer();
      const overlay = await sharp(badge).resize(ARTWORK).png().toBuffer();
      const development = await sharp(foreground)
        .composite([{ input: overlay }])
        .png()
        .toBuffer();
      const mask = sharp(Buffer.from(mark));
      const monochrome = await mask
        .clone()
        .resize(216)
        .extend({
          top: 108,
          bottom: 108,
          left: 108,
          right: 108,
          background: "transparent",
        })
        .png()
        .toBuffer();
      const notification = await mask.resize(96).png().toBuffer();
      return { foreground, development, monochrome, notification };
    },
    catch: (cause) => new AndroidIconRenderError({ layer: "Android icons", cause }),
  });
  const outputs = [
    ["apps/mobile/assets/android-icon-foreground.png", foreground],
    ["apps/mobile/assets/android-icon-foreground-dev.png", development],
    ["apps/mobile/assets/android-icon-mark.png", monochrome],
    ["apps/mobile/assets/android-notification-icon.png", notification],
    [`${NITRO_RES}/main/res/drawable-nodpi/ic_launcher_foreground.png`, foreground],
    [`${NITRO_RES}/debug/res/drawable-nodpi/ic_launcher_foreground.png`, development],
    [`${NITRO_RES}/main/res/drawable-nodpi/ic_launcher_monochrome.png`, monochrome],
  ] as const;
  for (const [name, contents] of outputs) {
    const target = path.join(repositoryRoot, name);
    yield* fs.makeDirectory(path.dirname(target), { recursive: true });
    yield* fs.writeFile(target, contents);
    yield* Console.log(`wrote ${name}`);
  }
});

if (import.meta.main) {
  exportAndroidIcons.pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);
}
