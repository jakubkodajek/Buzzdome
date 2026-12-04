// Which slides are selected, and the edits that act on all of them: pure,
// so the rules for clicks with Ctrl and Shift are tested without a screen.

import { hasElement, type ElementId } from "./elements";
import { FIXED_ITEMS, type FixedItem } from "./fixed-items";
import type { Edit } from "./history";
import type { Slide } from "../types";

/**
 * The selected slides. `id` is the one shown on the canvas, kept by id so
 * it stays selected as slides move; `index` is the fallback once it is
 * gone. `others` are selected with it (Ctrl or Shift click), `anchor` is
 * where a Shift click's range starts.
 */
export interface SlideSelection {
  kind: "slides";
  id: string | null;
  index: number;
  element: ElementId;
  others: readonly string[];
  anchor: string | null;
}

/**
 * A fixed item of the list (the welcome screen, the registration) selected
 * in place of any slide; `index` keeps the place of the slide selected
 * before, which a view without the fixed items shows instead.
 */
export interface FixedSelection {
  kind: "fixed";
  item: FixedItem;
  index: number;
}

export type Selection = SlideSelection | FixedSelection;

export const FIRST: SlideSelection = { kind: "slides", id: null, index: 0, element: "slide", others: [], anchor: null };

/** What a selection selects in a quiz's slides as they are now. */
export interface ResolvedSelection {
  /** The fixed item shown in place of a slide, else null. */
  fixed: FixedItem | null;
  /** The place of the slide on the canvas; -1 without slides or while a fixed item is shown. */
  index: number;
  /** The slide on the canvas. */
  slide: Slide | null;
  /** The ids of the selected slides in the quiz's order, the one on the canvas always among them. */
  selected: string[];
  /** The selected slides, the one on the canvas first. */
  selectedSlides: Slide[];
  /** The selected part of the slide on the canvas; the slide when several are selected. */
  element: ElementId;
}

/**
 * What `selection` selects in `slides`, where the list shows the fixed
 * items or not (`fixedShown`). The slide shown is always selected: the one
 * kept by id, else (gone, or none yet) the one at the kept place.
 */
export function resolveSelection(selection: Selection, slides: Slide[], fixedShown: boolean): ResolvedSelection {
  if (selection.kind === "fixed" && fixedShown) {
    return { fixed: selection.item, index: -1, slide: null, selected: [], selectedSlides: [], element: "slide" };
  }
  const held = slidesOf(selection);
  const found = held.id === null ? -1 : slides.findIndex((s) => s.id === held.id);
  const index = slides.length === 0 ? -1 : found >= 0 ? found : Math.max(0, Math.min(held.index, slides.length - 1));
  const slide = slides[index] ?? null;
  const ids = new Set([...held.others, ...(slide ? [slide.id] : [])]);
  const selected = slides.filter((s) => ids.has(s.id)).map((s) => s.id);
  const selectedSlides = slide ? [slide, ...slides.filter((s) => s !== slide && ids.has(s.id))] : [];
  const element = slide && selected.length <= 1 && hasElement(slide, held.element) ? held.element : "slide";
  return { fixed: null, index, slide, selected, selectedSlides, element };
}

/** The selection as slides: a fixed item's selects none, its place kept. */
function slidesOf(selection: Selection): SlideSelection {
  return selection.kind === "slides" ? selection : { ...FIRST, index: selection.index };
}

/** Only the slide at `index` (or the part of it). */
export function selectOne(slides: Slide[], index: number, element: ElementId = "slide"): SlideSelection {
  const id = slides[index]?.id ?? null;
  return { kind: "slides", id, index, element, others: [], anchor: id };
}

/** The slides `ids`, the first (at `index`) on the canvas. */
export function selectIds(ids: string[], index: number): SlideSelection {
  const [id = null, ...others] = ids;
  return { kind: "slides", id, index, element: "slide", others, anchor: id };
}

/**
 * The fixed item `item` alone, no slide with it; the place of the slide
 * shown is kept (where it is now, after any move), so the slide list stays
 * where it was.
 */
