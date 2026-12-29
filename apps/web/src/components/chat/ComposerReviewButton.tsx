import {
  type OnReview,
  type ReviewMode,
  reviewButtonOptions,
  reviewHoldDelay,
  reviewOnceLabel,
  reviewSlideMode,
  reviewSlideThreshold,
} from "@t3tools/client-runtime/agent-review";
import { useGT, useMessages } from "gt-react";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Button } from "../ui/button";
import { Popover, PopoverPopup } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

function ReviewIcon({ mode, large }: { mode: ReviewMode; large?: boolean }) {
  const Icon = mode === "off" ? EyeOffIcon : EyeIcon;
  return (
    <Icon
      aria-hidden="true"
      className={`${large ? "size-5" : ""} ${mode === "on" ? "text-info" : "text-muted-foreground"}`}
    />
  );
}

type Press = {
  pointerId: number;
  x: number;
  y: number;
  timer: number;
  held: boolean;
};

export function ComposerReviewButton({
  mode = "once",
  onReview,
}: {
  mode: ReviewMode | undefined;
  onReview: OnReview;
}) {
  const gt = useGT();
  const m = useMessages();
  const hint = gt`Right-click or hold to choose a review mode`;
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const press = useRef<Press | null>(null);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState<ReviewMode | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Cancel the hold timer when the composer unmounts mid-press.
  useEffect(() => () => window.clearTimeout(press.current?.timer), []);

  function close() {
    window.clearTimeout(press.current?.timer);
    press.current = null;
    setHighlight(null);
    setOpen(false);
  }

  function choose(next: ReviewMode) {
    close();
    onReview(next);
  }

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !event.isPrimary || event.ctrlKey) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    press.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      held: false,
      timer: window.setTimeout(() => {
        if (!press.current) return;
        press.current.held = true;
        setOpen(true);
        setHighlight("once");
      }, reviewHoldDelay),
    };
  }

  function track(event: PointerEvent<HTMLButtonElement>, released: boolean) {
    const start = press.current;
    if (!start || start.pointerId !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const moved = Math.max(Math.abs(dx), Math.abs(dy)) > reviewSlideThreshold;
    if (!released && !start.held && !moved) return;
    window.clearTimeout(start.timer);
    const next = reviewSlideMode(
      dx,
      dy,
      { x: event.clientX, y: event.clientY },
      picker.current?.getBoundingClientRect(),
    );
    if (!released) {
      start.held = true;
      setOpen(true);
      setHighlight(next);
    } else if (start.held && !moved) {
      press.current = null;
      setHighlight(null);
    } else if (next) {
      choose(next);
    } else {
      close();
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(value, details) => {
        if (value) return;
        if (details.reason === "escape-key" && picker.current?.contains(document.activeElement)) {
          trigger.current?.focus({ preventScroll: true });
        }
        close();
      }}
    >
      <SharedTooltipTrigger
        disabled={open}
        label={
          <>
            {m(reviewOnceLabel)}
            <br />
            {hint}
          </>
        }
        render={
          <Button
            ref={trigger}
            variant="ghost-muted"
            size="icon-sm"
            className="me-2 touch-none select-none"
            aria-label={m(reviewOnceLabel)}
            aria-description={hint}
            aria-haspopup="dialog"
            aria-expanded={open}
            onPointerDown={start}
            onPointerMove={(event) => track(event, false)}
            onPointerUp={(event) => track(event, true)}
            onLostPointerCapture={(event) => {
              if (event.pointerId === press.current?.pointerId) close();
            }}
            onPointerCancel={close}
            onClick={(event) => {
              // Pointer releases already chose a mode or left the picker open.
              if (event.detail === 0) choose("once");
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (!press.current) setOpen(true);
            }}
            onKeyDown={(event) => {
              if (
                event.key.startsWith("Arrow") ||
                event.key === "ContextMenu" ||
                (event.shiftKey && event.key === "F10")
              ) {
                event.preventDefault();
                setOpen(true);
              }
            }}
          />
        }
      >
        <ReviewIcon mode={highlight ?? mode} />
      </SharedTooltipTrigger>
      <PopoverPopup
        anchor={trigger}
        side="top"
        sideOffset={8}
        padding="none"
        initialFocus={() => (press.current ? false : selected.current)}
        finalFocus={false}
        aria-label={hint}
      >
        <div
          ref={picker}
          className="grid min-w-58 grid-cols-3 p-1"
          onPointerLeave={() => setHighlight(null)}
        >
          {reviewButtonOptions.map((option) => (
            <Button
              key={option.mode}
              ref={mode === option.mode ? selected : undefined}
              variant="ghost"
              size="xs-multiline"
              data-pressed={highlight === option.mode ? "" : undefined}
              aria-pressed={mode === option.mode}
              onPointerEnter={() => setHighlight(option.mode)}
              onFocus={() => setHighlight(option.mode)}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => choose(option.mode)}
              onKeyDown={(event) => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                const button = event.currentTarget;
                const next =
                  event.key === "ArrowLeft"
                    ? (button.previousElementSibling ?? button.parentElement?.lastElementChild)
                    : (button.nextElementSibling ?? button.parentElement?.firstElementChild);
                if (next instanceof HTMLElement) next.focus();
              }}
            >
              <span className="flex flex-col items-center gap-1 py-1">
                <ReviewIcon mode={option.mode} large />
                {m(option.label)}
              </span>
            </Button>
          ))}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
