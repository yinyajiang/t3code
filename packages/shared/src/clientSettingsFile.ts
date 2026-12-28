import { ClientSettingsSchema } from "@t3tools/contracts/settings";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

import { fromLenientJson } from "./schemaJson.ts";
import { migrateRepositoryOwner } from "./sidebarRowLayout.ts";

/** The desktop app keeps its client settings in this file in its state directory. */
export const CLIENT_SETTINGS_FILE_NAME = "client-settings.json";

const decodeClientSettingsDocument = Schema.decodeEffect(
  fromLenientJson(Schema.Record(Schema.String, Schema.Unknown)),
);
export const StoredClientSettings = Schema.Struct({
  ...ClientSettingsSchema.fields,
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
const decodeClientSettingsValue = Schema.decodeUnknownEffect(StoredClientSettings);

/** Decodes the file's `{ settings: {...} }` document or its flat legacy shape. */
export const decodeClientSettingsJson = Effect.fnUntraced(function* (raw: string) {
  const document = yield* decodeClientSettingsDocument(raw);
  // Select the shape before validation so invalid legacy settings cannot become defaults.
  return yield* decodeClientSettingsValue(
    Object.hasOwn(document, "settings") ? document.settings : document,
  );
});
