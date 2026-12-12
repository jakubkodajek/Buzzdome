//! A quiz's advanced settings (spec QZ-11): how its show runs, for the whole
//! quiz. Every default keeps the show as it ran before there were settings,
//! but for one: since rules version 7 a question's clock starts as the
//! question is shown, as in the reference app, and `start_on_next` brings
//! back the step of Next that started it. A value a build cannot read
//! reads as its default, so a quiz always opens and plays.

use schemars::JsonSchema;
use serde::{Deserialize, Deserializer, Serialize};
use ts_rs::TS;

/// Seconds the show waits by default before it acts on everyone having answered.
pub const DEFAULT_ALL_ANSWERED_DELAY_S: u8 = 3;
/// Longest wait, in seconds, before the show acts on everyone having answered.
pub const MAX_ALL_ANSWERED_DELAY_S: u8 = 10;
/// Seconds a question's answer stays on screen by default before the show goes on by itself.
pub const DEFAULT_AFTER_REVEAL_DELAY_S: u8 = 5;
/// Longest wait, in seconds, before the show goes on from a question's answer.
pub const MAX_AFTER_REVEAL_DELAY_S: u8 = 60;
/// Highest voice number of the app's voice model (voices 0 to this).
pub const MAX_VOICE: u8 = 9;
/// The first voice that sounds male: the ones before it sound female
/// (the quiz file's contract, `docs/quiz-format.md`).
pub const FIRST_MALE_VOICE: u8 = 5;
/// How fast the voice reads, in percent of the model's own pace: the
/// slowest, the default and the fastest.
pub const MIN_VOICE_SPEED: u8 = 80;
pub const DEFAULT_VOICE_SPEED: u8 = 100;
pub const MAX_VOICE_SPEED: u8 = 120;
/// The speeds offered are this many percent apart.
pub const VOICE_SPEED_STEP: u8 = 10;
/// Most jokers a player can have in a show.
pub const MAX_JOKERS: u8 = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[ts(export)]
#[serde(rename_all = "camelCase", default)]
pub struct QuizSettings {
    /// A question shown waits for the quizmaster's Next to start its clock
    /// and take answers; by default they start as the question is shown
    /// (`Game::starts_as_shown`).
    #[serde(with = "crate::style::lenient_or_default")]
    #[schemars(with = "bool")]
    #[ts(as = "bool")]
    pub start_on_next: bool,
    /// What the show does once a question has nobody left to answer.
    #[serde(with = "crate::style::lenient_or_default")]
    #[schemars(with = "AllAnswered")]
    #[ts(as = "AllAnswered")]
    pub all_answered: AllAnswered,
    /// Seconds it waits before it does it, up to `MAX_ALL_ANSWERED_DELAY_S`;
    /// the quizmaster can step in meanwhile.
    #[serde(with = "all_answered_delay")]
    #[schemars(with = "u8", range(max = MAX_ALL_ANSWERED_DELAY_S))]
    #[ts(as = "u8")]
    pub all_answered_delay_s: u8,
    /// Once a question's answer is shown, the show goes on to the next
    /// slide by itself after `next_after_reveal_delay_s`; the quizmaster
    /// can step in meanwhile.
    #[serde(with = "crate::style::lenient_or_default")]
    #[schemars(with = "bool")]
    #[ts(as = "bool")]
    pub next_after_reveal: bool,
    /// Seconds, up to `MAX_AFTER_REVEAL_DELAY_S`.
    #[serde(with = "after_reveal_delay")]
    #[schemars(with = "u8", range(max = MAX_AFTER_REVEAL_DELAY_S))]
    #[ts(as = "u8")]
    pub next_after_reveal_delay_s: u8,
    /// A timed question's clock runs to its end even once nobody is left
    /// to answer; the question then closes as everyone having answered it.
    #[serde(with = "crate::style::lenient_or_default")]
    #[schemars(with = "bool")]
    #[ts(as = "bool")]
    pub run_clock_out: bool,
    /// The projector does not mark a question's right answers when they
    /// are shown, so the quizmaster can tell them; the Director still does.
    #[serde(with = "crate::style::lenient_or_default")]
    #[schemars(with = "bool")]
    #[ts(as = "bool")]
    pub hide_answer: bool,
    /// In an everyone-answers question a player can change their answer
    /// while it runs: their last answer counts, with its time.
    #[serde(with = "crate::style::lenient_or_default")]
    #[schemars(with = "bool")]
    #[ts(as = "bool")]
    pub change_answer: bool,
    /// A fastest-finger question takes one buzz: once it is judged wrong,
    /// nobody else can buzz in.
    #[serde(with = "crate::style::lenient_or_default")]
    #[schemars(with = "bool")]
    #[ts(as = "bool")]
    pub one_buzz: bool,
    /// In an everyone-answers question a player who gives no answer loses
    /// the question's penalty, as for a wrong answer.
    #[serde(with = "crate::style::lenient_or_default")]
    #[schemars(with = "bool")]
    #[ts(as = "bool")]
    pub no_answer_penalty: bool,
    /// The projector does not show what a fastest-finger buzz won or lost;
    /// the leaderboard shows the scores.
    #[serde(with = "crate::style::lenient_or_default")]
    #[schemars(with = "bool")]
    #[ts(as = "bool")]
    pub hide_buzz_points: bool,
    /// Once an everyone-answers question's answer is shown, the projector
    /// draws on each answer a bar for the share of the players the question
    /// counted who gave it: an answer chart.
    #[serde(with = "crate::style::lenient_or_default")]
    #[schemars(with = "bool")]
    #[ts(as = "bool")]
    pub answer_chart: bool,
    /// Jokers each player has for the show, up to `MAX_JOKERS`; none by
    /// default. A player's joker doubles what one question gives them,
    /// the penalty too; the quizmaster plays it before the question ends.
    #[serde(with = "jokers")]
    #[schemars(with = "u8", range(max = MAX_JOKERS))]
    #[ts(as = "u8")]
    pub jokers: u8,
    /// The language the quiz is written in, for the voice that reads it out.
    #[serde(with = "crate::style::lenient_or_default")]
    #[schemars(with = "QuizLanguage")]
    #[ts(as = "QuizLanguage")]
    pub language: QuizLanguage,
    /// The Director reads each question out in a voice of `language` when
    /// it comes on screen; the quizmaster can stop it or have it read again.
    #[serde(with = "crate::style::lenient_or_default")]
    #[schemars(with = "ReadAloud")]
    #[ts(as = "ReadAloud")]
    pub read_aloud: ReadAloud,
    /// Which of the voice model's voices reads, 0 to `MAX_VOICE`: those below
    /// `FIRST_MALE_VOICE` sound female, the rest male.
    #[serde(with = "voice")]
    #[schemars(with = "u8", range(max = MAX_VOICE))]
    #[ts(as = "u8")]
    pub voice: u8,
    /// A question that starts as shown and is read out waits for the
    /// reading to end before its clock starts (`Command::ReadingDone`);
    /// by default the clock runs while the voice reads.
    #[serde(with = "crate::style::lenient_or_default")]
    #[schemars(with = "bool")]
    #[ts(as = "bool")]
    pub clock_after_reading: bool,
    /// How fast the voice reads, in percent of its own pace, from
    /// `MIN_VOICE_SPEED` to `MAX_VOICE_SPEED`.
    #[serde(with = "voice_speed")]
    #[schemars(with = "u8", range(min = MIN_VOICE_SPEED, max = MAX_VOICE_SPEED))]
    #[ts(as = "u8")]
    pub voice_speed: u8,
    /// Once a question's answer is shown, the Director says which answer
    /// was right, by its letter and words.
    #[serde(with = "crate::style::lenient_or_default")]
    #[schemars(with = "bool")]
    #[ts(as = "bool")]
    pub read_correct_answer: bool,
    /// The Director reads out each section and explanation slide as it
    /// comes on screen: its title and text.
    #[serde(with = "crate::style::lenient_or_default")]
    #[schemars(with = "bool")]
    #[ts(as = "bool")]
    pub read_info_slides: bool,
}

