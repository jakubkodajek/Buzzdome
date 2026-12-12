// The quiz's pronunciation list (`Quiz.pronunciations`): words the voice
// reads wrongly, such as foreign names, and how to say them instead. Every
// text the voice reads goes through `pronounce` (`read-aloud.ts`), so the
// list applies to titles, questions, answers and info slides alike.
//
// Matching: a whole word or phrase only (no letter or digit right before or
// after it, so "Connery" is not found inside "Conneryho"), ignoring case
// but not accents ("Dvořák" is not "Dvorak", which sounds different), any
// run of spaces in a phrase matching any other. Where two entries could
// start at one place the longest wins, and each place is replaced once:
// what an entry puts in is never matched again. An inflected form needs an
// entry of its own.

import type { Pronunciation } from "../types";

/** One pass over a text for a whole list: the pattern of every entry, longest first, and what each says. */
interface Matcher {
  pattern: RegExp;
  /** The entry each capture group of `pattern` stands for, by its index in the list. */
  entries: number[];
}

const matchers = new WeakMap<readonly Pronunciation[], Matcher | null>();

/** Whether `entry` says anything in place of its word: a word and a way to say it, neither blank. */
export function pronounces(entry: Pronunciation): boolean {
  return entry.word.trim() !== "" && entry.sayAs.trim() !== "";
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The word as the pattern finds it: its spaces any run of spaces. */
function wordPattern(word: string): string {
  return word.normalize("NFC").trim().split(/\s+/u).map(escaped).join("\\s+");
}

function matcherOf(dictionary: readonly Pronunciation[]): Matcher | null {
  const cached = matchers.get(dictionary);
  if (cached !== undefined) return cached;
  // Longest first, so "Sean Connery" is found before "Connery"; the first of two alike wins.
  const used = dictionary
    .map((entry, index) => ({ entry, index, length: entry.word.trim().length }))
    .filter(({ entry }) => pronounces(entry))
    .sort((a, b) => b.length - a.length || a.index - b.index);
  const matcher =
    used.length === 0
      ? null
      : {
          pattern: new RegExp(`(?<![\\p{L}\\p{N}])(?:${used.map(({ entry }) => `(${wordPattern(entry.word)})`).join("|")})(?![\\p{L}\\p{N}])`, "giu"),
          entries: used.map(({ index }) => index),
        };
  matchers.set(dictionary, matcher);
  return matcher;
}

/** The entry of `dictionary` a match of its matcher found: the one whose group took part. */
function entryOf(matcher: Matcher, groups: readonly (string | undefined)[]): number {
  const group = groups.findIndex((found) => found !== undefined);
  return matcher.entries[group];
}

/** `text` as the voice is to say it: each word of `dictionary` found in it said as its `sayAs`, written as it stands. */
export function pronounce(text: string, dictionary: readonly Pronunciation[]): string {
  const matcher = matcherOf(dictionary);
  if (!matcher || text === "") return text;
  return text.normalize("NFC").replace(matcher.pattern, (...args: unknown[]) => {
    const groups = args.slice(1, 1 + matcher.entries.length) as (string | undefined)[];
    return dictionary[entryOf(matcher, groups)].sayAs.trim();
  });
}

/**
 * How many times each entry of `dictionary` is found in `texts`, as
 * `pronounce` finds them (a place counts for the longest entry there), by
 * its index in the list. An entry that says nothing yet counts as if it did,
 * so the quizmaster sees a word is found before writing how to say it.
 */
export function occurrences(texts: readonly string[], dictionary: readonly Pronunciation[]): number[] {
  const counted = dictionary.map((entry) => (entry.word.trim() === "" ? entry : { ...entry, sayAs: entry.sayAs.trim() || entry.word }));
  const matcher = matcherOf(counted);
  const counts = dictionary.map(() => 0);
  if (!matcher) return counts;
  for (const text of texts) {
    for (const match of text.normalize("NFC").matchAll(matcher.pattern)) counts[entryOf(matcher, match.slice(1))]++;
  }
  return counts;
}
