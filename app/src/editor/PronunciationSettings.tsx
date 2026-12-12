// The quiz's pronunciation list in Studio's settings (`Quiz.pronunciations`):
// a row for each word the voice reads wrongly, with how to say it, a try of
// it in the quiz's voice and how often the quiz has it, and an empty row at
// the end where typing adds a word.

import { useMemo, useRef } from "react";
import { useApp, useRun } from "../app-context";
import { occurrences } from "../audio/pronunciation";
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
}

const BLANK: Pronunciation = { word: "", sayAs: "" };

export function PronunciationSettings({ quiz, settings, onChange, preview, gain, canTry, tried, onTried }: PronunciationSettingsProps) {
  const { t } = useApp();
  const run = useRun();
  const list = useMemo(() => quiz.pronunciations ?? [], [quiz.pronunciations]);
  const texts = useMemo(() => readTexts(quiz), [quiz]);
  const counts = useMemo(() => occurrences(texts, list), [texts, list]);
  const table = useRef<HTMLDivElement>(null);
  const full = list.length >= MAX_PRONUNCIATIONS;
  const rows = full ? list : [...list, BLANK];

  const change = (index: number, entry: Pronunciation) => {
    const next = index < list.length ? list.map((old, i) => (i === index ? entry : old)) : [...list, entry];
    // A row emptied of both is gone, as if never written.
    onChange(next.filter((row, i) => i !== index || row.word !== "" || row.sayAs !== ""));
  };
  const remove = (index: number) => {
    if (tried === index) preview.stop();
    if (tried !== null && tried >= index) onTried(tried === index ? null : tried - 1);
    onChange(list.filter((_, i) => i !== index));
  };
  const focus = (index: number, field: "word" | "sayAs") =>
    table.current?.querySelector<HTMLInputElement>(`[data-row="${index}"][data-field="${field}"]`)?.focus();
  const tryRow = (index: number) => {
    if (preview.playing && tried === index) return preview.stop();
    const entry = list[index];
    const said = entry.sayAs.trim() || entry.word.trim();
    if (said === "") return;
    onTried(index);
    const line: VoiceLine = { title: "", question: said, answers: [], correct: false, language: settings.language, voice: settings.voice, speed: settings.voiceSpeed };
    run(preview.play(line, gain));
  };

  return (
    <>
      <h3>{t("pronunciations")}</h3>
      <p className="backstage-hint">{t("pronunciationsHint")}</p>
      <div className="pronunciation-rows" ref={table} role="group" aria-label={t("pronunciations")}>
        <div className="pronunciation-head" aria-hidden="true">
          <span>{t("pronunciationWord")}</span>
          <span>{t("pronunciationSayAs")}</span>
        </div>
        {rows.map((entry, index) => {
          const blank = index >= list.length;
          const playing = preview.playing && tried === index;
          const count = counts[index] ?? 0;
          return (
            <div className="pronunciation-row" key={index}>
              <input
                data-row={index}
                data-field="word"
                value={entry.word}
                maxLength={TEXT_LIMITS.pronunciation}
                placeholder={blank ? t("pronunciationWordPlaceholder") : undefined}
                aria-label={t("pronunciationWord")}
                onChange={(e) => change(index, { ...entry, word: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  focus(index, "sayAs");
                }}
              />
              <input
                data-row={index}
                data-field="sayAs"
                value={entry.sayAs}
                maxLength={TEXT_LIMITS.pronunciation}
                placeholder={t("pronunciationSayAsPlaceholder")}
                aria-label={t("pronunciationSayAs")}
                onChange={(e) => change(index, { ...entry, sayAs: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  // On to the next word, the empty row's at the end.
                  focus(index + 1, "word");
                }}
              />
              {blank ? (
                <span className="pronunciation-tools" />
              ) : (
                <span className="pronunciation-tools">
                  <button
                    type="button"
                    className={playing && preview.preparing ? "mini preparing" : "mini"}
                    disabled={!canTry || entry.word.trim() === ""}
                    aria-label={t(playing ? "stopTryVoice" : "pronunciationTry")}
                    title={t(playing ? "stopTryVoice" : "pronunciationTry")}
                    onClick={() => tryRow(index)}
                  >
                    {playing ? <StopIcon /> : <PlayIcon />}
                  </button>
                  <button type="button" className="mini" aria-label={t("pronunciationRemove")} title={t("pronunciationRemove")} onClick={() => remove(index)}>
                    <TrashIcon />
                  </button>
                  {playing && preview.preparing ? (
                    <span className="voice-preparing" role="status">
                      {t("voicePreparing")}
                    </span>
                  ) : (
                    <span className={count === 0 ? "pronunciation-count none" : "pronunciation-count"}>{t("pronunciationCount", { n: count })}</span>
                  )}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {full && <p className="backstage-hint">{t("pronunciationsFull", { max: MAX_PRONUNCIATIONS })}</p>}
    </>
  );
}
