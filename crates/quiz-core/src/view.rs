//! What the windows render: a read-only snapshot of the game at one moment.

use crate::game::{same_name, Buzz, BuzzerId, Button, Controls, Game, Phase, QuestionEnd, QuestionStep, Response};
use crate::model::{AnswerMode, Slide};
use crate::settings::{AutoStep, QuizSettings, ReadAloud, ReadPart};
use crate::sounds::SoundSlot;
use crate::welcome::Welcome;
use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct GameView {
    pub quiz_title: String,
    pub slide_index: usize,
    pub slide_count: usize,
    pub phase: Phase,
    pub slide: Option<Slide>,
    /// The slide `Next` goes to once the current one is done
    /// (`Game::following`), for the quizmaster: past the last slide for the
    /// final ranking, none once the show is over.
    pub next_slide: Option<usize>,
    /// The slide the quizmaster's Back goes to (`Game::previous`), none
    /// where it goes nowhere.
    pub previous_slide: Option<usize>,
    pub clock: Option<ClockView>,
    /// How the current question's clock stood as the question ended, for
    /// the projector once `clock` is gone: none before it ends, and on a
    /// question the show came back to after it ended (`Game::question_end`).
    /// Left out when none, so a window's own made-up views need not say it.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub question_end: Option<QuestionEndView>,
    pub players: Vec<PlayerView>,
    /// The team names prepared for the show, in order, with their buzzers.
    pub teams: Vec<TeamView>,
    pub enabled_count: usize,
    /// Enabled players who answered the current question.
    pub answered_count: usize,
    /// Everyone-answers: how many of the players it counted gave each
    /// answer, in order, once the question is closed; none when it counted
    /// nobody, as when the show came back to it (`Game::previous`).
    pub answer_counts: Option<Vec<usize>>,
    /// The current question's answers in order, each with the share of the
    /// points it scores (`FULL_SHARE` when fully right), none for a wrong
    /// one; empty on another slide. Windows mark the right answers from it.
    pub answer_shares: Vec<Option<u8>>,
    /// Everyone-answers: how the players it counted did, once the question
    /// is closed; none when it counted nobody, as `answer_counts`.
    pub results: Option<AnswerResults>,
    pub buzzed: Option<BuzzerId>,
    /// Fastest finger: the question's buzzes in the order the show took
    /// them, with how each stands (`Game::buzzes`); a buzz passed over, as
    /// its player was switched off, is left out.
    pub buzzes: Vec<BuzzView>,
    pub leaderboard_visible: bool,
    /// The quizmaster commands the current step takes.
    pub controls: Controls,
    /// See `Game::on_hold`.
    pub on_hold: bool,
    /// See `Game::video_plays`.
    pub video_plays: u32,
    /// See `Game::askings`.
    pub askings: u32,
    /// See `Game::step_no`.
    pub step_no: u32,
    /// The step the show takes by itself (`Game::pending_step`); none
    /// while it waits for the quizmaster.
    pub auto_step: Option<AutoStepView>,
    /// See `Game::step_held`.
    pub step_held: bool,
    /// The quiz's settings, for what the windows show: the projector hides
    /// what they say it hides.
    pub settings: QuizSettings,
    /// How the voice says words it reads wrongly (`Quiz::pronunciations`),
    /// for every line the Director reads out; left out when there are none.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<crate::Pronunciation>>", optional)]
    pub pronunciations: Vec<crate::Pronunciation>,
    /// What the Director reads out in this show (`Game::read_aloud`): the
    /// quiz's `settings.read_aloud` unless the quizmaster switched it.
    pub read_aloud: ReadAloud,
    /// Whether the Director says which answer was right once it is shown
    /// (`Game::reads`, `ReadPart::CorrectAnswer`).
    pub read_correct_answer: bool,
    /// Whether the Director reads section and explanation slides out
    /// (`Game::reads`, `ReadPart::InfoSlides`).
    pub read_info_slides: bool,
    /// The music the show's moment takes (`Game::music`).
    pub music: Option<SoundSlot>,
    /// What the welcome screen shows, while the show is on it (`Phase::Welcome`).
    pub welcome: Option<Welcome>,
    /// The welcome screen's intro video sounds now (`Game::intro_sound`),
    /// in place of the welcome music.
    pub intro_sound: bool,
    /// See `Game::welcome_holds_buzzers`: presses register nobody yet.
    pub buzzers_held: bool,
}

/// A buzz in the current fastest-finger question and how it stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct BuzzView {
    pub buzzer: BuzzerId,
    /// The button pressed, the player's answer where the question's answers
    /// each have one. The projector shows it only once its turn came.
    pub button: Button,
    pub state: BuzzState,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum BuzzState {
    /// Judged wrong.
    Wrong,
    /// Being judged: the player answers.
    Answering,
    /// Waiting its turn (`Game::queues_buzzes`).
    Waiting,
    /// Judged right: the player won the question.
    Right,
}

