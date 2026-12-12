// A slide's free layout as the stage draws it (quiz-core layout.rs): its
// parts in their frames and its own pictures and text boxes, back to
// front. A slide without one is drawn as its type lays it out.

import { MIN_FRAME_SIDE, SLIDE_PARTS, STAGE_HEIGHT, STAGE_WIDTH } from "../bindings/Constants";
import type { Frame, ItemContent, LayoutItem, QuizSettings, Slide, SlidePart, SlideType, TextStyle } from "../types";

/** An object of a free layout as it is drawn; `item` is its place in `Slide.layout`, null for a part the layout leaves out. */
export type PlacedObject =
  | { kind: "part"; part: SlidePart; frame: Frame; item: number | null }
  | { kind: "picture"; file: string; frame: Frame; item: number }
  | { kind: "text"; text: string; style: TextStyle | undefined; frame: Frame; item: number };

/** The parts a slide of `type` draws, each with where a free layout that leaves it out draws it (`SlideType::parts`). */
export function partsOf(type: SlideType): readonly { part: SlidePart; frame: Frame }[] {
  return SLIDE_PARTS[type];
}

/** Whether a slide of `type` can have a free layout: a ranking cannot. */
export function takesLayout(type: SlideType): boolean {
  return partsOf(type).length > 0;
}

/** The frame of an object of a layout. */
export function frameOf({ x, y, w, h }: Frame): Frame {
  return { x, y, w, h };
}

/**
 * What a slide's free layout draws, back to front; null for a slide
 * without one. As quiz-core reads it: a part its type does not draw, or
 * listed again, is not drawn; a part the layout leaves out is drawn
 * behind the rest in its default frame.
 */
export function placedObjects(slide: Slide): PlacedObject[] | null {
  if (!slide.layout || !takesLayout(slide.type)) return null;
  const parts = partsOf(slide.type);
  const drawn = new Set<SlidePart>();
  const listed = slide.layout.flatMap((item, i): PlacedObject[] => {
    const frame = frameOf(item);
    switch (item.kind) {
      case "part":
        if (drawn.has(item.part) || !parts.some((p) => p.part === item.part)) return [];
        drawn.add(item.part);
        return [{ kind: "part", part: item.part, frame, item: i }];
      case "picture":
        return [{ kind: "picture", file: item.file, frame, item: i }];
      case "text":
        return [{ kind: "text", text: item.text, style: item.style, frame, item: i }];
    }
  });
  const missing = parts.filter((p) => !drawn.has(p.part)).map((p): PlacedObject => ({ kind: "part", part: p.part, frame: p.frame, item: null }));
  return [...missing, ...listed];
}

/**
 * `frame` with each value rounded and within its range, as quiz-core reads
 * a frame (`Frame::clamped`): at least `MIN_FRAME_SIDE` wide and high, at
 * most the stage, and that much of it on the stage.
 */
export function clampFrame({ x, y, w, h }: Frame): Frame {
  const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, Math.round(value)));
  const width = clamp(w, MIN_FRAME_SIDE, STAGE_WIDTH);
  const height = clamp(h, MIN_FRAME_SIDE, STAGE_HEIGHT);
  return { x: clamp(x, MIN_FRAME_SIDE - width, STAGE_WIDTH - MIN_FRAME_SIDE), y: clamp(y, MIN_FRAME_SIDE - height, STAGE_HEIGHT - MIN_FRAME_SIDE), w: width, h: height };
}

/** A layout item of `frame` and what it is. */
export function layoutItem(frame: Frame, content: ItemContent): LayoutItem {
  return { ...clampFrame(frame), ...content };
}

/**
 * The part of a slide the editor selects for `part` (its `data-element`):
 * the picture or the video for its media, the first answer for its
 * answers.
 */
export function partElement(slide: Slide, part: SlidePart): string {
  switch (part) {
    case "media":
      return slide.video ? "video" : "picture";
    case "answers":
      return "answer-0";
    default:
      return part;
  }
}

/** How high the buzz bar of a fastest-finger question is (`.buzz-bar` in slide.css). */
export const BUZZ_BAR_HEIGHT = 150;
/** How high the joker strip is (`.joker-strip` in slide.css). */
export const JOKER_STRIP_HEIGHT = 96;
/** The room kept between a bar at the stage's foot and the answers above it (`.bar-room`, `.joker-room` in slide.css). */
export const FOOT_GAP = 20;

/**
 * The band at the stage's foot that a bar slides into on a question:
 * the buzz bar of a fastest-finger question, else the joker strip when
 * `jokers` (a joker is on, or in the editor, the quiz gives jokers).
 * Null for a slide no bar comes over.
 */
export function footBand(slide: Slide, jokers: boolean): Frame | null {
  if (slide.type !== "question") return null;
  const height = slide.mode === "fastestFinger" ? BUZZ_BAR_HEIGHT : jokers ? JOKER_STRIP_HEIGHT : null;
  return height === null ? null : { x: 0, y: STAGE_HEIGHT - height, w: STAGE_WIDTH, h: height };
}

/**
 * The band of a slide where the editor and its canvas keep the answers
 * clear: the buzz bar's on a fastest-finger question, else the joker
 * strip's when the quiz gives jokers, as it may come in the show.
 */
export function editorBand(slide: Slide, settings: QuizSettings): Frame | null {
  return footBand(slide, settings.jokers > 0);
}

/** The line a question's answers end at above `band`: its top less the gap. */
export function bandLimit(band: Frame): number {
  return band.y - FOOT_GAP;
}

/**
 * `frame` kept clear of `band` and the gap above it: cut at the gap when
 * it keeps most of its height there (and no less than `MIN_FRAME_SIDE`),
 * else lifted (and cut only where the stage's top stops it).
 */
export function clearOfBand(frame: Frame, band: Frame | null): Frame {
  if (!band) return frame;
  const limit = bandLimit(band);
  if (frame.y + frame.h <= limit) return frame;
  if (limit - frame.y >= Math.max(frame.h / 2, MIN_FRAME_SIDE)) return { ...frame, h: limit - frame.y };
  const y = Math.max(0, limit - frame.h);
  return { ...frame, y, h: limit - y };
}

/** `objects` with a question's answers kept clear of `band` (`clearOfBand`), so the bar never covers them. */
export function answersClearOf(objects: PlacedObject[], band: Frame | null): PlacedObject[] {
  if (!band) return objects;
  return objects.map((object) => (object.kind === "part" && object.part === "answers" ? { ...object, frame: clearOfBand(object.frame, band) } : object));
}

/**
 * `frame` as the pointer or a key moves (or, `resizing`, resizes) the
 * answers on a question: it stops at `band`'s limit rather than going
 * into the band (`bandLimit`), so what is placed is what is drawn.
 */
export function heldAboveBand(frame: Frame, band: Frame | null, resizing: boolean): Frame {
  if (!band) return frame;
  const limit = bandLimit(band);
  if (frame.y + frame.h <= limit) return frame;
  if (resizing) return { ...frame, h: Math.max(MIN_FRAME_SIDE, limit - frame.y) };
  return clearOfBand({ ...frame, y: Math.max(0, limit - frame.h) }, band);
}
