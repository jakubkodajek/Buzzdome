// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { AppProvider } from "../app-context";
import { confirmAction } from "../confirm";
import { readLastSession, type ReadLastSession } from "../hooks";
import type { SessionSummary } from "../types";
import { useShowStart, type ShowStart } from "./show-start";

vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), message: vi.fn() }));
vi.mock("../api", () => ({ api: { startDemoShow: vi.fn(() => Promise.resolve()) } }));
vi.mock("../confirm", () => ({ confirmAction: vi.fn(), confirmEdits: vi.fn() }));
vi.mock("../editor/useQuizEditor", () => ({ loadDraftAfterWrites: vi.fn(() => Promise.resolve(null)) }));
vi.mock("../hooks", () => ({
  readLastSession: vi.fn(),
  useLastSession: () => ({ state: "loading" }),
  useRecentFiles: () => ({ files: [], reload: () => undefined, forget: () => Promise.resolve() }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const last: SessionSummary = { meta: { quizTitle: "Pub quiz", sourcePath: null, startedMs: 0, mediaRoot: null, rulesVersion: 1 }, commandCount: 57 };

let root: Root;
let shown: ShowStart;
/** Hands each render's `useShowStart` to the test. */
function Probe({ seen }: { seen: (start: ShowStart) => void }) {
  seen(useShowStart());
  return null;
}

/** Hands out the last show when the test settles it, as a slow replay after a crash would. */
function slowRead() {
  let settle!: (read: ReadLastSession) => void;
  vi.mocked(readLastSession).mockReturnValue(new Promise((resolve) => (settle = resolve)));
  return (read: ReadLastSession) => act(async () => settle(read));
}

beforeEach(() => {
  vi.mocked(api.startDemoShow).mockClear();
  vi.mocked(confirmAction).mockReset();
  const box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
  act(() => root.render(createElement(AppProvider, { show: () => undefined, children: createElement(Probe, { seen: (start) => (shown = start) }) })));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

describe("waiting for a new show's reads", () => {
  it("shows the wait from the click until the last show is read, and ends it when the question is declined", async () => {
    const settle = slowRead();
    vi.mocked(confirmAction).mockResolvedValue(false);
    await act(async () => shown.start(api.startDemoShow));
    expect(shown.reading).toBe(true);
    expect(shown.starting).toBe(true);
    await settle({ state: "read", session: last });
    expect(confirmAction).toHaveBeenCalledOnce();
    expect(shown.reading).toBe(false);
    expect(shown.starting).toBe(false);
    expect(api.startDemoShow).not.toHaveBeenCalled();
  });

  it("goes from reading to starting with nothing to ask", async () => {
    const settle = slowRead();
    let started!: () => void;
    vi.mocked(api.startDemoShow).mockReturnValue(new Promise<void>((resolve) => (started = resolve)) as never);
    await act(async () => shown.start(api.startDemoShow));
    expect(shown.reading).toBe(true);
    await settle({ state: "read", session: null });
    expect(shown.reading).toBe(false);
    expect(shown.starting).toBe(true);
    expect(api.startDemoShow).toHaveBeenCalledOnce();
    expect(api.startDemoShow).toHaveBeenCalledWith(false);
    await act(async () => started());
    expect(shown.starting).toBe(false);
  });

  it("tells the backend the quizmaster agreed to give up the last show only when they were asked and agreed", async () => {
    const settle = slowRead();
    vi.mocked(confirmAction).mockResolvedValue(true);
    await act(async () => shown.start(api.startDemoShow));
    await settle({ state: "read", session: last });
    expect(confirmAction).toHaveBeenCalledOnce();
    expect(api.startDemoShow).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("shows the wait while Resume reads the last show", async () => {
    const settle = slowRead();
    const resumed = vi.fn(() => Promise.resolve());
    await act(async () => shown.resume(resumed));
    expect(shown.reading).toBe(true);
    expect(shown.starting).toBe(true);
    await settle({ state: "read", session: last });
    expect(shown.reading).toBe(false);
    expect(resumed).toHaveBeenCalledWith(false);
  });
});
