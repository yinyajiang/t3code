import { isHostPath, isNetworkPath, normalizeProjectPathForDispatch } from "@t3tools/shared/path";

// The server reads a leading `~/` (or `~\`) as the home directory, so a workspace entry inside a
// folder literally named `~` is opened as `./~/...` and listed as `~/...`.
export function projectPanelPath(path: string): string {
  return path.startsWith("~/") || path.startsWith("~\\") ? `./${path}` : path;
}

export function projectEntryPath(path: string): string {
  return path.startsWith("./~/") || path.startsWith("./~\\") ? path.slice(2) : path;
}

export function isValidNotebookDirectory(path: string) {
  return (
    !/^(?:[a-z]:)?[\\/]*$/iu.test(path.trim()) &&
    isHostPath(path) &&
    !isNetworkPath(path) &&
    !path.split(/[\\/]/u).includes("..")
  );
}

export function notebookRootPath(directory: string, home: string | undefined) {
  const root =
    directory.startsWith("~/") || directory.startsWith("~\\")
      ? home
        ? home.replace(/[\\/]$/u, "") + "/" + directory.slice(2)
        : null
      : directory;
  if (!root || !isValidNotebookDirectory(root)) return null;
  return normalizeProjectPathForDispatch(root);
}
