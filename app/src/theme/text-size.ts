// How large a slide's texts are drawn, for the editor to show a text's size
// as a share of a slide's normal text: a heading drawn twice as large as
// the text under it reads 200 %, whatever share of its own theme size the
// quiz file stores (`TextStyle.size`, a percentage of the size slide.css
// gives that text). And the heading levels the editor offers, as in
// Markdown: normal text and headings 1 to 4.

import { MAX_TEXT_SIZE, MIN_TEXT_SIZE } from "../bindings/Constants";
import type { TextStyle } from "../types";

/**
 * The size, in stage pixels, at which slide.css draws each text at its
 * theme's size (a test reads it there): a title, a smaller one (the end of
 * a round, the podium), a question, one with a picture or a video, a text,
 * an explanation and an answer.
 */
export const TEXT_PX = {
  title: 110,
  smallTitle: 80,
  question: 66,
  mediaQuestion: 56,
  text: 48,
  explanation: 50,
  answer: 52,
} as const;

/** A text as slide.css draws it, by its size. */
export type TextSizing = keyof typeof TEXT_PX;

/** A slide's normal text, the 100 % every text's size is shown as a share of. */
export const NORMAL_TEXT_PX = TEXT_PX.text;

/**
 * The size a text stored at `size` percent of its theme size is drawn at,
 * as a share of the normal text: the round one (a multiple of 5) that is
 * stored as the same, where there is one, so what was typed or a level
 * set reads back as it was (200 % on a title is stored as 87 %, which is
 * 199.4 %).
 */
export function shownSize(size: number | undefined, sizing: TextSizing): number {
  const stored = size ?? 100;
  const exact = (stored * TEXT_PX[sizing]) / NORMAL_TEXT_PX;
  const round = Math.round(exact / 5) * 5;
  const shown = (storedSize(round, sizing) ?? 100) === stored ? round : Math.round(exact);
  // Within the range the size box offers, at the stored limits too.
  const { min, max } = shownRange(sizing);
  return Math.min(max, Math.max(min, shown));
}

/** The size a text is stored at to be drawn `shown` percent of the normal text, within what a quiz file holds; undefined for its theme size. */
export function storedSize(shown: number, sizing: TextSizing): number | undefined {
  const size = Math.min(MAX_TEXT_SIZE, Math.max(MIN_TEXT_SIZE, Math.round((shown * NORMAL_TEXT_PX) / TEXT_PX[sizing])));
  return size === 100 ? undefined : size;
}

/**
 * The sizes the size box offers for a text, as shares of the normal text:
 * the multiples of 5 within what a quiz file holds, so its arrows step by
 * 5 from round values and each step changes the size.
 */
export function shownRange(sizing: TextSizing): { min: number; max: number } {
  return {
    min: Math.ceil((MIN_TEXT_SIZE * TEXT_PX[sizing]) / NORMAL_TEXT_PX / 5) * 5,
    max: Math.floor((MAX_TEXT_SIZE * TEXT_PX[sizing]) / NORMAL_TEXT_PX / 5) * 5,
  };
}

/** A text's level, as in Markdown: normal text, or a heading. */
export type TextLevel = "normal" | "h1" | "h2" | "h3" | "h4";

/** Each level's size, as a share of the normal text, and whether it is bold. */
export const TEXT_LEVELS: Record<TextLevel, { shown: number; bold: boolean }> = {
  h1: { shown: 200, bold: true },
  h2: { shown: 160, bold: true },
  h3: { shown: 130, bold: true },
  h4: { shown: 115, bold: true },
  normal: { shown: 100, bold: false },
};

/** Whether a text drawn as `sizing` can be made `level`: its size is in the range a quiz file holds. */
export function levelFits(level: TextLevel, sizing: TextSizing): boolean {
  const { min, max } = shownRange(sizing);
  return TEXT_LEVELS[level].shown >= min && TEXT_LEVELS[level].shown <= max;
}

/** What setting `level` on a text drawn as `sizing` changes: its size and bold. */
export function levelStyle(level: TextLevel, sizing: TextSizing, themeBold: boolean): Pick<TextStyle, "size" | "bold"> {
  const { bold } = TEXT_LEVELS[level];
  return { size: storedSize(TEXT_LEVELS[level].shown, sizing), bold: bold === themeBold ? undefined : bold };
}

/**
 * The level a text's own style makes it: "theme" while it keeps its
 * theme's size and weight, "custom" for a size or weight no level has.
 */
export function levelOf(style: TextStyle | undefined, sizing: TextSizing, themeBold: boolean): TextLevel | "theme" | "custom" {
  if (style?.size === undefined && style?.bold === undefined) return "theme";
  const bold = style.bold ?? themeBold;
  const size = style.size ?? 100;
  const level = (Object.keys(TEXT_LEVELS) as TextLevel[]).find(
    (level) => levelFits(level, sizing) && TEXT_LEVELS[level].bold === bold && (storedSize(TEXT_LEVELS[level].shown, sizing) ?? 100) === size,
  );
  return level ?? "custom";
}
