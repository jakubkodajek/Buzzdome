// Reads a question out in the quiz's language (spec SN-10): the clip the
// app's offline voice rendered for it beforehand (app/src-tauri/src/read_aloud.rs),
// or, while there is none, a voice of the system (the window's Web Speech
// API). The Director prepares every question's clip once a show with
// reading on starts, so the show plays them without waiting.

import { useCallback, useEffect, useMemo, useRef } from "react";
import { api } from "../api";
import { useApp, useDispatch, useReport } from "../app-context";
import { DEFAULT_QUIZ_SETTINGS, DEFAULT_QUIZ_SOUNDS, FIRST_MALE_VOICE, MAX_VOICE, MAX_VOICE_SPEED, MIN_VOICE_SPEED, VOICE_SPEED_STEP } from "../bindings/Constants";
import { useLatest, usePlayerVolume } from "../hooks";
import { fileUrl } from "../media";
import { settingsOf, soundsOf } from "../quiz";
import { createStore, useStore } from "../store";
import type { StringKey, Translate } from "../i18n";
import type { AppError, GameView, Quiz, QuizLanguage, QuizSettings, ReadAloud, Slide, VoiceLine, VoiceModel } from "../types";
import { ClipPlayer, linearGain, playerLevel } from "./clip-player";
import { playBundled } from "./show-audio";

/** The language tag a system voice of each quiz language has, region included. */
export const SPEECH_TAGS: Record<QuizLanguage, string> = {
  cs: "cs-CZ",
  en: "en-GB",
};

/** The reading speeds offered, in percent of the voice's own pace. */
export const VOICE_SPEEDS: readonly number[] = Array.from(
  { length: (MAX_VOICE_SPEED - MIN_VOICE_SPEED) / VOICE_SPEED_STEP + 1 },
  (_, i) => MIN_VOICE_SPEED + i * VOICE_SPEED_STEP,
);

/** Every voice of the model, by number. */
export const VOICES: readonly number[] = Array.from({ length: MAX_VOICE + 1 }, (_, voice) => voice);

/** A voice as the quizmaster sees it: "Female voice 2". */
export function voiceName(t: Translate, voice: number): string {
  return voice < FIRST_MALE_VOICE ? t("voiceFemale", { n: voice + 1 }) : t("voiceMale", { n: voice - FIRST_MALE_VOICE + 1 });
}

const SAMPLES = import.meta.glob<string>("./voices/*.mp3", {
  eager: true,
  query: "?url",
  import: "default",
});

/** A short sample of `voice` speaking `language`, shipped with the app (`voices/README.md`). */
export function sampleUrl(language: QuizLanguage, voice: number): string | null {
  return SAMPLES[`./voices/${language}-${voice}.mp3`] ?? null;
}

/**
 * What the voice says for `slide` by the quiz's `settings` (reading as
 * `what`): the question as its "read as" text says or as written, and with
 * the answers. The app says it in words, each answer after its letter
 * (`voice::Line::parts`). Null for nothing.
 */
export function voiceLine(slide: Slide | null | undefined, settings: QuizSettings, what: ReadAloud = settings.readAloud): VoiceLine | null {
  if (slide?.type !== "question" || what === "off") return null;
  const readAs = slide.readAs?.trim() ?? "";
  const question = readAs !== "" ? readAs : slide.text.trim();
  const answers = what === "questionAndAnswers" ? slide.answers.map((answer) => answer.trim()) : [];
  if (question === "" && answers.every((answer) => answer === "")) return null;
  return { question, answers, language: settings.language, voice: settings.voice, speed: settings.voiceSpeed };
}

/** Every line the quiz's questions are read with (reading as `what`), each once, in slide order. */
export function questionLines(quiz: Quiz, what: ReadAloud = settingsOf(quiz).readAloud): VoiceLine[] {
  const settings = settingsOf(quiz);
  const seen = new Set<string>();
  return quiz.slides.flatMap((slide) => {
    const line = voiceLine(slide, settings, what);
    const key = line && JSON.stringify([line.question, line.answers]);
    if (!line || !key || seen.has(key)) return [];
    seen.add(key);
    return [line];
  });
}

/** The parts of a system voice the choice looks at. */
export interface SystemVoice {
  name: string;
  lang: string;
  localService: boolean;
  default: boolean;
}

