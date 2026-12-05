// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { AppProvider } from "../app-context";
import { useProjectorSettings } from "./SettingsTab";

vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), message: vi.fn() }));
vi.mock("../api", () => ({
  api: {
    listMonitors: vi.fn(() => Promise.resolve([])),
    openHostWindow: vi.fn(() => Promise.resolve()),
    closeHostWindow: vi.fn(() => Promise.resolve()),
  },
}));
/** Whether the projector is open, as the backend's `host-window` event last said. */
let open = false;
vi.mock("../hooks", async (original) => ({ ...(await original<typeof import("../hooks")>()), useHostWindowOpen: () => open }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
beforeEach(() => {
  open = false;
  vi.mocked(api.openHostWindow).mockClear();
  vi.mocked(api.closeHostWindow).mockClear();
  const box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

function ProjectorButton() {
  const projector = useProjectorSettings();
  return createElement("button", { onClick: projector.toggle }, projector.isOpen ? "close" : "open");
}

function draw() {
  act(() => root.render(createElement(AppProvider, { show: () => undefined, children: createElement(ProjectorButton) })));
}

async function click() {
  await act(async () => void document.querySelector("button")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
}

describe("projector toggle", () => {
  it("opens the projector once on a double click, though the open was answered between the clicks", async () => {
    draw();
    await click();
    open = true;
    draw();
    await click();
    expect(api.openHostWindow).toHaveBeenCalledTimes(1);
    expect(api.closeHostWindow).not.toHaveBeenCalled();
  });

  it("does not close the projector while its open is still unanswered", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    try {
      let answer = () => {};
      vi.mocked(api.openHostWindow).mockImplementationOnce(() => new Promise<void>((resolve) => (answer = resolve)));
      draw();
      await click();
      // The window is up and says so before the open call returns, and the second click comes later than a double click.
      open = true;
      draw();
      vi.advanceTimersByTime(1000);
      await click();
      expect(api.closeHostWindow).not.toHaveBeenCalled();
      await act(async () => answer());
      vi.advanceTimersByTime(1000);
      await click();
      expect(api.closeHostWindow).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
