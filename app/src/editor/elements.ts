// The parts of a slide the editor can select, as marked by `data-element`
// in the slide screens (host/SlideScreen.tsx, slide-media.tsx).

import { takesLayout } from "../host/layout";
import { hasTitle } from "../quiz";
import type { Slide, SlidePart } from "../types";

/**
 * A part of a slide, an answer by its place, or an object of the slide's
 * free layout by its place there (`item-<place>`, a picture or a text
 * box); "explained" is an explanation's question, selectable in a free
 * layout only.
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
      return slide.type === "explanation" && slide.layout !== undefined;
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

function isElementId(value: string): value is ElementId {
  return ["slide", "question", "title", "text", "picture", "video", "sound", "timer", "explained"].includes(value) || /^(answer|item)-\d+$/.test(value);
}