/**
 * The system voice for `language`: one that runs on this computer before
 * one that needs the internet, then one for the language's own region,
 * then the system's default. Null when none speaks it.
 */
export function pickSystemVoice<V extends SystemVoice>(voices: readonly V[], language: QuizLanguage): V | null {
  const tag = SPEECH_TAGS[language].toLowerCase();
  const rank = (voice: V): number | null => {
    const lang = voice.lang.replace("_", "-").toLowerCase();
    const fit = lang === tag ? 0 : lang.split("-")[0] === language ? 1 : null;
    if (fit === null) return null;
    return (voice.localService ? 0 : 4) + fit * 2 + (voice.default ? 0 : 1);
  };
  let best: V | null = null;
  let bestRank = Infinity;
  for (const voice of voices) {
    const r = rank(voice);
    if (r !== null && r < bestRank) [best, bestRank] = [voice, r];
  }
  return best;
}

function speech(): SpeechSynthesis | null {
  return typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
}

/** The system's voices, as they load (Chromium lists them only after `voiceschanged`). */
const systemVoices = createStore<readonly SpeechSynthesisVoice[]>([]);
let watchingVoices = false;

function watchVoices() {
  const synth = speech();
  if (watchingVoices || !synth) return;
  watchingVoices = true;
  const load = () => systemVoices.set(synth.getVoices());
  load();
  synth.addEventListener("voiceschanged", load);
}

/** The system voice for `language`; undefined where the system cannot speak at all. */
export function useSystemVoice(language: QuizLanguage): SpeechSynthesisVoice | null | undefined {
  useEffect(watchVoices, []);
  const voices = useStore(systemVoices);
  return useMemo(() => (speech() ? pickSystemVoice(voices, language) : undefined), [voices, language]);
}

/** Whether the voice model is downloaded: null until known. Shared, so a download in the settings shows in the Director. */
const voiceModel = createStore<VoiceModel | null>(null);
let askedModel = false;

export function setVoiceModel(model: VoiceModel) {
  voiceModel.set(model);
}

export function useVoiceModel(): VoiceModel | null {
  const report = useReport();
  useEffect(() => {
    if (askedModel) return;
    askedModel = true;
    // Asked again by the next window or tab that needs it.
    api.voiceModel().then(setVoiceModel, (error: unknown) => {
      askedModel = false;
      report(error);
    });
  }, [report]);
  return useStore(voiceModel);
}

/** How far the clips of the running show's questions are rendered. */
export type Preparing =
  | { state: "off" }
  | { state: "noModel" }
  | { state: "rendering"; done: number; total: number }
  | { state: "ready"; total: number }
  /** Done, but `failed` of the clips could not be rendered: the system voice reads those. */
  | { state: "failed"; failed: number; total: number };

const preparing = createStore<Preparing>({ state: "off" });
/** How often preparing looks again whether the question being asked is over. */
const WAIT_WHILE_ASKING_MS = 500;

export function usePreparing(): Preparing {
  return useStore(preparing);
}

/**
 * Renders the clip of each of `quiz`'s questions that is not kept yet,
 * one after another, while the show with `quiz` runs and reads them out
 * (`GameView.readAloud`). A clip that cannot be rendered is read by the
 * system voice.
 */
export function usePrepareVoice(quiz: Quiz | null, view: GameView | null) {
  const model = useVoiceModel();
  const what = view?.readAloud ?? "off";
  const on = quiz !== null && what !== "off";
  const lines = useMemo(() => (on && quiz ? questionLines(quiz, what) : []), [on, quiz, what]);
  const installed = model?.installed ?? null;
  // Rendering takes CPU the show needs while a question is asked: it waits until the question is over.
  const step = view?.phase.phase === "question" ? view.phase.step : null;
  const asking = useLatest(step === "ready" || step === "running");
  useEffect(() => {
    if (!on) return preparing.set({ state: "off" });
    if (installed === null) return;
    if (!installed) return preparing.set({ state: "noModel" });
    let cancelled = false;
    const total = lines.length;
    void (async () => {
      let failed = 0;
      for (let done = 0; done < total; done++) {
        while (asking.current && !cancelled) await new Promise((resume) => setTimeout(resume, WAIT_WHILE_ASKING_MS));
        if (cancelled) return;
        preparing.set({ state: "rendering", done, total });
        // One clip that fails is read by the system voice; the rest are still rendered.
        await api.voiceClip(lines[done], true).catch(() => failed++);
      }
      if (!cancelled) preparing.set(failed > 0 ? { state: "failed", failed, total } : { state: "ready", total });
    })();
    return () => {
      cancelled = true;
    };
  }, [on, installed, lines, asking]);
}

