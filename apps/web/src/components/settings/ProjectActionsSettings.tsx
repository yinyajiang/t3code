import { resolvePastedPath } from "@t3tools/shared/path";
import { DraftInput } from "../ui/draft-input";
import { CommandDialog, CommandDialogPopup } from "../ui/command";
import { ProjectFileSearch } from "../files/ProjectFilePicker";
import {
  importableProjectScripts,
  projectScriptFromFile,
} from "@t3tools/client-runtime/project-scripts";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";

import {
  useScopedSettingsWriteAllowed,
  useUpdateScopedSettings,
  useScopedSettingsMixed,
} from "./useScopedSettings";
import { scopedSettingsTargetMember } from "./scopedSettings";
import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { T3ProjectFileScript } from "@t3tools/contracts/t3ProjectFile";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { DEFAULT_RESOLVED_KEYBINDINGS } from "@t3tools/shared/keybindings";
import { ChevronDownIcon, FolderOpenIcon, PlusIcon, RefreshCwIcon } from "lucide-react";
import { useMessages, T, useGT } from "gt-react";
import { useState } from "react";
import { useT3ProjectFileState } from "../../hooks/useT3ProjectFileScripts";
import { textDirection } from "../../textDirection";
import { useEnvironments } from "../../state/environments";
import {
  EMPTY_PROJECT_SCRIPT_INPUT,
  editorRequestForScript,
  ProjectScriptEditorDialog,
  ScriptIcon,
  type NewProjectScriptInput,
  type ProjectScriptEditorRequest,
} from "../projectScriptEditor";
import { Button } from "../ui/button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { ProjectActionsList } from "./ProjectActionsList";
import { useProjectScriptSettings } from "./useProjectScriptSettings";
import {
  SettingsInertControl,
  SettingsRow,
  SettingsSection,
  useSettingsControlLock,
} from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";

const ACTION_SETTING_KEYS = ["defaultProjectScripts"] as const;

