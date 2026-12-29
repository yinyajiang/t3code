import {
  type OnReview,
  type ReviewMode,
  reviewButtonHint,
  reviewButtonOptions,
  reviewHoldDelay,
  reviewOnceLabel,
  reviewSlideMode,
  reviewSlideThreshold,
} from "@t3tools/client-runtime/agent-review";
import { msg } from "gt-i18n";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Platform } from "nitro-ui-core";
import {
  GestureRecognizerState,
  LongPressGestureRecognizer,
  PanGestureRecognizer,
  Text,
  View,
  type ViewRef,
} from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";

export const REVIEW_BUTTON = 48;
const FILL = { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 } as const;

export function useComposerReviewButton(props: {
  readonly visible: boolean;
  readonly disabled: boolean;
  readonly large: boolean;
  readonly mode: ReviewMode | undefined;
  readonly onReview: OnReview;
}) {
  const theme = useTheme();
  const m = useMessages();
  const enabled = props.visible && !props.disabled;
  const pickerRef = useRef<ViewRef>(null);
  // Undefined closes the picker. Null keeps it open while the finger is out of range.
  const [highlight, setHighlight] = useState<ReviewMode | null>();
  if (!enabled && highlight !== undefined) setHighlight(undefined);
  const open = enabled && highlight !== undefined;
  const close = () => setHighlight(undefined);
  const select = (mode: ReviewMode) => {
    close();
    if (enabled) props.onReview(mode);
  };
  const latest = useRef({ open, select, mode: props.mode });
  useLayoutEffect(() => {
    latest.current = { open, select, mode: props.mode };
  });
  const gestures = useMemo(() => {
    if (!enabled) return [];
    const hold = new LongPressGestureRecognizer();
    hold.minimumPressDuration = reviewHoldDelay / 1000;
    hold.allowableMovement = reviewSlideThreshold;
    // Only pan exposes translation. UIKit needs the hold to yield the touch after its
    // deadline, while Android dispatches to both recognizers and can accept a long click.
    hold.gestureRecognizerShouldBegin = () => {
      latest.current.open = true;
      setHighlight(latest.current.mode ?? "once");
      return Platform.OS === "android";
    };
    const pan = new PanGestureRecognizer();
    pan.maximumNumberOfTouches = 1;
    pan.onPan = (recognizer, view) => {
      if (!latest.current.open) return;
      if (
        recognizer.state === GestureRecognizerState.Cancelled ||
        recognizer.state === GestureRecognizerState.Failed
      ) {
        setHighlight(undefined);
        return;
      }
      const { x, y } = recognizer.translation(view);
      const frame = view.getFrameInWindow();
      const mode = reviewSlideMode(
        x,
        y,
        {
          x: frame.x + frame.width / 2 + x,
          y: frame.y + frame.height / 2 + y,
        },
        pickerRef.current?.getFrameInWindow(),
      );
      if (recognizer.state !== GestureRecognizerState.Ended) {
        setHighlight(mode);
      } else if (Math.max(Math.abs(x), Math.abs(y)) > reviewSlideThreshold) {
        if (mode) latest.current.select(mode);
        else setHighlight(undefined);
      }
    };
    return [hold, pan];
  }, [enabled]);

  const iconColor = (mode: ReviewMode | undefined) =>
    mode === "on" ? (theme.appearance === "dark" ? "#51a2ff" : "#155dfc") : theme.iconMuted;
  const pending = reviewButtonOptions.find((option) => option.mode === props.mode);
  const iconMode = highlight ?? props.mode;
  const button = props.visible ? (
    <View
      gestureRecognizers={gestures}
      layout={{ width: REVIEW_BUTTON, height: REVIEW_BUTTON }}
      style={{ opacity: enabled ? 1 : 0.45 }}
    >
      <Pressable
        accessibilityTitle={[m(reviewOnceLabel), pending && m(pending.label), m(reviewButtonHint)]
          .filter(Boolean)
          .join("\n")}
        disabled={!enabled || open}
        layout={{ flex: 1, alignItems: "center", justifyContent: "center" }}
        onPress={() => {
          if (!latest.current.open) select("once");
        }}
      >
        <Icon
          name={iconMode === "off" ? "eye.slash" : "eye"}
          size={props.large ? 20 : 18}
          color={iconColor(iconMode)}
        />
      </Pressable>
    </View>
  ) : null;
  const picker = open ? (
    <View
      ref={pickerRef}
      layout={{
        alignSelf: "flex-end",
        flexDirection: "row",
        width: 216,
        maxWidth: "100%",
        padding: 4,
        borderWidth: 1,
      }}
      style={{
        background: theme.groupedCard,
        cornerRadius: 16,
        borderColor: theme.border,
      }}
    >
      {reviewButtonOptions.map(({ mode, label }) => (
        <Pressable
          key={mode}
          onPress={() => select(mode)}
          layout={{ flex: 1, height: 50, alignItems: "center", justifyContent: "center", gap: 4 }}
          style={highlight === mode ? { background: theme.subtle, cornerRadius: 12 } : undefined}
        >
          <Icon name={mode === "off" ? "eye.slash" : "eye"} size={18} color={iconColor(mode)} />
          <Text
            layout={{ maxWidth: "100%" }}
            numberOfLines={1}
            fontSize={12}
            fontWeight="medium"
            color={iconColor(mode)}
          >
            {m(label)}
          </Text>
        </Pressable>
      ))}
    </View>
  ) : null;
  const backdrop = open ? (
    <Pressable accessibilityTitle={m(msg("Close"))} layout={FILL} onPress={close} />
  ) : null;
  return { button, picker, backdrop };
}