impl Default for QuizSettings {
    fn default() -> Self {
        QuizSettings {
            start_on_next: false,
            all_answered: AllAnswered::Wait,
            all_answered_delay_s: DEFAULT_ALL_ANSWERED_DELAY_S,
            next_after_reveal: false,
            next_after_reveal_delay_s: DEFAULT_AFTER_REVEAL_DELAY_S,
            run_clock_out: false,
            hide_answer: false,
            change_answer: false,
            one_buzz: false,
            no_answer_penalty: false,
            hide_buzz_points: false,
            answer_chart: false,
            jokers: 0,
            language: QuizLanguage::Cs,
            read_aloud: ReadAloud::Off,
            voice: 0,
            clock_after_reading: false,
            voice_speed: DEFAULT_VOICE_SPEED,
            read_correct_answer: false,
            read_info_slides: false,
        }
    }
}

impl QuizSettings {
    pub fn is_default(&self) -> bool {
        *self == QuizSettings::default()
    }

    /// See `all_answered_delay_s`.
    pub fn all_answered_delay_ms(&self) -> u64 {
        seconds_to_ms(self.all_answered_delay_s, MAX_ALL_ANSWERED_DELAY_S)
    }

    /// See `next_after_reveal_delay_s`.
    pub fn next_after_reveal_delay_ms(&self) -> u64 {
        seconds_to_ms(self.next_after_reveal_delay_s, MAX_AFTER_REVEAL_DELAY_S)
    }
}