/// A step the show takes by itself, for the Director to show coming.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct AutoStepView {
    /// What the step does.
    pub action: AutoStep,
    /// How long until it does it.
    pub in_ms: u64,
    /// The whole wait before it, as the quiz's settings give it, so the
    /// Director's bar shows how much of it is left.
    pub total_ms: u64,
}

/// The players a closed everyone-answers question counted, by outcome.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct AnswerResults {
    pub right: usize,
    pub wrong: usize,
    /// No answer.
    pub none: usize,
}

/// A prepared team name and the buzzer paired with it: the lowest-numbered
/// player who has the name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct TeamView {
    pub name: String,
    pub buzzer: Option<BuzzerId>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct ClockView {
    pub limit_ms: Option<u64>,
    pub remaining_ms: Option<u64>,
    pub elapsed_ms: u64,
    pub running: bool,
    /// Points a correct answer earns at this moment (they can fall over time).
    pub points: i32,
}

/// How a question's clock stood as the question ended (`GameView::question_end`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct QuestionEndView {
    /// Its time ran out ("time's up"), rather than the quizmaster, a buzz
    /// judged right or everyone's answer ending it.
    pub timed_out: bool,
    /// The points a right answer scored as the clock stopped, the value
    /// the clock's `points` stopped at; before a joker doubles it.
    pub points: i32,
}

impl From<QuestionEnd> for QuestionEndView {
    fn from(end: QuestionEnd) -> QuestionEndView {
        QuestionEndView { timed_out: end.timed_out, points: end.points }
    }
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PlayerView {
    pub buzzer: BuzzerId,
    pub name: String,
    pub score: i32,
    pub enabled: bool,
    pub total_answer_ms: u64,
    /// The player's place in the ranking, from 1, shared with the players
    /// equal to them (`Game::ranking`); `None` for disabled players.
    pub rank: Option<usize>,
    pub answered: bool,
    /// The player's answer in the current question. For the Director only;
    /// the projector must not show it before the question closes.
    pub answer: Option<Button>,
    /// Whether `answer` is right; for the Director only, like `answer`.
    pub answer_correct: Option<bool>,
    pub answer_ms: Option<u64>,
    pub locked_out: bool,
    /// Switched on or registered while the current fastest-finger question
    /// was under way, so plays from the next question (`Game::joins_next`).
    pub joins_next: bool,
    /// Score change from the current question.
    pub delta: Option<i32>,
    /// The player's joker in the show (`QuizSettings::jokers`).
    pub joker: JokerView,
}

/// A player's joker: whether they play it on the current question, how
/// many they have left, and whether the quizmaster can play it or take it
/// back now (`Game::can_set_joker`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct JokerView {
    /// On the current question, as the projector shows it.
    pub on: bool,
    /// On the question a joker played now goes on (`Game::joker_slide`):
    /// the current one, or between questions the next; what the
    /// quizmaster's switch shows and changes.
    pub chosen: bool,
    pub left: u8,
    pub can_change: bool,
}

impl Game {
    /// The question clock at `now`, with the points a correct answer earns then.
    /// The app sends it on every tick while the clock runs, so no window has to
    /// compute time or points itself.
    pub fn clock_view(&self, now: u64) -> Option<ClockView> {
        let clock = self.clock()?;
        let elapsed_ms = clock.elapsed_ms(now);
        Some(ClockView {
            limit_ms: clock.limit_ms,
            remaining_ms: clock.remaining_ms(now),
            elapsed_ms,
            running: clock.is_running(),
            points: self.question().map_or(0, |q| q.points_at(elapsed_ms)),
        })
    }

    /// How the players a closed everyone-answers question counted did.
    fn results(&self) -> Option<AnswerResults> {
        let question = self.question().filter(|q| q.mode == AnswerMode::Everyone && self.has_results())?;
        let answers: Vec<&Response> = self.counted().iter().filter_map(|b| self.responses().get(b)).collect();
        let right = answers.iter().filter(|r| r.is_right(question)).count();
        Some(AnswerResults { right, wrong: answers.len() - right, none: self.counted().len() - answers.len() })
    }

    /// How many of the players a closed everyone-answers question counted
    /// gave each of its answers.
    fn answer_counts(&self) -> Option<Vec<usize>> {
        let question = self.question().filter(|q| q.mode == AnswerMode::Everyone && self.has_results())?;
        let mut counts = vec![0; question.answers.len()];
        for response in self.counted().iter().filter_map(|b| self.responses().get(b)) {
            if let Some(count) = response.button.answer_index().and_then(|i| counts.get_mut(i)) {
                *count += 1;
            }
        }
        Some(counts)
    }

