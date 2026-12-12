//! The quiz's pronunciation list: words the voice reads wrongly and how to
//! say them instead (`Quiz::pronunciations`). The UI applies it to every
//! text it hands the voice (`app/src/audio/pronunciation.ts`); the core
//! only reads, writes and checks the list.

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// One word or phrase of the pronunciation list and how the voice says it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct Pronunciation {
    /// The word or phrase as the quiz writes it, such as "Connery". Matched
    /// as a whole word, in small or capital letters alike but with its
    /// accents; a word of one letter or all in capitals only as written
    /// ("NATO" is not "nato"). An inflected form ("Conneryho") needs its
    /// own entry.
    #[schemars(length(min = 1, max = crate::text_limits::MAX_PRONUNCIATION_CHARS))]
    pub word: String,
    /// What the voice says in its place, written as it sounds in the quiz's
    /// language, such as "Koneri". Empty: the word is read as written.
    #[schemars(length(max = crate::text_limits::MAX_PRONUNCIATION_CHARS))]
    pub say_as: String,
}

impl Pronunciation {
    /// The entry `value` holds: an object with a `word` that is not blank
    /// and a `sayAs`, both texts. Anything else reads as none.
    pub fn from_value(value: &serde_json::Value) -> Option<Pronunciation> {
        let word = value.get("word")?.as_str()?;
        let say_as = value.get("sayAs")?.as_str()?;
        (!word.trim().is_empty()).then(|| Pronunciation { word: word.to_owned(), say_as: say_as.to_owned() })
    }

    /// What tells two entries' words apart, as the UI finds a word in a
    /// text (`app/src/audio/pronunciation.ts`): composed accents (NFC),
    /// without spaces around it and with each run of spaces one, every
    /// apostrophe alike, no U+FEFF, and in small letters, but as written for a word
    /// found only so: one letter ("A" is not the word "a"), or capitals
    /// ("NATO" is not "nato"). Two entries with one key are one word.
    pub fn key(word: &str) -> String {
        use unicode_normalization::UnicodeNormalization;
        // U+FEFF is an invisible mark, no part of a word; the UI drops it too.
        let composed: String = word.nfc().filter(|c| *c != '\u{feff}').collect();
        let spaced = composed.split_whitespace().collect::<Vec<_>>().join(" ");
        let text: String = spaced.chars().map(|c| if APOSTROPHES.contains(c) { '\'' } else { c }).collect();
        if is_found_as_written(&text) {
            text
        } else {
            text.to_lowercase()
        }
    }
}

/// The apostrophes a word may be written with, each found as any other.
const APOSTROPHES: &str = "'’‘ʼ";

/// Whether `word` is found only as written: one letter, or two or more
/// all in capitals.
fn is_found_as_written(word: &str) -> bool {
    let letters: Vec<char> = word.chars().filter(|c| c.is_alphabetic()).collect();
    letters.len() == 1 || (letters.len() >= 2 && letters.iter().all(|c| c.is_uppercase()))
}

/// `list` as a quiz file keeps it: an entry with a blank word (a row the
/// editor left empty) left out, and each word without spaces around it.
pub fn written(list: &[Pronunciation]) -> Vec<Pronunciation> {
    list.iter()
        .filter(|entry| !entry.word.trim().is_empty())
        .map(|entry| Pronunciation { word: entry.word.trim().to_owned(), say_as: entry.say_as.clone() })
        .collect()
}

/// The list as `#[serde(with)]` module: an entry that does not read
/// (`Pronunciation::from_value`) is left out and the rest kept, and a value
/// that is no list reads as an empty one (`ReadQuiz::dropped` says so).
pub(crate) mod lenient_list {
    use super::Pronunciation;
    use serde::{Deserialize, Deserializer, Serialize, Serializer};

    pub fn serialize<S: Serializer>(list: &[Pronunciation], serializer: S) -> Result<S::Ok, S::Error> {
        super::written(list).serialize(serializer)
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Vec<Pronunciation>, D::Error> {
        let value = Option::<serde_json::Value>::deserialize(deserializer)?;
        Ok(value.as_ref().and_then(serde_json::Value::as_array).into_iter().flatten().filter_map(Pronunciation::from_value).collect())
    }
}

#[cfg(test)]
mod key_tests {
    use super::Pronunciation;

    #[test]
    fn a_words_key_is_how_the_ui_finds_it() {
        let key = Pronunciation::key;
        assert_eq!(key("Dvo\u{0159}\u{00e1}k"), key("Dvor\u{030c}a\u{0301}k"), "composed or not");
        assert_eq!(key(" Sean   Connery "), key("sean connery"));
        assert_eq!(key("O’Neill"), key("o'neill"));
        assert_ne!(key("NATO"), key("nato"), "capitals are found only as written");
        assert_ne!(key("A"), key("a"), "one letter is found only as written");
        assert_eq!(key("Goethe"), "goethe");
    }

    /// The cases the UI's matching is checked against too (`pronunciation.ts`), so the two agree.
    #[test]
    fn a_words_key_agrees_with_the_shared_cases() {
        let cases: Vec<serde_json::Value> = serde_json::from_str(include_str!("../../../app/src/audio/pronunciation-keys.json")).unwrap();
        assert!(cases.len() >= 10);
        for case in cases {
            let (a, b) = (case["a"].as_str().unwrap(), case["b"].as_str().unwrap());
            let same = case["same"].as_bool().unwrap();
            assert_eq!(Pronunciation::key(a) == Pronunciation::key(b), same, "{a:?} and {b:?}: {}", case["why"]);
            // The very keys the UI's `keyOf` gives.
            assert_eq!([Pronunciation::key(a), Pronunciation::key(b)], [case["keyA"].as_str().unwrap(), case["keyB"].as_str().unwrap()], "{}", case["why"]);
        }
    }
}
