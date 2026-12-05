// Drawing with a theme (spec section 5.2). Themes are data: packages that
// Rust reads, fills in from their parents and hands over as `Theme`s
// (`list_themes`). This turns one into what a stage needs.

import type { CSSProperties } from "react";
import { DEFAULT_THEME_ID } from "../bindings/Constants";
import type { ColorKey, Corners, GameView, HeadingCase, ScreenKey, Theme } from "../types";
import { formatColor, parseColor } from "./color";
import { fontFamily } from "./fonts";

/**
 * The theme `id` among the installed `themes`; the default theme for an id
 * that is not installed, so a missing look never stops a show. Null only
 * before the themes are loaded.
 */
export function pickTheme(themes: readonly Theme[], id: string | null): Theme | null {
  return themes.find((theme) => theme.id === id) ?? themes.find((theme) => theme.id === DEFAULT_THEME_ID) ?? null;
}

/**
 * Whether the theme `id` (null: the default) is not among the loaded
 * `themes`, so the quiz shows in the default one (`pickTheme`). False
 * before the themes are loaded.
 */
export function isThemeMissing(themes: readonly Theme[], id: string | null): boolean {
  const wanted = id ?? DEFAULT_THEME_ID;
  return themes.length > 0 && !themes.some((theme) => theme.id === wanted);
}

/** The screen a game state shows, for its background. */
export function screenOf(view: GameView): ScreenKey {
  switch (view.phase.phase) {
    case "welcome":
    case "lobby":
      return "welcome";
    case "question":
      return view.phase.step === "revealed" ? "answer" : "question";
    case "explanation":
      return "answer";
    case "endOfRound":
      return "roundEnd";
    case "final":
      return "final";
    case "billboard":
      return "default";
  }
}

const WHITE = "#ffffff";
const BLACK = "#000000";
/** The text colours a stage picks from (`readableText`). */
const LIGHT_TEXT = WHITE;
const DARK_TEXT = "#1a1a1a";

const ANSWER_KEYS: readonly ColorKey[] = ["answerA", "answerB", "answerC", "answerD", "answerE", "answerF"];

/** What every rounded corner on the stage is multiplied by (slide.css). */
const ROUNDNESS: Record<Corners, string> = { round: "1", square: "0" };

/** The `text-transform` of the text in the heading font. */
const HEADING_CASE: Record<HeadingCase, string> = { asWritten: "none", uppercase: "uppercase" };

/**
 * The medals' colours, first to third place, for the leaderboard's top
 * rows and the podium. Themes have none of their own yet, so every look
 * shares these; the text on them is chosen to read (`readableText`).
 */
const MEDALS = ["#e5b80b", "#b9c2cf", "#c8803e"] as const;

/**
 * How much of a wrong answer's tile still shows at the reveal: little on a
 * dark stage, more on a light one, where a faded tile would melt into the
 * background. A theme with dark text is a light one. The tile fades toward
 * the stage (black on a dark one, white on a light one) under a veil
 * (slide.css), and its text takes a colour that reads on the faded tile.
 * With the answer chart the tiles fade less, so the chart reads on them.
 */
const DIM_DARK_STAGE = 0.3;
const DIM_LIGHT_STAGE = 0.85;
const DIM_WITH_CHART = 0.55;
/** A tile in a fill of the slide's own keeps this much of it, so the text colour chosen for that fill still reads. */
const DIM_OWN_FILL = 0.85;

/** Whether `theme`'s stage is a light one: its text is dark. */
function isLightStage(theme: Theme): boolean {
  return readableText(theme.colors.text) === LIGHT_TEXT;
}

/** How much of a wrong answer's tile shows at the reveal on `theme`'s stage, with the answer chart or without. */
function dimShare(theme: Theme, chart: boolean): number {
  const share = isLightStage(theme) ? DIM_LIGHT_STAGE : DIM_DARK_STAGE;
  return chart ? Math.max(DIM_WITH_CHART, share) : share;
}

/** An answer tile of `color` as it shows when faded at the reveal: mixed toward the stage (`dimShare`). */
export function dimmedAnswer(theme: Theme, color: string, chart: boolean): string {
  return mixColor(color, isLightStage(theme) ? WHITE : BLACK, 1 - dimShare(theme, chart));
}

/** The veil over a faded answer tile that leaves `share` of it showing, in the stage's colour (`dimmedAnswer`). */
function dimVeil(theme: Theme, share: number): string {
  return veilOf(isLightStage(theme) ? WHITE : BLACK, 1 - share);
}

