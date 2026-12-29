# Project configuration (`t3.json`) and actions

Check a `t3.json` file into your repository root to share project actions (setup, dev, test, and cleanup scripts), worktree defaults, icons, and multi-repo settings with everyone opening the repo in T3 Code.

## Inheritance order

Settings that `t3.json` can declare resolve in this order (first non-inherited value wins):

1. **Project override** in Settings
2. **Environment setting** in Settings
3. **`t3.json`** in the repository
4. **Built-in default**

## Schema reference

Add `"$schema": "https://t3.codes/schema/t3.json"` for editor autocomplete and validation:

```json
{
  "$schema": "https://t3.codes/schema/t3.json",
  "iconPath": "assets/logo.svg",
  "defaultThreadEnvMode": "worktree",
  "worktreeSubmodules": "top-level",
  "worktreeSparsePatternsPath": ".t3/sparse-checkout",
  "ignoreRepositories": ["vendor/big"],
  "scripts": [
    {
      "name": "Setup",
      "command": "pnpm install",
      "icon": "configure",
      "runOnWorktreeCreate": true,
      "async": false
    },
    {
      "name": "Dev",
      "command": "pnpm dev",
      "icon": "play",
      "previewUrl": "http://localhost:3000",
      "autoOpenPreview": true,
      "stopOnSettle": true
    },
    {
      "name": "Clean",
      "command": "cargo clean",
      "icon": "build",
      "runOnSettle": true
    }
  ]
}
```

### Top-level fields

| Field                        | Values / Description                                                                                                                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `iconPath`                   | Workspace-relative path to a project icon (checked before auto-detected icons).                                                                                                               |
| `defaultThreadEnvMode`       | `"local"` or `"worktree"` — default workspace mode for new threads.                                                                                                                           |
| `worktreeSubmodules`         | `"recursive"` (default), `"top-level"`, or `"none"`.                                                                                                                                          |
| `worktreeSparsePatternsPath` | Repo-relative path to a Git sparse-checkout pattern file (non-cone syntax; Git 2.35+).                                                                                                        |
| `ignoreRepositories`         | Repo-relative paths to exclude in [multi-repo projects](./multi-repo-projects.md).                                                                                                            |
| `worktreeLayout`             | Custom `{ "create": "...", "remove": "..." }` commands for multi-repo or custom worktrees (requires approval; see [Custom worktree layout](./multi-repo-projects.md#custom-worktree-layout)). |
| `scripts`                    | Up to 50 project actions (see below).                                                                                                                                                         |

## Project actions (`scripts`)

Import `t3.json` scripts or define local actions in **Settings → Projects → Actions** (run them from the thread details panel, command palette, or [keybindings](./keybindings.md) via `script.<id>.run`).

| Field                     | Description                                                                                                                                                                                   |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                    | Display name in the actions menu.                                                                                                                                                             |
| `command`                 | Shell command run in a T3 terminal at the project root.                                                                                                                                       |
| `icon`                    | `"play"` (default), `"test"`, `"lint"`, `"configure"`, `"build"`, or `"debug"`.                                                                                                               |
| `threadDetailsVisibility` | `"visible"` (default or `""`) shows the action. `"hidden"` also hides its import option. `"hideAfterImport"` shows the import option but hides the saved action.                              |
| `runOnWorktreeCreate`     | Runs automatically when a new worktree is created. Skipped for agent-initiated worktrees below **Full access**.                                                                               |
| `async`                   | For `runOnWorktreeCreate` only: `true` (default) starts the agent immediately; `false` waits for the script to finish first.                                                                  |
| `stopOnSettle`            | Stops this action's terminal and child processes when its thread settles.                                                                                                                     |
| `runOnSettle`             | Runs in the thread's worktree whenever the thread settles (skipped in main checkouts). Settle scripts run one at a time across the server. Terminal closes on success, stays open on failure. |
| `previewUrl`              | Opens this URL in the in-app browser when the script runs (desktop only).                                                                                                                     |
| `autoOpenPreview`         | Automatically opens the browser panel at `previewUrl` on script start.                                                                                                                        |

For a setup action you only need to import once, use `"threadDetailsVisibility": "hideAfterImport"`. It still runs on worktree creation when `runOnWorktreeCreate` is enabled.

You can always import hidden actions in **Settings → Projects → Actions**. After import, edit **Hide in thread details** there to change visibility. Editing `t3.json` does not overwrite saved actions. Shortcuts and the command palette still work for hidden actions.

### Additional scripts file

In **Settings → Projects → Actions**, enter an **Additional scripts file** or use the folder button to search the checkout. For a file outside the project, enter an absolute path or a path such as `~/.config/t3/scripts.json` on the machine hosting the project. Relative paths start at the project checkout, even in worktree threads. The path is saved in project settings and shared with clients of that environment.

Use the same `{ "scripts": [...] }` format as `t3.json`. Other fields are ignored. The checkout's `t3.json` takes precedence when names match ignoring case or commands match exactly. Import the actions you want. Refresh to discover new entries or clear the path to stop reading the file. Neither operation changes actions already imported.

A project can have one `runOnWorktreeCreate` action and one `runOnSettle` action. Saving or importing another one in Settings moves the role to it. To run several commands at either point, combine them in one action.

> Note: In multi-repo projects, only the project folder's `t3.json` is read—nested repo `t3.json` files are ignored.
