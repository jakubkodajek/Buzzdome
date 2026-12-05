//! Fastest-finger presses in the order the buzzers' own timers give.
//!
//! A receiver that reports with each press how long after its light last
//! changed the buzzer was pressed (`Press::timer`) shows who pressed first
//! once their light turned ready, however the radio delivered the presses.
//! Presses made at almost the same moment can arrive a little apart and in
//! any order, so in a fastest-finger round the first one waits a short
//! window for the others; then all of them go on, the lowest timer first.
//! The window only orders them: each counts from when it arrived itself, so
//! a press that arrives after time up does not count because an earlier
//! one opened the window (the game's grace after time up covers the
//! receiver's delay). Within a batch, the times can so go back by up to
//! the window.

use crate::Press;

#[derive(Debug)]
pub struct TimerOrder {
    window_ms: u64,
    /// When the first press waiting arrived, and the presses waiting, in
    /// arrival order, each with when it arrived.
    held: Option<(u64, Vec<(Press, u64)>)>,
}

impl TimerOrder {
    pub fn new(window_ms: u64) -> TimerOrder {
        TimerOrder { window_ms, held: None }
    }

    /// The presses of one report, received at `at_ms`: those to pass on now,
    /// each with the time it arrived, which it counts from. While `hold`, in a fastest-finger
    /// round, a press with a timer waits for the others of its moment
    /// instead; a press without one goes on at once, as nothing orders it.
    pub fn take(&mut self, presses: Vec<Press>, at_ms: u64, hold: bool) -> Vec<(Press, u64)> {
        let mut out = if hold { self.release(at_ms) } else { self.flush() };
        for press in presses {
            if hold && press.timer.is_some() {
                self.held.get_or_insert_with(|| (at_ms, Vec::new())).1.push((press, at_ms));
            } else {
                out.push((press, at_ms));
            }
        }
        out
    }

    /// When the presses waiting are due, if any wait.
    pub fn due_ms(&self) -> Option<u64> {
        self.held.as_ref().map(|(since, _)| since + self.window_ms)
    }

    /// The presses whose wait is over at `now_ms`, lowest timer first.
    pub fn release(&mut self, now_ms: u64) -> Vec<(Press, u64)> {
        match self.due_ms() {
            Some(due) if now_ms >= due => self.flush(),
            _ => Vec::new(),
        }
    }

