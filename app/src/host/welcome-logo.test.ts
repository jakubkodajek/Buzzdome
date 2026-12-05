// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_WELCOME } from "../bindings/Constants";
import { AppProvider } from "../app-context";
import { MediaRootContext } from "../media";
import { welcomePreviewView } from "./preview";
import { WelcomeScreen } from "./WelcomeScreen";

vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), message: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (path: string) => `asset://${path}`, invoke: vi.fn(() => new Promise(() => {})) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
beforeEach(() => {
  const box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("the welcome screen's heading", () => {
  it("is fitted again once the logo has loaded, as the logo's width narrows its room", () => {
    const view = welcomePreviewView({ ...DEFAULT_WELCOME, on: true, logo: "media/logo.png", heading: "Velký vánoční hospodský kvíz" }, "Quiz", 3);
    act(() =>
      root.render(
        createElement(AppProvider, {
          show: () => undefined,
          children: createElement(MediaRootContext.Provider, { value: "/media", children: createElement(WelcomeScreen, { view, mode: "show" }) }),
        }),
      ),
    );
    const screen = document.querySelector<HTMLElement>(".welcome-screen")!;
    const logo = document.querySelector(".welcome-logo img")!;
    const fitted = vi.spyOn(screen.style, "setProperty");
    logo.dispatchEvent(new Event("load"));
    expect(fitted).toHaveBeenCalledWith("--fit-floor", expect.anything());
  });
});
