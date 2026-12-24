import { workspaceRelativeFilePath } from "@t3tools/shared/path";
import { useGT } from "gt-react";
import { FilePlus2Icon, FolderPlusIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { FilesystemMutation } from "@t3tools/contracts/filesystem";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { mutateFile } from "./fileMutation";
import { joinHostPath } from "./filePath";

export interface EntryPrompt {
  kind: FilesystemMutation["action"]["kind"];
  path: string;
  folder: boolean;
}

export function FileEntryDialog({
  environmentId,
  cwd,
  notebookRoot,
  canRemove,
  prompt,
  onClose,
  onDone,
}: {
  environmentId: EnvironmentId;
  cwd: string;
  notebookRoot: string | null;
  canRemove: () => boolean;
  prompt: EntryPrompt;
  onClose: () => void;
  onDone: (next: string) => void;
}) {
  const gt = useGT();
  const { kind, path } = prompt;
  const rename = kind === "rename";
  const deleting = kind === "delete";
  const original = path.slice(path.lastIndexOf("/") + 1);
  const [name, setName] = useState(rename ? original : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = deleting
    ? gt`Permanently delete?`
    : rename
      ? gt`Rename`
      : kind === "createFolder"
        ? gt`New folder`
        : gt`New file`;
  const Icon = deleting
    ? Trash2Icon
    : rename
      ? PencilIcon
      : kind === "createFolder"
        ? FolderPlusIcon
        : FilePlus2Icon;
  const valid =
    deleting ||
    (!!name.trim() &&
      name === name.trim() &&
      !/[\\/:\0]/u.test(name) &&
      name !== "." &&
      name !== ".." &&
      (!rename || name !== original));
  async function submit() {
    if (!valid || busy) return;

    const parent = rename ? path.slice(0, path.lastIndexOf("/") + 1) : path ? path + "/" : "";
    const next = parent + name;
    const entry = deleting || rename ? path : next;
    const relativePath = notebookRoot
      ? workspaceRelativeFilePath(joinHostPath(cwd, entry), notebookRoot)
      : entry;
    if (!relativePath || relativePath === "." || ((rename || deleting) && !canRemove())) {
      setError(gt`Could not complete the file operation.`);
      return;
    }
    setBusy(true);
    const result = await mutateFile(environmentId, {
      cwd: notebookRoot ?? cwd,
      notebook: notebookRoot !== null,
      relativePath,
      action: rename ? { kind, name } : { kind },
    });
    setBusy(false);
    if (result === "ok") {
      onDone(next);
      return;
    }
    setError(
      result === "exists"
        ? gt`This name is already in use.`
        : result === "not_empty"
          ? gt`Only empty folders can be deleted.`
          : gt`Could not complete the file operation.`,
    );
  }
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <AlertDialogPopup className="max-w-sm" bottomStickOnMobile={false}>
        <form
          className="space-y-4 overflow-y-auto p-5"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="flex items-start gap-3">
            <div
              className={
                deleting
                  ? "rounded-xl bg-destructive/10 p-2.5 text-destructive"
                  : "rounded-xl bg-info/10 p-2.5 text-info-foreground"
              }
            >
              <Icon aria-hidden className="size-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <AlertDialogTitle>{title}</AlertDialogTitle>
              <AlertDialogDescription>
                <bdi dir="ltr">{path ? joinHostPath(cwd, path) : cwd}</bdi>
              </AlertDialogDescription>
            </div>
          </div>
          {!deleting && (
            <Input
              aria-label={title}
              value={name}
              maxLength={255}
              disabled={busy}
              autoFocus
              onFocus={(e) => {
                const dot = name.lastIndexOf(".");
                e.currentTarget.setSelectionRange(
                  0,
                  rename && !prompt.folder && dot > 0 ? dot : name.length,
                );
              }}
              onChange={(e) => {
                setName(e.currentTarget.value);
                setError(null);
              }}
            />
          )}
          {error && (
            <p role="alert" className="text-xs leading-4 text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <AlertDialogClose
              disabled={busy}
              render={<Button type="button" variant="outline" size="sm" />}
            >{gt`Cancel`}</AlertDialogClose>
            <Button
              type="submit"
              size="sm"
              variant={deleting ? "destructive" : "default"}
              disabled={busy || !valid}
            >
              {deleting ? gt`Delete` : rename ? gt`Rename` : gt`Create`}
            </Button>
          </div>
        </form>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
