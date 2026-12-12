// The show's sound at hand in the Director's command panel, also by touch:
// what the voice reads out in the running show (questions with their
// answers, the right answer once shown, info slides), and the levels of
// the voice, the effects and the music on this computer.

import type { ReactNode } from "react";
import { api } from "../api";
import { useApp, useRun } from "../app-context";
import { useReadPartSwitch, type ReadAloudSwitch, type ReadPartSwitch } from "../audio/read-aloud";
import { MAX_PLAYER_VOLUME } from "../bindings/Constants";
import { useSoundLevels } from "../hooks";
import type { StringKey } from "../i18n";
import { CheckIcon, QuestionIcon, TextIcon } from "../icons";
import type { GameView, ReadAloud, SoundChannel } from "../types";

/** How far one step of a level slider moves it, in percent. */
const LEVEL_STEP = 5;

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
  return (
    <div className="sound-controls" role="group" aria-label={t("soundControls")}>
      <div className="command-row">
        <ReadSwitch
          icon={<QuestionIcon />}
          label={t("readSwitchQuestions")}
          title={`${t("readSwitchQuestionsHint")} · ${t(READING_NOW[reading.what])}`}
          on={reading.what !== "off"}
          toggle={reading.toggle}
        />
        {answer && <ReadSwitch icon={<CheckIcon />} label={t("readSwitchAnswer")} title={t("readSwitchAnswerHint")} on={answer.on} toggle={answer.toggle} />}
        {info && <ReadSwitch icon={<TextIcon />} label={t("readSwitchInfo")} title={t("readSwitchInfoHint")} on={info.on} toggle={info.toggle} />}
      </div>
      <SoundLevelSliders />
    </div>
  );
}

function ReadSwitch({ icon, label, title, on, toggle }: { icon: ReactNode; label: string; title: string } & ReadPartSwitch) {
  return (
    <button className="command compact" aria-pressed={on} title={title} aria-label={title} onClick={toggle}>
      <span className="command-icon">{icon}</span>
      <span className="command-label">{label}</span>
    </button>
  );
}

/** The levels of the voice, the effects and the music, each a slider that acts at once. */
function SoundLevelSliders() {
  const { t } = useApp();
  const run = useRun();
  const levels = useSoundLevels();
  return (
    <>
      {LEVELS.map(([channel, name, hint]) => (
        <label key={channel} className="sound-level" title={t(hint)}>
          <span className="sound-level-name">{t(name)}</span>
          <input
            type="range"
            min={0}
            max={MAX_PLAYER_VOLUME}
            step={LEVEL_STEP}
            value={levels[channel]}
            aria-label={t(hint)}
            onChange={(e) => run(api.soundSetLevel(channel, Number(e.target.value)))}
          />
          <span className="sound-level-value">{t("percent", { n: levels[channel] })}</span>
        </label>
      ))}
    </>
  );
}
