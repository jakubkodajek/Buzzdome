// The fonts the font picker offers: the installed ones, read once per run,
// with the quiz's most used and popular ones at the top.

import { useEffect } from "react";
import { api } from "../api";
import { createStore, useStore } from "../store";
import type { Quiz, TextStyle } from "../types";

/** Fonts most computers have, offered when the installed ones cannot be listed. */
export const COMMON_FONTS: readonly string[] = ["Arial", "Courier New", "Georgia", "Tahoma", "Times New Roman", "Trebuchet MS", "Verdana"];

const installed = createStore<readonly string[] | null>(null);
let asked = false;

/** The installed fonts, empty until they are read. */
export function useInstalledFonts(): readonly string[] {
  const fonts = useStore(installed);
  useEffect(() => {
    if (asked) return;
    asked = true;
    api.installedFonts().then(
      (names) => installed.set(names.length > 0 ? names : COMMON_FONTS),
      (error: unknown) => {
        console.error("installed fonts:", error);
        installed.set(COMMON_FONTS);
      },
    );
  }, []);
  return fonts ?? [];
}

/**
 * Fonts often used on slides (common convention, not measured), offered
 * at the top of the list where this computer has them.
 */
export const POPULAR_FONTS: readonly string[] = [
  "Arial",
  "Calibri",
  "Segoe UI",
  "Verdana",
  "Tahoma",
  "Trebuchet MS",
  "Georgia",
  "Times New Roman",
  "Roboto",
  "Open Sans",
  "Montserrat",
  "Helvetica",
  "Impact",
];

/** How many fonts the list offers at its top. */
const MOST_USED = 8;

/** The fonts the open quiz's slides use, most used first (`fontsOfQuiz`). */
export const quizFonts = createStore<readonly string[]>([]);

/** The fonts the slides and categories of `quiz` set for their texts and text boxes, the most used first. */
export function fontsOfQuiz(quiz: Quiz | null): string[] {
  const counts = new Map<string, number>();
  const count = (style: TextStyle | undefined) => {
    if (style?.font) counts.set(style.font, (counts.get(style.font) ?? 0) + 1);
  };
  // The slides' looks and their categories' (a category's look applies to its slides).
  for (const owner of [...(quiz?.slides ?? []), ...(quiz?.categories ?? [])]) {
    count(owner.style?.headline);
    count(owner.style?.text);
    count(owner.style?.answers);
  }
  for (const slide of quiz?.slides ?? []) for (const item of slide.layout ?? []) if (item.kind === "text") count(item.style);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([font]) => font);
}

/**
 * The fonts offered at the top of the list: the ones the quiz uses most,
 * then popular ones, each only where this computer has it.
 */
export function mostUsedFonts(used: readonly string[], installedFonts: readonly string[]): string[] {
  const has = new Set(installedFonts);
  return [...new Set([...used, ...POPULAR_FONTS])].filter((font) => has.has(font)).slice(0, MOST_USED);
}
