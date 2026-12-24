import * as Schema from "effect/Schema";
import { useLocalStorage } from "./useLocalStorage";

export const DEFAULT_NOTEBOOK_DIRECTORY = "~/.notebook";

export function useNotebookDirectory() {
  return useLocalStorage("t3code.notebookDirectory", DEFAULT_NOTEBOOK_DIRECTORY, Schema.String);
}
