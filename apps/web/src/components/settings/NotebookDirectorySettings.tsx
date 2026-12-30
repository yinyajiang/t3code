import {
  DEFAULT_NOTEBOOK_DIRECTORY,
  isValidNotebookDirectory,
  notebookDirectoryFor,
  notebookRootPath,
  withNotebookDirectory,
} from "@t3tools/client-runtime/project-entry-path";
import { projectPathWhitespaceMessage } from "@t3tools/client-runtime/operations/projects";
import {
  getBrowseParentPath,
  hasUnrepresentableProjectPathWhitespace,
  isUnsupportedWindowsProjectPath,
} from "@t3tools/client-runtime/state/projects";
import { AuthFilesystemReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
import { resolvePastedPath } from "@t3tools/shared/path";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  ArrowUpIcon,
  ChevronRightIcon,
  FileIcon,
  FolderIcon,
  FolderOpenIcon,
  HouseIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { useNotebookDirectories } from "../../hooks/useNotebookDirectory";
import type { EnvironmentPresentation } from "../../state/environments";
import { useEnvironmentScope } from "../../state/session";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { breadcrumbPathOf, fileBreadcrumbChildren, joinHostPath } from "../files/filePath";
import { useProjectEntriesQuery } from "../files/projectFilesQueryState";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { DraftInput } from "../ui/draft-input";
import { Input } from "../ui/input";
import { RefreshIcon } from "../ui/refresh-icon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { SettingResetButton, SettingsRow, SettingsSection } from "./settingsLayout";
import { settingsScopeEnvironmentLabel } from "./settingsScopeAxis";
import { useSearchableSetting } from "./settingsSearch";

export function NotebookDirectorySettings({
  environments,
}: {
  environments: readonly EnvironmentPresentation[];
}) {
  const setting = useSearchableSetting();
  const gt = useGT();
  const [directories, setDirectories] = useNotebookDirectories();
  if (!environments.length) return null;
  return (
    <SettingsSection
      {...setting("notebook-directory")}
      description={gt`Notebook opens this folder on the thread’s machine. Use ~/ for its home directory.`}
    >
      {environments.map((environment) => (
        <NotebookDirectoryRow
          key={environment.environmentId}
          environment={environment}
          label={settingsScopeEnvironmentLabel(environment, environments)}
          directory={notebookDirectoryFor(directories, environment.environmentId)}
          onSave={(path) =>
            setDirectories((current) =>
              withNotebookDirectory(current, environment.environmentId, path),
            )
          }
        />
      ))}
    </SettingsSection>
  );
}

function BrowseUnavailable() {
  return <T>This connection cannot browse folders. Enter an absolute path.</T>;
}

function FolderAction({
  label,
  tooltip = label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  tooltip?: ReactNode;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger render={<span className="inline-flex" />} label={tooltip}>
      <Button
        size="icon-sm"
        variant="outline"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
      >
        {children}
      </Button>
    </SharedTooltipTrigger>
  );
}

function NotebookDirectoryRow({
  environment,
  label,
  directory,
  onSave,
}: {
  environment: EnvironmentPresentation;
  label: string;
  directory: string;
  onSave: (path: string) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [browsing, setBrowsing] = useState(false);
  const canRead = useEnvironmentScope(environment.environmentId, AuthFilesystemReadScope);
  const canBrowse = canRead && environment.connection.phase === "connected";
  const title = gt`Notebook folder on ${{ environment: label }}`;
  const browse = gt`Browse folders on ${{ environment: label }}`;
  const isDefault = directory === DEFAULT_NOTEBOOK_DIRECTORY;
  const home = environment.serverConfig?.homeDirectory;
  const platform = environment.serverConfig?.environment.platform.os;
  const unsupported = (path: string) => platform && isUnsupportedWindowsProjectPath(path, platform);
  const validate = (path: string) => {
    const error = unsupported(path)
      ? messages(msg("Windows-style paths are only supported on Windows environments."))
      : hasUnrepresentableProjectPathWhitespace(path, platform ?? "")
        ? messages(projectPathWhitespaceMessage)
        : !isValidNotebookDirectory(path)
          ? gt`Enter an absolute path or a path starting with ~/.`
          : null;
    if (!error) return true;
    toastManager.add(stackedThreadToast({ type: "error", title: error }));
    return false;
  };

  return (
    <>
      <SettingsRow
        devicePreference
        title={
          <span className="flex min-w-0 items-center gap-2">
            <EnvironmentMachineIcon
              kind={resolveEnvironmentMachineKind(environment.serverConfig)}
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden
            />
            <SharedTooltipTrigger render={<span dir="auto" className="truncate" />} label={label}>
              {label}
            </SharedTooltipTrigger>
          </span>
        }
        resetAction={
          isDefault ? null : (
            <SettingResetButton
              ariaLabel={gt`Reset Notebook folder`}
              onClick={() => onSave(DEFAULT_NOTEBOOK_DIRECTORY)}
            />
          )
        }
        control={
          <>
            <DraftInput
              size="sm"
              className="w-full @min-[32rem]/settings-row:w-72"
              dir="ltr"
              value={isDefault ? "" : directory}
              placeholder={DEFAULT_NOTEBOOK_DIRECTORY}
              normalizeDraft={resolvePastedPath}
              spellCheck={false}
              aria-label={title}
              onCommit={(next) => {
                const path = next.trim() || DEFAULT_NOTEBOOK_DIRECTORY;
                if (validate(path)) onSave(path);
              }}
            />
            <FolderAction
              label={browse}
              tooltip={canBrowse ? browse : <BrowseUnavailable />}
              disabled={!canBrowse}
              onClick={() => setBrowsing(true)}
            >
              <FolderOpenIcon />
            </FolderAction>
          </>
        }
      />
      {browsing ? (
        <NotebookFolderPicker
          environmentId={environment.environmentId}
          canBrowse={canBrowse}
          title={title}
          missingMessage={gt`This folder doesn’t exist on ${{ device: label }}.`}
          home={home ?? "~/"}
          initialPath={
            isDefault || unsupported(directory)
              ? (home ?? "~/")
              : (notebookRootPath(directory, home) ?? directory)
          }
          validate={validate}
          onClose={() => setBrowsing(false)}
          onSelect={(path) => {
            onSave(path);
            setBrowsing(false);
          }}
        />
      ) : null}
    </>
  );
}

const PAGE_SIZE = 100;

function NotebookFolderPicker(props: {
  environmentId: EnvironmentId;
  canBrowse: boolean;
  title: string;
  missingMessage: string;
  home: string;
  initialPath: string;
  validate: (path: string) => boolean;
  onClose: () => void;
  onSelect: (path: string) => void;
}) {
  const gt = useGT();
  const [folder, setFolder] = useState(props.initialPath);
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const listing = useProjectEntriesQuery(props.environmentId, folder, "");
  const parent = getBrowseParentPath(folder);
  const children = fileBreadcrumbChildren(listing.data?.entries ?? [], "");
  const search = filter.normalize().toLowerCase();
  const entries = search
    ? children.filter((entry) => entry.label.normalize().toLowerCase().includes(search))
    : children;

  const open = (path: string) => {
    setFolder(breadcrumbPathOf(path));
    setFilter("");
    setLimit(PAGE_SIZE);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle className="me-5">{props.title}</DialogTitle>
          <DialogDescription>
            <code dir="ltr" className="block wrap-anywhere">
              {folder}
            </code>
          </DialogDescription>
          <div className="flex items-center gap-1.5 pt-2">
            <FolderAction
              label={gt`Parent folder`}
              disabled={!props.canBrowse || parent === null || parent === folder}
              onClick={() => {
                if (parent) open(parent);
              }}
            >
              <ArrowUpIcon />
            </FolderAction>
            <FolderAction
              label={gt`Home folder`}
              disabled={!props.canBrowse}
              onClick={() => open(props.home)}
            >
              <HouseIcon />
            </FolderAction>
            <Input
              size="sm"
              type="search"
              placeholder={gt`Filter files and folders`}
              aria-label={gt`Filter files and folders`}
              disabled={!props.canBrowse}
              value={filter}
              onChange={(event) => {
                setFilter(event.currentTarget.value);
                setLimit(PAGE_SIZE);
              }}
            />
            <FolderAction
              label={gt`Refresh`}
              disabled={!props.canBrowse || listing.isPending}
              onClick={listing.refresh}
            >
              <RefreshIcon refreshing={listing.isPending} />
            </FolderAction>
          </div>
        </DialogHeader>
        <DialogPanel key={folder} className="max-h-72">
          <div className="-mx-2 min-h-64 text-sm">
            {!props.canBrowse || listing.error ? (
              <p role="alert" className="wrap-anywhere px-2 py-3 text-warning-foreground">
                {!props.canBrowse ? (
                  <BrowseUnavailable />
                ) : listing.isRootMissing ? (
                  props.missingMessage
                ) : (
                  listing.error
                )}
              </p>
            ) : !listing.data ? (
              <p role="status" className="px-2 py-3 text-muted-foreground">
                <T>Loading folder…</T>
              </p>
            ) : entries.length === 0 ? (
              <p role="status" className="px-2 py-3 text-muted-foreground">
                {filter ? gt`No matching files or folders.` : gt`This folder is empty.`}
              </p>
            ) : (
              entries.slice(0, limit).map((entry) =>
                entry.kind === "directory" ? (
                  <button
                    key={entry.path}
                    type="button"
                    className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-start outline-none hover:bg-muted/50 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                    onClick={() => {
                      const path = joinHostPath(folder, entry.path);
                      if (props.validate(path)) open(path);
                    }}
                  >
                    <FolderIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    <span dir="auto" className="min-w-0 flex-1 truncate">
                      {entry.label}
                    </span>
                    <ChevronRightIcon
                      aria-hidden
                      className="size-3.5 shrink-0 text-muted-foreground"
                    />
                  </button>
                ) : (
                  <div
                    key={entry.path}
                    className="flex items-center gap-2 px-2 py-1.5 text-muted-foreground"
                  >
                    <FileIcon aria-hidden className="size-4 shrink-0" />
                    <span dir="auto" className="truncate">
                      {entry.label}
                    </span>
                  </div>
                ),
              )
            )}
            {props.canBrowse && !listing.error && entries.length > limit ? (
              <Button size="sm" variant="ghost" onClick={() => setLimit(limit + PAGE_SIZE)}>
                {gt`Show more`}
              </Button>
            ) : null}
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={props.onClose}>
            <T>Cancel</T>
          </Button>
          <Button
            disabled={
              !props.canBrowse ||
              !listing.data ||
              listing.isPending ||
              !!listing.error ||
              !isValidNotebookDirectory(folder)
            }
            onClick={() => props.onSelect(folder)}
          >
            <T>Select this folder</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