fn seconds_to_ms(seconds: u8, max: u8) -> u64 {
    u64::from(seconds.min(max)) * 1000
}

/// What the show does once a question has nobody left to answer: every
/// player switched on answered it, or in fastest finger answered it wrong.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum AllAnswered {
    /// The closed question waits for the quizmaster's Next.
    #[default]
    Wait,
    /// The right answer is shown, as Next would show it.
    Reveal,
    /// The show goes on to the next slide without showing the right answer.
    NextSlide,
}

impl AllAnswered {
    /// The step the show takes by itself; none when it waits.
    pub fn auto_step(self) -> Option<AutoStep> {
        match self {
            AllAnswered::Wait => None,
            AllAnswered::Reveal => Some(AutoStep::Reveal),
            AllAnswered::NextSlide => Some(AutoStep::NextSlide),
        }
    }
}

/// The language a quiz is written in, by its ISO 639-1 code: the ones the
/// app's voices read (the voice model has more, which can be added here).
/// It also names the language of a spreadsheet export's column headings
/// (`sheet::export_table`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum QuizLanguage {
    #[default]
    Cs,
    En,
}

impl QuizLanguage {
    /// Every language, in the order the quizmaster picks from.
    pub const ALL: [QuizLanguage; 2] = [QuizLanguage::Cs, QuizLanguage::En];

    /// Its ISO 639-1 code, as the quiz file writes it (`cs`, `en`).
    pub fn code(self) -> &'static str {
        match self {
            QuizLanguage::Cs => "cs",
            QuizLanguage::En => "en",
        }
    }

    /// The language of `code` (`code`); None for one the app has not.
    pub fn of_code(code: &str) -> Option<QuizLanguage> {
        QuizLanguage::ALL.into_iter().find(|language| language.code() == code)
    }
}

/// What of a question the Director reads out when it comes on screen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS, JsonSchema)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum ReadAloud {
    /// Nothing is read out.
    #[default]
    Off,
    /// The question's text.
    Question,
    /// The question's text, then each answer with its letter.
    QuestionAndAnswers,
}

/// What the Director reads out besides the questions, each switched on
/// or off on its own (`Command::SetReading`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum ReadPart {
    /// Which answer was right, once a question's answer is shown
    /// (`QuizSettings::read_correct_answer`).
    CorrectAnswer,
    /// Section and explanation slides (`QuizSettings::read_info_slides`).
    InfoSlides,
}

/// A step the show takes by itself: once everyone answered (`AllAnswered`),
/// or once a question's answer was shown (`QuizSettings::next_after_reveal`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum AutoStep {
    Reveal,
    NextSlide,
}