/** Something that speaks until it ends or is stopped. */
interface Speaking {
  stop(): void;
}

/** Says `line` with its clip at `gain` if one is kept, else with `system`; `onEnd` hears when it ends. */
async function say(line: VoiceLine, gain: number, system: SpeechSynthesisVoice | null | undefined, onEnd: () => void): Promise<Speaking | null> {
  const clip = await api.voiceClip(line, false).catch(() => null);
  const path = clip?.path ?? null;
  if (path) {
    const player = new ClipPlayer(fileUrl(path), gain);
    // Played to its end, or a file that does not play: either way it is over.
    player.onEnd = () => {
      player.dispose();
      onEnd();
    };
    player.play({ fromMs: 0, toMs: null });
    return {
      stop: () => {
        player.onEnd = null;
        player.dispose();
      },
    };
  }
  const synth = speech();
  if (!synth || !system) return null;
  // The words as the app's voice would say them; the question alone when even they did not come.
  const utterance = new SpeechSynthesisUtterance(clip?.words ?? line.question);
  utterance.voice = system;
  utterance.lang = system.lang;
  utterance.rate = line.speed / 100;
  utterance.volume = Math.min(1, Math.max(0, gain));
  utterance.onend = utterance.onerror = onEnd;
  synth.cancel();
  synth.speak(utterance);
  return {
    stop: () => {
      utterance.onend = utterance.onerror = null;
      synth.cancel();
    },
  };
}

/** What speaks: the show's question, the settings' try of a line, or a voice's sample (`sampleKey`). */
export type Speaker = "show" | "preview" | `sample ${string}`;

/**
 * Whether `who` may start speaking while `now` speaks: anything may stop a
 * try or a sample, but only the show stops the show's reading, so that a
 * try or a sample never cuts a question off in the hall (nor lets its
 * clock start early, `clockAfterReading`).
 */
export function mayTakeVoice(now: Speaker | null, who: Speaker): boolean {
  return now !== "show" || who === "show";
}

/**
 * The window's one voice: a new line or sample stops the one before, but
 * not the show's reading (`mayTakeVoice`).
 * `speaking` holds what speaks now, so the buttons show it and the music
 * makes way.
 */
const speaker = {
  speaking: createStore<Speaker | null>(null),
  /** Who waits for its clip to render before it speaks (`say`); none once it speaks or is stopped. */
  preparing: createStore<Speaker | null>(null),
  current: null as Speaking | null,
  turn: 0,

  /** Makes `who` the one that speaks, stopping what spoke before: its turn, and what to call when it ends. */
  begin(who: Speaker): { mine: number; ended: () => void } {
    this.stop();
    const mine = ++this.turn;
    this.speaking.set(who);
    const ended = () => {
      if (this.turn !== mine) return;
      this.current = null;
      this.speaking.set(null);
    };
    return { mine, ended };
  },

  /** Starts what `start` plays as `who`; `start` is given what to call when it ends. */
  play(who: Speaker, start: (onEnd: () => void) => Speaking | null) {
    if (!mayTakeVoice(this.speaking.get(), who)) return;
    const { ended } = this.begin(who);
    const started = start(ended);
    if (started) this.current = started;
    else ended();
  },

  /**
   * Says `line` as `who`, once `before` (rendering its clip) is done. When
   * `before` fails the line is still said, by the system voice, and the
   * failure is passed on.
   */
  async say(who: "show" | "preview", line: VoiceLine, gain: number, system: SpeechSynthesisVoice | null | undefined, before?: Promise<unknown>) {
    if (!mayTakeVoice(this.speaking.get(), who)) return;
    const { mine, ended } = this.begin(who);
    let failure: unknown = null;
    if (before) this.preparing.set(who);
    try {
      await before;
    } catch (error) {
      // A rejection without a reason is the voice failing all the same.
      failure = error ?? ({ code: "voiceFailed" } satisfies AppError);
    }
    // Stopped meanwhile (`stop`): a later turn's wait is that turn's own.
    if (this.turn !== mine) return;
    this.preparing.set(null);
    const started = await say(line, gain, system, ended);
    if (this.turn !== mine) started?.stop();
    else if (started) this.current = started;
    else ended();
    if (failure !== null) throw failure;
  },

  stop() {
    this.turn++;
    this.current?.stop();
    this.current = null;
    this.speaking.set(null);
    this.preparing.set(null);
  },

  /** Stops what `who` reads, and nothing else. */
  stopIf(who: Speaker) {
    if (this.speaking.get() === who) this.stop();
  },
};

