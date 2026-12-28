import { T3ProjectFile, type T3ProjectFileScript } from "@t3tools/contracts/t3ProjectFile";
import { fromLenientJson } from "@t3tools/shared/schemaJson";
import * as Schema from "effect/Schema";
import type { ProjectScript } from "@t3tools/contracts/project";

export function projectScriptFromFile(file: T3ProjectFileScript) {
  return {
    name: file.name,
    command: file.command,
    icon: file.icon ?? "play",
    runOnWorktreeCreate: file.runOnWorktreeCreate ?? false,
    waitForSetup: file.runOnWorktreeCreate === true && file.async === false,
    runOnSettle: file.runOnSettle ?? false,
    stopOnSettle: file.stopOnSettle ?? false,
    hiddenInThreadDetails:
      file.threadDetailsVisibility === "hidden" ||
      file.threadDetailsVisibility === "hideAfterImport",
    previewUrl: file.previewUrl ?? null,
    autoOpenPreview: file.previewUrl ? (file.autoOpenPreview ?? false) : false,
  };
}

const decodeAdditionalScripts = Schema.decodeUnknownOption(
  fromLenientJson(Schema.Struct({ scripts: T3ProjectFile.fields.scripts })),
);

export function parseAdditionalScripts(contents: string) {
  const result = decodeAdditionalScripts(contents);
  return result._tag === "Some" ? (result.value.scripts ?? null) : null;
}

function matchesScript(
  left: Pick<T3ProjectFileScript, "name" | "command">,
  right: T3ProjectFileScript,
) {
  return left.command === right.command || left.name.toLowerCase() === right.name.toLowerCase();
}

export function mergeProjectFileScripts(
  primary: readonly T3ProjectFileScript[],
  extra: readonly T3ProjectFileScript[],
) {
  if (extra.length === 0) return primary;
  const combined = [...primary];
  for (const script of extra) {
    if (!combined.some((other) => matchesScript(other, script))) combined.push(script);
  }
  return combined;
}

export function importableProjectScripts(
  scripts: readonly ProjectScript[],
  files: readonly T3ProjectFileScript[],
) {
  return files.filter((file) => !scripts.some((script) => matchesScript(script, file)));
}

export function threadDetailsScripts(
  scripts: readonly ProjectScript[],
  files: readonly T3ProjectFileScript[],
) {
  const visible = scripts.filter((script) => !script.hiddenInThreadDetails);
  // A hidden local action still owns its name and command in the import menu.
  const imports = importableProjectScripts(scripts, files).filter(
    (file) => file.threadDetailsVisibility !== "hidden",
  );
  // Keep the add button for projects without any scripts.
  if (!visible.length && !imports.length && (scripts.length || files.length)) return null;
  return { visible, imports };
}
