// Text that would not fit its box on the stage is drawn smaller, down to a
// floor: a long question or answer is never cut off by its tile or
// pushed off the stage. The projector, the editor's canvas and thumbnails
// draw slides with the same code, so the author sees what the room will.

import { useLayoutEffect, type RefObject } from "react";

/** The smallest share of its size a text is drawn at to fit. */
export const FIT_FLOOR = 0.6;

/** How much smaller each try draws the text. */
const FIT_STEP = 0.05;

/**
 * The largest scale from 1 down in steps of `FIT_STEP` at which nothing
 * `overflows`; `FIT_FLOOR` when even that does not fit.
 */
export function fitScale(overflows: (scale: number) => boolean): number {
  for (let step = 0; ; step += 1) {
    const scale = Math.round((1 - step * FIT_STEP) * 100) / 100;
    if (scale <= FIT_FLOOR || !overflows(scale)) return Math.max(scale, FIT_FLOOR);
  }
}

/**
 * How far past its box, as a share of its font size, a box's bare text may
 * reach and still count as fitting: a font's letters reach past a tight
 * line box (an 80px title with a line height of 1.1 by 4 pixels in
 * Classic's font, by 20 in Sunset's), while a line that does not fit is a
 * whole line taller.
 */
const GLYPH_OVERHANG = 0.3;

/**
 * How far past its box at a side, as a share of its font size, a text may
 * reach and still count as fitting: an italic letter's overhang, not a
 * word that does not fit.
 */
const SIDE_OVERHANG = 0.1;

/** A box measured for `overflowsBox`; its sides only where they are measured. */
export interface FitBox {
  scrollHeight: number;
  clientHeight: number;
  fontSizePx: number;
  scrollWidth?: number;
  clientWidth?: number;
  paddingLeft?: number;
  paddingRight?: number;
}

/** Where a part laid out in a box starts and ends, in pixels from the top (and left) of the box's padding. */
export interface BoxPart {
  top: number;
  bottom: number;
  left?: number;
  right?: number;
}

/**
 * Whether a box's content does not fit it. A box whose content is laid
 * out in `parts` (an answer's text in its tile) overflows when one of them
 * reaches past its top or bottom, as their boxes hold whole lines, or past
 * its padding at a side; a box of bare text (a title) when its content is
 * taller than the box by more than its letters' overhang (`GLYPH_OVERHANG`)
 * or wider by more than `SIDE_OVERHANG`. A text is measured with its words
 * kept whole (`useFitText`), so a word wider than its box counts.
 */
export function overflowsBox(box: FitBox, parts: readonly BoxPart[] = []): boolean {
  const side = Math.max(1, SIDE_OVERHANG * box.fontSizePx);
  if (parts.length > 0) {
    const { clientWidth, paddingLeft = 0, paddingRight = 0 } = box;
    return parts.some(
      (part) =>
        part.top < -1 ||
        part.bottom > box.clientHeight + 1 ||
        (part.left !== undefined && part.left < paddingLeft - side) ||
        (part.right !== undefined && clientWidth !== undefined && part.right > clientWidth - paddingRight + side),
    );
  }
  const wider = box.scrollWidth !== undefined && box.clientWidth !== undefined && box.scrollWidth > box.clientWidth + side;
  return wider || box.scrollHeight > box.clientHeight + Math.max(1, GLYPH_OVERHANG * box.fontSizePx);
}

/** Whether `element`'s content does not fit its box (`overflowsBox`); parts placed over it do not count. */
function tallerThanBox(element: Element): boolean {
  const style = getComputedStyle(element);
  const parts = [...element.children]
    .filter((part): part is HTMLElement => part instanceof HTMLElement && part.offsetParent === element && getComputedStyle(part).position !== "absolute")
    .map((part) => ({
      top: part.offsetTop,
      bottom: part.offsetTop + part.offsetHeight,
      left: part.offsetLeft,
      right: part.offsetLeft + Math.max(part.offsetWidth, part.scrollWidth),
    }));
  return overflowsBox(
    {
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
      fontSizePx: parseFloat(style.fontSize) || 0,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      paddingLeft: parseFloat(style.paddingLeft) || 0,
      paddingRight: parseFloat(style.paddingRight) || 0,
    },
    parts,
  );
}

/**
 * Whether a part of `screen` laid out in its flow ends below its padding.
 * Parts placed over it (the buzz bar, which slides in from below) and
 * transforms (a right answer drawn larger) do not count.
 */
function pastScreen(screen: HTMLElement): boolean {
  const bottom = screen.clientHeight - parseFloat(getComputedStyle(screen).paddingBottom);
  return [...screen.children].some(
    (part) => part instanceof HTMLElement && getComputedStyle(part).position !== "absolute" && part.offsetTop + part.offsetHeight > bottom + 1,
  );
}

/**
 * Sets `--fit` on the screen `screen` refers to: the scale its texts are
 * drawn at (slide.css multiplies their sizes by it) so that the screen and
 * every one of its `boxes` (a selector) hold their content, in height and
 * with every word whole in width; only at the floor may a word break. Measured again
 * when `content` changes and once a font has loaded.
 */
export function useFitText(screen: RefObject<HTMLElement | null>, boxes: string, content: string) {
  useLayoutEffect(() => {
    const element = screen.current;
    if (!element) return;
    const fit = () => {
      // Measured with words kept whole (slide.css, `.fitting`): a text that would fit only by breaking a word is drawn smaller first.
      element.classList.add("fitting");
      const scale = fitScale((tried) => {
        element.style.setProperty("--fit", String(tried));
        return pastScreen(element) || [...element.querySelectorAll(boxes)].some(tallerThanBox);
      });
      element.style.setProperty("--fit", String(scale));
      element.classList.remove("fitting");
    };
    fit();
    document.fonts?.addEventListener("loadingdone", fit);
    return () => document.fonts?.removeEventListener("loadingdone", fit);
  }, [screen, boxes, content]);
}
