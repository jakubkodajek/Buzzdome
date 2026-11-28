import { useEffect, useState } from "react";
import { api } from "../api";
import { useApp, useRun } from "../app-context";
import { BUILTIN_PREFIX } from "../bindings/Constants";
import { confirmAction } from "../confirm";
import { useLatest } from "../hooks";
import { SlideThumbnail } from "../host/SlideThumbnail";
import { NO_CONTEXT } from "../quiz";
import { ThemeContext, useThemes } from "../theme/context";
import { isThemeMissing } from "../theme/themes";
import { ContextMenu } from "./controls";
import { GalleryStrip } from "./GalleryStrip";
import { DEFAULT_LAYOUT, slideFromLayout } from "./layouts";
import type { Theme } from "../types";
import type { ThemeChoice } from "./useThemeChoice";

/** Each theme is drawn on an empty question, so its bars and answer colours show. */
const SAMPLE = slideFromLayout(DEFAULT_LAYOUT, "theme-sample");

/**
 * The themes to choose from in the ribbon, as in an office suite: pointing
 * at one previews it. A quiz whose theme is not installed is drawn in the
 * default one, and the gallery says so. A theme made on this computer (by
 * an AI app) is deleted from its context menu; the app's own ones stay.
 */
export function ThemeGallery({ choice }: { choice: ThemeChoice }) {
  const { lang, t } = useApp();
  const run = useRun();
  const themes = useThemes();
  const [menu, setMenu] = useState<{ x: number; y: number; theme: Theme } | null>(null);
  const remove = (theme: Theme) =>
    void confirmAction(t, t("deleteThemeConfirm", { name: theme.name[lang] }), t("deleteTheme")).then((go) => go && run(api.deleteTheme(theme.id)));
  const preview = useLatest(choice.preview);
  // The gallery can go away under the pointer (another tab), and so must its preview.
  useEffect(() => () => preview.current(null), [preview]);
  const missing = isThemeMissing(themes, choice.current);
  return (
    <>
      <GalleryStrip>
        {themes.map((theme) => (
          <button
            key={theme.id}
            type="button"
            className="theme-tile"
            title={theme.name[lang]}
            aria-pressed={theme.id === choice.current}
            onClick={() => choice.pick(theme.id)}
            onMouseEnter={() => choice.preview(theme.id)}
            onMouseLeave={() => choice.preview(null)}
            onFocus={() => choice.preview(theme.id)}
            onBlur={() => choice.preview(null)}
            onContextMenu={(e) => {
              if (theme.id.startsWith(BUILTIN_PREFIX)) return;
              e.preventDefault();
              e.stopPropagation();
              setMenu({ x: e.clientX, y: e.clientY, theme });
            }}
          >
            <ThemeContext value={theme}>
              <SlideThumbnail className="theme-thumbnail" slide={SAMPLE} index={0} count={1} context={NO_CONTEXT} />
            </ThemeContext>
            <span>{theme.name[lang]}</span>
          </button>
        ))}
      </GalleryStrip>
      {missing && <p className="theme-missing">{t("themeNotInstalled", { id: choice.current })}</p>}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={[{ label: t("deleteTheme"), run: () => remove(menu.theme) }]} onClose={() => setMenu(null)} />}
    </>
  );
}