export function selectFixed(selection: Selection, slides: Slide[], item: FixedItem): FixedSelection {
  const { index } = resolveSelection(selection, slides, false);
  return { kind: "fixed", item, index: index < 0 ? selection.index : index };
}

/**
 * The selection as a list that shows the fixed items or not (`fixedShown`)
 * has it: a fixed item's, where the list has none, is the slide at its place.
 */
export function asShown(selection: Selection, slides: Slide[], fixedShown: boolean): Selection {
  return selection.kind === "fixed" && !fixedShown ? selectOne(slides, selection.index) : selection;
}

/**
 * `part` of the slide at `index` alone; the selection as it is while a
 * fixed item is shown (`selection` as `asShown` gives it) or no slide is,
 * so nothing is left selected then.
 */
export function selectPartOf(selection: Selection, slides: Slide[], index: number, part: ElementId): Selection {
  if (selection.kind === "fixed" || slides[index] === undefined) return selection;
  return selectOne(slides, index, part);
}

/** One item of the list in its order: a fixed item, or the slide at a place. */
type ListItem = { fixed: FixedItem } | { slide: number };

/** The list's items in order: the fixed items (where shown), then the slides. */
function listItems(slides: Slide[], fixedShown: boolean): ListItem[] {
  return [...(fixedShown ? FIXED_ITEMS.map((fixed) => ({ fixed })) : []), ...slides.map((_, slide) => ({ slide }))];
}

/** The list item at `to` selected, or null when it is `from` or there is none. */
function goTo(selection: Selection, slides: Slide[], fixedShown: boolean, from: number, to: number): Selection | null {
  const item = listItems(slides, fixedShown)[to];
  if (item === undefined || to === from) return null;
  return "fixed" in item ? selectFixed(selection, slides, item.fixed) : selectOne(slides, item.slide);
}

/** The place of what is selected in the list's order; -1 for nothing. */
function placeIn(selection: Selection, slides: Slide[], fixedShown: boolean): number {
  const { fixed, index } = resolveSelection(selection, slides, fixedShown);
  if (fixed !== null) return FIXED_ITEMS.indexOf(fixed);
  return index < 0 ? -1 : index + (fixedShown ? FIXED_ITEMS.length : 0);
}

/** The item before (-1) or after (1) the one selected in the list's order; null at its end. */
export function step(selection: Selection, slides: Slide[], direction: -1 | 1, fixedShown: boolean): Selection | null {
  const from = placeIn(selection, slides, fixedShown);
  return from < 0 && direction < 0 ? null : goTo(selection, slides, fixedShown, from, from + direction);
}

/** The list's first item; null when it is selected. */
export function firstItem(selection: Selection, slides: Slide[], fixedShown: boolean): Selection | null {
  return goTo(selection, slides, fixedShown, placeIn(selection, slides, fixedShown), 0);
}

/** The list's last item; null when it is selected. */
export function lastItem(selection: Selection, slides: Slide[], fixedShown: boolean): Selection | null {
  return goTo(selection, slides, fixedShown, placeIn(selection, slides, fixedShown), listItems(slides, fixedShown).length - 1);
}

/**
 * A click on the slide at `index` in the list: alone; with Ctrl added to
 * the selection or taken out of it; with Shift every slide from the anchor
 * to it (with Ctrl and Shift, added to what is selected).
 */
