import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../api";
import { useReport } from "../app-context";
import { useBackendEvent, useLatest } from "../hooks";
import type { Theme } from "../types";
import { registerFonts } from "./fonts";
import { pickTheme } from "./themes";

/** The installed themes (`list_themes`), empty until they are loaded. */
const ThemesContext = createContext<readonly Theme[]>([]);

/**
 * Loads the installed themes for the window and registers their fonts, and
 * takes them again whenever they change (`themes`). Coming back to the
 * window reads them again, so a theme an AI app saved meanwhile shows.
 */
export function ThemesProvider({ children }: { children: ReactNode }) {
  const report = useLatest(useReport());
  const [themes, setThemes] = useState<readonly Theme[]>([]);
  const take = useCallback((list: readonly Theme[]) => {
    list.forEach(registerFonts);
    setThemes(list);
  }, []);
  useBackendEvent("themes", take);
  useEffect(() => {
    const load = () => api.listThemes().then(take, (e: unknown) => report.current(e));
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [report, take]);
  return <ThemesContext value={themes}>{children}</ThemesContext>;
}

export function useThemes(): readonly Theme[] {
  return useContext(ThemesContext);
}

/** The look of the stages below it (`Stage`); none until the themes are loaded. */
export const ThemeContext = createContext<Theme | null>(null);

export function useTheme(): Theme | null {
  return useContext(ThemeContext);
}

/** The installed theme `id` (null: the default; see `pickTheme`). */
export function useResolvedTheme(id: string | null): Theme | null {
  const themes = useThemes();
  return useMemo(() => pickTheme(themes, id), [themes, id]);
}
