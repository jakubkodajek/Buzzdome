// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProvider } from "../app-context";
import { BUILTIN_PREFIX } from "../bindings/Constants";
import { ThemesProvider } from "../theme/context";
import type { Theme } from "../types";
import { ThemeGallery } from "./ThemeGallery";

const themes = [
  { id: `${BUILTIN_PREFIX}classic`, name: { cs: "Klasika", en: "Classic" } },
  { id: "custom.sea-00000001", name: { cs: "Moře", en: "Sea" } },
] as unknown as Theme[];

const { api, ask } = vi.hoisted(() => ({
  api: { listThemes: vi.fn(), deleteTheme: vi.fn() },
  ask: vi.fn(),
}));
vi.mock("../api", () => ({ api }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask, message: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => undefined) }));
vi.mock("../theme/fonts", () => ({ registerFonts: () => undefined }));
// Slides are drawn elsewhere: here only the tiles count.
vi.mock("../host/SlideThumbnail", () => ({ SlideThumbnail: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  HTMLElement.prototype.scrollIntoView ??= () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver;
});

let root: Root;
beforeEach(async () => {
  api.listThemes.mockResolvedValue(themes);
  api.deleteTheme.mockResolvedValue(undefined);
  ask.mockResolvedValue(true);
  const box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
  const choice = { current: themes[0].id, pick: () => undefined, preview: () => undefined };
  await act(async () =>
    root.render(createElement(AppProvider, { show: () => undefined, children: createElement(ThemesProvider, { children: createElement(ThemeGallery, { choice }) }) })),
  );
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

const tile = (title: string) => document.querySelector<HTMLElement>(`button.theme-tile[title="${title}"]`)!;
const rightClick = (element: HTMLElement) => act(() => void element.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
const menuItems = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];

describe("ThemeGallery", () => {
  it("deletes a design made on this computer from its context menu, once confirmed", async () => {
    rightClick(tile("Moře"));
    expect(menuItems()).toHaveLength(1);
    await act(async () => menuItems()[0].click());
    expect(ask).toHaveBeenCalledOnce();
    expect(api.deleteTheme).toHaveBeenCalledWith("custom.sea-00000001");
  });

  it("keeps a design the quizmaster did not confirm deleting", async () => {
    ask.mockResolvedValue(false);
    rightClick(tile("Moře"));
    await act(async () => menuItems()[0].click());
    expect(api.deleteTheme).not.toHaveBeenCalled();
  });

  it("offers no delete for the app's own themes", () => {
    rightClick(tile("Klasika"));
    expect(menuItems()).toHaveLength(0);
  });
});
