// A slide's own look over its theme (quiz_core::style) as property rows:
// the gradient behind it, the font, colours, shadow and fill of each of its
// texts, and a question's clock. Only what differs from the theme is stored.

import { MAX_TRANSPARENCY } from "../bindings/Constants";
import type { StringKey, Translate } from "../i18n";
import { THEME_TEXT, type StyledText } from "../theme/slide-style";
import { levelFits, levelOf, levelStyle, type TextLevel, type TextSizing } from "../theme/text-size";
import { DEFAULT_TIMER, TIMER_DESIGNS, TIMER_LABEL } from "../timers";
import type { Slide, TextAlign, TextStyle } from "../types";
import type { ElementId } from "./elements";
import type { SlideEditing } from "./properties";
import type { PropertyRow } from "./property-rows";
import { rowBuilders } from "./row-builders";
import { changeTextBox } from "./layout-edits";
import { setSlideFill, setTextStyle, setTimer, type StyledPart } from "./slides";

/** The text whose look a part of the slide selected on the canvas sets; null for a picture, a sound or the slide. */
export function styledPartOf(element: ElementId): StyledPart | null {
  if (element.startsWith("answer-")) return "answers";
  switch (element) {
    case "question":
    case "title":
      return "headline";
    case "text":
      return "text";
    default:
      return null;
  }
}

/** The section title of a part's look. */
export function lookTitle(slide: Slide, part: StyledPart): StringKey {
  switch (part) {
    case "headline":
      return slide.type === "question" ? "sectionQuestionLook" : "sectionTitleLook";
    case "text":
      return "sectionTextLook";
    case "answers":
      return "sectionAnswersLook";
  }
}

/** How slide.css draws the part's text. */
function drawnAs(slide: Slide, part: StyledPart): StyledText {
  switch (part) {
    case "headline":
      return slide.type === "question" ? "question" : "title";
    case "text":
      return "text";
    case "answers":
      return "answer";
  }
}

/** How large slide.css draws the part's text (`TEXT_PX`), for its size to show as a share of the slide's normal text. */
export function sizingOf(slide: Slide, part: StyledPart): TextSizing {
  switch (part) {
    case "headline":
      // A question beside a picture or a video is drawn smaller, unless the slide is laid out freely.
      if (slide.type === "question") return (slide.picture || slide.video) && !slide.layout ? "mediaQuestion" : "question";
      return slide.type === "endOfRound" || slide.type === "final" ? "smallTitle" : "title";
    case "text":
      return slide.type === "explanation" ? "explanation" : "text";
    case "answers":
      return "answer";
  }
}

const LEVEL_LABEL: Record<TextLevel, StringKey> = {
  normal: "levelNormal",
  h1: "levelH1",
  h2: "levelH2",
  h3: "levelH3",
  h4: "levelH4",
};

