import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useEffect } from "react";
import { createPortal } from "react-dom";

import { APP_DISPLAY_NAME } from "~/branding";
import { useComposerHandleContext } from "~/composerHandleContext";
import { useThreadRouteRef } from "~/hooks/useThreadRouteTarget";
import { OwnerWindowContext } from "~/lib/ownerWindow";
import { useThreadPreviewState } from "~/previewStateStore";
import { registerCommands } from "~/shortcuts/dispatcher";
import { useThreadPopout } from "~/threadPopoutStore";
import { PortalContainerContext } from "~/components/ui/portal-container";
import { SharedTooltipProvider } from "~/components/ui/shared-tooltip";
import { dispatchPreviewAction, type PreviewAction } from "~/components/preview/previewActionBus";
import { closeAllBrowserPopouts, useBrowserPopouts, type BrowserPopout } from "./browserPopouts";
import { previewRuntimeTabId } from "./previewRuntimeTabId";

function BrowserWindowPanel({ popup }: { popup: BrowserPopout }) {
  const { view, threadRef, tabId, runtimeTabId, dispose, PreviewPanel } = popup;
  const state = useThreadPreviewState(threadRef);
  const chat = useThreadRouteRef();
  const composer = useComposerHandleContext();
  const sameChat =
    !useThreadPopout(threadRef) && chat && scopedThreadKey(chat) === scopedThreadKey(threadRef);
  const gone =
    !state.sessions[tabId] ||
    previewRuntimeTabId(threadRef, state.serverEpoch, tabId) !== runtimeTabId;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- server-initiated closes and restarts also retire the native window
  useEffect(() => {
    if (gone) dispose();
  }, [gone, dispose]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the address bar and controls have their own window's shortcut scope
  useEffect(() => {
    const command = (action: PreviewAction) => (event: KeyboardEvent) => {
      event.preventDefault();
      dispatchPreviewAction(action, view);
    };
    return registerCommands(
      {
        "preview.refresh": command("refresh"),
        "preview.focusUrl": command("focus-url"),
        "preview.zoomIn": command("zoom-in"),
        "preview.zoomOut": command("zoom-out"),
        "preview.resetZoom": command("reset-zoom"),
        "preview.find": command("find"),
        "rightPanel.close": (event) => {
          event.preventDefault();
          view.close();
        },
      },
      { view, context: () => ({ previewFocus: true, previewOpen: true }) },
    );
  }, [view]);

  if (gone || view.closed) return null;
  return createPortal(
    <OwnerWindowContext value={view}>
      <PortalContainerContext value={popup.popups}>
        <SharedTooltipProvider>
          <div className="h-dvh bg-background text-foreground">
            <title>{APP_DISPLAY_NAME}</title>
            <PreviewPanel
              mode="embedded"
              threadRef={threadRef}
              tabId={tabId}
              visible
              {...(sameChat
                ? {
                    onSendAnnotation: (annotation, image) =>
                      composer?.current?.sendPreviewAnnotationToThread(
                        threadRef,
                        annotation,
                        image,
                      ),
                  }
                : {})}
            />
          </div>
        </SharedTooltipProvider>
      </PortalContainerContext>
    </OwnerWindowContext>,
    popup.panel,
  );
}

export function BrowserPopoutHost() {
  const windows = useBrowserPopouts((state) => state.windows);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- close the native windows when the app shell unmounts
  useEffect(() => closeAllBrowserPopouts, []);
  return Array.from(windows.values(), (popup) => (
    <BrowserWindowPanel key={popup.name} popup={popup} />
  ));
}
