import { DEFAULT_QUIZ_SETTINGS, FINAL_LAST_STEP } from "../bindings/Constants";
import { shareOf } from "../quiz";
import type { Controls, GameView, Phase, QuizSettings, Slide, Welcome } from "../types";

/** A preview is not a show: no command applies. */
export const NO_CONTROLS: Controls = { next: false, remoteNext: false, judge: false, pauseClock: false, resumeClock: false, closeQuestion: false, playVideo: false, goTo: false, goToFinal: false, startOver: false, restartQuestion: false, setJoker: false, readingDone: false, nextStep: null };

/**
 * The game state a slide is shown in before anyone plays: a question ready
 * to start, with nobody registered. The editor draws slides with it, with
 * the quiz's `settings`, so a slide is laid out as the projector lays it
 * out (the answers keep room for the answer chart).
 */
export function previewView(slide: Slide, slideIndex: number, slideCount: number, quizTitle: string, settings: QuizSettings = DEFAULT_QUIZ_SETTINGS): GameView {
  return { ...nobodyPlays(quizTitle, slideCount), slideIndex, phase: previewPhase(slide), slide, answerShares: answerShares(slide), settings };
}

/** The welcome screen the show opens on, before anyone registered, for the editor to draw. */
export function welcomePreviewView(welcome: Welcome, quizTitle: string, slideCount: number): GameView {
  return { ...nobodyPlays(quizTitle, slideCount), slideIndex: 0, phase: { phase: "welcome" }, slide: null, answerShares: [], welcome, buzzersHeld: true };
}

/** The registration before anyone pressed a buzzer, for the editor to draw. */
export function registrationPreviewView(quizTitle: string, slideCount: number): GameView {
  return { ...nobodyPlays(quizTitle, slideCount), slideIndex: 0, phase: { phase: "lobby" }, slide: null, answerShares: [] };
}

/** A show before anyone plays, without the slide on screen. */
function nobodyPlays(quizTitle: string, slideCount: number): Omit<GameView, "slideIndex" | "phase" | "slide" | "answerShares"> {
  return {
    quizTitle,
    slideCount,
    nextSlide: null,
    previousSlide: null,
    clock: null,
    players: [],
    teams: [],
    enabledCount: 0,
    answeredCount: 0,
    answerCounts: null,
    results: null,
    buzzed: null,
    buzzes: [],
    leaderboardVisible: false,
    controls: NO_CONTROLS,
    onHold: false,
    videoPlays: 0,
    askings: 0,
    stepNo: 0,
    autoStep: null,
    stepHeld: false,
    settings: DEFAULT_QUIZ_SETTINGS,
    readAloud: DEFAULT_QUIZ_SETTINGS.readAloud,
    readCorrectAnswer: DEFAULT_QUIZ_SETTINGS.readCorrectAnswer,
    readInfoSlides: DEFAULT_QUIZ_SETTINGS.readInfoSlides,
    music: null,
    welcome: null,
    introSound: false,
    buzzersHeld: false,
  };
}

/** A slide's answers' shares as written, for a view the core did not make (a show's view has the core's). */
export function answerShares(slide: Slide | null): (number | null)[] {
  return slide?.type === "question" ? slide.answers.map((_, i) => shareOf(slide, i)) : [];
}

function previewPhase(slide: Slide): Phase {
  switch (slide.type) {
    case "question":
      return { phase: "question", step: "ready" };
    case "billboard":
      return { phase: "billboard" };
    case "explanation":
      return { phase: "explanation" };
    case "endOfRound":
      return { phase: "endOfRound" };
    case "final":
      // The podium with its three places shown.
      return { phase: "final", step: FINAL_LAST_STEP - 1 };
  }
}
