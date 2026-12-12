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
    /// as a whole word, ignoring case but not accents; an inflected form
    /// ("Conneryho") needs its own entry.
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
