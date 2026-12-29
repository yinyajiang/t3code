import { ClientSettingsSchema, DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

import { fromLenientJson } from "./schemaJson.ts";
import { migrateRepositoryOwner } from "./sidebarRowLayout.ts";

/** The desktop app keeps its client settings in this file in its state directory. */
export const CLIENT_SETTINGS_FILE_NAME = "client-settings.json";

const decodeClientSettingsDocument = Schema.decodeEffect(
  fromLenientJson(Schema.Record(Schema.String, Schema.Unknown)),
);
const ResilientClientSettings = ClientSettingsSchema.mapFields(
  (fields) =>
    Record.map(fields, (field: Schema.Top, key) =>
      field.pipe(
        Schema.catchDecoding(() =>
          Effect.succeed(Option.fromUndefinedOr(DEFAULT_CLIENT_SETTINGS[key])),
        ),
      ),
    ) as unknown as typeof fields,
);

/** Reads saved client settings. A value this build cannot read uses its default; the rest load. */
export const SavedClientSettings = Schema.Struct({
  ...ResilientClientSettings.fields,
  sidebarShowRepositoryOwner: Schema.optionalKey(Schema.Unknown),
}).pipe(
  Schema.decodeTo(
    Schema.toType(ClientSettingsSchema),
    SchemaTransformation.transform({
      decode: ({ sidebarShowRepositoryOwner, ...settings }) => ({
        ...settings,
        sidebarRowLayout: migrateRepositoryOwner(
          settings.sidebarRowLayout,
          sidebarShowRepositoryOwner,
        ),
      }),
      encode: (settings) => settings,
    }),
  ),
);
const decodeClientSettingsValue = Schema.decodeUnknownEffect(SavedClientSettings);

/** Decodes the file's `{ settings: {...} }` document or its flat legacy shape. */
export const decodeClientSettingsJson = Effect.fnUntraced(function* (raw: string) {
  const document = yield* decodeClientSettingsDocument(raw);
  // Select the shape before validation so invalid legacy settings cannot become defaults.
  return yield* decodeClientSettingsValue(
    Object.hasOwn(document, "settings") ? document.settings : document,
  );
});