export function clickSlide(selection: Selection, slides: Slide[], index: number, keys: { ctrl: boolean; shift: boolean }): Selection {
  const clicked = slides[index]?.id;
  if (clicked === undefined) return selection;
  // The slide shown counts as selected even before it was clicked; a fixed item selects none.
  const { selected, slide } = resolveSelection(selection, slides, true);
  const shown = slide?.id ?? null;
  const anchor = selection.kind === "slides" ? (selection.anchor ?? shown) : null;
  if (keys.shift) {
    const from = slides.findIndex((s) => s.id === anchor);
    const [low, high] = from < 0 ? [index, index] : [Math.min(from, index), Math.max(from, index)];
    const range = slides.slice(low, high + 1).map((s) => s.id);
    const ids = keys.ctrl ? [...selected, ...range] : range;
    return { kind: "slides", id: clicked, index, element: "slide", others: unique(ids).filter((id) => id !== clicked), anchor };
  }
  if (!keys.ctrl) return selectOne(slides, index);
  if (!selected.includes(clicked)) {
    return { kind: "slides", id: clicked, index, element: "slide", others: selected, anchor: clicked };
  }
  const rest = selected.filter((id) => id !== clicked);
  // The last selected slide stays selected.
  if (rest.length === 0) return selection;
  if (clicked !== shown) return { ...slidesOf(selection), id: shown, others: rest.filter((id) => id !== shown) };
  const next = rest[rest.length - 1];
  return { kind: "slides", id: next, index: slides.findIndex((s) => s.id === next), element: "slide", others: rest.slice(0, -1), anchor: next };
}

/** Every slide, the one on the canvas kept. */
export function selectAll(selection: Selection, slides: Slide[], index: number): Selection {
  const id = slides[index]?.id ?? null;
  const anchor = selection.kind === "slides" ? (selection.anchor ?? id) : id;
  return { kind: "slides", id, index, element: "slide", others: slides.map((slide) => slide.id).filter((other) => other !== id), anchor };
}

/** Where copies of the slides `ids` go: after the last of them; null without one. */
export function afterLast(slides: Slide[], ids: readonly string[]): number | null {
  const at = positions(slides, ids);
  return at.length === 0 ? null : at[at.length - 1] + 1;
}

/** The positions of `ids` in `slides`, in order. */
export function positions(slides: Slide[], ids: readonly string[]): number[] {
  return slides.flatMap((slide, i) => (ids.includes(slide.id) ? [i] : []));
}

/** Removes the slides at `indices`, as one change. */
export function removeSlides(indices: number[]): Edit {
  return { type: "batch", edits: [...indices].sort((a, b) => b - a).map((index) => ({ type: "removeSlide", index })) };
}

/** Inserts `inserted` at `at` in order, as one change. */
export function insertSlides(inserted: Slide[], at: number): Edit {
  return { type: "batch", edits: inserted.map((slide, i) => ({ type: "insertSlide", index: at + i, slide })) };
}

/**
 * Moves the slides `ids` together into the gap before slide `gap` (the
 * end when it is the count), in their order, as one change; null when
 * they are there already.
 */
export function moveToGap(slides: Slide[], ids: readonly string[], gap: number): Edit | null {
  const order = slides.map((slide) => slide.id);
  const moving = order.filter((id) => ids.includes(id));
  const staying = order.filter((id) => !ids.includes(id));
  // Where the first of them goes once they are out of the list.
  const start = gap - order.slice(0, gap).filter((id) => ids.includes(id)).length;
  const wanted = [...staying.slice(0, start), ...moving, ...staying.slice(start)];
  // Front to back, each place gets its slide from further down.
  const edits: Edit[] = [];
  wanted.forEach((id, to) => {
    const from = order.indexOf(id);
    if (from === to) return;
    order.splice(from, 1);
    order.splice(to, 0, id);
    edits.push({ type: "moveSlide", from, to });
  });
  return edits.length > 0 ? { type: "batch", edits } : null;
}

/** Moves the slides `ids` one place up or down each, as one change; null when one is at the end already. */
export function moveByOne(slides: Slide[], ids: readonly string[], direction: -1 | 1): Edit | null {
  const indices = positions(slides, ids);
  if (indices.length === 0 || (direction < 0 ? indices[0] === 0 : indices[indices.length - 1] === slides.length - 1)) return null;
  const ordered = direction < 0 ? indices : [...indices].reverse();
  return { type: "batch", edits: ordered.map((from) => ({ type: "moveSlide", from, to: from + direction })) };
}

function unique(ids: string[]): string[] {
  return [...new Set(ids)];
}
