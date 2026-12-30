import {
  environmentSwitcherActivity,
  environmentSwitcherSizing,
  environmentSwitcherOptions,
} from "@t3tools/client-runtime/environment-switcher";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react-native";
import { useMemo, useState } from "react";
import { I18nManager, Pressable, ScrollView, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated from "react-native-reanimated";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { useReduceMotionEnabled } from "../../lib/appState";
import { cn } from "../../lib/cn";
import { useVisibleSecondClock } from "../threads/use-visible-second-clock";
import type { HomeListFilterMenuEnvironment } from "./home-list-filter-menu";

export const ENVIRONMENT_SWITCHER_HEIGHT = 56;

function WorkingHalo() {
  const reduced = useReduceMotionEnabled();
  const tick = useVisibleSecondClock(!reduced);
  if (reduced) return null;
  return (
    <Animated.View
      style={{
        opacity: tick % 2000 === 0 ? 0.25 : 0,
        transitionProperty: "opacity",
        transitionDuration: 650,
      }}
      className="absolute -inset-0.5 rounded-full bg-adaptive-sky-600-400"
    />
  );
}

export function ThreadEnvironmentSwitcher(props: {
  readonly iconOnly: boolean;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly now: string;
  readonly environments: readonly HomeListFilterMenuEnvironment[];
  readonly selected: EnvironmentId | null;
  readonly onSelect: (id: EnvironmentId | null) => void;
}) {
  const gt = useGT();
  const activity = useMemo(
    () => environmentSwitcherActivity(props.threads, { now: props.now }),
    [props.threads, props.now],
  );
  const options = environmentSwitcherOptions(
    props.environments,
    gt({ context: "environment filter" })`All`,
  );
  const { scrolling, size } = environmentSwitcherSizing(options.length, props.iconOnly);
  const [width, setWidth] = useState(0);
  const [preview, setPreview] = useState<number | null>(null);
  const indexAt = (x: number) => {
    const position = I18nManager.isRTL ? width - x : x;
    return Math.max(
      0,
      Math.min(options.length - 1, Math.floor((position / width) * options.length)),
    );
  };
  function select(index: number) {
    const option = options[index];
    if (option) props.onSelect(option.value);
  }
  const pan = usePanGesture({
    enabled: !scrolling && width > 0,
    runOnJS: true,
    activeOffsetX: [-6, 6],
    failOffsetY: [-12, 12],
    onUpdate: (event) => setPreview(indexAt(event.x)),
    onDeactivate: (event) => {
      setPreview(null);
      if (!event.canceled) select(indexAt(event.x));
    },
  });
  const buttons = options.map(({ value, label }, index) => {
    const selected = value === props.selected;
    const highlighted = preview === null ? selected : preview === index;
    const mark = value !== null && !highlighted ? activity.get(value) : undefined;
    const statusLabel =
      mark === "done"
        ? gt({ context: "thread status, turn finished" })`Done`
        : mark === "working"
          ? gt({ context: "thread status" })`Working`
          : undefined;
    return (
      <Pressable
        key={value ?? "all-environments"}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={index === 0 ? gt`All environments` : label}
        accessibilityValue={statusLabel ? { text: statusLabel } : undefined}
        onPress={() => select(index)}
        style={{ height: 48, minWidth: scrolling && props.iconOnly ? 48 : undefined }}
        className={cn("justify-center", scrolling ? "max-w-40" : "flex-1")}
      >
        <View
          className={cn(
            "h-[40px] flex-row items-center justify-center gap-1 rounded-lg",
            scrolling ? "px-3" : "px-1",
            highlighted && "bg-screen",
          )}
        >
          <View>
            <SymbolView
              name={props.environments[index - 1]?.icon ?? "square.grid.2x2"}
              size={props.iconOnly ? 18 : 15}
              tintColorClassName="accent-icon-muted"
            />
            {mark ? (
              <View
                className={cn(
                  "absolute -top-0.5 -right-0.5 size-1.5 rounded-full",
                  mark === "done" ? "bg-adaptive-emerald-700-300" : "bg-adaptive-sky-600-400",
                )}
              >
                {mark === "working" ? <WorkingHalo /> : null}
              </View>
            ) : null}
          </View>
          {props.iconOnly ? null : (
            <AppText numberOfLines={1} textRole="footnote" className="shrink text-foreground/75">
              {label}
            </AppText>
          )}
        </View>
      </Pressable>
    );
  });

  return (
    <View className="justify-center px-4" style={{ height: ENVIRONMENT_SWITCHER_HEIGHT }}>
      <GestureDetector gesture={pan}>
        <View
          className="self-center flex-row items-center rounded-xl bg-foreground/10 px-1"
          style={size}
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          collapsable={false}
        >
          {scrolling ? (
            <>
              {buttons[0]}
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {buttons.slice(1)}
              </ScrollView>
            </>
          ) : (
            buttons
          )}
        </View>
      </GestureDetector>
    </View>
  );
}