    /// How a buzz of the current question stands, none when it was passed over.
    fn buzz_state(&self, buzz: &Buzz) -> Option<BuzzState> {
        match self.phase() {
            _ if self.locked_out().contains(&buzz.buzzer) => Some(BuzzState::Wrong),
            Phase::Question(QuestionStep::Buzzed { buzzer, .. }) if *buzzer == buzz.buzzer => Some(BuzzState::Answering),
            Phase::Question(QuestionStep::Revealed { winner: Some(winner) }) if *winner == buzz.buzzer => Some(BuzzState::Right),
            Phase::Question(QuestionStep::Running { .. } | QuestionStep::Buzzed { .. }) if self.waits_turn(buzz.buzzer) => {
                Some(BuzzState::Waiting)
            }
            _ => None,
        }
    }

    /// The question closed and counted somebody, so it has results to show.
    fn has_results(&self) -> bool {
        let closed = matches!(self.phase(), Phase::Question(QuestionStep::Closed | QuestionStep::Revealed { .. }));
        closed && !self.counted().is_empty()
    }

    pub fn view(&self, now: u64) -> GameView {
        let question = self.question();
        let players: Vec<PlayerView> = self
            .standings()
            .into_iter()
            .map(|(rank, p)| PlayerView {
                buzzer: p.buzzer,
                name: p.name.clone(),
                score: p.score,
                enabled: p.enabled,
                total_answer_ms: p.total_answer_ms,
                rank,
                answered: self.responses().contains_key(&p.buzzer),
                answer: self.responses().get(&p.buzzer).map(|r| r.button),
                answer_correct: self.responses().get(&p.buzzer).map(|r| question.is_some_and(|q| r.is_right(q))),
                answer_ms: self.responses().get(&p.buzzer).map(|r| r.elapsed_ms),
                locked_out: self.locked_out().contains(&p.buzzer),
                joins_next: self.joins_next().contains(&p.buzzer),
                joker: {
                    let chosen = self.joker_chosen(p.buzzer);
                    let on = self.plays_joker(p.buzzer);
                    JokerView { on, chosen, left: self.jokers_left(p.buzzer), can_change: self.can_set_joker(p.buzzer, !chosen) }
                },
                delta: self.delta(p.buzzer),
            })
            .collect();

        let enabled: Vec<&PlayerView> = players.iter().filter(|p| p.enabled).collect();
        GameView {
            quiz_title: self.quiz().title.clone(),
            slide_index: self.slide_index(),
            slide_count: self.quiz().slides.len(),
            phase: self.phase().clone(),
            slide: self.current_slide().cloned(),
            next_slide: self.following(),
            previous_slide: self.previous(),
            clock: self.clock_view(now),
            question_end: self.question_end().map(QuestionEndView::from),
            enabled_count: enabled.len(),
            answered_count: enabled.iter().filter(|p| p.answered).count(),
            answer_counts: self.answer_counts(),
            answer_shares: question.map(|q| (0..q.answers.len()).map(|i| q.share_of(i)).collect()).unwrap_or_default(),
            results: self.results(),
            buzzed: match self.phase() {
                Phase::Question(QuestionStep::Buzzed { buzzer, .. }) => Some(*buzzer),
                _ => None,
            },
            buzzes: self
                .buzzes()
                .iter()
                .filter_map(|buzz| Some(BuzzView { buzzer: buzz.buzzer, button: buzz.button, state: self.buzz_state(buzz)? }))
                .collect(),
            leaderboard_visible: self.leaderboard_visible(),
            controls: self.controls(),
            on_hold: self.on_hold(),
            video_plays: self.video_plays(),
            askings: self.askings(),
            step_no: self.step_no(),
            auto_step: self.pending_step().zip(self.auto_step_wait()).map(|((action, _, at), (_, total_ms))| AutoStepView {
                action,
                in_ms: at.saturating_sub(now),
                total_ms,
            }),
            step_held: self.step_held(),
            settings: self.quiz().settings,
            pronunciations: self.quiz().pronunciations.clone(),
            read_aloud: self.read_aloud(),
            read_correct_answer: self.reads(ReadPart::CorrectAnswer),
            read_info_slides: self.reads(ReadPart::InfoSlides),
            music: self.music(),
            welcome: (self.phase() == &Phase::Welcome).then(|| self.quiz().welcome.clone()),
            intro_sound: self.intro_sound(),
            buzzers_held: self.welcome_holds_buzzers(),
            teams: self
                .teams()
                .iter()
                .map(|name| TeamView {
                    name: name.clone(),
                    buzzer: self.players().find(|p| same_name(&p.name, name)).map(|p| p.buzzer),
                })
                .collect(),
            players,
        }
    }
}
