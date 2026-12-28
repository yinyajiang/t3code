import { afterEach, describe, expect, it, vi } from "vite-plus/test";

function createLocalStorageStub(): Storage {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (index) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  };
}

function getTestWindow(): Window & typeof globalThis {
  const localStorage = createLocalStorageStub();
  const testWindow = {
    localStorage,
  } as Window & typeof globalThis;
  vi.stubGlobal("window", testWindow);
  vi.stubGlobal("localStorage", localStorage);
  return testWindow;
}

afterEach(() => {
  vi.resetModules();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("clientPersistenceStorage", () => {
  it("moves a hidden repository owner preference into the saved project name position", async () => {
    const storage = getTestWindow().localStorage;
    storage.setItem(
      "t3code:client-settings:v1",
      JSON.stringify({
        sidebarShowRepositoryOwner: false,
        sidebarRowLayout: { top: ["title", "time"], hidden: ["branch", "projectName"] },
      }),
    );
    const { readBrowserClientSettings, writeBrowserClientSettings } =
      await import("./clientPersistenceStorage");
    const settings = readBrowserClientSettings();
    expect(settings?.sidebarRowLayout).toEqual({
      top: ["title", "time"],
      hidden: ["branch", "projectName:name"],
    });
    if (!settings) throw new Error("Missing client settings");
    writeBrowserClientSettings({ ...settings, sidebarRowLayout: {} });
    expect(readBrowserClientSettings()?.sidebarRowLayout).toEqual({});
  });

  it.each(['{"wordWrap":"invalid"}'])(
    "does not treat invalid saved settings as absent: %s",
    async (value) => {
      const testWindow = getTestWindow();
      testWindow.localStorage.setItem("t3code:client-settings:v1", value);
      const { readBrowserClientSettings } = await import("./clientPersistenceStorage");

      expect(() => readBrowserClientSettings()).toThrow(
        expect.objectContaining({
          _tag: "LocalStorageOperationError",
          operation: "decode",
          storageKey: "t3code:client-settings:v1",
        }),
      );
      expect(testWindow.localStorage.getItem("t3code:client-settings:v1")).toBe(value);
    },
  );
});
