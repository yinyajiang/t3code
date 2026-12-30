import { isValidNotebookDirectory } from "@t3tools/client-runtime/project-entry-path";
import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthFilesystemReadScope,
  AuthFilesystemWriteScope,
  AuthTerminalOperateScope,
} from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { FilesystemBrowseError } from "@t3tools/contracts/filesystem";

import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useState } from "react";
import type { NotebookFolderPrompt } from "./NotebookFolderDialog";
import { useNotebookDirectory } from "../../hooks/useNotebookDirectory";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useRightPanelStore } from "../../rightPanelStore";

import { readEnvironment } from "../../state/environments";
import { filesystemEnvironment } from "../../state/filesystem";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { useAtomQueryRunner } from "../../state/use-atom-query-runner";
import { stackedThreadToast, toastManager } from "../ui/toast";

const isBrowseError = Schema.is(FilesystemBrowseError);

export function useOpenNotebook(thread: ScopedThreadRef | null) {
  const gt = useGT();
  const [notebookPrompt, setPrompt] = useState<NotebookFolderPrompt | null>(null);
  const path = useNotebookDirectory(thread?.environmentId ?? null);
  const canRead = useEnvironmentScope(thread?.environmentId ?? null, AuthFilesystemReadScope);
  const hostAccess = useEnvironmentScope(thread?.environmentId ?? null, AuthTerminalOperateScope);
  const canCreate = useAtomValue(
    filesystemEnvironment.createDirectory.permissionAtom(thread?.environmentId ?? null),
  );
  const browse = useAtomQueryRunner(filesystemEnvironment.browse, {
    refresh: true,
    reportFailure: false,
  });
  const create = useAtomCommand(filesystemEnvironment.createDirectory, { reportFailure: false });
  const open = useStableCallback(async () => {
    if (!thread || !canRead) return;
    const { environmentId } = thread;
    const fail = (title: string) =>
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: <span className="block text-xs leading-4">{title}</span>,
          description: <code className="block text-xs leading-4 wrap-anywhere">{path}</code>,
        }),
      );
    if (!isValidNotebookDirectory(path)) {
      fail(gt`Enter an absolute path or a path starting with ~/.`);
      return;
    }
    const result = await browse({
      environmentId,
      input: { partialPath: /[\\/]$/u.test(path) ? path : path + "/" },
    });
    if (result._tag === "Success") {
      useRightPanelStore.getState().openFile(thread, result.value.parentPath);
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    if (!isBrowseError(error) || !error.pathMissing) {
      fail(gt`Could not open the Notebook folder.`);
      return;
    }
    if (!canCreate || !hostAccess) {
      fail(gt`This connection cannot create folders.`);
      return;
    }
    const environment = readEnvironment(environmentId);
    const device = environment?.label ?? environmentId;
    setPrompt({
      path,
      device,
      onClose: () => setPrompt(null),
      onCreate: async () => {
        if (!readEnvironmentScope(environmentId, AuthFilesystemWriteScope)) {
          return gt`This connection cannot create folders.`;
        }
        const created = await create({ environmentId, input: { path } });
        if (created._tag === "Success") {
          useRightPanelStore.getState().openFile(thread, created.value);
        } else if (!isAtomCommandInterrupted(created)) {
          return gt`Could not create the Notebook folder.`;
        }
        return null;
      },
    });
  });
  return { addNotebook: canRead ? open : undefined, notebookPrompt };
}