export function ProjectActionsSettings() {
  const m = useMessages();
  const gt = useGT();
  const { scope, targets, target } = useSettingsScope();
  const { environments } = useEnvironments();
  const representativeConfig = target
    ? environments.find((environment) => environment.environmentId === target.environmentId)
        ?.serverConfig
    : undefined;
  const updateSettings = useUpdateScopedSettings();
  const [picking, setPicking] = useState(false);
  const path = target?.settings.additionalProjectScriptsPath ?? "";
  const mixedPaths = useScopedSettingsMixed(["additionalProjectScriptsPath"]);
  const savePath = (next: string) => updateSettings({ additionalProjectScriptsPath: next.trim() });
  const scripts = target?.settings.defaultProjectScripts ?? [];
  const keybindings = representativeConfig?.keybindings ?? DEFAULT_RESOLVED_KEYBINDINGS;
  const mixed = targets.some(
    (candidate) =>
      JSON.stringify(candidate.settings.defaultProjectScripts) !== JSON.stringify(scripts),
  );
  const canWriteSettings = useScopedSettingsWriteAllowed();
  const [request, setRequest] = useState<ProjectScriptEditorRequest | null>(null);
  const { saving, persist, submit } = useProjectScriptSettings(
    targets.flatMap((candidate) => {
      const environment = environments.find(
        (entry) => entry.environmentId === candidate.environmentId,
      );
      if (!environment?.serverConfig) return [];
      const member = scopedSettingsTargetMember(scope, candidate);
      return [
        {
          environmentId: candidate.environmentId,
          settings: environment.serverConfig.settings,
          keybindings: environment.serverConfig.keybindings,
          ...(member ? { project: member } : {}),
        },
      ];
    }),
  );

  const representativeMember = target ? scopedSettingsTargetMember(scope, target) : undefined;
  const t3File = useT3ProjectFileState(
    representativeMember?.environmentId ?? EnvironmentId.make("none"),
    representativeMember?.workspaceRoot ?? null,
    mixedPaths ? "" : path,
  );
  const importableScripts = importableProjectScripts(scripts, t3File.scripts);
  const importFileScript = async (fileScript: T3ProjectFileScript) => {
    const payload: NewProjectScriptInput = {
      ...projectScriptFromFile(fileScript),
      keybinding: null,
    };
    let createdScriptId: string | undefined;
    const result = await submit(null, payload, (id) => {
      createdScriptId = id;
    });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      setRequest({
        scriptId: null,
        initial: payload,
        ...(createdScriptId ? { createdScriptId } : {}),
        error:
          error instanceof Error
            ? (thrownErrorMessage(error, m) ?? error.message)
            : gt`Failed to import action.`,
      });
    }
  };

  const isEnvironmentScope = scope.kind !== "project" && scope.kind !== "checkout";
  const actionsLock = useSettingsControlLock({
    serverScoped: true,
    settingKeys: ACTION_SETTING_KEYS,
  });
  const importMenu =
    importableScripts.length > 0 ? (
      <Menu
        onOpenChange={(open) => {
          if (open) t3File.refresh();
        }}
      >
        <MenuTrigger
          render={
            <Button
              id="import-scripts"
              size="xs"
              variant="ghost"
              disabled={saving || !canWriteSettings}
              type="button"
            />
          }
        >
          <T>Import scripts</T>
          <ChevronDownIcon className="size-3.5" />
        </MenuTrigger>
        <MenuPopup align="end">
          <MenuGroup>
            <MenuGroupLabel>
              {t3File.extraScripts.length ? <T>Import scripts</T> : <T>Import from t3.json</T>}
            </MenuGroupLabel>
            {t3File.extraScripts.length === 0 ? (
              <p className="px-2 pb-2 text-pretty text-sm text-muted-foreground">
                <T>Add actions declared by this checkout without editing them first.</T>
              </p>
            ) : null}
          </MenuGroup>
          <MenuSeparator />
          {importableScripts.map((fileScript) => (
            <MenuItem
              key={`${fileScript.name} ${fileScript.command}`}
              onClick={() => void importFileScript(fileScript)}
            >
              <ScriptIcon icon={fileScript.icon ?? "play"} className="size-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <div
                  dir={textDirection(fileScript.name)}
                  className="w-fit max-w-full truncate font-medium"
                >
                  {fileScript.name}
                </div>
                <div className="truncate font-mono text-muted-foreground">{fileScript.command}</div>
              </div>
              {t3File.extraScripts.includes(fileScript) ? (
                <span className="shrink-0 text-xs text-muted-foreground">
                  <T>Additional file</T>
                </span>
              ) : null}
            </MenuItem>
          ))}
        </MenuPopup>
      </Menu>
    ) : null;

  return (
    <SettingsSection
      id="project-actions"
      title={isEnvironmentScope ? gt`Default actions` : gt`Actions`}
      description={
        isEnvironmentScope
          ? gt`Inherited by every project on this environment unless overridden.`
          : undefined
      }
      headerAction={
        importMenu && actionsLock.reason !== undefined ? (
          <SettingsInertControl reason={actionsLock.reason}>{importMenu}</SettingsInertControl>
        ) : (
          importMenu
        )
      }
    >
      {!isEnvironmentScope && representativeMember ? (
        <>
          <SettingsRow
            serverScoped
            settingKeys={["additionalProjectScriptsPath"]}
            mixed={mixedPaths}
            title={gt`Additional scripts file`}
            description={gt`Read scripts alongside t3.json. Use a project-relative path, ~/ or an absolute path on the project's machine.`}
            control={
              <div className="flex items-center gap-1">
                <DraftInput
                  key={JSON.stringify([
                    representativeMember.environmentId,
                    representativeMember.id,
                  ])}
                  size="sm"
                  className="w-full sm:w-64"
                  dir="ltr"
                  spellCheck={false}
                  disabled={!canWriteSettings || saving}
                  value={mixedPaths ? "" : path}
                  onCommit={savePath}
                  normalizeDraft={resolvePastedPath}
                  placeholder={mixedPaths ? gt`Mixed` : "~/.config/t3/scripts.json"}
                  aria-label={gt`Additional scripts file`}
                />
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={gt`Search project files`}
                  disabled={!canWriteSettings || saving}
                  onClick={() => setPicking(true)}
                >
                  <FolderOpenIcon />
                </Button>
                {path && !mixedPaths ? (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={gt`Refresh`}
                    onClick={t3File.refresh}
                  >
                    <RefreshCwIcon />
                  </Button>
                ) : null}
              </div>
            }
          />
          {t3File.extraInvalid ? (
            <SettingsRow
              title={gt`Cannot load additional scripts`}
              description={t3File.extraError ?? gt`Use a JSON file with a scripts array.`}
              className="text-warning"
            />
          ) : null}
          {picking ? (
            <CommandDialog open onOpenChange={setPicking}>
              <CommandDialogPopup
                aria-label={gt`Additional scripts file`}
                className="overflow-hidden"
                onBackdropPointerDown={() => setPicking(false)}
              >
                <ProjectFileSearch
                  setOpen={setPicking}
                  target={{
                    environmentId: representativeMember.environmentId,
                    cwd: representativeMember.workspaceRoot,
                    projectName: representativeMember.title,
                  }}
                  actionLabel={gt`Select file`}
                  onSelect={savePath}
                />
              </CommandDialogPopup>
            </CommandDialog>
          ) : null}
        </>
      ) : null}
      {mixed ? (
        <SettingsRow
          title={gt`Different actions across checkouts`}
          description={gt`Narrow the selection above to one checkout to edit its list. Adding an action here adds it to every selected checkout.`}
        />
      ) : (
        <ProjectActionsList
          scripts={scripts}
          keybindings={keybindings}
          disabled={saving || !canWriteSettings}
          onEdit={(script) => setRequest(editorRequestForScript(script, keybindings))}
        />
      )}
      <SettingsRow
        serverScoped
        settingKeys={ACTION_SETTING_KEYS}
        mixed={mixed}
        title={
          <span className="inline-flex items-center gap-2">
            <PlusIcon className="size-3.5 text-muted-foreground" />
            {gt`Add action`}
          </span>
        }
        description={
          isEnvironmentScope
            ? gt`Runs in each project's checkout or worktree, with an optional shortcut.`
            : gt`Runs in this checkout or its worktree, with an optional shortcut.`
        }
        onResetOverride={() => void persist(() => null)}
        control={
          <Button
            size="sm"
            variant="outline"
            disabled={saving || !canWriteSettings || targets.length === 0}
            onClick={() => setRequest({ scriptId: null, initial: EMPTY_PROJECT_SCRIPT_INPUT })}
          >
            <PlusIcon className="size-3.5" />
            {gt({ context: "verb, adds a project action" })`Add`}
          </Button>
        }
      />
      {t3File.invalid ? (
        <SettingsRow
          title={gt`t3.json is invalid`}
          description={gt`A t3.json exists in this checkout but fails to parse, so every action and icon it declares is ignored. Check the JSON syntax and icon values.`}
          className="text-warning"
        />
      ) : null}
      {target && (
        <ProjectScriptEditorDialog
          environmentId={target.environmentId}
          editScope={AuthSettingsWriteScope}
          request={request}
          scripts={scripts}
          onSubmit={submit}
          onDelete={(id) =>
            void persist((current) => current.filter((script) => script.id !== id), id, null)
          }
          onClose={() => setRequest(null)}
        />
      )}
    </SettingsSection>
  );
}
