import { useAtomValue } from "@effect/atom-react";
import { notebookRootPath } from "@t3tools/client-runtime/project-entry-path";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { FilesystemMutation, FilesystemMutationResult } from "@t3tools/contracts/filesystem";
import { useNotebookDirectory } from "~/hooks/useNotebookDirectory";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { filesystemEnvironment } from "~/state/filesystem";
import { serverEnvironment } from "~/state/server";
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";

export function useFileMutations(environmentId: EnvironmentId) {
  const directory = useNotebookDirectory(environmentId);
  const home = useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config?.homeDirectory,
  );
  const allowed = useAtomValue(filesystemEnvironment.mutateEntry.permissionAtom(environmentId));
  const hostAccess = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  return {
    available: allowed,
    notebookRoot: allowed && hostAccess ? notebookRootPath(directory, home) : null,
  };
}

export async function mutateFile(
  environmentId: EnvironmentId,
  input: FilesystemMutation,
): Promise<FilesystemMutationResult> {
  if (input.notebook && !readEnvironmentScope(environmentId, AuthTerminalOperateScope))
    return "failed";
  const result = await runAtomCommand(appAtomRegistry, filesystemEnvironment.mutateEntry, {
    environmentId,
    input,
  });
  return result._tag === "Success" ? result.value : "failed";
}
