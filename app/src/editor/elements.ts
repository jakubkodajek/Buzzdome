// The parts of a slide the editor can select, as marked by `data-element`
// in the slide screens (host/SlideScreen.tsx, slide-media.tsx).

import { takesLayout } from "../host/layout";
import { hasTitle } from "../quiz";
import type { Slide, SlidePart } from "../types";

/**
 * A part of a slide, an answer by its place, or an object of the slide's
 * free layout by its place there (`item-<place>`, a picture or a text
 * box); "explained" is an explanation's question.
 */
export type ElementId = "slide" | "question" | "title" | "text" | "picture" | "video" | "sound" | "timer" | "explained" | `answer-${number}` | `item-${number}`;

/** The parts of a slide that are a media file. */
export type MediaElement = "picture" | "video" | "sound";

export function isMediaElement(element: ElementId): element is MediaElement {
  return element === "picture" || element === "video" || element === "sound";
}

/** The answer an element is, or null. */
export function answerIndex(element: ElementId): number | null {
  const match = /^answer-(\d+)$/.exec(element);
  return match ? Number(match[1]) : null;
}

/** The object of the slide's free layout an element is, by its place in the layout, or null. */
export function itemIndex(element: ElementId): number | null {
  const match = /^item-(\d+)$/.exec(element);
  return match ? Number(match[1]) : null;
}

/** The part of a free layout an element belongs to (all answers are one); null for the slide, its sound and the layout's own objects. */
export function partOfElement(element: ElementId): SlidePart | null {
  if (answerIndex(element) !== null) return "answers";
  switch (element) {
    case "title":
    case "text":
    case "question":
    case "timer":
    case "explained":
      return element;
    case "picture":
    case "video":
      return "media";
    default:
      return null;
  }
}

/** Whether `slide` has the element (a selection may outlive it, e.g. after undo). */
export function hasElement(slide: Slide, element: ElementId): boolean {
  const answer = answerIndex(element);
  if (answer !== null) return slide.type === "question" && answer < slide.answers.length;
  const item = itemIndex(element);
  if (item !== null) {
    const listed = slide.layout?.[item];
    return takesLayout(slide.type) && listed !== undefined && listed.kind !== "part";
  }
  switch (element) {
    case "slide":
      return true;
    case "question":
    case "timer":
      return slide.type === "question";
    case "title":
      return hasTitle(slide);
    case "text":
      return slide.type === "billboard" || slide.type === "explanation";
    case "picture":
      return slide.picture !== null;
    case "video":
      return slide.video !== null;
    case "sound":
      return slide.sound !== null;
    case "explained":
      return slide.type === "explanation";
    default:
      return false;
  }
}

/** The selectable element under a click on a slide; the slide itself when none. */
export function elementAt(target: EventTarget | null): ElementId {
  const marked = target instanceof Element ? target.closest<HTMLElement>("[data-element]") : null;
  const element = marked?.dataset.element;
  return element && isElementId(element) ? element : "slide";
}

/** A text a box of a free layout draws, whose lines are what a press on it hits. */
const FREE_TEXT = ".free-fit > :is(.slide-title, .slide-text, .question-text, .explanation-text)";
/** The box of a free layout's object, outside what it draws, and the layout itself (which editor.css leaves out of presses too). */
const FREE_FRAME = ".free-box, .free-fit, .free-slide";
/** How near a text's line, in screen pixels, a press still hits it. */
const TEXT_REACH_PX = 4;

/**
 * The selectable element a press at `x`, `y` on a slide means, from the
 * elements there front to back (`document.elementsFromPoint`). On a free
 * layout a press goes through the empty part of a box, where it draws no
 * line of its text, to an object behind it that draws something there, so
 * a large text box laid over a heading does not keep it from being picked
 * (the box is picked where nothing behind it is drawn). A press anywhere in
 * the `selected` object's frame keeps it, so its empty part moves it,
 * unless another object draws something over it there.
 */
export function elementAtPoint(stack: readonly Element[], x: number, y: number, selected: ElementId | null = null): ElementId {
  let frame: Element | null = null;
  for (const element of stack) {
    // The selected object anywhere in its frame, unless something drawn over it was met first.
    if (selected !== null && elementAt(element) === selected) return selected;
    const text = element.closest(FREE_TEXT);
    if (text) {
      if (textAt(text, x, y)) return elementAt(text);
      frame ??= text;
    } else if (element.matches(FREE_FRAME)) {
      frame ??= element;
    } else {
      return frame && !element.closest(".free-slide") ? elementAt(frame) : elementAt(element);
    }
  }
  return elementAt(frame ?? stack[0] ?? null);
}

/** Whether a line of `text` is drawn at `x`, `y` (or near it). */
function textAt(text: Element, x: number, y: number): boolean {
  const range = document.createRange();
  range.selectNodeContents(text);
  return [...range.getClientRects()].some(
    (line) => x >= line.left - TEXT_REACH_PX && x <= line.right + TEXT_REACH_PX && y >= line.top - TEXT_REACH_PX && y <= line.bottom + TEXT_REACH_PX,
  );
}

export function isElementId(value: string): value is ElementId {
  return ["slide", "question", "title", "text", "picture", "video", "sound", "timer", "explained"].includes(value) || /^(answer|item)-\d+$/.test(value);
}