/** Reading out in the Director, for its buttons. */
export interface ReadAloudControl {
  /** The quiz reads questions out and a question is on screen. */
  available: boolean;
  speaking: boolean;
  read: () => void;
  stop: () => void;
}

/**
 * Whether `slide` has sound of its own that the voice would talk over: a
 * sound, however it starts (on the slide, with the clock, which runs as the
 * question shows, or when the quizmaster plays it), or a video that plays
 * by itself and is heard. Such a slide is read only when asked.
 */
export function soundsItself(slide: Slide): boolean {
  const video = slide.video;
  return (slide.sound !== null && slide.sound.volume > 0) || (video !== null && video.autoplay && !video.muted && video.volume > 0);
}

/**
 * Reads the question on screen out when it comes on, as the show reads
 * (`GameView.readAloud`: the quiz's settings, or the quizmaster's switch),
 * as loud as the show's effects; a buzz, the question's end or its answer
 * stops it, and so does leaving the slide. The settings come with the view
 * (`GameView.settings`), as `controls.readingDone` does: the quiz itself
 * loads after a resumed show's first view, and only gives the effects'
 * volume.
 */
export function useReadAloud(view: GameView | null, quiz: Quiz | null): ReadAloudControl {
  const settings = view?.settings ?? null;
  const what = view?.readAloud ?? "off";
  const slide = view?.slide ?? null;
  const line = settings ? voiceLine(slide, settings, what) : null;
  const system = useSystemVoice(settings?.language ?? DEFAULT_QUIZ_SETTINGS.language);
  const gain = useVoiceGain(quiz);
  const step = view?.phase.phase === "question" ? view.phase.step : null;
  const asking = step === "ready" || step === "running";
  const available = what !== "off" && line !== null && asking;
  const speaking = useStore(speaker.speaking) === "show";

  const read = () => {
    if (available && line) void speaker.say("show", line, gain, system);
  };
  const stop = useCallback(() => speaker.stopIf("show"), []);

  // A question coming on is read once each time it is asked (a restarted
  // question again), unless its slide sounds itself.
  const slideIndex = view?.slideIndex ?? null;
  const asked = view?.askings ?? null;
  const onQuestion = slide?.type === "question";
  const auto = what !== "off" && slide !== null && !soundsItself(slide);
  const arrived = useLatest(() => auto && read());
  // The slide whose question was read out (or had nothing to read) as it came on.
  const readFor = useRef<number | null>(null);
  useEffect(() => {
    if (!onQuestion) return;
    arrived.current();
    readFor.current = slideIndex;
    return () => {
      readFor.current = null;
      stop();
    };
  }, [slideIndex, asked, onQuestion, arrived, stop]);

  // A question waiting for its reading (`clockAfterReading`) starts once
  // nothing reads it any more: read to its end, stopped, or never read.
  // The store is read, not `speaking`, which this render saw before the
  // reading above began.
  const waiting = view?.controls.readingDone ?? false;
  const dispatch = useDispatch();
  useEffect(() => {
    if (!waiting || slideIndex === null || readFor.current !== slideIndex || speaker.speaking.get() === "show") return;
    readFor.current = null;
    dispatch({ type: "readingDone", slide: slideIndex });
  }, [waiting, slideIndex, speaking, dispatch]);

  // A buzz, the question's end or its answer ends the reading, and so does switching it off.
  useEffect(() => {
    if (!asking || what === "off") stop();
  }, [asking, what, stop]);

  useEffect(() => stop, [stop]);

  return { available, speaking, read, stop };
}

/** What of a question can be read out, in words. */
export const READ_ALOUD_LABEL: Record<ReadAloud, StringKey> = { off: "readAloudOff", question: "readAloudQuestion", questionAndAnswers: "readAloudQuestionAndAnswers" };

