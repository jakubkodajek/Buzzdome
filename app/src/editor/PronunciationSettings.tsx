// The quiz's pronunciation list in Studio's settings (`Quiz.pronunciations`):
// a row for each word the voice reads wrongly, with how to say it, a try of
// it in the quiz's voice and what the quiz has of it, and an empty row at
// the end where typing (or pasting a list) adds words.

import { memo, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useApp, useRun } from "../app-context";
import { atLimit, fits, keyOf, knownForms, occurrences, pastedList } from "../audio/pronunciation";
import { readTexts } from "../audio/read-aloud";
import { MAX_PRONUNCIATIONS, TEXT_LIMITS } from "../bindings/Constants";
import { PlayIcon, StopIcon, TrashIcon } from "../icons";
import type { Pronunciation, Quiz, QuizSettings, VoiceLine } from "../types";

interface PronunciationSettingsProps {
  quiz: Quiz;
  settings: QuizSettings;
  onChange: (pronunciations: Pronunciation[]) => void;
  /** The settings' try of the voice (`useVoicePreview`), shared with the voice's own try. */
  preview: { playing: boolean; preparing: boolean; play: (line: VoiceLine, gain: number) => Promise<void>; stop: () => void };
  gain: number;
  /** Whether the app's voices are downloaded, so a row can be heard as the show says it. */
  canTry: boolean;
  /** The row whose try plays (or renders) now; null when the voice's own try does or nothing plays. */
  tried: number | null;
  onTried: (row: number | null) => void;
  /**
   * A word to go to, asked from a slide (`EditorScreen`): the list is
   * scrolled into view and the row of that word (or the empty row) takes
   * the focus. `n` tells one ask from the next of the same word.
   */
  goTo?: { word: string; n: number } | null;
}

const BLANK: Pronunciation = { word: "", sayAs: "" };

let asks = 0;

/** A new ask to go to `word` in the list (`goTo`), later than every one before it. */
export function pronunciationAsk(word: string): { word: string; n: number } {
  asks += 1;
  return { word, n: asks };
}

/** From this many words on, a filter shows above the list. */
const FILTER_FROM = 10;

/** A word as two entries compare it (`keyOf`); the filter finds text in any case. */
const same = keyOf;
const loose = (text: string) => keyOf(text).toLowerCase();

