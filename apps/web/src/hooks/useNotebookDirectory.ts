import { notebookDirectoryFor } from "@t3tools/client-runtime/project-entry-path";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import { useLocalStorage } from "./useLocalStorage";

const NotebookDirectories = Schema.Record(Schema.String, Schema.String);

export function useNotebookDirectories() {
  return useLocalStorage("t3code.notebookDirectories", {}, NotebookDirectories);
}

export function useNotebookDirectory(environmentId: EnvironmentId | null) {
  const [directories] = useNotebookDirectories();
  return notebookDirectoryFor(directories, environmentId);
}
