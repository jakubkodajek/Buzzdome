// Where the parts of the slide on the editor's canvas are drawn, in stage
// pixels: a slide laid out by its type gets its first free layout from
// them, so it looks as it did (layout-edits.ts, `freeLayout`).

import { STAGE_WIDTH } from "../bindings/Constants";
import type { Frame, SlidePart } from "../types";
import type { DrawnParts } from "./layout-edits";

/** What each part is drawn as on a slide laid out by its type. */
const PART_SELECTOR: Record<SlidePart, string> = {
  title: '[data-element="title"]',
  text: '[data-element="text"]',
  question: '[data-element="question"]',
  // As drawn, not its whole box (as the canvas outlines it), so its frame keeps its shape.
  media: '[data-element="picture"] > *, [data-element="video"] > *',
  // Its tiles (`tilesOf`), not the block (which takes the rest of the screen), so its first frame draws them as they were.
  answers: ".answers",
  timer: ".info-panel",
  explained: ".explained, .explained-missing",
};

/** Texts as wide as their screen lets them be, so a longer text written later has the room it had. */
const FULL_WIDTH: ReadonlySet<SlidePart> = new Set(["title", "text", "question", "explained"]);

/** The stage in `area` (the design area) and how large it is drawn: screen pixels per stage pixel. */
export function stageOf(area: Element | null): { stage: HTMLElement; scale: number } | null {
  const stage = area?.querySelector<HTMLElement>(".stage");
  if (!stage) return null;
  const width = stage.getBoundingClientRect().width;
  return width > 0 ? { stage, scale: width / STAGE_WIDTH } : null;
}

/** Where the parts of the slide in the design area `area` are drawn, in stage pixels; a part not drawn is left out. */
export function measureParts(area: Element | null): DrawnParts {
  const found = stageOf(area);
  if (!found) return {};
  const { stage, scale } = found;
  const origin = stage.getBoundingClientRect();
  const drawn: DrawnParts = {};
  for (const [part, selector] of Object.entries(PART_SELECTOR) as [SlidePart, string][]) {
    const element = stage.querySelector<HTMLElement>(selector);
    if (!element) continue;
    const rect = part === "answers" ? tilesOf(element, scale) : element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    let { left, right } = rect;
    const screen = element.parentElement;
    if (FULL_WIDTH.has(part) && screen) {
      const box = screen.getBoundingClientRect();
      const style = getComputedStyle(screen);
      left = box.left + parseFloat(style.paddingLeft) * scale;
      right = box.right - parseFloat(style.paddingRight) * scale;
    }
    drawn[part] = toStage({ left, top: rect.top, right, bottom: rect.bottom }, origin, scale);
  }
  return drawn;
}

/**
 * The frame that draws a question's answers in a free layout where they
 * are drawn now: their tiles at their height, with the padding and the gap
 * between rows a free layout draws around and between them (`freeAnswers`,
 * which may differ from the type's); the block itself when it has no tiles.
 */
function tilesOf(answers: HTMLElement, scale: number): DOMRect {
  const tiles = [...answers.querySelectorAll<HTMLElement>(":scope > .answer")].map((tile) => tile.getBoundingClientRect());
  if (tiles.length === 0) return answers.getBoundingClientRect();
  const free = freeAnswers(answers);
  const left = Math.min(...tiles.map((t) => t.left)) - free.left * scale;
  const right = Math.max(...tiles.map((t) => t.right)) + free.right * scale;
  const top = Math.min(...tiles.map((t) => t.top)) - free.top * scale;
  const rows = new Set(tiles.map((t) => Math.round(t.top))).size;
  const height = (free.top + (rows - 1) * free.rowGap + free.bottom) * scale + rows * tiles[0].height;
  return new DOMRect(left, top, right - left, height);
}

/**
 * The padding and the gap between rows of `answers` drawn in a free
 * layout, in stage pixels: read from a probe laid out as one (slide.css
 * `.free-fit > .answers`), so they are written once.
 */
function freeAnswers(answers: HTMLElement): { top: number; right: number; bottom: number; left: number; rowGap: number } {
  const fit = document.createElement("div");
  fit.className = "free-fit";
  fit.style.visibility = "hidden";
  const probe = document.createElement("div");
  probe.className = answers.className;
  fit.append(probe);
  (answers.closest(".stage") ?? document.body).append(fit);
  const style = getComputedStyle(probe);
  const px = (value: string) => parseFloat(value) || 0;
  const free = { top: px(style.paddingTop), right: px(style.paddingRight), bottom: px(style.paddingBottom), left: px(style.paddingLeft), rowGap: px(style.rowGap) };
  fit.remove();
  return free;
}

/** A screen rectangle in stage pixels from the stage's top left. */
function toStage(rect: { left: number; top: number; right: number; bottom: number }, origin: DOMRect, scale: number): Frame {
  return {
    x: Math.round((rect.left - origin.left) / scale),
    y: Math.round((rect.top - origin.top) / scale),
    w: Math.round((rect.right - rect.left) / scale),
    h: Math.round((rect.bottom - rect.top) / scale),
  };
}

/** Where the parts of the slide on the editor's canvas are drawn now (`measureParts` of its design area). */
export function measureCanvas(): DrawnParts {
  return measureParts(document.querySelector(".design-area"));
}
