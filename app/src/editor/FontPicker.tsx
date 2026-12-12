// A text's font property (spec QZ-1): a list that previews the installed
// fonts, the size as a share of a slide's normal text (theme/text-size.ts),
// and bold, italic and underline.

import { useContext, useEffect, useRef, useState } from "react";
import { useApp } from "../app-context";
import { MixedContext, NumberBox, Popup } from "./controls";
import { mostUsedFonts, quizFonts, useInstalledFonts } from "./fonts";
import { useStore } from "../store";
import type { FontValue } from "./property-rows";
import { shownRange, shownSize, type TextSizing } from "../theme/text-size";

/**
 * The font property's control. What the value leaves out is the theme's:
 * its font, its size, and bold where the theme draws the text bold
 * (`themeBold`). A change sets only what differs from the theme. The
 * size shows as a share of the slide's normal text, the text drawn as
 * `sizing` (a heading at its theme size reads more than 100 %).
 */
export function FontBox(props: {
  label: string;
  value: FontValue;
  themeBold: boolean;
  sizing: TextSizing;
  onChange: (change: Partial<FontValue>) => void;
  /** The size typed, as a share of the normal text (each slide's text stores it for its own theme size). */
  onSize: (shown: number) => void;
}) {
  const { label, value, themeBold, sizing, onChange, onSize } = props;
  const { t } = useApp();
  const mixed = useContext(MixedContext);
  const [open, setOpen] = useState<{ x: number; y: number; width: number } | null>(null);
  const bold = value.bold ?? themeBold;
  const range = shownRange(sizing);
  const toggle = (name: "bold" | "italic" | "underline", on: boolean, theme: boolean) => (
    <button
      type="button"
      className={!mixed && on ? "font-toggle on" : "font-toggle"}
      aria-pressed={!mixed && on}
      aria-label={`${label}: ${t(name)}`}
      title={t(name)}
      onClick={() => onChange({ [name]: mixed || !on ? (theme ? undefined : true) : theme ? false : undefined })}
    >
      {t(`${name}Mark`)}
    </button>
  );
  return (
    <span className="font-box">
      <button
        type="button"
        className="font-name"
        aria-haspopup="listbox"
        aria-label={`${label}: ${t("chooseFont")}`}
        style={!mixed && value.font ? { fontFamily: `"${value.font}"` } : undefined}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setOpen({ x: box.left, y: box.bottom + 2, width: box.width });
        }}
      >
        {mixed ? t("mixedValues") : (value.font ?? t("themeFont"))}
      </button>
      <span className="font-row">
        <NumberBox
          label={`${label}: ${t("fontSize")}`}
          value={shownSize(value.size, sizing)}
          min={range.min}
          max={range.max}
          step={5}
          unit="%"
          onChange={onSize}
        />
        {toggle("bold", bold, themeBold)}
        {toggle("italic", value.italic ?? false, false)}
        {toggle("underline", value.underline ?? false, false)}
      </span>
      {open && (
        <Popup x={open.x} y={open.y} onClose={() => setOpen(null)} className="font-picker" role="dialog" label={label}>
          <FontList
            value={mixed ? undefined : value.font}
            width={open.width}
            onPick={(font) => {
              setOpen(null);
              onChange({ font });
            }}
            onKeep={() => setOpen(null)}
          />
        </Popup>
      )}
    </span>
  );
}

/**
 * The installed fonts, each in its own look, with a search; the first entry
 * is the theme's font, then the most used ones (`mostUsedFonts`). Enter picks the first font found, or with nothing
 * searched keeps the font as it is (`onKeep`).
 */
function FontList(props: { value: string | undefined; width: number; onPick: (font: string | undefined) => void; onKeep: () => void }) {
  const { value, width, onPick, onKeep } = props;
  const { t } = useApp();
  const fonts = useInstalledFonts();
  const mostUsed = mostUsedFonts(useStore(quizFonts), fonts);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  // After the popup has taken the focus, so typing searches at once.
  useEffect(() => search.current?.focus(), []);
  const needle = query.trim().toLocaleLowerCase();
  const shown = needle ? fonts.filter((font) => font.toLocaleLowerCase().includes(needle)) : fonts;
  // A font from another computer stays offered while it is the value.
  const listed = value && !fonts.includes(value) && !needle ? [value, ...shown] : shown;
  const option = (font: string, key: string) => (
    <button
      key={key}
      type="button"
      role="option"
      aria-selected={font === value}
      className={font === value ? "selected" : ""}
      style={{ fontFamily: `"${font}"` }}
      onClick={() => onPick(font)}
    >
      {font}
    </button>
  );
  return (
    <div className="font-list" style={{ minWidth: width }}>
      <input
        ref={search}
        type="search"
        placeholder={t("searchFonts")}
        aria-label={t("searchFonts")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          if (!needle) onKeep();
          else if (listed.length > 0) onPick(listed[0]);
        }}
      />
      <div className="font-options" role="listbox" aria-label={t("chooseFont")}>
        {!needle && (
          <button type="button" role="option" aria-selected={value === undefined} className={value === undefined ? "selected" : ""} onClick={() => onPick(undefined)}>
            {t("themeFont")}
          </button>
        )}
        {!needle && mostUsed.length > 0 && (
          <>
            <p className="font-group">{t("mostUsedFonts")}</p>
            {mostUsed.map((font) => option(font, `used-${font}`))}
            <p className="font-group">{t("allFonts")}</p>
          </>
        )}
        {listed.map((font) => option(font, font))}
        {needle && listed.length === 0 && <p className="font-empty">{t("noFontMatch")}</p>}
        {!needle && fonts.length === 0 && <p className="font-empty">{t("loadingFonts")}</p>}
      </div>
    </div>
  );
}
