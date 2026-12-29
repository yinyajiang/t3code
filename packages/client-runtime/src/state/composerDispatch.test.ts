import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import {
  commonReviewModels,
  reviewerOptionMenus,
  parseReview,
  pendingReviewAtom,
  reviewForSend,
  clearReview,
  restoreReview,
} from "../agentReview.ts";
import { expect, it } from "vite-plus/test";

import { compactionBlocksSteering, composerRunsDraftLocally } from "./composerDispatch.ts";

it("blocks steering for explicit compaction, and for automatic compaction unless the provider takes steers then", () => {
  const during = (
    text: string | undefined,
    attachments: ReadonlyArray<unknown> = [],
    steersDuringCompaction = true,
  ) =>
    compactionBlocksSteering({
      compactCommandIsActive: false,
      compactionRunning: true,
      steersDuringCompaction,
      run: { userMessageId: "user" },
      messages: [
        ...(text === undefined ? [] : [{ id: "user", text, attachments }]),
        { id: "later", text: "/compact" },
      ],
    });

  for (const text of ["/compact", "  /COMPACT  ", "/compact keep the debugging notes"]) {
    expect(during(text)).toBe(true);
  }
  for (const text of ["Read the code", "/compactify", "please /compact", undefined]) {
    expect(during(text)).toBe(false);
  }
  expect(during("/compact", [{}])).toBe(false);
  expect(during("Read the code", [], false)).toBe(true);

  expect(
    compactionBlocksSteering({
      compactCommandIsActive: true,
      compactionRunning: false,
      steersDuringCompaction: true,
      run: undefined,
      messages: undefined,
    }),
  ).toBe(true);
  expect(
    compactionBlocksSteering({
      compactCommandIsActive: false,
      compactionRunning: false,
      steersDuringCompaction: false,
      run: { userMessageId: "user" },
      messages: [{ id: "user", text: "/compact" }],
    }),
  ).toBe(false);
});

it("treats only the commands the composer runs itself as local", () => {
  const none = {
    holdsOnlyText: true,
    sideChat: false,
    usageLimits: false,
    codexFeedback: false,
    freshSession: false,
    fork: false,
  };
  const all = {
    ...none,
    sideChat: true,
    usageLimits: true,
    codexFeedback: true,
    freshSession: true,
    fork: true,
  };
  for (const text of ["/btw why?", "/usage-limits", "/feedback slow", "/clear", "/fork"]) {
    expect(composerRunsDraftLocally({ ...all, text })).toBe(true);
    expect(composerRunsDraftLocally({ ...none, text })).toBe(false);
  }
  expect(composerRunsDraftLocally({ ...all, text: "fix the bug" })).toBe(false);
  expect(composerRunsDraftLocally({ ...all, holdsOnlyText: false, text: "/clear" })).toBe(false);
  expect(composerRunsDraftLocally({ ...all, holdsOnlyText: false, text: "/side why?" })).toBe(true);
});

it("isolates pending review commands and preserves a replacement during a send", () => {
  const registry = AtomRegistry.make();
  const atom = pendingReviewAtom("a");
  expect(parseReview(" /REVIEW-once ")?.mode).toBe("once");
  expect(parseReview("/review-on with arguments")).toBeUndefined();
  registry.set(atom, { mode: "on" });
  expect(reviewForSend(registry, "b", "hello")).toBeNull();
  expect(reviewForSend(registry, "a", "/compact")).toBeNull();
  expect(reviewForSend(registry, "a", "/foo", [{}])?.mode).toBe("on");
  const pending = reviewForSend(registry, "a", "hello")!;
  clearReview(registry, "a", pending);
  expect(reviewForSend(registry, "a", "second")).toBeNull();
  restoreReview(registry, "a", pending.mode);
  expect(registry.get(atom)?.mode).toBe("on");
  expect(pending.mode).toBe("on");
  registry.set(atom, { mode: "once" });
  restoreReview(registry, "a", pending.mode);
  clearReview(registry, "a", pending);
  expect(registry.get(atom)?.mode).toBe("once");
  clearReview(registry, "a", registry.get(atom)!);
  expect(registry.get(atom)).toBeNull();
  registry.dispose();
});

it("offers only shared reviewer models and excludes session modes and unselected plan agents", () => {
  const shared = { key: "a:model" };
  expect(commonReviewModels([[{ key: "b:model" }, shared], [shared]])).toEqual([shared]);
  expect(commonReviewModels([[shared], []])).toEqual([]);
  const menus = reviewerOptionMenus(
    { instanceId: ProviderInstanceId.make("a"), model: "model" },
    {
      optionDescriptors: [
        { id: "mode", role: "mode", type: "boolean", label: "Mode" },
        {
          id: "agent",
          type: "select",
          label: "Agent",
          options: [
            { id: "plan", label: "Plan" },
            { id: "build", label: "Build" },
          ],
        },
      ],
    },
    { on: "On", off: "Off" },
  );
  expect(menus.map((m) => m.items.map((item) => item.id))).toEqual([["build"]]);
});
