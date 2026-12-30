import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  isHostPath,
  isNetworkPath,
  isWindowsDrivePath,
  normalizeProjectPathForDispatch,
} from "@t3tools/shared/path";

// The server reads a leading `~/` (or `~\`) as the home directory, so a workspace entry inside a
// folder literally named `~` is opened as `./~/...` and listed as `~/...`.
export function projectPanelPath(path: string): string {
  return path.startsWith("~/") || path.startsWith("~\\") ? `./${path}` : path;
}

export function projectEntryPath(path: string): string {
  return path.startsWith("./~/") || path.startsWith("./~\\") ? path.slice(2) : path;
}

export function isValidNotebookDirectory(path: string) {
  if (!isHostPath(path) || isNetworkPath(path)) return false;
  const segments = path.trim().split(/[\\/]/u).slice(1);
  return (
    !segments.includes("..") &&
    (path.startsWith("~") || segments.some((part) => part !== "" && part !== "."))
  );
}

export const DEFAULT_NOTEBOOK_DIRECTORY = "~/.notebook";

export function notebookDirectoryFor(
  directories: Readonly<Record<string, string>>,
  environmentId: EnvironmentId | null,
) {
  const path = environmentId === null ? undefined : directories[environmentId];
  return typeof path === "string" && isValidNotebookDirectory(path)
    ? path
    : DEFAULT_NOTEBOOK_DIRECTORY;
}

export function withNotebookDirectory(
  directories: Readonly<Record<string, string>>,
  environmentId: EnvironmentId,
  path: string,
) {
  const next = { ...directories, [environmentId]: path };
  if (path === DEFAULT_NOTEBOOK_DIRECTORY) delete next[environmentId];
  return next;
}

export function notebookRootPath(directory: string, home: string | undefined) {
  const root =
    directory.startsWith("~/") || directory.startsWith("~\\")
      ? home
        ? home.replace(/[\\/]$/u, "") + "/" + directory.slice(2)
        : null
      : directory;
  if (!root || !isValidNotebookDirectory(root)) return null;
  // The server returns a resolved path when opening a notebook. Match it when checking write access.
  const windows = isWindowsDrivePath(root);
  const resolved = root
    .split(windows ? /[\\/]+/u : /\/+/u)
    .filter((part) => part !== ".")
    .join(windows ? "\\" : "/");
  return normalizeProjectPathForDispatch(resolved);
}