/** The slide's look as rows: `fill` behind the slide, `look` of one of its texts, the design of a question's `timer`. */
export function styleProperties(t: Translate, { slide, update }: Pick<SlideEditing, "slide" | "update">) {
  const { choiceRow, colorRow, flagRow, fontRow, gradientRow, numberRow } = rowBuilders(t);
  const style = slide.style;

  /**
   * The rows of a text's look: `own` over the theme's look of the text as
   * it is `drawn`; `change` sets it on the slide as it is when the change
   * lands (from the style the text has then). Row ids begin with `prefix`.
   */
  const textLook = (
    prefix: string,
    own: TextStyle | undefined,
    drawn: StyledText,
    sizing: TextSizing,
    change: (change: (current: TextStyle | undefined) => Partial<TextStyle>, field?: string) => void,
    themeAlign: StringKey = "alignTheme",
  ): PropertyRow[] => {
    const theme = THEME_TEXT[drawn];
    const level = levelOf(own, sizing, theme.bold);
    const levels: [TextLevel | "theme" | "custom", string][] = [
      ["theme", t("levelTheme")],
      ...(Object.keys(LEVEL_LABEL) as TextLevel[]).filter((l) => levelFits(l, sizing)).map((l): [TextLevel, string] => [l, t(LEVEL_LABEL[l])]),
      ...(level === "custom" ? [["custom", t("levelCustom")] as ["custom", string]] : []),
    ];
    const answers = drawn === "answer";
    const id = (name: string) => `${prefix}.${name}`;
    const set = (values: Partial<TextStyle>, field?: string) => change(() => values, field);
    const aligns: [TextAlign | "theme", string][] = [
      ["theme", t(themeAlign)],
      ["left", t("alignLeft")],
      ["center", t("alignCenter")],
      ["right", t("alignRight")],
    ];
    return [
      choiceRow(id("level"), "propTextLevel", "descTextLevel", {
        value: level,
        initial: "theme",
        options: levels,
        set: (picked) => {
          if (picked === "custom") return;
          set(picked === "theme" ? { size: undefined, bold: undefined } : levelStyle(picked, sizing, theme.bold));
        },
      }),
      fontRow(id("font"), "propFont", "descFont", {
        value: { font: own?.font, size: own?.size, bold: own?.bold, italic: own?.italic, underline: own?.underline },
        themeBold: theme.bold,
        sizing,
        change: (change) => set(change, id("font")),
      }),
      colorRow(id("color"), "propTextColor", "descTextColor", {
        value: own?.color ?? null,
        initial: null,
        none: "themeColor",
        set: (color) => set({ color: color ?? undefined }, id("color")),
      }),
      choiceRow(id("align"), "propAlign", "descAlign", {
        value: own?.align ?? "theme",
        initial: "theme",
        options: aligns,
        set: (align) => set({ align: align === "theme" ? undefined : align }),
      }),
      flagRow(id("shadow"), "propShadow", "descShadow", {
        value: own?.shadow ?? theme.shadow,
        initial: theme.shadow,
        set: (shadow) => set({ shadow: shadow === theme.shadow ? undefined : shadow }),
      }),
      colorRow(
        id("shadowColor"),
        "propShadowColor",
        "descShadowColor",
        { value: own?.shadowColor ?? null, initial: null, none: "themeColor", set: (color) => set({ shadowColor: color ?? undefined }, id("shadowColor")) },
        { rare: true },
      ),
      gradientRow(id("fill"), "propGradient", answers ? "descAnswerGradient" : "descTextGradient", {
        value: own?.fill ?? null,
        change: (fill, field) => change((current) => ({ fill: fill(current?.fill ?? null) ?? undefined }), field),
      }),
      numberRow(
        id("transparency"),
        "propTransparency",
        answers ? "descAnswerTransparency" : "descTextTransparency",
        {
          value: own?.transparency ?? 0,
          initial: 0,
          min: 0,
          max: MAX_TRANSPARENCY,
          unit: "%",
          slider: true,
          set: (transparency) => set({ transparency: transparency === 0 ? undefined : transparency }, id("transparency")),
        },
        { rare: true },
      ),
    ];
  };
  /** The look of one of the slide's texts. */
  const look = (part: StyledPart): PropertyRow[] =>
    textLook(part, style?.[part], drawnAs(slide, part), sizingOf(slide, part), (change, field) => update((s) => setTextStyle(s, part, change(s.style?.[part])), field));
  /** The look of the text box at `item` of the slide's free layout, over the theme's look of a slide's text. */
  const boxLook = (item: number): PropertyRow[] => {
    const box = slide.layout?.[item];
    return textLook(`item${item}`, box?.kind === "text" ? box.style : undefined, "text", "text", (change, field) =>
      update((s) => {
        const now = s.layout?.[item];
        return changeTextBox(s, item, { style: change(now?.kind === "text" ? now.style : undefined) });
      }, field),
      // A text box keeps to its left unless aligned (slide.css).
      "alignBoxDefault",
    );
  };

  return {
    fill: gradientRow("fill", "propGradient", "descSlideGradient", {
      value: style?.fill ?? null,
      change: (change, field) => update((s) => setSlideFill(s, change(s.style?.fill ?? null)), field),
    }),
    look,
    boxLook,
    timer: choiceRow("timer", "propTimer", "descTimer", {
      value: style?.timer ?? DEFAULT_TIMER,
      initial: DEFAULT_TIMER,
      options: TIMER_DESIGNS.map((design) => [design, t(TIMER_LABEL[design])]),
      set: (design) => update((s) => setTimer(s, design === DEFAULT_TIMER ? null : design)),
    }),
  };
}

export type StyleProperties = ReturnType<typeof styleProperties>;

/** The rows of a text's look that HOME's font group shows: level, font, colour and alignment. */
export function fontRows(look: PropertyRow[]): PropertyRow[] {
  return look.filter((row) => /\.(level|font|color|align)$/.test(row.id));
}