/// A whole number, such as a wait in seconds: one larger than `max` reads
/// as `max`, and one that is not a whole number as `default`.
pub(crate) fn read_count_up_to<'de, D: Deserializer<'de>>(deserializer: D, default: u8, max: u8) -> Result<u8, D::Error> {
    let value = Option::<serde_json::Value>::deserialize(deserializer)?;
    let count = value.as_ref().and_then(serde_json::Value::as_u64);
    Ok(count.map_or(default, |n| u8::try_from(n).unwrap_or(u8::MAX).min(max)))
}

/// A module for `#[serde(with)]` that reads a number with `read_count_up_to`.
macro_rules! count_up_to {
    ($module:ident, $default:expr, $max:expr) => {
        mod $module {
            use serde::{Deserializer, Serialize, Serializer};

            pub fn serialize<S: Serializer>(count: &u8, serializer: S) -> Result<S::Ok, S::Error> {
                count.serialize(serializer)
            }

            pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u8, D::Error> {
                $crate::settings::read_count_up_to(deserializer, $default, $max)
            }
        }
    };
}
pub(crate) use count_up_to;

count_up_to!(all_answered_delay, super::DEFAULT_ALL_ANSWERED_DELAY_S, super::MAX_ALL_ANSWERED_DELAY_S);
count_up_to!(after_reveal_delay, super::DEFAULT_AFTER_REVEAL_DELAY_S, super::MAX_AFTER_REVEAL_DELAY_S);
count_up_to!(jokers, 0, super::MAX_JOKERS);
count_up_to!(voice, 0, super::MAX_VOICE);

/// The voice's speed: one outside the range reads as the nearest end of
/// it, and one between the steps as the nearest step.
mod voice_speed {
    use super::{DEFAULT_VOICE_SPEED, MAX_VOICE_SPEED, MIN_VOICE_SPEED, VOICE_SPEED_STEP};
    use serde::{Deserializer, Serialize, Serializer};

