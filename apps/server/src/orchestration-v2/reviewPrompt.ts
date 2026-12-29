import { providerOptionDescriptors, withoutAgentModePicks } from "../mcp/delegatedTaskModes.ts";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { OrchestrationMessageContext } from "@t3tools/contracts/composerContext";
import type { ServerSettings } from "@t3tools/contracts/settings";

export function buildReviewPrompt(
  mode: NonNullable<OrchestrationMessageContext["review"]>,
  settings: Pick<ServerSettings, "agentReviewModelSelection" | "agentReviewInstructions">,
  providers: readonly ServerProvider[] = [],
) {
  if (mode === "off")
    return "<t3_review>\nCancel the standing review preference and automatic fixes now. Still honor explicit review requests.\n</t3_review>";
  const selection = settings.agentReviewModelSelection;
  if (!selection) return undefined;
  const { instanceId: providerInstanceId, model } = selection;
  const options = withoutAgentModePicks(
    selection.options,
    providerOptionDescriptors(
      providers.find((provider) => provider.instanceId === providerInstanceId),
    ),
  );
  const target = {
    providerInstanceId,
    model,
    options: options?.length ? Object.fromEntries(options.map((o) => [o.id, o.value])) : undefined,
  };
  const criteria = settings.agentReviewInstructions
    .trim()
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  const targetJson = JSON.stringify(target)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
  return [
    "<t3_review>",
    mode === "on"
      ? "From this message onward, prefer independent review before finalizing substantive work. Skip casual chat and simple questions."
      : "Get independent review for this request only, leaving future preferences unchanged.",
    "Honor explicit requests for self-review, no delegation or review without edits.",
    `For the first review, use delegate_task with role="review" and target=${targetJson}. Pass the agreed requirements, changes and following guidance to the reviewer.`,
    "<reviewer_instructions>",
    "Do not edit or delegate. Ask which requirement would break without each change. Flag removable edits and unrelated behavior changes. Suggest reuse that reduces duplication, maintenance or upstream conflicts without expanding scope.",
    "Try to disprove suspected bugs. For each reachable failure, give preconditions, user steps, file and code path, expected vs actual behavior and impact. Provide a reproduction or conclusive trace. List simplifications separately. No findings is acceptable.",
    ...(criteria ? [`Additional review criteria: ${criteria}`] : []),
    "</reviewer_instructions>",
    "Main agent: Validate findings independently. Automatically fix confirmed in-scope issues, revert only your own unnecessary edits, simplify where justified and verify affected behavior.",
    "After substantial fixes, prefer a focused re-review. Skip it for simple, fully verified fixes. For each re-review, use t3_thread_send with the previous reviewer's childThreadId to share only the changes and request a regression check.",
    "Stop when there are no new actionable findings or evidence repeats. At most three review rounds per request, including the first. Briefly summarize changes, verification and remaining uncertainty.",
    "</t3_review>",
  ].join("\n");
}
