import { AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";

import { closePreviewSession } from "~/components/preview/closePreviewSession";
import {
  browserMiniPlayerSource,
  selectThreadPreviewMiniPlayer,
  usePreviewMiniPlayerStore,
} from "~/previewMiniPlayerStore";
import { readThreadPreviewState, setActivePreviewTab } from "~/previewStateStore";
import {
  rightPanelHostRef,
  selectActiveRightPanelSurface,
  useRightPanelStore,
} from "~/rightPanelStore";
import { readEnvironmentScope } from "~/state/session";
import {
  createPopoutContainer,
  preparePopoutDocument,
  trackBrowserPopoutFocus,
  waitForPopout,
} from "~/threadPopoutStore";

import { previewRuntimeTabId } from "./previewRuntimeTabId";

export interface BrowserPopout {
  readonly threadRef: ScopedThreadRef;
  readonly tabId: string;
  readonly runtimeTabId: string;
  readonly view: Window;
  readonly name: string;
  readonly panel: HTMLElement;
  readonly popups: HTMLElement;
  readonly PreviewPanel: typeof import("~/components/preview/PreviewPanel").PreviewPanel;
  readonly dispose: () => void;
}

export const useBrowserPopouts = create<{ windows: ReadonlyMap<string, BrowserPopout> }>(() => ({
  windows: new Map(),
}));

export function browserPopoutFor(
  threadRef: ScopedThreadRef,
  serverEpoch: string | null,
  tabId: string,
) {
  const { windows } = useBrowserPopouts.getState();
  return windows.size ? windows.get(previewRuntimeTabId(threadRef, serverEpoch, tabId)) : undefined;
}

const opening = new Map<string, () => void>();
let nextName = 0;

export function closeAllBrowserPopouts() {
  for (const cancel of opening.values()) cancel();
  for (const popup of useBrowserPopouts.getState().windows.values()) popup.dispose();
}

export async function openBrowserPopout(
  threadRef: ScopedThreadRef,
  tabId: string,
  runtimeTabId: string,
  closePreview: Parameters<typeof closePreviewSession>[0]["closePreview"],
) {
  const bridge = window.desktopBridge;
  if (!bridge?.allowThreadPopout) return false;
  if (opening.has(runtimeTabId) || useBrowserPopouts.getState().windows.has(runtimeTabId))
    return true;
  const name = `t3-browser-popout:${++nextName}`;
  const liveSession = () => {
    const state = readThreadPreviewState(threadRef);
    return previewRuntimeTabId(threadRef, state.serverEpoch, tabId) === runtimeTabId &&
      !state.closingTabIds.has(tabId) &&
      readEnvironmentScope(threadRef.environmentId, AuthPreviewOperateScope)
      ? state.sessions[tabId]
      : undefined;
  };
  let child: Window | null = null;
  let stop: (() => void) | undefined;
  let cancelled = false;
  opening.set(runtimeTabId, () => {
    cancelled = true;
    child?.close();
  });
  try {
    await bridge.allowThreadPopout(name);
    if (cancelled) return true;
    const view = window.open("about:blank", name, "popup");
    if (!view) return false;
    child = view;
    const doc = view.document;
    stop = preparePopoutDocument(doc);
    const ready = await waitForPopout(view, import("~/components/preview/PreviewPanel"));
    if (cancelled) return true;
    if (ready === "closed" || view.closed || !liveSession()) return false;
    const panel = createPopoutContainer(doc);
    const popups = createPopoutContainer(doc);
    const stopFocus = trackBrowserPopoutFocus({ window: view, threadRef, popups });

    const dispose = () => {
      if (useBrowserPopouts.getState().windows.get(runtimeTabId)?.view !== view) return;
      view.removeEventListener("pagehide", onClosed);
      stopFocus();
      stop?.();
      useBrowserPopouts.setState((state) => {
        const windows = new Map(state.windows);
        windows.delete(runtimeTabId);
        return { windows };
      });
      if (!view.closed) view.close();
    };
    const onClosed = async () => {
      stopFocus();
      const snapshot = liveSession();
      if (!snapshot) return dispose();
      const result = await closePreviewSession({ threadRef, tabId, snapshot, closePreview });
      dispose();
      if (result._tag === "Failure" && liveSession()) {
        const hostRef = rightPanelHostRef(threadRef);
        if (hostRef === threadRef) {
          useRightPanelStore.getState().openBrowser(threadRef, tabId);
        } else {
          // A side chat's browser cannot dock in its parent's panel or replace a newer float.
          const players = usePreviewMiniPlayerStore.getState();
          if (!selectThreadPreviewMiniPlayer(players.byThreadKey, hostRef)) {
            players.open(hostRef, browserMiniPlayerSource(tabId, threadRef.threadId));
          }
        }
      }
    };
    view.addEventListener("pagehide", onClosed, { once: true });
    const popup = {
      threadRef,
      tabId,
      runtimeTabId,
      view,
      name,
      panel,
      popups,
      PreviewPanel: ready[0].PreviewPanel,
      dispose,
    };
    useBrowserPopouts.setState((state) => ({
      windows: new Map(state.windows).set(runtimeTabId, popup),
    }));
    child = null;
    // Only the panel tab goes away. The same session continues in the other window.
    const panels = useRightPanelStore.getState();
    panels.closeSurface(threadRef, `browser:${tabId}`);
    const next = selectActiveRightPanelSurface(
      useRightPanelStore.getState().byThreadKey,
      threadRef,
    );
    if (next?.kind === "preview" && next.resourceId)
      setActivePreviewTab(threadRef, next.resourceId);
    return true;
  } catch {
    return false;
  } finally {
    if (child) {
      stop?.();
      child.close();
    }
    opening.delete(runtimeTabId);
  }
}
