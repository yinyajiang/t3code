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
import { msg, useMessages } from "gt-react-native";
import { useEffectEvent, useRef, useState } from "react";
import {
  Gesture,
  GestureDetector,
  type PanGestureHandlerEventPayload,
} from "react-native-gesture-handler";
import { Pressable, View, useWindowDimensions, type ViewInstance } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { OverlayPortal } from "../../components/ui/OverlayPortal";
import { useAndroidControlSizing } from "../../components/ui/useAndroidControlSizing";
import { useHardwareBack } from "../../lib/backHandler";
import { cn } from "../../lib/cn";

function ReviewIcon(props: { readonly mode: ReviewMode; readonly size: number }) {
  return (
    <SymbolView
      name={props.mode === "off" ? "eye.slash" : "eye"}
      size={props.size}
      tintColorClassName={
        props.mode === "on" ? "accent-adaptive-blue-600-400" : "accent-icon-muted"
      }
      type="monochrome"
    />
  );
}

export function ComposerReviewButton(props: {
  readonly disabled: boolean;
  readonly large: boolean;
  readonly mode: ReviewMode | undefined;
  readonly onReview: OnReview;
}) {
  const m = useMessages();
  const { smallIconSize, mediumIconSize, scale } = useAndroidControlSizing();
  const trigger = useRef<ViewInstance>(null);
  const picker = useRef<ViewInstance>(null);
  const { width, height } = useWindowDimensions();
  const keyboardVisible = useKeyboardState((state) => state.isVisible);
  const [menu, setMenu] = useState<{
    center: number;
    top: number;
    keyboardVisible: boolean;
  } | null>(null);
  const [highlight, setHighlight] = useState<ReviewMode | null>(null);
  const close = () => {
    setMenu(null);
    setHighlight(null);
  };
  if (menu && (props.disabled || menu.keyboardVisible !== keyboardVisible)) close();
  useHardwareBack(menu !== null, () => {
    close();
    return true;
  });

  const select = (mode: ReviewMode) => {
    close();
    if (!props.disabled) props.onReview(mode);
  };
  const menuWidth = Math.min(216 * scale, width - 24);
  const show = useEffectEvent(() => {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect || props.disabled) return;
    setHighlight(props.mode ?? "once");
    setMenu({ center: rect.left + rect.width / 2, top: rect.top, keyboardVisible });
  });
  const track = useEffectEvent((event: PanGestureHandlerEventPayload, released: boolean) => {
    const { translationX: dx, translationY: dy, absoluteX: x, absoluteY: y } = event;
    if (released && Math.max(Math.abs(dx), Math.abs(dy)) <= reviewSlideThreshold) {
      setHighlight(null);
      return;
    }
    const mode = reviewSlideMode(dx, dy, { x, y }, picker.current?.getBoundingClientRect());
    if (!released) setHighlight(mode);
    else if (mode && menu) select(mode);
    else close();
  });
  const [slide] = useState(() =>
    Gesture.Pan()
      .activateAfterLongPress(reviewHoldDelay)
      .shouldCancelWhenOutside(false)
      .runOnJS(true)
      .onStart(() => show())
      .onUpdate((event) => track(event, false))
      .onEnd((event, success) => (success ? track(event, true) : close())),
  );
  const options = reviewButtonOptions.map(({ mode, label }) => ({ name: mode, label: m(label) }));
  return (
    <>
      <GestureDetector gesture={slide}>
        <Pressable
          ref={trigger}
          className="size-[44px] items-center justify-center rounded-xl active:bg-subtle disabled:opacity-45 android:size-[48px]"
          disabled={props.disabled}
          accessibilityRole="button"
          accessibilityLabel={[
            m(reviewOnceLabel),
            options.find((item) => item.name === props.mode)?.label,
          ]
            .filter(Boolean)
            .join("\n")}
          accessibilityHint={m(reviewButtonHint)}
          accessibilityState={{ expanded: menu !== null }}
          accessibilityActions={options}
          onAccessibilityAction={({ nativeEvent }) => {
            const option = options.find((item) => item.name === nativeEvent.actionName);
            if (option) select(option.name);
          }}
          onPress={() => select("once")}
        >
          <ReviewIcon
            mode={highlight ?? props.mode ?? "once"}
            size={props.large ? 20 : smallIconSize}
          />
        </Pressable>
      </GestureDetector>
      {menu ? (
        <OverlayPortal>
          <View className="absolute inset-0" accessibilityViewIsModal onAccessibilityEscape={close}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={m(msg("Close"))}
              className="absolute inset-0"
              onPress={close}
            />
            <View
              ref={picker}
              className="absolute flex-row rounded-2xl border border-border bg-card-alt p-1 shadow-md"
              style={{
                width: menuWidth,
                left: Math.max(12, Math.min(menu.center - menuWidth / 2, width - menuWidth - 12)),
                bottom: Math.max(12, Math.min(height - menu.top + 6, height - 84 * scale)),
              }}
            >
              {options.map(({ name, label }) => (
                <Pressable
                  key={name}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ selected: props.mode === name }}
                  onPress={() => select(name)}
                  className={cn(
                    "min-h-12 flex-1 items-center justify-center gap-1 rounded-xl px-1 py-2 active:bg-subtle",
                    highlight === name && "bg-subtle",
                  )}
                >
                  <ReviewIcon mode={name} size={mediumIconSize} />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    className={cn(
                      "text-xs font-t3-medium",
                      name === "on" ? "text-adaptive-blue-600-400" : "text-foreground-muted",
                    )}
                  >
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        </OverlayPortal>
      ) : null}
    </>
  );
}
