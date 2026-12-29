import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as Equal from "effect/Equal";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import type { ProjectId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ServerConfig } from "@t3tools/contracts/server";
import type { ServerSettings } from "@t3tools/contracts/settings";
import {
  pickModelSelection,
  getProviderOptionDescriptors,
  selectableProviderOptionChoices,
} from "@t3tools/shared/model";
import { isSlashCommand } from "@t3tools/shared/composerTrigger";
import type { ModelCapabilities } from "@t3tools/contracts/model";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { OrchestrationMessageContext } from "@t3tools/contracts/composerContext";
import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { msg } from "gt-i18n";

export const reviewCommands = [
  {
    command: "review-on",
    mode: "on",
    description: msg("Prefer independent review and automatic fixes from the next message on"),
  },
  {
    command: "review-once",
    mode: "once",
    description: msg("Review and fix confirmed issues for the next request only"),
  },
  {
    command: "review-off",
    mode: "off",
    description: msg("Turn off automatic review and fixes from the next message on"),
  },
] as const;
export const reviewOnceLabel = msg("Review this request only");
export const showReviewOnceButtonLabel = msg("Show the review button in the composer");
export const reviewButtonHint = msg("Press and hold to choose a review mode");
export const reviewButtonOptions = [
  { mode: "off", label: msg({ context: "review mode" })`Off` },
  { mode: "once", label: msg({ context: "review mode" })`Just once` },
  { mode: "on", label: msg({ context: "review mode" })`Ongoing` },
] as const;
export const reviewHoldDelay = 300;
export const reviewSlideThreshold = 12;

type Point = { readonly x: number; readonly y: number };

export function reviewSlideMode(
  dx: number,
  dy: number,
  point: Point,
  picker: (Point & { readonly width: number; readonly height: number }) | undefined,
): ReviewMode | null {
  // Near a screen edge the picker shifts away from the trigger. A direct hit wins over direction.
  if (picker && point.y >= picker.y && point.y < picker.y + picker.height) {
    const column = Math.floor(((point.x - picker.x) * reviewButtonOptions.length) / picker.width);
    const option = reviewButtonOptions[column];
    if (option) return option.mode;
  }
  if (Math.max(Math.abs(dx), Math.abs(dy)) > 155) return null;
  return dx < -30 ? "off" : dx > 30 ? "on" : "once";
}

const reviewHistoryLabels = {
  on: msg("Ongoing review enabled"),
  once: reviewOnceLabel,
  off: msg("Ongoing review disabled"),
};

export function reviewOnceButtonVisible(
  settings: ServerSettings | undefined,
  projectId: ProjectId | null,
) {
  if (!settings) return false;
  const overrides = projectId === null ? undefined : settings.projectSettingsOverrides[projectId];
  return overrides?.showReviewOnceButton ?? settings.showReviewOnceButton;
}

export function reviewHistoryLabel(item: OrchestrationV2TurnItem | undefined) {
  return item?.type === "user_message" &&
    item.reviewPrompt &&
    item.context?.review &&
    !isSlashCommand(item)
    ? reviewHistoryLabels[item.context.review]
    : null;
}

export type ReviewCommand = (typeof reviewCommands)[number]["command"];
export type ReviewMode = NonNullable<OrchestrationMessageContext["review"]>;
export type OnReview = (mode: ReviewMode) => void;
export function parseReview(text: string) {
  const value = text.trim().toLowerCase();
  return reviewCommands.find((item) => "/" + item.command === value);
}
type PendingReview = { readonly mode: ReviewMode };
const pendingReviews = Atom.make<ReadonlyMap<string, PendingReview>>(new Map()).pipe(
  Atom.keepAlive,
);
export const pendingReviewAtom = Atom.family((key: string) =>
  Atom.writable(
    (get) => get(pendingReviews).get(key) ?? null,
    (ctx, pending: PendingReview | null) => {
      const next = new Map(ctx.get(pendingReviews));
      if (pending) next.set(key, pending);
      else next.delete(key);
      ctx.set(pendingReviews, next);
    },
  ),
);
export function mobileReviewCommand(
  registry: AtomRegistry.AtomRegistry,
  key: string,
  config: ServerConfig | null | undefined,
  projectId: ProjectId | null,
  missingModel: () => void,
): OnReview | undefined {
  if (!config?.environment.capabilities.reviewCommands) return undefined;
  return (mode) => {
    if (
      mode !== "off" &&
      !resolveProjectSettings(config.settings, projectId).settings.agentReviewModelSelection
    )
      return missingModel();
    registry.set(pendingReviewAtom(key), { mode });
  };
}
export function reviewForSend(
  registry: AtomRegistry.AtomRegistry,
  key: string,
  text: string,
  attachments: readonly unknown[] = [],
) {
  return isSlashCommand({ text, attachments }) ? null : registry.get(pendingReviewAtom(key));
}
export function withPendingReview(
  context: OrchestrationMessageContext | undefined,
  pending: PendingReview | null,
): OrchestrationMessageContext | undefined {
  if (!pending) return context;
  return { ...(context ?? { version: 1, records: [] }), review: pending.mode };
}
export function clearReview(
  registry: AtomRegistry.AtomRegistry,
  key: string,
  pending: PendingReview,
) {
  // A second command may have replaced this one during dispatch.
  const atom = pendingReviewAtom(key);
  if (registry.get(atom) === pending) registry.set(atom, null);
}
export function restoreReview(
  registry: AtomRegistry.AtomRegistry,
  key: string,
  mode: OrchestrationMessageContext["review"],
) {
  const atom = pendingReviewAtom(key);
  if (mode && !registry.get(atom)) registry.set(atom, { mode });
}
export function reviewDescription(pending: PendingReview) {
  return reviewCommands.find((item) => item.mode === pending.mode)!.description;
}
export const chooseReviewer = msg("Choose a review model in Settings first.");
export const cancelReview = msg("Cancel pending review command");

