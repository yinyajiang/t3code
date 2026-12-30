import {
  environmentSwitcherActivity,
  environmentSwitcherSizing,
  environmentSwitcherOptions,
  excludedEnvironmentsForSwitch,
} from "@t3tools/client-runtime/environment-switcher";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { LayoutGridIcon } from "lucide-react";
import { useRef, useState } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { cn } from "../../lib/utils";
import { useUiStateStore } from "../../uiStateStore";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";

function reveal(button: HTMLButtonElement | null) {
  button?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function useEnvironmentActivity(
  threads: readonly EnvironmentThreadShell[],
  delegatedUnderParent: ReadonlySet<string>,
  now: string,
) {
  const localVisits = useUiStateStore((state) => state.threadLastVisitedAtById);
  return environmentSwitcherActivity(
    filterVisibleThreadListThreads(threads, { delegatedUnderParent }),
    { now, localVisits },
  );
}

export function SidebarEnvironmentSwitcher(props: {
  readonly iconOnly: boolean;
  readonly environments: readonly { environmentId: EnvironmentId; label: string }[];
  readonly threads: readonly EnvironmentThreadShell[];
  readonly now: string;
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly excludedEnvironmentIds: ReadonlySet<EnvironmentId>;
  readonly machineByEnvironmentId: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
  readonly onChange: (excludedIds: ReadonlySet<EnvironmentId>) => void;
}) {
  const gt = useGT();
  const activity = useEnvironmentActivity(props.threads, props.delegatedUnderParent, props.now);
  const options = environmentSwitcherOptions(
    props.environments,
    gt({ context: "environment filter" })`All`,
  );
  const { scrolling, size } = environmentSwitcherSizing(options.length, props.iconOnly);
  const included = props.environments.filter(
    ({ environmentId }) => !props.excludedEnvironmentIds.has(environmentId),
  );
  const all = included.length === props.environments.length;
  const active = all ? 0 : options.findIndex(({ value }) => value === included[0]?.environmentId);
  const multiple = !all && included.length > 1;
  const [preview, setPreview] = useState<number | null>(null);
  const drag = useRef<{ id: number; start: number; moved: boolean } | null>(null);
  const position = preview ?? active;
  const sliding = !scrolling && position >= 0 && (!multiple || preview !== null);

  function endDrag(pointerId: number) {
    if (drag.current?.id !== pointerId) return;
    drag.current = null;
    setPreview(null);
  }

  function select(index: number, focusWithin?: Element | null) {
    const option = options[index];
    if (!option) return;
    focusWithin?.querySelectorAll("button")[index]?.focus({ preventScroll: true });
    if (index === active && !multiple) return;
    props.onChange(excludedEnvironmentsForSwitch(props.environments, option.value));
  }

  const step = useStableCallback((node: HTMLDivElement, direction: number) => {
    const focused = node.contains(node.ownerDocument.activeElement);
    select(Math.max(0, active + direction), focused ? node : null);
  });
  function bindWheel(node: HTMLDivElement | null) {
    if (!node) return;
    let last = -Infinity;
    let distance = 0;
    let switched = false;
    // Trackpad momentum keeps sending wheel events after the fingers lift.
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return;
      const delta = event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX;
      if (!delta || (!event.shiftKey && Math.abs(delta) <= Math.abs(event.deltaY))) return;
      event.preventDefault();
      if (event.timeStamp - last > 160) {
        distance = 0;
        switched = false;
      }
      last = event.timeStamp;
      if (switched) return;
      distance += delta * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1);
      if (Math.abs(distance) >= 24) {
        switched = true;
        step(node, Math.sign(distance));
      }
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }

  const iconClassName = props.iconOnly ? "size-4 shrink-0" : "size-3.5 shrink-0";
  const buttons = options.map(({ value, label }, index) => {
    const selected = value === null ? all : !all && !props.excludedEnvironmentIds.has(value);
    const highlighted = preview === null ? selected : Math.round(preview) === index;
    const title = value === null ? gt`All environments` : label;
    const mark = value !== null && !highlighted ? activity.get(value) : undefined;
    const description =
      mark === "done"
        ? gt({ context: "thread status" })`Done`
        : mark === "working"
          ? gt({ context: "thread status" })`Working`
          : undefined;
    return (
      <SharedTooltipTrigger
        key={value ?? "all-environments"}
        label={description ? `${title} · ${description}` : title}
        disabled={preview !== null}
        render={
          <button
            type="button"
            aria-label={title}
            aria-description={description}
            aria-pressed={selected}
            ref={scrolling && index === active && index !== 0 ? reveal : undefined}
            tabIndex={index === Math.max(0, active) ? 0 : -1}
            className={cn(
              "relative flex h-7 min-w-0 cursor-pointer items-center justify-center gap-1 rounded-lg px-1 text-xs font-medium text-sidebar-foreground/75 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:h-11",
              !scrolling && "flex-1",
              scrolling && index === 0 && (props.iconOnly ? "w-10 shrink-0" : "w-1/4 shrink-0"),
              scrolling &&
                index > 0 &&
                (props.iconOnly ? "flex-[1_0_2.5rem]" : "flex-[1_0_4.5rem]"),
              highlighted && !sliding && "bg-background dark:bg-input",
            )}
            onClick={() => select(index)}
            onKeyDown={(event) => {
              const next =
                event.key === "ArrowRight"
                  ? index + 1
                  : event.key === "ArrowLeft"
                    ? index - 1
                    : event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? options.length - 1
                        : null;
              if (next === null) return;
              event.preventDefault();
              select(next, event.currentTarget.closest('[role="group"]'));
            }}
          />
        }
      >
        {value === null ? (
          <LayoutGridIcon aria-hidden className={iconClassName} />
        ) : (
          <span className="relative shrink-0" aria-hidden>
            <EnvironmentMachineIcon
              kind={props.machineByEnvironmentId.get(value) ?? "server"}
              className={iconClassName}
            />
            {mark ? (
              <span
                className={cn(
                  "pointer-events-none absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-current",
                  mark === "done" ? "text-success-foreground" : "text-info-foreground",
                )}
              >
                {mark === "working" ? (
                  <span className="absolute inset-0 rounded-full bg-current/70 motion-safe:animate-status-ping" />
                ) : null}
              </span>
            ) : null}
          </span>
        )}
        {props.iconOnly ? null : (
          <span className="truncate" dir="auto">
            {label}
          </span>
        )}
      </SharedTooltipTrigger>
    );
  });

  return (
    <div className="mx-auto rounded-xl bg-input/50 p-0.5" style={size}>
      <div
        ref={scrolling ? undefined : bindWheel}
        role="group"
        aria-label={gt`Filter environments`}
        className={cn(
          "relative flex select-none overscroll-x-contain",
          !scrolling && "touch-pan-y",
        )}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          drag.current = { id: event.pointerId, start: event.clientX, moved: false };
        }}
        onPointerMove={(event) => {
          const state = drag.current;
          if (!state || state.id !== event.pointerId || !event.buttons) return;
          if (!state.moved) {
            if (Math.abs(event.clientX - state.start) < 5) return;
            state.moved = true;
            event.currentTarget.setPointerCapture(event.pointerId);
          }
          if (scrolling) {
            const hit = event.currentTarget.ownerDocument
              .elementFromPoint(event.clientX, event.clientY)
              ?.closest("button");
            if (hit && event.currentTarget.contains(hit)) {
              setPreview(Array.from(event.currentTarget.querySelectorAll("button")).indexOf(hit));
            }
          } else {
            const rect = event.currentTarget.getBoundingClientRect();
            const offset = ((event.clientX - rect.left) / rect.width) * options.length - 0.5;
            setPreview(Math.max(0, Math.min(offset, options.length - 1)));
          }
        }}
        onPointerUp={(event) => {
          if (drag.current?.id === event.pointerId && preview !== null) {
            select(Math.round(preview), event.pointerType === "mouse" ? event.currentTarget : null);
          }
          endDrag(event.pointerId);
        }}
        onPointerLeave={(event) => {
          if (!drag.current?.moved) endDrag(event.pointerId);
        }}
        onLostPointerCapture={(event) => {
          if (event.target === event.currentTarget) endDrag(event.pointerId);
        }}
        onPointerCancel={(event) => endDrag(event.pointerId)}
      >
        {sliding ? (
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-y-0 left-0 rounded-lg bg-background dark:bg-input",
              preview === null && "motion-safe:transition-transform motion-safe:duration-150",
            )}
            style={{
              width: `${100 / options.length}%`,
              transform: `translateX(${position * 100}%)`,
            }}
          />
        ) : null}
        {scrolling ? (
          <>
            {buttons[0]}
            <div className="flex min-w-0 flex-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none]">
              {buttons.slice(1)}
            </div>
          </>
        ) : (
          buttons
        )}
      </div>
    </div>
  );
}
