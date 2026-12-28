import {
  mergeProjectFileScripts,
  parseAdditionalScripts,
} from "@t3tools/client-runtime/project-scripts";
import { resolveWorkspaceFilePath } from "@t3tools/shared/path";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { T3_PROJECT_FILE_NAME, type T3ProjectFileScript } from "@t3tools/contracts/t3ProjectFile";
import { parseT3ProjectFile } from "@t3tools/shared/t3ProjectFile";

import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";

const NO_SCRIPTS: ReadonlyArray<T3ProjectFileScript> = [];

export function useT3ProjectFileState(
  environmentId: EnvironmentId,
  cwd: string | null,
  additionalPath = "",
  workspaceRoot = cwd,
) {
  const query = useProjectFileQuery(environmentId, cwd ?? "", T3_PROJECT_FILE_NAME, cwd !== null);
  const extraPath =
    cwd && workspaceRoot && additionalPath
      ? resolveWorkspaceFilePath(additionalPath, workspaceRoot)
      : null;
  const extra = useProjectFileQuery(
    environmentId,
    workspaceRoot ?? "",
    extraPath,
    extraPath !== null,
  );
  const file = query.data && !query.data.truncated ? parseT3ProjectFile(query.data.contents) : null;
  const extraScripts =
    extraPath && extra.data && !extra.data.truncated
      ? parseAdditionalScripts(extra.data.contents)
      : null;
  // Wait for the checkout before offering an extra action that could conflict with it.
  const scripts = mergeProjectFileScripts(
    file?.scripts ?? NO_SCRIPTS,
    query.isInitialLoading ? NO_SCRIPTS : (extraScripts ?? NO_SCRIPTS),
  );
  return {
    scripts,
    invalid: query.data !== null && file === null,
    loading: query.isInitialLoading || extra.isInitialLoading,
    extraInvalid: extraPath !== null && !extra.isPending && !extraScripts,
    extraError: extra.error,
    extraScripts: extraScripts ?? NO_SCRIPTS,
    refresh: () => {
      query.refresh();
      if (extraPath) extra.refresh();
    },
  };
}
