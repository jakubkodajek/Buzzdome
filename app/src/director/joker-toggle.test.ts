// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { AppProvider } from "../app-context";
import type { Command, PlayerView } from "../types";
import { JokerToggle } from "./TeamsTab";

vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), message: vi.fn() }));
vi.mock("../api", () => ({ api: { dispatch: vi.fn(() => Promise.resolve()) } }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
beforeEach(() => {
  vi.mocked(api.dispatch).mockClear();
  const box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

function player(buzzer: number, chosen: boolean): PlayerView {
  return { buzzer, name: `Team ${buzzer}`, joker: { on: chosen, chosen, left: 1, canChange: true } } as unknown as PlayerView;
}

/** Draws the joker switches of `players`, as the show's latest view has them. */
function draw(players: PlayerView[]) {
  act(() => root.render(createElement(AppProvider, { show: () => undefined, children: players.map((p) => createElement(JokerToggle, { key: p.buzzer, player: p })) })));
}

function click(buzzer: number) {
  const button = document.querySelectorAll("button")[buzzer - 1];
  act(() => void button.dispatchEvent(new MouseEvent("click", { bubbles: true })));
}

const sent = () => vi.mocked(api.dispatch).mock.calls.map(([command]) => command as Command);

describe("joker switch", () => {
  it("plays a joker once on a double click, though the show's answer came between the clicks", () => {
    draw([player(1, false)]);
    click(1);
    draw([player(1, true)]);
    click(1);
    expect(sent()).toEqual([{ type: "setJoker", buzzer: 1, on: true }]);
  });

  it("plays the jokers of two teams clicked one right after the other", () => {
    draw([player(1, false), player(2, false)]);
    click(1);
    draw([player(1, true), player(2, false)]);
    click(2);
    expect(sent()).toEqual([
      { type: "setJoker", buzzer: 1, on: true },
      { type: "setJoker", buzzer: 2, on: true },
    ]);
  });
});
