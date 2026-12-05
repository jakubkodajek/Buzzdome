// @vitest-environment jsdom
// Settings > Sounds against the editor's history: a sound file picked lands in the quiz as it is when the copy ends.

import { act, createElement, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProvider } from "../app-context";
import { soundsOf } from "../quiz";
import type { Quiz } from "../types";
import { historyReducer, startHistory, type History, type HistoryAction } from "./history";
import { SoundsSettings } from "./SoundsSettings";

vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => undefined) }));
vi.mock("../audio/show-sounds", () => ({ useSoundPreview: () => ({ playing: null, play: () => undefined, stop: () => undefined }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const quiz: Quiz = { schemaVersion: 1, title: "Quiz", theme: null, slides: [] };

describe("SoundsSettings", () => {
  let root: Root;
  let history: History;
  let dispatch: (action: HistoryAction) => void;
  let finishCopy: (file: string | null) => void;

  beforeEach(async () => {
    const onPickFile = () => new Promise<string | null>((resolve) => (finishCopy = resolve));
    function Editor() {
      const [state, send] = useReducer(historyReducer, quiz, startHistory);
      history = state;
      dispatch = send;
      return createElement(SoundsSettings, {
        sounds: soundsOf(state.present),
        onSounds: (sounds) => send({ type: "edit", edit: { type: "setSounds", sounds }, at: 0 }),
        onChoice: (slot, choice) => send({ type: "edit", edit: { type: "setSoundChoice", slot, choice }, at: 0 }),
        onPickFile,
      });
    }
    const box = document.createElement("div");
    document.body.append(box);
    root = createRoot(box);
    await act(async () => root.render(createElement(AppProvider, { show: () => undefined, children: createElement(Editor) })));
  });
  afterEach(() => act(() => root.unmount()));

  /** Picks "Choose a file..." in the first slot's list (the clock start); the file copies until `finishCopy`. */
  const startPick = () =>
    act(async () => {
      const select = document.querySelector<HTMLSelectElement>("select")!;
      select.value = "pick";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  const sounds = () => soundsOf(history.present);

  it("keeps a volume set while a picked sound file copies", async () => {
    await startPick();
    await act(async () => dispatch({ type: "edit", edit: { type: "setSounds", sounds: { ...sounds(), effectsVolume: 40 } }, at: 0 }));
    await act(async () => finishCopy("media/fanfare.mp3"));
    expect(sounds().effectsVolume).toBe(40);
    expect(sounds().slots.clockStart).toEqual({ file: "media/fanfare.mp3" });
  });

  it("keeps another slot's choice made while a picked sound file copies", async () => {
    await startPick();
    await act(async () => dispatch({ type: "edit", edit: { type: "setSoundChoice", slot: "wrong", choice: "none" }, at: 0 }));
    await act(async () => finishCopy("media/fanfare.mp3"));
    expect(sounds().slots).toEqual({ wrong: "none", clockStart: { file: "media/fanfare.mp3" } });
  });

  it("does not bring back a change undone while a picked sound file copies", async () => {
    await act(async () => dispatch({ type: "edit", edit: { type: "setSounds", sounds: { ...sounds(), musicVolume: 10 } }, at: 0 }));
    await startPick();
    await act(async () => dispatch({ type: "undo" }));
    await act(async () => finishCopy("media/fanfare.mp3"));
    expect(sounds().musicVolume).toBe(soundsOf(quiz).musicVolume);
    expect(sounds().slots).toEqual({ clockStart: { file: "media/fanfare.mp3" } });
  });
});
