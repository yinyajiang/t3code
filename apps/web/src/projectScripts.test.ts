import {
  importableProjectScripts,
  mergeProjectFileScripts,
  parseAdditionalScripts,
  projectScriptFromFile,
  threadDetailsScripts,
} from "@t3tools/client-runtime/project-scripts";
import { parseT3ProjectFile } from "@t3tools/shared/t3ProjectFile";
import { setupProjectScript } from "@t3tools/shared/projectScripts";
import { shortcutLabelForCommand } from "./keybindings";
import { describe, expect, it } from "vite-plus/test";

import {
  buildProjectScript,
  commandForProjectScript,
  nextProjectScriptId,
  releaseClaimedRoles,
} from "./projectScripts";

describe("projectScripts helpers", () => {
  it.each(["install-javascript-dependencies"])(
    "omits the shortcut for legacy script ID %j without crashing script menus",
    (id) => {
      const commands = ["lint", id, "test"].map(commandForProjectScript);
      expect(commands).toEqual(["script.lint.run", null, "script.test.run"]);
      expect(commands.map((command) => shortcutLabelForCommand([], command))).toEqual([
        null,
        null,
        null,
      ]);
    },
  );

  it("slugifies and dedupes project script ids", () => {
    expect(nextProjectScriptId("Run Tests", [])).toBe("run-tests");
    expect(nextProjectScriptId("Run Tests", ["run-tests"])).toBe("run-tests-2");
    expect(nextProjectScriptId("!!!", [])).toBe("script");
  });

  it("moves the setup and settle roles to the script that claims them", () => {
    const input = {
      name: "Next",
      command: "true",
      icon: "play",
      waitForSetup: false,
      previewUrl: null,
      autoOpenPreview: false,
    } as const;
    const holder = {
      id: "holder",
      name: "Holder",
      command: "true",
      icon: "play" as const,
      runOnWorktreeCreate: true,
      runOnSettle: true,
    };

    expect(
      releaseClaimedRoles(holder, { ...input, runOnWorktreeCreate: false, runOnSettle: true }),
    ).toMatchObject({ runOnWorktreeCreate: true, runOnSettle: false });
    expect(
      releaseClaimedRoles(holder, { ...input, runOnWorktreeCreate: true, runOnSettle: false }),
    ).toMatchObject({ runOnWorktreeCreate: false, runOnSettle: true });
    expect(
      releaseClaimedRoles(holder, { ...input, runOnWorktreeCreate: false, runOnSettle: false }),
    ).toBe(holder);
  });
});

it.each([
  [undefined, true, true],
  ["", true, true],
  ["visible", true, true],
  ["hidden", false, false],
  ["hideAfterImport", true, false],
] as const)(
  "applies threadDetailsVisibility %j before and after import",
  (threadDetailsVisibility, canImport, canRunFromDetails) => {
    const file = parseT3ProjectFile(
      JSON.stringify({
        scripts: [
          { name: "Setup", command: "vp i", runOnWorktreeCreate: true, threadDetailsVisibility },
        ],
      }),
    )?.scripts?.[0];
    if (!file) throw new Error("Expected a setup action");
    expect(importableProjectScripts([], [file])).toEqual([file]);
    expect(threadDetailsScripts([], [file])).toEqual(
      canImport ? { visible: [], imports: [file] } : null,
    );
    const setup = buildProjectScript("setup", projectScriptFromFile(file));
    expect(setupProjectScript([setup])).toBe(setup);
    expect(threadDetailsScripts([setup], [file])).toEqual(
      canRunFromDetails ? { visible: [setup], imports: [] } : null,
    );
    const restored = { ...setup, hiddenInThreadDetails: false };
    expect(threadDetailsScripts([restored], [file])).toEqual({ visible: [restored], imports: [] });
  },
);

it("gives the checkout priority over extra scripts before filtering hidden actions", () => {
  const primary = [{ name: "Setup", command: "vp i", threadDetailsVisibility: "hidden" }] as const;
  const extra = parseAdditionalScripts(`{
    "worktreeSubmodules": "ignored",
    "scripts": [
      {"name":"setup","command":"other"},
      {"name":"Install","command":"vp i"},
      {"name":"Local","command":"vp dev","threadDetailsVisibility":"hideAfterImport"},
      {"name":"Duplicate","command":"vp dev"},
    ]
  }`);
  if (!extra) throw new Error("Expected additional actions");
  const merged = mergeProjectFileScripts(primary, extra);
  expect(merged).toEqual([...primary, extra[2]]);
  expect(threadDetailsScripts([], merged)?.imports).toEqual([extra[2]]);
  expect(parseAdditionalScripts('{"scripts":[{"name":"Bad"}]}')).toBeNull();
});