    /// Every press waiting, lowest timer first, without waiting longer: when
    /// the round ends or the receiver goes. Equal timers keep the order the
    /// presses arrived in; each keeps its own arrival.
    pub fn flush(&mut self) -> Vec<(Press, u64)> {
        let Some((_, mut presses)) = self.held.take() else { return Vec::new() };
        presses.sort_by_key(|(press, _)| press.timer);
        presses
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use quiz_core::{AnswerMode, BuzzerId, Button, Command, CorrectAnswer, Game, Phase, Question, QuestionStep, Quiz, Slide, SlideContent, Stamped};

    fn timed(buzzer: BuzzerId, timer: u32) -> Press {
        Press::timed(buzzer, Button::Big, timer)
    }

    #[test]
    fn a_round_goes_by_the_timers_after_the_window() {
        let mut order = TimerOrder::new(100);
        assert!(order.take(vec![timed(1, 900)], 1_000, true).is_empty());
        assert_eq!(order.due_ms(), Some(1_100));
        assert!(order.take(vec![timed(2, 400), timed(3, 900)], 1_040, true).is_empty());
        assert!(order.release(1_099).is_empty());
        // Buzzer 2 pressed first after its light, though its press came later.
        // Each keeps its own arrival.
        assert_eq!(order.release(1_100), [(timed(2, 400), 1_040), (timed(1, 900), 1_000), (timed(3, 900), 1_040)]);
        assert_eq!(order.due_ms(), None);
    }

    #[test]
    fn a_press_after_the_window_begins_the_next() {
        let mut order = TimerOrder::new(100);
        order.take(vec![timed(1, 300)], 1_000, true);
        // Due before this report was read: the first window goes on first.
        assert_eq!(order.take(vec![timed(2, 100)], 1_150, true), [(timed(1, 300), 1_000)]);
        assert_eq!(order.flush(), [(timed(2, 100), 1_150)]);
    }

    /// A fastest-finger question with answers, its clock running from
    /// 1 000 for 10 s, buzzers 1 to 3 registered.
    fn fastest_finger_running() -> Game {
        let question = Question {
            text: "Q?".into(),
            mode: AnswerMode::FastestFinger,
            answers: vec!["A".into(), "B".into(), "C".into(), "D".into()],
            correct: vec![CorrectAnswer::full(1)],
            time_limit_s: 10,
            points: 100,
            points_end: None,
            penalty: 0,
            read_as: String::new(),
        };
        let mut game = Game::new(Quiz::new("T", vec![Slide::new("q", SlideContent::Question(question))]));
        for buzzer in 1..=3 {
            game.apply(&Stamped { at_ms: 0, command: Command::Press { buzzer, button: Button::Big } }).unwrap();
        }
        game.apply(&Stamped { at_ms: 1_000, command: Command::Next }).unwrap();
        assert!(matches!(game.phase(), Phase::Question(QuestionStep::Running { .. })), "{:?}", game.phase());
        game
    }

    /// When `fastest_finger_running`'s time is up.
    const TIME_UP: u64 = 11_000;

    fn apply(game: &mut Game, released: &[(Press, u64)]) {
        for (press, at_ms) in released {
            let stamped = Stamped { at_ms: *at_ms, command: Command::Press { buzzer: press.buzzer, button: press.button } };
            if !game.ignores(&stamped) {
                game.apply(&stamped).unwrap();
            }
        }
    }

    #[test]
    fn a_press_that_arrives_after_time_up_does_not_count_though_an_earlier_one_opened_the_window() {
        // Buzzer 1 presses 10 ms before time up, buzzer 2 60 ms after it, within the window.
        let mut order = TimerOrder::new(100);
        assert!(order.take(vec![Press::timed(1, Button::Big, 9_990)], TIME_UP - 10, true).is_empty());
        assert!(order.take(vec![Press::timed(2, Button::B, 10_060)], TIME_UP + 60, true).is_empty());
        let released = order.release(TIME_UP + 90);
        assert_eq!(released, [(Press::timed(1, Button::Big, 9_990), TIME_UP - 10), (Press::timed(2, Button::B, 10_060), TIME_UP + 60)]);
        let mut game = fastest_finger_running();
        // Applied before the show thread closes the question, in the grace after time up.
        assert_eq!(game.due_command(TIME_UP + 90), None);
        let late = Stamped { at_ms: TIME_UP + 60, command: Command::Press { buzzer: 2, button: Button::B } };
        assert!(game.ignores(&late));
        apply(&mut game, &released);
        assert!(!matches!(game.phase(), Phase::Question(QuestionStep::Buzzed { buzzer: 2, .. })), "{:?}", game.phase());
    }

    #[test]
    fn a_late_press_with_the_lower_timer_does_not_block_the_one_on_time() {
        let mut order = TimerOrder::new(100);
        order.take(vec![Press::timed(1, Button::B, 9_990)], TIME_UP - 10, true);
        order.take(vec![Press::timed(2, Button::C, 9_000)], TIME_UP + 60, true);
        let released = order.release(TIME_UP + 90);
        // The lower timer first, with the later arrival: the times go back within the batch.
        assert_eq!(released, [(Press::timed(2, Button::C, 9_000), TIME_UP + 60), (Press::timed(1, Button::B, 9_990), TIME_UP - 10)]);
        let mut game = fastest_finger_running();
        apply(&mut game, &released);
        assert!(matches!(game.phase(), Phase::Question(QuestionStep::Buzzed { buzzer: 1, .. })), "{:?}", game.phase());
    }

    #[test]
    fn a_batch_whose_times_go_back_buzzes_in_and_queues_by_the_timers() {
        let mut order = TimerOrder::new(100);
        order.take(vec![Press::timed(1, Button::B, 3_000)], 4_000, true);
        order.take(vec![Press::timed(2, Button::C, 2_960)], 4_040, true);
        let released = order.release(4_100);
        assert_eq!(released, [(Press::timed(2, Button::C, 2_960), 4_040), (Press::timed(1, Button::B, 3_000), 4_000)]);
        let mut game = fastest_finger_running();
        apply(&mut game, &released);
        // Buzzer 2 buzzed first by its timer and answers; buzzer 1 waits its turn.
        assert!(matches!(game.phase(), Phase::Question(QuestionStep::Buzzed { buzzer: 2, .. })), "{:?}", game.phase());
        game.apply(&Stamped { at_ms: 5_000, command: Command::JudgeWrong }).unwrap();
        assert!(matches!(game.phase(), Phase::Question(QuestionStep::Buzzed { buzzer: 1, .. })), "{:?}", game.phase());
        game.apply(&Stamped { at_ms: 5_500, command: Command::JudgeRight }).unwrap();
        let score = |buzzer| game.players().find(|p| p.buzzer == buzzer).map(|p| p.score);
        assert_eq!((score(1), score(2)), (Some(100), Some(0)));
    }

    #[test]
    fn presses_go_on_at_once_outside_a_round_or_without_a_timer() {
        let mut order = TimerOrder::new(100);
        assert_eq!(order.take(vec![timed(1, 300)], 1_000, false), [(timed(1, 300), 1_000)]);
        let untimed = Press::new(4, Button::A);
        assert_eq!(order.take(vec![untimed, timed(2, 50)], 1_010, true), [(untimed, 1_010)]);
        // The round ends: what waits goes on with the next report.
        assert_eq!(order.take(vec![], 1_020, false), [(timed(2, 50), 1_010)]);
        assert!(order.flush().is_empty());
    }
}