/**
 * The sheens over the bars (the info panel's) and a leaderboard row
 * (`--theme-bar-sheen`, `--theme-tile-sheen`), as shares of white at their
 * top and of black at their bottom; a bar's has a sharper edge in the
 * middle. The info panel's boxes (the answers' count and the points) shade
 * the bar under them by `STAT_SHADE` (`--theme-stat`).
 */
const BAR_SHEEN = { top: 0.16, aboveMiddle: 0.04, belowMiddle: 0.1, bottom: 0.3 } as const;
const TILE_SHEEN = { top: 0.08, bottom: 0.25 } as const;
const STAT_SHADE = 0.35;

/** `color` showing `share` (0 to 1) of itself over what is under it. */
function veilOf(color: string, share: number): string {
  return withAlpha(color, Math.round(share * 255));
}

/** The bars' sheen as CSS, from `BAR_SHEEN`. */
const BAR_SHEEN_CSS = `linear-gradient(180deg, ${veilOf(WHITE, BAR_SHEEN.top)} 0%, ${veilOf(WHITE, BAR_SHEEN.aboveMiddle)} 48%, ${veilOf(BLACK, BAR_SHEEN.belowMiddle)} 52%, ${veilOf(BLACK, BAR_SHEEN.bottom)} 100%)`;
/** A leaderboard row's sheen as CSS, from `TILE_SHEEN`. */
const TILE_SHEEN_CSS = `linear-gradient(180deg, ${veilOf(WHITE, TILE_SHEEN.top)}, ${veilOf(BLACK, TILE_SHEEN.bottom)})`;

/** The colours of a bar at the top and bottom of its sheen: what a clock's seconds drawn on it must read on. */
export function barSurfaces(bar: string): string[] {
  return [mixColor(bar, WHITE, BAR_SHEEN.top), mixColor(bar, BLACK, BAR_SHEEN.bottom)];
}

/** The colours the info panel's boxes take over the bar's sheen, top and bottom: what their digits must read on. */
export function statSurfaces(bar: string): string[] {
  return [mixColor(bar, WHITE, BAR_SHEEN.top), mixColor(bar, BLACK, BAR_SHEEN.bottom)].map((sheen) => mixColor(sheen, BLACK, STAT_SHADE));
}

/** The colours of a leaderboard row of `tile` at the top and bottom of its sheen. */
export function tileSurfaces(tile: string): string[] {
  return [mixColor(tile, WHITE, TILE_SHEEN.top), mixColor(tile, BLACK, TILE_SHEEN.bottom)];
}

/** Fonts for text a theme font has no letters for. */
const FALLBACK_FONTS = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';

/** A theme font for `font-family`, followed by the fallback fonts. */
function fontStack(family: string): string {
  return `${JSON.stringify(family)}, ${FALLBACK_FONTS}`;
}

/**
 * The theme as CSS custom properties for a stage (slide.css). Text colours on
 * coloured areas are chosen here, so every theme stays readable.
 */