    pub fn serialize<S: Serializer>(speed: &u8, serializer: S) -> Result<S::Ok, S::Error> {
        speed.serialize(serializer)
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u8, D::Error> {
        let speed = super::read_count_up_to(deserializer, DEFAULT_VOICE_SPEED, MAX_VOICE_SPEED)?.max(MIN_VOICE_SPEED);
        let steps = (speed - MIN_VOICE_SPEED + VOICE_SPEED_STEP / 2) / VOICE_SPEED_STEP;
        Ok(MIN_VOICE_SPEED + steps * VOICE_SPEED_STEP)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_language_code_is_the_one_the_quiz_file_writes() {
        for language in QuizLanguage::ALL {
            assert_eq!(serde_json::to_value(language).unwrap(), language.code());
            assert_eq!(QuizLanguage::of_code(language.code()), Some(language));
        }
        assert_eq!(QuizLanguage::of_code("de"), None);
    }

    fn read(json: &str) -> QuizSettings {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn settings_left_out_keep_the_show_as_it_was() {
        assert_eq!(read("{}"), QuizSettings::default());
        assert_eq!(QuizSettings::default().all_answered, AllAnswered::Wait);
        assert!(QuizSettings::default().is_default());
    }

    #[test]
    fn a_setting_that_does_not_read_reads_as_its_default() {
        let settings = read(r#"{ "allAnswered": "dance", "allAnsweredDelayS": "soon", "oneBuzz": "yes", "nextAfterRevealDelayS": null, "jokers": 1.5 }"#);
        assert_eq!(settings, QuizSettings::default());
        assert_eq!(read(r#"{ "allAnsweredDelayS": -1 }"#).all_answered_delay_s, DEFAULT_ALL_ANSWERED_DELAY_S);
        assert_eq!(read(r#"{ "allAnswered": "reveal" }"#).all_answered, AllAnswered::Reveal);
        assert!(read(r#"{ "hideAnswer": true, "changeAnswer": 1 }"#).hide_answer);
        let speech = read(r#"{ "language": "tlh", "readAloud": "sing" }"#);
        assert_eq!((speech.language, speech.read_aloud), (QuizLanguage::Cs, ReadAloud::Off));
        assert_eq!(read(r#"{ "language": "en", "readAloud": "question" }"#).language, QuizLanguage::En);
        assert_eq!((read(r#"{ "voice": 12 }"#).voice, read(r#"{ "voice": "M1" }"#).voice), (MAX_VOICE, 0));
    }

    #[test]
    fn a_wait_past_the_longest_reads_as_the_longest() {
        for seconds in ["11", "255", "100000"] {
            let settings = read(&format!(r#"{{ "allAnsweredDelayS": {seconds} }}"#));
            assert_eq!(settings.all_answered_delay_s, MAX_ALL_ANSWERED_DELAY_S, "{seconds}");
        }
        assert_eq!(read(r#"{ "allAnsweredDelayS": 0 }"#).all_answered_delay_ms(), 0);
        let settings = read(r#"{ "nextAfterRevealDelayS": 61, "jokers": 99 }"#);
        assert_eq!((settings.next_after_reveal_delay_s, settings.next_after_reveal_delay_ms()), (MAX_AFTER_REVEAL_DELAY_S, 60_000));
        assert_eq!(settings.jokers, MAX_JOKERS);
    }

    #[test]
    fn a_voice_speed_out_of_range_reads_as_the_nearest_end() {
        assert_eq!(read("{}").voice_speed, DEFAULT_VOICE_SPEED);
        assert_eq!(read(r#"{ "voiceSpeed": 90 }"#).voice_speed, 90);
        assert_eq!(read(r#"{ "voiceSpeed": 10 }"#).voice_speed, MIN_VOICE_SPEED);
        assert_eq!(read(r#"{ "voiceSpeed": 400 }"#).voice_speed, MAX_VOICE_SPEED);
        assert_eq!(read(r#"{ "voiceSpeed": "fast" }"#).voice_speed, DEFAULT_VOICE_SPEED);
        assert_eq!(read(r#"{ "voiceSpeed": -90 }"#).voice_speed, DEFAULT_VOICE_SPEED);
        assert_eq!(read(r#"{ "voiceSpeed": 94 }"#).voice_speed, 90);
        assert_eq!(read(r#"{ "voiceSpeed": 95 }"#).voice_speed, 100);
        assert_eq!(read(r#"{ "voiceSpeed": 119 }"#).voice_speed, MAX_VOICE_SPEED);
    }

    #[test]
    fn a_quiz_keeps_its_settings_and_leaves_default_ones_out() {
        use crate::model::Quiz;
        let mut quiz = Quiz::new("Q", vec![]);
        assert!(!serde_json::to_string(&quiz).unwrap().contains("settings"));
        quiz.settings.all_answered = AllAnswered::Reveal;
        assert_eq!(Quiz::from_json(&serde_json::to_string(&quiz).unwrap()).unwrap().settings, quiz.settings);
        let unread = r#"{ "schemaVersion": 5, "title": "Q", "theme": null, "slides": [], "settings": "fast" }"#;
        assert_eq!(Quiz::from_json(unread).unwrap().settings, QuizSettings::default());
    }

    #[test]
    fn settings_read_back_the_same() {
        let settings = QuizSettings {
            start_on_next: true,
            all_answered: AllAnswered::NextSlide,
            all_answered_delay_s: 7,
            next_after_reveal: true,
            next_after_reveal_delay_s: 30,
            run_clock_out: true,
            hide_answer: true,
            change_answer: true,
            one_buzz: true,
            no_answer_penalty: true,
            hide_buzz_points: true,
            answer_chart: true,
            jokers: 2,
            language: QuizLanguage::En,
            read_aloud: ReadAloud::QuestionAndAnswers,
            voice: 4,
            clock_after_reading: true,
            voice_speed: 110,
            read_correct_answer: true,
            read_info_slides: true,
        };
        let json = serde_json::to_string(&settings).unwrap();
        assert_eq!(
            json,
            r#"{"startOnNext":true,"allAnswered":"nextSlide","allAnsweredDelayS":7,"nextAfterReveal":true,"nextAfterRevealDelayS":30,"runClockOut":true,"hideAnswer":true,"changeAnswer":true,"oneBuzz":true,"noAnswerPenalty":true,"hideBuzzPoints":true,"answerChart":true,"jokers":2,"language":"en","readAloud":"questionAndAnswers","voice":4,"clockAfterReading":true,"voiceSpeed":110,"readCorrectAnswer":true,"readInfoSlides":true}"#
        );
        assert_eq!(read(&json), settings);
    }
}
