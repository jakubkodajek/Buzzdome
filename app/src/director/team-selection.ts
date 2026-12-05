import { MAX_POINTS } from "../bindings/Constants";
import type { BuzzerId } from "../types";

/** How a row was clicked: with Ctrl (Cmd) to add or take away one, with Shift for a range. */
export interface ClickKeys {
  toggle: boolean;
  range: boolean;
}

/**
 * The players selected after a click on `buzzer`'s row, in the table's
 * order `rows`: a plain click selects that row alone, or nothing when it
 * was the only one selected; Ctrl adds or takes away the row; Shift adds
 * the rows from the `anchor` (the row clicked last without Shift).
 */
export function clickSelection(selected: ReadonlySet<BuzzerId>, rows: readonly BuzzerId[], buzzer: BuzzerId, keys: ClickKeys, anchor: BuzzerId | null): Set<BuzzerId> {
  if (keys.range && anchor !== null && rows.includes(anchor)) {
    const next = new Set(keys.toggle ? selected : []);
    const [from, to] = [rows.indexOf(anchor), rows.indexOf(buzzer)].sort((a, b) => a - b);
    rows.slice(from, to + 1).forEach((id) => next.add(id));
    return next;
  }
  if (keys.toggle) {
    const next = new Set(selected);
    if (!next.delete(buzzer)) next.add(buzzer);
    return next;
  }
  return selected.size === 1 && selected.has(buzzer) ? new Set() : new Set([buzzer]);
}

/**
 * The largest buzzer number: a `BuzzerId` is a u16 in quiz-core. Written
 * here until quiz-core exports it to `bindings/Constants.ts`.
 */
export const MAX_BUZZER_ID = 65535;

/** A whole number typed in `text`, from `min` to `max` inclusive; else null (also for an empty text). */
export function typedWhole(text: string, min: number, max: number): number | null {
  const n = text.trim() === "" ? NaN : Number(text);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/**
 * The points typed for the selected players: a whole number other than 0,
 * at most `MAX_POINTS` either way (the most one question gives: a choice of
 * the UI that keeps it well within what the score change holds), else null.
 */
export function typedDelta(text: string): number | null {
  const n = typedWhole(text, -MAX_POINTS, MAX_POINTS);
  return n !== 0 ? n : null;
}

/** The buzzer number typed for a new player, or one to teach: a whole number from 1 to `MAX_BUZZER_ID`, else null. */
export function typedBuzzer(text: string): BuzzerId | null {
  return typedWhole(text, 1, MAX_BUZZER_ID);
}