export function themeStyle(theme: Theme): CSSProperties {
  const { colors, fonts } = theme;
  const lightStage = isLightStage(theme);
  // Numbers are drawn in the accent wherever it reads on what is under them.
  const statNumber = readableAccent(colors.accent, ...statSurfaces(colors.bar));
  const tileNumber = readableAccent(colors.accent, ...tileSurfaces(colors.tile));
  // A clock's seconds in its last seconds, on the bar (hourglass, stopwatch) or a box on it (bar): the wrong answer's colour where it reads.
  const urgentDigits = readableAccent(colors.wrong, ...barSurfaces(colors.bar), ...statSurfaces(colors.bar));
  const accentGlow = withAlpha(colors.accent, 0x73);
  const vars: Record<string, string> = {
    "--theme-text": colors.text,
    "--theme-shadow": colors.shadow,
    "--theme-glow": colors.glow,
    "--theme-panel": colors.panel,
    "--theme-bar": colors.bar,
    "--theme-bar-sheen": BAR_SHEEN_CSS,
    "--theme-bar-edge": colors.barEdge,
    "--theme-bar-text": readableText(colors.bar),
    "--theme-tile": colors.tile,
    "--theme-tile-sheen": TILE_SHEEN_CSS,
    "--theme-tile-text": readableText(colors.tile),
    "--theme-accent": colors.accent,
    "--theme-accent-glow": accentGlow,
    // The boxes shade the bar, sheen and all, so they go with any bar colour.
    "--theme-stat": veilOf(BLACK, STAT_SHADE),
    "--theme-stat-number": statNumber,
    // The accent's glow round the digits only while they are in the accent: a dark halo would blur dark digits.
    "--theme-stat-glow": statNumber === colors.accent ? accentGlow : "transparent",
    "--theme-tile-number": tileNumber,
    // The podium's scores stand on the stage itself: light on a stage with dark text, dark on one with light text.
    "--theme-stage-number": readableAccent(colors.accent, lightStage ? WHITE : BLACK),
    "--theme-correct": colors.correct,
    "--theme-correct-text": readableText(colors.correct),
    "--theme-wrong": colors.wrong,
    "--theme-wrong-text": readableText(colors.wrong),
    "--theme-wrong-glow": withAlpha(colors.wrong, 0x99),
    "--theme-urgent-digits": urgentDigits,
    // The red glow only round red digits: it would blur light or dark ones.
    "--theme-urgent-glow": urgentDigits === colors.wrong ? withAlpha(colors.wrong, 0x99) : "transparent",
    // The ring round the right answer, in the stage's text colour, which reads on its background.
    "--theme-ring": colors.text,
    "--theme-dim-veil": dimVeil(theme, dimShare(theme, false)),
    "--theme-dim-veil-chart": dimVeil(theme, dimShare(theme, true)),
    "--theme-dim-veil-own": dimVeil(theme, DIM_OWN_FILL),
    "--theme-font-heading": fontStack(fontFamily(fonts.heading)),
    "--theme-font-body": fontStack(fontFamily(fonts.body)),
    "--theme-roundness": ROUNDNESS[theme.corners],
    "--theme-heading-case": HEADING_CASE[theme.headings],
  };
  ANSWER_KEYS.forEach((key, i) => {
    vars[`--theme-answer-${i}`] = colors[key];
    vars[`--theme-answer-${i}-text`] = readableText(colors[key]);
    // Readable on the faded tile both with the answer chart and without.
    vars[`--theme-answer-${i}-dim-text`] = readableText(dimmedAnswer(theme, colors[key], false), dimmedAnswer(theme, colors[key], true));
  });
  MEDALS.forEach((medal, i) => {
    vars[`--theme-medal-${i + 1}`] = medal;
    vars[`--theme-medal-${i + 1}-text`] = readableText(medal);
  });
  return vars as CSSProperties;
}

/** `color` (`#rrggbb` or `#rrggbbaa`) with its alpha set to `alpha` (0-255). */
export function withAlpha(color: string, alpha: number): string {
  return color.slice(0, 7) + alpha.toString(16).padStart(2, "0");
}

/** `color` with `share` (0 to 1) of `toward` mixed in, solid, as a quiz file writes a colour; its own alpha is ignored. */
export function mixColor(color: string, toward: string, share: number): string {
  const from = parseColor(color) ?? { r: 0, g: 0, b: 0 };
  const to = parseColor(toward) ?? { r: 0, g: 0, b: 0 };
  const mix = (a: number, b: number) => a + (b - a) * share;
  return formatColor({ r: mix(from.r, to.r), g: mix(from.g, to.g), b: mix(from.b, to.b), a: 1 });
}

/**
 * A number's colour on `surfaces` (one colour, or a gradient's ends): the
 * theme's `accent` while it is readable on every one of them (3:1, as
 * `readableText`), else the text colour that reads (`readableText`).
 */
export function readableAccent(accent: string, ...surfaces: string[]): string {
  return Math.min(...surfaces.map((surface) => contrast(accent, surface))) >= 3 ? accent : readableText(...surfaces);
}

/**
 * White text when it is readable on every one of `backgrounds` (one
 * colour, or a gradient's ends), else whichever of white and dark text
 * reads better on the worst of them. Readable means a contrast of at least
 * 3:1, the WCAG minimum for large text, which all text on a stage is
 * (WCAG 2.2, 1.4.3).
 */
export function readableText(...backgrounds: string[]): string {
  const worst = (text: string) => Math.min(...backgrounds.map((background) => contrast(text, background)));
  return worst(LIGHT_TEXT) >= 3 || worst(LIGHT_TEXT) >= worst(DARK_TEXT) ? LIGHT_TEXT : DARK_TEXT;
}

/** WCAG 2.2 contrast ratio of two colours, 1 to 21; alpha is ignored. */
export function contrast(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

/** WCAG 2.2 relative luminance of `#rrggbb` or `#rrggbbaa`; black for anything else. */
function luminance(hex: string): number {
  const { r, g, b } = parseColor(hex) ?? { r: 0, g: 0, b: 0 };
  const [red, green, blue] = [r, g, b].map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
