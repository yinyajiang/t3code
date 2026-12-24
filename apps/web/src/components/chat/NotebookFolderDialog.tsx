import { useGT } from "gt-react";
import { FolderIcon, NotebookPenIcon } from "lucide-react";
import { useState } from "react";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";

export interface NotebookFolderPrompt {
  path: string;
  device: string;
  onCreate: () => Promise<string | null>;
  onClose: () => void;
}

export function NotebookFolderDialog({ path, device, onCreate, onClose }: NotebookFolderPrompt) {
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const failure = await onCreate().catch(() => gt`Could not create the Notebook folder.`);
    setBusy(false);
    if (failure) setError(failure);
    else onClose();
  }

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <AlertDialogPopup className="max-w-sm" bottomStickOnMobile={false}>
        <div className="space-y-4 overflow-y-auto p-5">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-info/10 text-info-foreground">
              <NotebookPenIcon aria-hidden className="size-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <AlertDialogTitle>{gt`Create Notebook folder?`}</AlertDialogTitle>
              <AlertDialogDescription>{gt`This folder doesn’t exist on ${{ device }}.`}</AlertDialogDescription>
            </div>
          </div>
          <div className="space-y-2">
            <div className="flex items-start gap-2 rounded-lg border border-border/60 bg-muted/50 px-3 py-2.5">
              <FolderIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <code
                dir="ltr"
                className="max-h-24 min-w-0 overflow-y-auto font-mono text-xs leading-4.5 wrap-anywhere whitespace-pre-wrap select-text"
              >
                {path}
              </code>
            </div>
            {error && (
              <p role="alert" className="text-xs leading-4 text-destructive">
                {error}
              </p>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <AlertDialogClose
              disabled={busy}
              render={<Button size="sm" variant="outline" />}
            >{gt`Cancel`}</AlertDialogClose>
            <Button size="sm" disabled={busy} onClick={handleCreate}>
              {busy ? gt`Creating…` : gt`Create`}
            </Button>
          </div>
        </div>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