/** Every choice of what to read out, in the order the pickers list them. */
export const READ_ALOUD_CHOICES = Object.keys(READ_ALOUD_LABEL) as ReadAloud[];

/**
 * What switching reading on reads: what the quiz reads (`quiz`), or the
 * question alone when the quiz reads nothing, the shorter wait for the
 * hall.
 */
export function readingSwitchedOn(quiz: ReadAloud): ReadAloud {
  return quiz === "off" ? "question" : quiz;
}

/** The quizmaster's switch of reading out in the running show (`Command::SetReadAloud`). */
export interface ReadAloudSwitch {
  /** What the show reads now. */
  what: ReadAloud;
  /** What the quiz's settings read, which each new show starts with. */
  quiz: ReadAloud;
  set: (what: ReadAloud) => void;
  /** Off, or on as `readingSwitchedOn` reads; a second toggle right after one is dropped (`StepGuard.flip`). */
  toggle: () => void;
}

/** The switch of reading out in `view`'s show; null while no show runs. */
export function useReadAloudSwitch(view: GameView | null): ReadAloudSwitch | null {
  const dispatch = useDispatch();
  const { steps } = useApp();
  if (!view) return null;
  const { readAloud: what } = view;
  const quiz = view.settings.readAloud;
  const set = (readAloud: ReadAloud) => {
    if (readAloud !== what) dispatch({ type: "setReadAloud", readAloud });
  };
  return { what, quiz, set, toggle: () => void steps.flip("readAloud", () => set(what === "off" ? readingSwitchedOn(quiz) : "off")) };
}

/** How loud the voice reads: as the quiz's effects, at the player's volume. */
export function useVoiceGain(quiz: Quiz | null): number {
  const sounds = quiz ? soundsOf(quiz) : DEFAULT_QUIZ_SOUNDS;
  return linearGain(sounds.effectsVolume, 0) * playerLevel(usePlayerVolume());
}

/** Whether the window's voice speaks anything now (a question, a try or a sample), so the show's music makes way. */
export function useVoiceSpeaks(): boolean {
  return useStore(speaker.speaking) !== null;
}

function sampleKey(language: QuizLanguage, voice: number): Speaker {
  return `sample ${language}-${voice}`;
}

/** Plays one voice sample at a time, as the window's voice (so it stops a reading), as loud as the player's volume. */
export function useVoiceSample(): {
  /** Some sample plays. */
  playing: boolean;
  plays: (language: QuizLanguage, voice: number) => boolean;
  play: (language: QuizLanguage, voice: number) => void;
  stop: () => void;
} {
  const now = useStore(speaker.speaking);
  const level = useLatest(playerLevel(usePlayerVolume()));
  const plays = (language: QuizLanguage, voice: number) => now === sampleKey(language, voice);
  const play = useCallback(
    (language: QuizLanguage, voice: number) => {
      const url = sampleUrl(language, voice);
      if (url) speaker.play(sampleKey(language, voice), (onEnd) => playBundled(url, level.current, onEnd));
    },
    [level],
  );
  const stop = useCallback(() => {
    const who = speaker.speaking.get();
    if (who?.startsWith("sample ")) speaker.stop();
  }, []);
  useEffect(() => stop, [stop]);
  return { playing: now?.startsWith("sample ") ?? false, plays, play, stop };
}

/** Plays a line once as a show would, rendering its clip first, to try the voice in the settings. */
export function useVoicePreview(): {
  playing: boolean;
  /** Its clip renders before it plays; over once it plays or is stopped. */
  preparing: boolean;
  play: (line: VoiceLine, gain: number) => Promise<void>;
  stop: () => void;
} {
  useEffect(watchVoices, []);
  const voices = useLatest(useStore(systemVoices));
  const playing = useStore(speaker.speaking) === "preview";
  const preparing = useStore(speaker.preparing) === "preview";
  const play = useCallback((line: VoiceLine, gain: number) => speaker.say("preview", line, gain, pickSystemVoice(voices.current, line.language), api.voiceClip(line, true)), [voices]);
  const stop = useCallback(() => speaker.stopIf("preview"), []);
  useEffect(() => stop, [stop]);
  return { playing, preparing, play, stop };
}
