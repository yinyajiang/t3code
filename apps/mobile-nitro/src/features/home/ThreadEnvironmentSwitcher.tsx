import {
  environmentSwitcherActivity,
  environmentSwitcherSizing,
} from "@t3tools/client-runtime/environment-switcher";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { themeColorWithAlpha } from "@t3tools/shared/mobileTheme";
import { msg } from "gt-i18n";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AnimationCurve,
  GestureRecognizerState,
  PanGestureRecognizer,
  TapGestureRecognizer,
  Text,
  View,
  type ViewRef,
} from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { useIsFocused } from "../../lib/screenState.ts";
import { useSecondClock } from "../../lib/useSecondClock.ts";
import { Icon } from "../../ui/Icon.tsx";
import { ChipRow } from "../../ui/MenuChips.tsx";
import type { FilterGroup } from "../../ui/NavigationBar.tsx";
import { ButtonAccessibilityTitle } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";

export const ENVIRONMENT_SWITCHER_HEIGHT = 56;
const SEGMENT_HEIGHT = 48;

function WorkingHalo() {
  const theme = useTheme();
  const tick = useSecondClock(useIsFocused());
  const ref = useRef<ViewRef | null>(null);
  useEffect(() => {
    const view = ref.current;
    if (!view) return;
    const fade = view.animate(0.65, AnimationCurve.EaseInOut, () => {
      view.opacity = tick % 2000 === 0 ? 1 : 0;
    });
    fade.startAnimation();
    return () => fade.stopAnimation(true);
  }, [tick]);
  return (
    <View
      ref={ref}
      layout={{ position: "absolute", left: -2, top: -2, width: 10, height: 10 }}
      style={{ background: themeColorWithAlpha(theme.working, 0.25), cornerRadius: 5 }}
    />
  );
}

export function ThreadEnvironmentSwitcher({
  group,
  iconOnly,
  threads,
  now,
  environments,
}: {
  readonly group: FilterGroup;
  readonly iconOnly: boolean;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly now: string;
  readonly environments: readonly { readonly environmentId: EnvironmentId }[];
}) {
  const m = useMessages();
  const theme = useTheme();
  const activity = useMemo(() => environmentSwitcherActivity(threads, { now }), [threads, now]);
  const [preview, setPreview] = useState<number | null>(null);
  const latest = useRef(group);
  useLayoutEffect(() => {
    latest.current = group;
  });
  const count = group.items.length;
  const { scrolling, size } = environmentSwitcherSizing(count, iconOnly);
  const gestures = useMemo(() => {
    const select = (index: number) => {
      const item = latest.current.items[index];
      if (item && !item.on) latest.current.select(item.id);
    };
    return Array.from({ length: count }, (_, index) => {
      const tap = new TapGestureRecognizer();
      tap.onTap = () => select(index);
      if (scrolling) return [tap];
      const pan = new PanGestureRecognizer();
      pan.maximumNumberOfTouches = 1;
      pan.onPan = (gesture, view) => {
        if (
          gesture.state === GestureRecognizerState.Cancelled ||
          gesture.state === GestureRecognizerState.Failed
        ) {
          setPreview(null);
          return;
        }
        const width = view.getFrame().width;
        if (width <= 0) {
          setPreview(null);
          return;
        }
        const offset = Math.round(gesture.translation(view).x / width);
        const next = Math.min(count - 1, Math.max(0, index + offset));
        if (gesture.state === GestureRecognizerState.Ended) {
          setPreview(null);
          select(next);
        } else setPreview(next);
      };
      return [tap, pan];
    });
  }, [count, scrolling]);
  const color = themeColorWithAlpha(theme.foreground, 0.75);
  const iconSize = iconOnly ? 18 : 15;
  const buttons = group.items.map((item, index) => {
    const active = preview === null ? item.on : preview === index;
    const environment = environments[index - 1];
    const mark = environment && !active ? activity.get(environment.environmentId) : undefined;
    const statusLabel =
      mark === "done"
        ? m(msg({ context: "thread status, turn finished" })`Done`)
        : mark === "working"
          ? m(msg({ context: "thread status" })`Working`)
          : undefined;
    const label = index === 0 ? m(msg({ context: "environment filter" })`All`) : item.title;
    const icon = item.systemImage ?? "square.grid.2x2";
    return (
      <View
        key={item.id}
        gestureRecognizers={gestures[index]}
        layout={{
          ...(scrolling ? { minWidth: SEGMENT_HEIGHT, maxWidth: 160 } : { flex: 1 }),
          height: SEGMENT_HEIGHT,
          justifyContent: "center",
        }}
      >
        <View
          layout={{
            height: 40,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 4,
            paddingHorizontal: scrolling ? 12 : 4,
          }}
          style={active ? { background: theme.screen, cornerRadius: 8 } : undefined}
        >
          <View layout={{ width: iconSize, height: iconSize }}>
            <Icon name={icon} size={iconSize} color={color} />
            {mark ? (
              <View
                layout={{ position: "absolute", top: -2, right: -2, width: 6, height: 6 }}
                style={{
                  background: mark === "done" ? theme.done : theme.working,
                  cornerRadius: 3,
                }}
              >
                {mark === "working" ? <WorkingHalo /> : null}
              </View>
            ) : null}
          </View>
          {iconOnly ? null : (
            <Text
              numberOfLines={1}
              fontSize={13}
              color={color}
              fontWeight="medium"
              layout={{ flexShrink: 1 }}
            >
              {label}
            </Text>
          )}
          {iconOnly || statusLabel ? (
            <ButtonAccessibilityTitle
              title={statusLabel ? `${item.title} · ${statusLabel}` : item.title}
            />
          ) : null}
        </View>
      </View>
    );
  });
  return (
    <View layout={{ height: ENVIRONMENT_SWITCHER_HEIGHT, justifyContent: "center" }}>
      <View
        layout={{
          alignSelf: "center",
          ...size,
          flexDirection: "row",
          paddingHorizontal: 4,
        }}
        style={{ background: themeColorWithAlpha(theme.foreground, 0.1), cornerRadius: 12 }}
      >
        {scrolling ? (
          <>
            {buttons[0]}
            <View layout={{ flex: 1 }}>
              <ChipRow inlineHeight={SEGMENT_HEIGHT} inset={0}>
                {buttons.slice(1)}
              </ChipRow>
            </View>
          </>
        ) : (
          buttons
        )}
      </View>
    </View>
  );
}
