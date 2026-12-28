import type { ProjectScript } from "@t3tools/contracts/project";
import type { T3ProjectFileScript } from "@t3tools/contracts/t3ProjectFile";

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

export function importableProjectScripts(
  scripts: readonly ProjectScript[],
  files: readonly T3ProjectFileScript[],
) {
  return files.filter(
    (file) =>
      !scripts.some(
        (script) =>
          script.command === file.command || script.name.toLowerCase() === file.name.toLowerCase(),
      ),
  );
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
