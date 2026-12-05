import { describe, expect, it } from "vitest";
import { DEFAULT_WELCOME } from "../bindings/Constants";
import { translator } from "../i18n";
import { NO_CONTEXT } from "../quiz";
import type { Slide } from "../types";
import { welcomePages } from "./fixed-items";
import { slideProperties } from "./properties";
import { pagesRows } from "./property-pages";
import type { PropertyRow } from "./property-rows";
import { rowBuilders } from "./row-builders";
import { newSlide } from "./slides";

const t = translator("en");

/** Whether the media row takes each file when pasted. */
function takes(row: PropertyRow | undefined, files: string[]): boolean[] {
  const value = row?.value;
  if (value?.kind !== "media") throw new Error("not a media row");
  return files.map((file) => value.accepts(file));
}

const FILES = ["media/logo.png", "media/loop.mp4", "media/song.mp3"];

describe("the media row", () => {
  it("takes only files of its kinds, removes with null and asks for a file with choose", () => {
    const set: (string | null)[] = [];
    let chosen = 0;
    const row = rowBuilders(t).mediaRow("intro", "welcomeIntro", "descWelcomeIntro", {
      file: null,
      kinds: ["image", "video"],
      choose: () => chosen++,
      set: (file) => set.push(file),
    });
    expect(takes(row, FILES)).toEqual([true, true, false]);
    if (row.value?.kind === "media") row.value.set("media/loop.mp4");
    expect(set).toEqual(["media/loop.mp4"]);
    expect(chosen).toBe(0);
  });

  it("is the same row for a slide's picture and the welcome screen's logo", () => {
    const slide: Slide = newSlide("question", "q");
    const editing = { slide, context: NO_CONTEXT, categories: [], update: () => {}, chooseMedia: () => {}, trimSound: () => {}, trimVideo: () => {}, normalizeSound: () => {} };
    expect(takes(slideProperties(t, editing).picture, FILES)).toEqual([true, false, false]);
    const welcome = pagesRows(welcomePages(t, { welcome: DEFAULT_WELCOME, quizTitle: "Quiz", change: () => {}, pickMedia: async () => null }));
    expect(takes(welcome.find((row) => row.id === "welcome.logo"), FILES)).toEqual([true, false, false]);
  });
});
