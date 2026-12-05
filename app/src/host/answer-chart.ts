// The answer chart (quiz setting answerChart, spec QZ-11): once an
// everyone-answers question's answer is shown, a bar on each answer for the
// share of the players the question counted who gave it. None while the
// show hides the answer (hideAnswer): the bars would give away the counts
// it hides.

import type { GameView, QuestionSlide } from "../types";

/** Each answer's share of the players the current question counted, from 0 to 1; none while there is no chart to draw or the answer is hidden (`hidesAnswer`). */
export function chartShares(view: GameView, hidesAnswer = false): number[] | null {
  const revealed = view.phase.phase === "question" && view.phase.step === "revealed";
  if (hidesAnswer || !revealed || !view.settings.answerChart || !view.answerCounts || !view.results) return null;
  const counted = view.results.right + view.results.wrong + view.results.none;
  return counted > 0 ? view.answerCounts.map((count) => count / counted) : null;
}

/**
 * Whether the answers keep room at their foot for the chart's bars: the
 * setting is on for an everyone-answers question, from its first step, so
 * the text is fitted above the bars and does not move at the reveal. No
 * room while the answer is hidden (`hidesAnswer`), as no bars come then.
 */
export function keepsChartRoom(view: GameView, question: Pick<QuestionSlide, "mode">, hidesAnswer = false): boolean {
  return !hidesAnswer && view.settings.answerChart && question.mode === "everyone";
}