export function PronunciationSettings({ quiz, settings, onChange, preview, gain, canTry, tried, onTried, goTo }: PronunciationSettingsProps) {
  const { t, caution } = useApp();
  const run = useRun();
  const list = useMemo(() => quiz.pronunciations ?? [], [quiz.pronunciations]);
  // Only the slides and settings: typing in the list leaves the texts (and the forms found in them) as they were.
  const { slides } = quiz;
  const texts = useMemo(() => readTexts(slides, settings), [slides, settings]);
  // What the quiz has of each word follows the list a moment later, so a key typed is drawn first.
  const settled = useDeferredValue(list);
  const counts = useMemo(() => occurrences(texts, settled), [texts, settled]);
  const forms = (word: string) => knownForms(texts, word);
  // Where each word's first row is: a row whose word is above is not used.
  const firstRow = useMemo(() => {
    const first = new Map<string, number>();
    settled.forEach((entry, index) => {
      const key = same(entry.word);
      if (!first.has(key)) first.set(key, index);
    });
    return first;
  }, [settled]);
  const section = useRef<HTMLElement>(null);
  const table = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState("");
  // Each row's key stays with its entry while rows before it come and go, so the focus stays in the row typed in.
  const [keys, setKeys] = useState(() => ({ of: list.map((_, i) => i), next: list.length }));
  let rowKeys = keys;
  if (keys.of.length !== list.length) {
    // Changed from elsewhere (undo, an AI change): every row anew.
    rowKeys = { of: list.map((_, i) => keys.next + i), next: keys.next + list.length };
    setKeys(rowKeys);
  }
  // A field to take the focus once the list is drawn again; `n` tells one ask from the next.
  const [focusTo, setFocusTo] = useState<{ index: number; field: "word" | "sayAs"; n: number } | null>(null);
  // A word asked from a slide shows whatever the filter says.
  const [seenAsk, setSeenAsk] = useState(goTo?.n);
  if (goTo && goTo.n !== seenAsk) {
    setSeenAsk(goTo.n);
    setFilter("");
  }
  const full = list.length >= MAX_PRONUNCIATIONS;
  const filtering = list.length >= FILTER_FROM && filter.trim() !== "";
  const shown = list.flatMap((entry, index) =>
    !filtering || loose(entry.word).includes(loose(filter)) || loose(entry.sayAs).includes(loose(filter)) ? [{ entry, index }] : [],
  );
  const rows = full ? shown : [...shown, { entry: BLANK, index: list.length }];

  const focus = (index: number, field: "word" | "sayAs") =>
    table.current?.querySelector<HTMLInputElement>(`[data-row="${index}"][data-field="${field}"]`)?.focus();
  useEffect(() => {
    if (focusTo) focus(focusTo.index, focusTo.field);
  }, [focusTo]);

  // Asked from a slide: the word's row, added there if it is new (`EditorScreen` adds it), or the empty row.
  const goToN = goTo?.n;
  useEffect(() => {
    if (!goTo) return;
    section.current?.scrollIntoView({ block: "start" });
    const index = goTo.word === "" ? -1 : list.findIndex((entry) => same(entry.word) === same(goTo.word));
    if (index < 0) focus(list.length, "word");
    else focus(index, "sayAs");
    // Once for each ask, with the list as it is then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goToN]);

  /** Adds `entries` after the list, as many as it has room for, saying how many it has not. */
  const add = (entries: Pronunciation[], from: Pronunciation[] = list) => {
    const room = entries.slice(0, Math.max(0, MAX_PRONUNCIATIONS - from.length));
    if (room.length < entries.length) {
      // The words left out, the first few by name.
      const left = entries.slice(room.length).map((entry) => entry.word);
      const words = left.length > 5 ? `${left.slice(0, 5).join(", ")} …` : left.join(", ");
      caution(t("pronunciationsNotAdded", { words, max: MAX_PRONUNCIATIONS }));
    }
    setKeys({ of: [...rowKeys.of, ...room.map((_, i) => rowKeys.next + i)], next: rowKeys.next + room.length });
    onChange([...from, ...room]);
    return from.length + room.length - 1;
  };
  const change = (index: number, entry: Pronunciation) => {
    if (index >= list.length) return add([entry]);
    // A row emptied of both stays while it is typed in, and goes when the focus leaves it (`leave`).
    onChange(list.map((old, i) => (i === index ? entry : old)));
  };
  const removeAt = (index: number) => {
    if (tried === index) preview.stop();
    if (tried !== null && tried >= index) onTried(tried === index ? null : tried - 1);
    setKeys({ ...rowKeys, of: rowKeys.of.filter((_, i) => i !== index) });
    onChange(list.filter((_, i) => i !== index));
  };
  /** The row shown after the row at `index` (the filter may hide some), or the empty row. */
  const shownAfter = (index: number) => shown.find((row) => row.index > index)?.index ?? list.length;
  const remove = (index: number) => {
    // On to the row shown after it, which then takes its place one up, or the empty row.
    const next = shownAfter(index) - 1;
    removeAt(index);
    setFocusTo({ index: next, field: "word", n: (focusTo?.n ?? 0) + 1 });
  };
  const leave = (index: number, to: EventTarget | null) => {
    const row = table.current?.querySelectorAll(`[data-row="${index}"]`);
    if (to instanceof Node && row && [...row].some((element) => element.contains(to))) return;
    const entry = list[index];
    if (entry && entry.word.trim() === "" && entry.sayAs.trim() === "") removeAt(index);
  };
  const paste = (index: number, text: string): boolean => {
    const pasted = pastedList(text, TEXT_LIMITS.pronunciation);
    if (!pasted) return false;
    const { entries, skipped, cut } = pasted;
    // Lines with no word before the tab, "=" or ";" are passed over, and longer words cut: say so.
    if (skipped > 0) caution(t("pronunciationsLinesSkipped", { n: skipped }));
    if (cut > 0) caution(t("pronunciationsCut", { n: cut, max: TEXT_LIMITS.pronunciation }));
    if (entries.length === 0) return true;
    // The row pasted into takes the first, when it is empty; the rest go at the end, where the focus follows them.
    const empty = index < list.length && list[index].word.trim() === "" && list[index].sayAs.trim() === "";
    const from = empty ? [...list.slice(0, index), entries[0], ...list.slice(index + 1)] : list;
    const rest = empty ? entries.slice(1) : entries;
    const last = rest.length > 0 ? add(rest, from) : index;
    if (rest.length === 0) onChange(from);
    setFocusTo({ index: last, field: "sayAs", n: (focusTo?.n ?? 0) + 1 });
    return true;
  };
  // A row typed into the empty row stays in view, whatever the filter says; only then is the filter cleared.
  const typed = (index: number, entry: Pronunciation) => {
    // A change that takes a field past the limit (in characters as Rust counts them; an input's maxLength
    // counts UTF-16 units) is not taken, and says so: the field keeps the text it had, none of it cut.
    if (!fits(list[index] ?? BLANK, entry, TEXT_LIMITS.pronunciation)) {
      caution(t("pronunciationAtLimit", { max: TEXT_LIMITS.pronunciation }));
      return;
    }
    if (index >= list.length && filter !== "") setFilter("");
    change(index, entry);
  };
  const tryRow = (index: number) => {
    if (preview.playing && tried === index) return preview.stop();
    const entry = list[index];
    const said = entry.sayAs.trim() || entry.word.trim();
    if (said === "") return;
    onTried(index);
    const line: VoiceLine = { title: "", question: said, answers: [], correct: false, language: settings.language, voice: settings.voice, speed: settings.voiceSpeed };
    run(preview.play(line, gain));
  };
  /** What the quiz has of the entry at `index`, and whether that wants a look. */
  const state = (entry: Pronunciation, index: number): { text: string; warn: boolean; none?: boolean } | null => {
    if (entry.word.trim() === "") return entry.sayAs.trim() === "" ? null : { text: t("pronunciationNoWord"), warn: true };
    const first = firstRow.get(same(entry.word)) ?? index;
    if (first < index) return { text: t("pronunciationTwice", { word: settled[first].word.trim() }), warn: true };
    // A field at its limit takes no more of what is typed.
    if (atLimit(entry, TEXT_LIMITS.pronunciation)) return { text: t("pronunciationAtLimit", { max: TEXT_LIMITS.pronunciation }), warn: true };
    if (entry.sayAs.trim() === "") return { text: t("pronunciationNoSayAs"), warn: true };
    if (loose(entry.sayAs) === loose(entry.word)) return { text: t("pronunciationSameAsWord"), warn: true };
    const count = counts[index] ?? 0;
    // Forms of the word the entry does not find, each needing a row of its own, unless one is there.
    const missed = forms(entry.word).filter((form) => !firstRow.has(same(form))).join(", ");
    if (count === 0) return missed ? { text: t("pronunciationOtherForm", { form: missed }), warn: true } : { text: t("pronunciationNotInQuiz"), warn: false, none: true };
    if (missed) return { text: t("pronunciationAlsoForms", { n: count, forms: missed }), warn: true };
    return { text: t("pronunciationCount", { n: count }), warn: false };
  };
  // What the rows do, through one object that stays the same from render to render, so a row
  // redraws only when its own entry or state changes (typing in one of 200 rows stays quick).
  const latest = useRef<RowActions | null>(null);
  useLayoutEffect(() => {
    latest.current = {
      typed,
      paste,
      leave,
      tryRow,
      remove,
      enterWord: (index) => focus(index, "sayAs"),
      enterSayAs: (index) => focus(shownAfter(index), "word"),
    };
  });
  const actions = useMemo<RowActions>(
    () => ({
      typed: (index, entry) => latest.current?.typed(index, entry),
      paste: (index, text) => latest.current?.paste(index, text) ?? false,
      leave: (index, to) => latest.current?.leave(index, to),
      tryRow: (index) => latest.current?.tryRow(index),
      remove: (index) => latest.current?.remove(index),
      enterWord: (index) => latest.current?.enterWord(index),
      enterSayAs: (index) => latest.current?.enterSayAs(index),
    }),
    [],
  );

  return (
    <section className="pronunciations" ref={section} aria-label={t("pronunciations")}>
      <h3>{t("pronunciations")}</h3>
      <p className="backstage-hint">{t("pronunciationsHint")}</p>
      {list.length >= FILTER_FROM && (
        <input
          type="search"
          className="pronunciation-filter"
          value={filter}
          placeholder={t("pronunciationFilter")}
          aria-label={t("pronunciationFilter")}
          onChange={(e) => setFilter(e.target.value)}
        />
      )}
      <div className="pronunciation-rows" ref={table} role="group" aria-label={t("pronunciations")}>
        <div className="pronunciation-head" aria-hidden="true">
          <span>{t("pronunciationWord")}</span>
          <span>{t("pronunciationSayAs")}</span>
        </div>
        {/* The empty row's key is the one the word typed into it gets, so the focus stays in it as it is added. */}
        {rows.map(({ entry, index }) => {
          const blank = index >= list.length;
          const playing = preview.playing && tried === index;
          const shownState = blank ? null : state(settled[index] ?? entry, index);
          return (
            <PronunciationRow
              key={blank ? rowKeys.next : rowKeys.of[index]}
              entry={entry}
              index={index}
              blank={blank}
              playing={playing}
              preparing={playing && preview.preparing}
              canTry={canTry}
              stateText={shownState?.text ?? ""}
              stateClass={shownState?.warn ? "pronunciation-count warn" : shownState?.none ? "pronunciation-count none" : "pronunciation-count"}
              actions={actions}
            />
          );
        })}
      </div>
      {!canTry && list.length > 0 && <p className="backstage-hint">{t("pronunciationTryNoVoice")}</p>}
      {filtering && shown.length === 0 && <p className="backstage-hint">{t("pronunciationNoneFound")}</p>}
      {full && <p className="backstage-hint">{t("pronunciationsFull", { max: MAX_PRONUNCIATIONS })}</p>}
    </section>
  );
}

/** What a row of the list does; the list's own functions, called with the row's index. */
interface RowActions {
  typed: (index: number, entry: Pronunciation) => void;
  paste: (index: number, text: string) => boolean;
  leave: (index: number, to: EventTarget | null) => void;
  tryRow: (index: number) => void;
  remove: (index: number) => void;
  enterWord: (index: number) => void;
  enterSayAs: (index: number) => void;
}

interface PronunciationRowProps {
  entry: Pronunciation;
  index: number;
  /** The empty row at the end, where typing adds a word. */
  blank: boolean;
  playing: boolean;
  preparing: boolean;
  canTry: boolean;
  /** What the quiz has of the entry (`state`), empty for none, and its look. */
  stateText: string;
  stateClass: string;
  actions: RowActions;
}

/** One word of the list and how to say it, with its try, its remove and what the quiz has of it. */
const PronunciationRow = memo(function PronunciationRow({ entry, index, blank, playing, preparing, canTry, stateText, stateClass, actions }: PronunciationRowProps) {
  const { t } = useApp();
  const tryLabel = t(playing ? "stopTryVoice" : canTry ? "pronunciationTry" : "pronunciationTryNoVoice");
  return (
    <div className="pronunciation-row">
      <input
        data-row={index}
        data-field="word"
        value={entry.word}
        placeholder={blank ? t("pronunciationWordPlaceholder") : undefined}
        title={entry.word || undefined}
        aria-label={t("pronunciationWord")}
        onChange={(e) => actions.typed(index, { ...entry, word: e.target.value })}
        onPaste={(e) => {
          if (actions.paste(index, e.clipboardData.getData("text/plain"))) e.preventDefault();
        }}
        onBlur={(e) => actions.leave(index, e.relatedTarget)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          actions.enterWord(index);
        }}
      />
      <input
        data-row={index}
        data-field="sayAs"
        value={entry.sayAs}
        placeholder={t("pronunciationSayAsPlaceholder")}
        title={entry.sayAs || undefined}
        aria-label={t("pronunciationSayAs")}
        onChange={(e) => actions.typed(index, { ...entry, sayAs: e.target.value })}
        onPaste={(e) => {
          if (actions.paste(index, e.clipboardData.getData("text/plain"))) e.preventDefault();
        }}
        onBlur={(e) => actions.leave(index, e.relatedTarget)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          // On to the next word, the empty row's at the end.
          actions.enterSayAs(index);
        }}
      />
      {blank ? (
        <span className="pronunciation-tools" />
      ) : (
        <span className="pronunciation-tools">
          {/* A disabled button shows no tooltip: its wrapper says why it cannot play. */}
          <span title={tryLabel}>
            <button
              type="button"
              data-row={index}
              className={preparing ? "mini preparing" : "mini"}
              disabled={!canTry || entry.word.trim() === ""}
              aria-label={tryLabel}
              onClick={() => actions.tryRow(index)}
              onBlur={(e) => actions.leave(index, e.relatedTarget)}
            >
              {playing ? <StopIcon /> : <PlayIcon />}
            </button>
          </span>
          <button type="button" data-row={index} className="mini" aria-label={t("pronunciationRemove")} title={t("pronunciationRemove")} onClick={() => actions.remove(index)}>
            <TrashIcon />
          </button>
          {preparing ? (
            <span className="voice-preparing" role="status">
              {t("voicePreparing")}
            </span>
          ) : (
            stateText && (
              <span className={stateClass} title={stateText}>
                {stateText}
              </span>
            )
          )}
        </span>
      )}
    </div>
  );
});