export const noReviewerConfigs = Atom.make<ReadonlyMap<EnvironmentId, ServerConfig>>(new Map());
export function commonReviewModels<T extends { readonly key: string }>(
  catalogs: ReadonlyArray<ReadonlyArray<T>>,
) {
  const [first, ...others] = catalogs;
  if (!first || !others.length) return first ?? [];
  const available = others.map((models) => new Set(models.map((model) => model.key)));
  return first.filter((model) => available.every((set) => set.has(model.key)));
}
export function reviewerForTargets(
  targets: readonly { settings: { agentReviewModelSelection: ModelSelection | null } }[],
) {
  const first = targets[0]?.settings.agentReviewModelSelection ?? null;
  const mixedReviewer = targets.some(
    (t) => !Equal.equals(t.settings.agentReviewModelSelection, first),
  );
  return { mixedReviewer, reviewer: mixedReviewer ? null : first };
}

export function reviewerModelMenu(
  models: readonly {
    key: string;
    label: string;
    providerLabel: string;
    selection: ModelSelection;
  }[],
  reviewer: ModelSelection | null,
  labels: { title: string; value: string; reset: string | null },
) {
  return {
    id: "reviewer",
    title: labels.title,
    value: labels.value,
    items: [
      ...(labels.reset
        ? [{ id: "reset", title: labels.reset, subtitle: "", group: "", on: false }]
        : []),
      ...models.map(({ key, label, providerLabel, selection }) => ({
        id: key,
        title: label,
        subtitle: providerLabel,
        group: providerLabel,
        on: selection.instanceId === reviewer?.instanceId && selection.model === reviewer.model,
      })),
    ],
    select(id: string) {
      if (id === "reset") return null;
      const selected = models.find((model) => model.key === id)?.selection;
      return selected && pickModelSelection(reviewer, selected.instanceId, selected.model);
    },
  };
}
export function reviewerOptionMenus(
  reviewer: ModelSelection | null,
  caps: ModelCapabilities | null | undefined,
  labels: { on: string; off: string },
) {
  if (!reviewer || !caps) return [];
  return getProviderOptionDescriptors({ caps, selections: reviewer.options })
    .filter((d) => d.role !== "mode")
    .map((d) => {
      const choices =
        d.type === "boolean"
          ? [
              { id: true, label: labels.on },
              { id: false, label: labels.off },
            ]
          : selectableProviderOptionChoices(d).filter(
              (o) =>
                d.id !== "agent" ||
                o.id !== "plan" ||
                reviewer.options?.some((o) => o.id === "agent" && o.value === "plan"),
            );
      const items = choices.map(({ id, label }) => ({
        id: String(id),
        title: label,
        group: "",
        subtitle: "",
        on: id === d.currentValue,
      }));
      return {
        id: d.id,
        title: d.label,
        value: items.find((item) => item.on)?.title,
        items,
        select(id: string) {
          const choice = choices.find((o) => String(o.id) === id);
          if (!choice) return undefined;
          const options = (reviewer.options ?? []).filter(
            (o) =>
              o.id !== d.id &&
              !caps.optionDescriptors?.some(
                (option) => option.id === o.id && option.role === "mode",
              ),
          );
          return { ...reviewer, options: [...options, { id: d.id, value: choice.id }] };
        },
      };
    })
    .filter((menu) => menu.items.length > 0);
}
