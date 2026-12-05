import { describe, expect, it } from "vitest";
import { BUILTIN_THEMES } from "../bindings/BuiltinThemes";
import { DEFAULT_THEME_ID } from "../bindings/Constants";
import { newSlide } from "../editor/slides";
import { previewView } from "../host/preview";
import type { Phase } from "../types";
import { fontFamily } from "./fonts";
import {
  barSurfaces,
  contrast,
  dimmedAnswer,
  isThemeMissing,
  mixColor,
  pickTheme,
  readableAccent,
  readableText,
  screenOf,
  statSurfaces,
  themeStyle,
  tileSurfaces,
  withAlpha,
} from "./themes";

const THEMES = BUILTIN_THEMES;
const classic = THEMES.find((theme) => theme.id === DEFAULT_THEME_ID)!;

describe("themes", () => {
  it("keeps text on every coloured area of a built-in theme readable, at 3:1 or more", () => {
    for (const { id, colors } of THEMES) {
      const filled = [colors.bar, colors.tile, colors.correct, colors.wrong, colors.answerA, colors.answerB, colors.answerC, colors.answerD, colors.answerE, colors.answerF];
      for (const color of filled) expect(contrast(readableText(color), color), `${id} ${color}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("picks text readable on both ends of a gradient where one text is", () => {
    expect(readableText("#0B1F4A", "#7A1E1E")).toBe("#ffffff");
    expect(readableText("#FFFFFF", "#FFE066")).toBe("#1a1a1a");
    expect(readableText("#1E3C72", "#FFFFFF")).toBe("#1a1a1a");
  });

  it("picks the quiz's theme, and the default one for a theme that is not installed", () => {
    expect(pickTheme(THEMES, "builtin.neon")?.id).toBe("builtin.neon");
    expect(pickTheme(THEMES, null)?.id).toBe(DEFAULT_THEME_ID);
    expect(pickTheme(THEMES, "cz.example.gone")?.id).toBe(DEFAULT_THEME_ID);
    expect([isThemeMissing(THEMES, "cz.example.gone"), isThemeMissing(THEMES, "builtin.neon"), isThemeMissing(THEMES, null)]).toEqual([true, false, false]);
    expect(isThemeMissing([], "cz.example.gone"), "not before the themes are loaded").toBe(false);
    // Before the themes are loaded there is none.
    expect(pickTheme([], "builtin.neon")).toBeNull();
  });

  it("picks the background for the screen the game is on", () => {
    const view = (phase: Phase) => ({ ...previewView(newSlide("question", "q"), 0, 1, ""), phase });
    expect(screenOf(view({ phase: "welcome" }))).toBe("welcome");
    expect(screenOf(view({ phase: "lobby" }))).toBe("welcome");
    expect(screenOf(view({ phase: "question", step: "closed" }))).toBe("question");
    expect(screenOf(view({ phase: "question", step: "revealed", winner: null }))).toBe("answer");
    expect(screenOf(view({ phase: "explanation" }))).toBe("answer");
    expect(screenOf(view({ phase: "billboard" }))).toBe("default");
    expect(screenOf(view({ phase: "endOfRound" }))).toBe("roundEnd");
    expect(screenOf(view({ phase: "final", step: 0 }))).toBe("final");
  });

  it("passes the theme to the stage as CSS variables", () => {
    const style = themeStyle(classic) as Record<string, string>;
    expect(style["--theme-answer-3"]).toBe(classic.colors.answerD);
    expect(style["--theme-answer-5"]).toBe(classic.colors.answerF);
    // Yellow takes dark text, the dark bar white text.
    expect(style["--theme-answer-3-text"]).toBe("#1a1a1a");
    expect(style["--theme-bar-text"]).toBe("#ffffff");
    // The theme's font file first, then fonts for letters it does not have.
    expect(style["--theme-font-heading"]).toMatch(new RegExp(`^${JSON.stringify(fontFamily(classic.fonts.heading))}, .*sans-serif$`));
    // Rounded corners and titles as written, unless a theme says otherwise.
    expect([style["--theme-roundness"], style["--theme-heading-case"]]).toEqual(["1", "none"]);
    const bakchus = themeStyle(THEMES.find((theme) => theme.id === "builtin.bakchus")!) as Record<string, string>;
    expect([bakchus["--theme-roundness"], bakchus["--theme-heading-case"]]).toEqual(["0", "uppercase"]);
    expect(withAlpha("#ffd21f", 0x73)).toBe("#ffd21f73");
    // The sheens slide.css draws over the bars and the leaderboard rows, written once here.
    expect(style["--theme-bar-sheen"]).toBe("linear-gradient(180deg, #ffffff29 0%, #ffffff0a 48%, #0000001a 52%, #0000004d 100%)");
    expect(style["--theme-tile-sheen"]).toBe("linear-gradient(180deg, #ffffff14, #00000040)");
    expect(style["--theme-stat-glow"]).toBe(style["--theme-accent-glow"]);
    expect(withAlpha("#ffd21f80", 0)).toBe("#ffd21f00");
  });

  it("gives the medals, the clock's last seconds, the right answer's ring and the faded answers theme variables", () => {
    for (const theme of THEMES) {
      const style = themeStyle(theme) as Record<string, string>;
      for (const place of [1, 2, 3]) {
        const medal = style[`--theme-medal-${place}`];
        expect(contrast(style[`--theme-medal-${place}-text`], medal), `${theme.id} ${place}`).toBeGreaterThanOrEqual(3);
      }
      expect(style["--theme-wrong-glow"]).toBe(withAlpha(theme.colors.wrong, 0x99));
      expect(style["--theme-ring"]).toBe(theme.colors.text);
    }
    // A light stage (dark text) fades wrong answers less (a thinner veil), so their light text stays readable on it.
    const veil = (id: string) => (themeStyle(THEMES.find((theme) => theme.id === id)!) as Record<string, string>)["--theme-dim-veil"];
    const shown = (id: string) => 1 - parseInt(veil(id).slice(7), 16) / 255;
    expect(shown("builtin.daylight")).toBeGreaterThan(shown("builtin.classic"));
    expect(shown("builtin.bakchus")).toBe(shown("builtin.daylight"));
  });

  it("draws the numbers in the accent where it reads, else in a text colour that does", () => {
    const daylight = THEMES.find((theme) => theme.id === "builtin.daylight")!;
    expect([daylight.colors.bar, daylight.colors.tile, daylight.colors.accent]).toEqual(["#ffffff", "#e8eef8", "#d9480f"]);
    const style = themeStyle(daylight) as Record<string, string>;
    // The clock's and the answers' digits on their box, the scores on a leaderboard row (both ends of its sheen).
    // The boxes shade the white bar by 35%, at the sheen's top (16% white) and bottom (30% black).
    expect(style["--theme-stat"]).toBe("#00000059");
    for (const surface of ["#A6A6A6", mixColor(mixColor("#ffffff", "#000000", 0.3), "#000000", 0.35)]) {
      expect(contrast(style["--theme-stat-number"], surface)).toBeGreaterThanOrEqual(3);
    }
    for (const surface of tileSurfaces(daylight.colors.tile)) expect(contrast(style["--theme-tile-number"], surface)).toBeGreaterThanOrEqual(3);
    // Classic's yellow reads on its dark boxes and rows, so it stays.
    const classicStyle = themeStyle(classic) as Record<string, string>;
    expect([classicStyle["--theme-stat-number"], classicStyle["--theme-tile-number"], classicStyle["--theme-stage-number"]]).toEqual([classic.colors.accent, classic.colors.accent, classic.colors.accent]);
    for (const theme of THEMES) {
      const themed = themeStyle(theme) as Record<string, string>;
      for (const surface of statSurfaces(theme.colors.bar)) expect(contrast(themed["--theme-stat-number"], surface), theme.id).toBeGreaterThanOrEqual(3);
      for (const surface of tileSurfaces(theme.colors.tile)) expect(contrast(themed["--theme-tile-number"], surface), `${theme.id} row`).toBeGreaterThanOrEqual(3);
      // The podium's scores on the stage: a light one (its text is dark) taken as white, a dark one as black.
      const stage = readableText(theme.colors.text) === "#ffffff" ? "#ffffff" : "#000000";
      expect(contrast(themed["--theme-stage-number"], stage), `${theme.id} stage`).toBeGreaterThanOrEqual(3);
    }
  });

  // AD-30: in the last seconds the hourglass, stopwatch and bar clocks draw their seconds on the bar.
  it("draws the clock's urgent seconds in a colour that reads on the bar and its boxes", () => {
    for (const theme of THEMES) {
      const themed = themeStyle(theme) as Record<string, string>;
      for (const surface of [...barSurfaces(theme.colors.bar), ...statSurfaces(theme.colors.bar)]) {
        expect(contrast(themed["--theme-urgent-digits"], surface), `${theme.id} ${surface}`).toBeGreaterThanOrEqual(3);
      }
      // The glow is the wrong answer's only while the digits are in its colour.
      expect(themed["--theme-urgent-glow"]).toBe(themed["--theme-urgent-digits"] === theme.colors.wrong ? themed["--theme-wrong-glow"] : "transparent");
    }
    // Classic's red on its dark blue bar reads at 1.1-1.7:1, so its seconds turn white.
    expect((themeStyle(classic) as Record<string, string>)["--theme-urgent-digits"]).toBe("#ffffff");
    expect(barSurfaces("#ffffff")).toEqual([mixColor("#ffffff", "#ffffff", 0.16), mixColor("#ffffff", "#000000", 0.3)]);
  });

  it("never picks a number colour that reads worse than both white and dark text", () => {
    const samples = ["#000000", "#ffffff", "#777777", "#d9480f", "#e8eef8", "#ffd21f", "#1b4aa6", "#a6a6a6", "#2b9348", "#f5c211"];
    for (const accent of samples) {
      for (const surface of samples) {
        const picked = readableAccent(accent, surface);
        const best = Math.max(contrast("#ffffff", surface), contrast("#1a1a1a", surface));
        expect(contrast(picked, surface) >= 3 || contrast(picked, surface) >= best - 1e-9, `${accent} on ${surface}`).toBe(true);
      }
    }
    expect(readableAccent("#ffd21f", "#0b1f4a")).toBe("#ffd21f");
    expect(readableAccent("#d9480f", "#a6a6a6")).toBe("#1a1a1a");
  });

  it("mixes a colour toward another", () => {
    expect(mixColor("#ffffff", "#000000", 0.35)).toBe("#A6A6A6");
    expect(mixColor("#102030", "#ffffff", 0)).toBe("#102030");
    expect(mixColor("#10203080", "#000000", 1)).toBe("#000000");
  });

  it("keeps the text of a faded wrong answer readable on its faded tile", () => {
    const daylight = THEMES.find((theme) => theme.id === "builtin.daylight")!;
    for (const theme of [classic, daylight]) {
      const style = themeStyle(theme) as Record<string, string>;
      const keys = ["answerA", "answerB", "answerC", "answerD", "answerE", "answerF"] as const;
      keys.forEach((key, i) => {
        const text = style[`--theme-answer-${i}-dim-text`];
        // The tile faded toward the stage, with and without the answer chart (which fades it less).
        for (const tile of [dimmedAnswer(theme, theme.colors[key], false), dimmedAnswer(theme, theme.colors[key], true)]) {
          expect(contrast(text, tile), `${theme.id} ${key} on ${tile}`).toBeGreaterThanOrEqual(3);
        }
      });
    }
    // On a dark stage a tile fades toward black, on a light one toward white.
    expect(dimmedAnswer(classic, "#ffffff", false)).toBe("#4D4D4D");
    expect(dimmedAnswer(daylight, "#000000", false)).toBe("#262626");
    expect((themeStyle(classic) as Record<string, string>)["--theme-dim-veil"]).toBe("#000000b3");
    expect((themeStyle(daylight) as Record<string, string>)["--theme-dim-veil"]).toBe("#ffffff26");
  });

  it("names a font by its file, so themes that share one share the family", () => {
    const night = THEMES.find((theme) => theme.id === "builtin.night")!;
    expect(fontFamily(night.fonts.body)).toBe(fontFamily(classic.fonts.body));
    expect(fontFamily(classic.fonts.heading)).toBe(`theme:${classic.fonts.heading.root}${classic.fonts.heading.path}`);
  });

  it("measures contrast as WCAG 2.2 does", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21);
    expect(contrast("#777777", "#777777")).toBeCloseTo(1);
  });
});
