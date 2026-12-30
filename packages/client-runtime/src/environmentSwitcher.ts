import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  DEFAULT_ENVIRONMENT_SWITCHER,
  type EnvironmentSwitcherSettings,
} from "@t3tools/contracts/settings";
import { msg } from "gt-i18n";
import { scopedThreadKey, scopeThreadRef } from "./environment/scoped.ts";
import type { EnvironmentThreadShell } from "./state/models.ts";
import { effectiveSnoozed } from "./state/threadSettled.ts";
import { hasUnseenCompletion, resolveThreadListRowStatus } from "./state/threadStatus.ts";

type EnvironmentActivity = "done" | "working";

/** Aggregate the unfiltered navigation rows. Selection only controls which marks are drawn. */
export function environmentSwitcherActivity(
  threads: readonly EnvironmentThreadShell[],
  options: {
    readonly now: string;
    readonly localVisits?: Readonly<Record<string, string>>;
  },
) {
  const { localVisits } = options;
  const activity = new Map<EnvironmentId, EnvironmentActivity>();
  for (const thread of threads) {
    const { environmentId } = thread;
    if (activity.get(environmentId) === "done") continue;
    if (thread.settledOverride === "settled" || effectiveSnoozed(thread, options)) continue;
    const row =
      thread.lastVisitedAt === undefined && localVisits
        ? {
            ...thread,
            lastVisitedAt:
              localVisits[scopedThreadKey(scopeThreadRef(environmentId, thread.id))] ?? null,
          }
        : thread;
    const status = resolveThreadListRowStatus(row);
    if (status === "ready" && hasUnseenCompletion(row)) {
      activity.set(environmentId, "done");
    } else if (status === "working" || status === "preparing") {
      activity.set(environmentId, "working");
    }
  }
  return activity;
}

export function environmentSwitcherSizing(optionCount: number, iconOnly: boolean) {
  const inlineLimit = iconOnly ? 5 : 4;
  return {
    scrolling: optionCount > inlineLimit,
    size: {
      width: "86%" as const,
      maxWidth: Math.min(optionCount, inlineLimit) * (iconOnly ? 52 : 100),
    },
  };
}

export const ENVIRONMENT_SWITCHER_POSITIONS = [
  { value: "top", label: msg({ context: "environment switcher position" })`Top` },
  { value: "bottom", label: msg({ context: "environment switcher position" })`Bottom` },
] as const;

export function isDefaultEnvironmentSwitcher(settings: EnvironmentSwitcherSettings) {
  return (
    settings.enabled === DEFAULT_ENVIRONMENT_SWITCHER.enabled &&
    settings.position === DEFAULT_ENVIRONMENT_SWITCHER.position &&
    !settings.iconOnly
  );
}

export function environmentSwitcherLayout(
  settings: EnvironmentSwitcherSettings | null | undefined,
  environmentCount: number,
) {
  return {
    position: settings?.enabled && environmentCount > 1 ? settings.position : null,
    iconOnly: settings?.iconOnly === true,
  };
}

type Environment = { readonly environmentId: EnvironmentId; readonly label: string };

export function environmentSwitcherOptions(environments: readonly Environment[], allLabel: string) {
  return [
    { value: null, label: allLabel },
    ...environments.map(({ environmentId, label }) => ({ value: environmentId, label })),
  ];
}

export function excludedEnvironmentsForSwitch(
  environments: readonly Environment[],
  selected: EnvironmentId | null,
) {
  const excluded = new Set<EnvironmentId>();
  if (selected !== null) {
    for (const { environmentId } of environments) {
      if (environmentId !== selected) excluded.add(environmentId);
    }
  }
  return excluded;
}
