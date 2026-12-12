// The show's sound at hand in the Director's command panel, also by touch:
// what the voice reads out in the running show (questions with their
// answers, the right answer once shown, info slides), and the levels of
// the voice, the effects and the music on this computer.

import { useRef, useState } from "react";
import { api } from "../api";
import { useApp, useRun } from "../app-context";
import { useReadPartSwitch, type ReadAloudSwitch } from "../audio/read-aloud";
import { MAX_PLAYER_VOLUME } from "../bindings/Constants";
import { useSoundLevels } from "../hooks";
import type { StringKey } from "../i18n";
import { CheckIcon, QuestionIcon, SoundIcon, TextIcon } from "../icons";
import { readPreference, writePreference } from "../preferences";
import type { GameView, ReadAloud, SoundChannel } from "../types";
import { CommandButton } from "./CommandButton";

/** How far one step of a level slider moves it, in percent. */
const LEVEL_STEP = 5;

/** Where this computer keeps whether the level sliders show. */
const LEVELS_OPEN_KEY = "quiz-show.director.soundLevels";

/**
 * Whether the level sliders show at first: as this computer last left
 * them, else on a window tall enough for them beside a running question's
 * commands (the height `director.css` lowers the commands at).
 */
function levelsOpenAtFirst(): boolean {
  const stored = readPreference(LEVELS_OPEN_KEY);
  if (stored !== null) return stored === "true";
  return !(typeof window !== "undefined" && window.matchMedia?.("(max-height: 800px)").matches);
}

/** What the show reads out, under the switch's name. */
const READING_NOW: Record<ReadAloud, StringKey> = { off: "readingNowOff", question: "readingNowQuestion", questionAndAnswers: "readingNowQuestionAndAnswers" };

const LEVELS: [SoundChannel, StringKey, StringKey][] = [
  ["voice", "soundLevelVoice", "soundLevelVoiceHint"],
  ["effects", "soundLevelEffects", "soundLevelEffectsHint"],
  ["music", "soundLevelMusic", "soundLevelMusicHint"],
];

export function SoundControls({ view, reading }: { view: GameView; reading: ReadAloudSwitch }) {
  const { t } = useApp();
  const answer = useReadPartSwitch(view, "correctAnswer");
  const info = useReadPartSwitch(view, "infoSlides");
  const [levelsOpen, setLevelsOpen] = useState(levelsOpenAtFirst);
  const toggleLevels = () => {
    writePreference(LEVELS_OPEN_KEY, String(!levelsOpen));
    setLevelsOpen(!levelsOpen);
  };
  return (
    <div className="sound-controls" role="group" aria-label={t("soundControls")}>
      <div className="command-row">
        <CommandButton
          compact
          icon={<QuestionIcon />}
          label={t("readSwitchQuestions")}
          title={`${t("readSwitchQuestionsHint")} · ${t(READING_NOW[reading.what])}`}
          pressed={reading.what !== "off"}
          onClick={reading.toggle}
        />
        {answer && <CommandButton compact icon={<CheckIcon />} label={t("readSwitchAnswer")} title={t("readSwitchAnswerHint")} pressed={answer.on} onClick={answer.toggle} />}
        {info && <CommandButton compact icon={<TextIcon />} label={t("readSwitchInfo")} title={t("readSwitchInfoHint")} pressed={info.on} onClick={info.toggle} />}
        <CommandButton compact icon={<SoundIcon />} label={t("soundLevels")} title={t("soundLevelsHint")} expanded={levelsOpen} onClick={toggleLevels} />
      </div>
      {levelsOpen && <SoundLevelSliders />}
    </div>
  );
}

/**
 * The levels of the voice, the effects and the music, each a slider that
 * acts at once; a tap on a level's name mutes it, and a second one brings
 * back the level it had.
 */
function SoundLevelSliders() {
  const { t } = useApp();
  const run = useRun();
  const levels = useSoundLevels();
  // The level each muted channel had, to bring back.
  const before = useRef<Partial<Record<SoundChannel, number>>>({});
  const set = (channel: SoundChannel, level: number) => run(api.soundSetLevel(channel, level));
  const mute = (channel: SoundChannel) => {
    const level = levels[channel];
    if (level > 0) before.current[channel] = level;
    set(channel, level > 0 ? 0 : (before.current[channel] ?? MAX_PLAYER_VOLUME));
  };
  return (
    <>
      {LEVELS.map(([channel, name, hint]) => (
        <div key={channel} className="sound-level" title={t(hint)}>
          <button
            className="sound-level-name"
            aria-pressed={levels[channel] === 0}
            aria-label={t(levels[channel] === 0 ? "soundLevelUnmute" : "soundLevelMute", { name: t(name) })}
            onClick={() => mute(channel)}
          >
            {t(name)}
          </button>
          <input
            type="range"
            min={0}
            max={MAX_PLAYER_VOLUME}
            step={LEVEL_STEP}
            value={levels[channel]}
            aria-label={t(hint)}
            onChange={(e) => set(channel, Number(e.target.value))}
          />
          <span className="sound-level-value">{t("percent", { n: levels[channel] })}</span>
        </div>
      ))}
    </>
  );
}
