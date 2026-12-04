import type { Lang } from "./i18n";

/** Whole seconds left on a countdown, rounded up as clocks show them. */
export function clockSeconds(ms: number): string {
  return String(Math.ceil(ms / 1000));
}

/** Whole seconds as minutes and seconds, as a digital clock shows them: "0:07", "1:30". */
export function minutesAndSeconds(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * A duration in seconds with `digits` decimals, with the decimal mark of
 * `lang` ("2,4" in Czech, "2.4" in English); without `lang`, with a point,
 * as files take it.
 */
export function seconds(ms: number, digits = 1, lang?: Lang): string {
  const value = ms / 1000;
  return lang ? decimal(lang, digits, "auto").format(value) : value.toFixed(digits);
}

/** A size on disk, counted in 1024s as the systems show it: in MB below a gigabyte, else in GB to a tenth in `lang`'s decimal mark ("750 MB", "12,5 GB"). */
export function diskSize(bytes: number, lang: Lang): string {
  const mb = bytes / 1024 ** 2;
  return mb < 1024 ? `${Math.floor(mb)} MB` : `${decimal(lang, 1, "auto").format(mb / 1024)} GB`;
}

/** A score change with its sign, e.g. "+10" or "-5". */
export function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

/** A level or change in dB (or LUFS) to a tenth, with its sign when `sign`, in `lang`'s decimal mark: "+2,5", "-18.3". */
export function decibels(value: number, sign: boolean, lang: Lang): string {
  // Rounded first, so that a level just below zero is "0.0", not "-0.0".
  const tenths = Math.round(value * 10) / 10 || 0;
  return decimal(lang, 1, sign ? "exceptZero" : "auto").format(tenths);
}

/** Writes numbers with `digits` decimals as `lang` does, without grouping. */
function decimal(lang: Lang, digits: number, signDisplay: "auto" | "exceptZero"): Intl.NumberFormat {
  return new Intl.NumberFormat(locale(lang), { minimumFractionDigits: digits, maximumFractionDigits: digits, signDisplay, useGrouping: false });
}

function locale(lang: Lang): string {
  return lang === "cs" ? "cs-CZ" : "en-GB";
}

/** A day, as the quizmaster's language writes dates: "26. 10. 2026", "26/10/2026". */
export function calendarDay(ms: number, lang: Lang): string {
  return new Date(ms).toLocaleDateString(locale(lang), { timeZone: "UTC" });
}

/** A time of day on this computer's clock, as the quizmaster's language writes it, to the second: "09:47:50". */
export function timeOfDay(ms: number, lang: Lang): string {
  return new Date(ms).toLocaleTimeString(locale(lang), { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
}

/**
 * A moment as the quizmaster's language writes it, day and time to the
 * minute in this computer's time zone (`timeZone` for the tests):
 * "7. 11. 2026 19:42", "07/11/2026, 19:42".
 */
export function dayAndTime(ms: number, lang: Lang, timeZone?: string): string {
  const parts = { day: "numeric", month: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" } as const;
  return new Date(ms).toLocaleString(locale(lang), { ...parts, timeZone });
}

/** A score padded to three digits for the score boards, e.g. "042". */
export function scoreDigits(n: number): string {
  return n < 0 ? `-${String(-n).padStart(2, "0")}` : String(n).padStart(3, "0");
}

/** A time in a track, to a tenth of a second: "1:15.5", or "1:02:03.0" past an hour. */
export function trackTime(ms: number): string {
  const tenths = Math.max(0, Math.round(ms / 100));
  const whole = Math.floor(tenths / 10);
  const [h, m, s] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60];
  const rest = `${String(s).padStart(2, "0")}.${tenths % 10}`;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
}

/**
 * A time typed into a field, in ms: seconds ("75"), minutes and seconds
 * ("1:15") or hours too ("0:01:15"), the seconds with decimals after a dot
 * or comma ("1:15.5", "1:15,5"). Null when the text is none of these.
 */
export function parseTrackTime(text: string): number | null {
  const parts = text.trim().replace(",", ".").split(":");
  const valid = parts.length <= 3 && parts.every((part, i) => (i === parts.length - 1 ? /^\d+(\.\d+)?$/ : /^\d+$/).test(part));
  return valid ? Math.round(parts.reduce((total, part) => total * 60 + Number(part), 0) * 1000) : null;
}

/** The file name at the end of `path`, whether it is separated by "/" or "\\". */
export function fileName(path: string): string {
  return path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
}

/** How many characters `text` has, as quiz-core counts them (code points, not UTF-16 units). */
export function charCount(text: string): number {
  return [...text].length;
}

/** The first `max` characters of `text`, never splitting a character's two UTF-16 halves. */
export function firstChars(text: string, max: number): string {
  return charCount(text) <= max ? text : Array.from(text).slice(0, max).join("");
}
