import { workspaceRelativeFilePath } from "@t3tools/shared/path";
import { describe, expect, it } from "vite-plus/test";

import { notebookRootPath, projectEntryPath, projectPanelPath } from "./projectEntryPath.ts";

describe("projectPanelPath", () => {
  it("keeps entries under a folder literally named ~ workspace-relative", () => {
    expect(projectPanelPath("~/notes.txt")).toBe("./~/notes.txt");
    expect(projectPanelPath("~\\notes.txt")).toBe("./~\\notes.txt");
    expect(projectPanelPath("src/notes.txt")).toBe("src/notes.txt");
    expect(projectEntryPath(projectPanelPath("~/notes.txt"))).toBe("~/notes.txt");
    expect(projectEntryPath("./src/notes.txt")).toBe("./src/notes.txt");
  });
});

it("matches resolved Notebook files without widening the writable folder to a filesystem root", () => {
  const root = notebookRootPath("~/work//./notes", "/home/me");
  expect(workspaceRelativeFilePath("/home/me/work/notes/today.md", root)).toBe("today.md");
  expect(workspaceRelativeFilePath("/home/me/work/today.md", root)).toBeNull();
  expect(notebookRootPath("/./", undefined)).toBeNull();
  expect(notebookRootPath("C:\\.\\", undefined)).toBeNull();
  expect(notebookRootPath("~/notes/../other", "/home/me")).toBeNull();
});
