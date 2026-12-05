//! Themes: the look of the stage (spec 5.2). A theme package's `theme.json`
//! lists only what differs from its parent; `resolve_themes` fills in the
//! rest from the parents, so the UI gets every value of every theme.

use crate::media::{extension, is_portable_path, MediaKind};
use crate::style::is_hex_color;
use serde::de::{DeserializeOwned, IgnoredAny};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fmt;
use ts_rs::TS;
use unicode_normalization::char::is_combining_mark;
use unicode_normalization::UnicodeNormalization;

/// The `format` of `theme.json` this app reads (TH-1).
pub const THEME_FORMAT: u32 = 1;
/// The theme a quiz without one uses. Every theme ends at it, so it sets
/// every value (TH-2).
pub const DEFAULT_THEME_ID: &str = "builtin.classic";
/// The ids of the app's own themes start with this; no other theme may take one.
pub const BUILTIN_PREFIX: &str = "builtin.";
/// The ids of the themes made on this computer (by an AI assistant, say)
/// start with this (`custom_theme_id`).
pub const CUSTOM_PREFIX: &str = "custom.";
/// Longest theme id, in bytes.
pub const MAX_THEME_ID_LEN: usize = 100;
/// Longest theme name or author, in characters.
pub const MAX_LABEL_CHARS: usize = 100;
/// Largest `theme.json` read, in bytes: the built-in ones are under 1 KB,
/// and a package's file is read no further.
pub const MAX_THEME_JSON_BYTES: usize = 64 << 10;
/// The value that takes a key from the parent theme (TH-2).
const INHERIT: &str = "default";
/// Font files a theme can bring.
pub const FONT_EXTENSIONS: &[&str] = &["woff2", "woff", "ttf", "otf"];

/// Defines the keys of a section of `theme.json` once: an enum of the keys,
/// and the section with every value filled in, one field per key.
macro_rules! theme_section {
    (
        $(#[$section_doc:meta])* $section:ident<$value:ty>,
        $(#[$key_doc:meta])* $key:ident {
            $($(#[$field_doc:meta])* $variant:ident $field:ident $name:literal,)+
        }
    ) => {
        $(#[$key_doc])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, TS)]
        #[ts(export)]
        pub enum $key {
            $(#[serde(rename = $name)] $variant,)+
        }

        impl $key {
            pub const ALL: &'static [$key] = &[$($key::$variant,)+];

            /// The key as `theme.json` writes it.
            pub fn name(self) -> &'static str {
                match self {
                    $($key::$variant => $name,)+
                }
            }

            fn parse(name: &str) -> Option<$key> {
                $key::ALL.iter().copied().find(|key| key.name() == name)
            }
        }

        $(#[$section_doc])*
        #[derive(Debug, Clone, PartialEq, Serialize, TS)]
        #[ts(export)]
        pub struct $section {
            $($(#[$field_doc])* #[serde(rename = $name)] pub $field: $value,)+
        }

        impl $section {
            /// The section from a value per key; the first key without one when any is missing.
            fn try_from_fn(mut value: impl FnMut($key) -> Option<$value>) -> Result<$section, $key> {
                Ok($section { $($field: value($key::$variant).ok_or($key::$variant)?,)+ })
            }
        }
    };
}

theme_section! {
    /// Colours as `#rrggbb` or `#rrggbbaa` (TH-4).
    ThemeColors<String>,
    ColorKey {
        /// Text on the background.
        Text text "text",
        /// Shadow under text on the background, to keep it readable.
        Shadow shadow "shadow",
        /// Glow around slide titles.
        Glow glow "glow",
        /// Boxes placed on the background.
        Panel panel "panel",
        /// The bars across the top and bottom of a screen.
        Bar bar "bar",
        /// The bright line along a bar's edge.
        BarEdge bar_edge "barEdge",
        /// Leaderboard rows.
        Tile tile "tile",
        /// Scores and counters.
        Accent accent "accent",
        /// Answers A-D, the buzzer's answer buttons.
        AnswerA answer_a "answerA",
        AnswerB answer_b "answerB",
        AnswerC answer_c "answerC",
        AnswerD answer_d "answerD",
        /// Answers E and F, read out in fastest finger questions.
        AnswerE answer_e "answerE",
        AnswerF answer_f "answerF",
        Correct correct "correct",
        Wrong wrong "wrong",
    }
}

theme_section! {
    /// The two fonts of the stage.
    ThemeFonts<ThemeFile>,
    FontKey {
        /// Titles, names and big numbers.
        Heading heading "heading",
        /// Questions, answers and other text.
        Body body "body",
    }
}

theme_section! {
    /// A background for every screen (TH-5).
    ThemeBackgrounds<ThemeFile>,
    /// The screens a theme can give its own background (TH-5).
    ScreenKey {
        /// Every screen without its own; billboards.
        Default default "default",
        /// Team registration before the first slide.
        Welcome welcome "welcome",
        /// A question being asked.
        Question question "question",
        /// A question once its answer is shown, and explanation slides.
        Answer answer "answer",
        /// The leaderboard shown over a slide.
        Leaderboard leaderboard "leaderboard",
        /// End-of-round slides.
        RoundEnd round_end "roundEnd",
        /// Final results.
        Final r#final "final",
    }
}

theme_section! {
    /// Light colours of RGB buzzers.
    BuzzerColors<String>,
    BuzzerColorKey {
        /// The buzzer may be pressed.
        Ready ready "ready",
        /// The buzzer pressed first.
        First first "first",
    }
}

/// The corners of the stage's boxes, bars and badges (TH-4).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Corners {
    Round,
    Square,
}

/// How the stage writes the text in the heading font: titles, names and
/// big numbers (TH-4).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum HeadingCase {
    /// As the quiz writes it.
    AsWritten,
    /// In capitals.
    Uppercase,
}

impl ScreenKey {
    /// The screen whose background this one takes when the theme has none
    /// for it (TH-5); none for `Default`, where every path ends.
    pub fn fallback(self) -> Option<ScreenKey> {
        match self {
            ScreenKey::Default => None,
            ScreenKey::Welcome | ScreenKey::Question | ScreenKey::Leaderboard | ScreenKey::Final => Some(ScreenKey::Default),
            ScreenKey::Answer => Some(ScreenKey::Question),
            ScreenKey::RoundEnd => Some(ScreenKey::Leaderboard),
        }
    }

    /// This screen and the screens it falls back to, ending with `Default`.
    fn fallback_path(self) -> impl Iterator<Item = ScreenKey> {
        std::iter::successors(Some(self), |screen| screen.fallback())
    }
}

/// Text in each language of the UI.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct LocalizedText {
    pub cs: String,
    pub en: String,
}

/// A file of a theme package.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct ThemeFile {
    /// The package's folder, ending with a path separator.
    pub root: String,
    /// The file's path inside the package, with `/` between folders (TH-3).
    pub path: String,
}

/// A theme with every value filled in, ready to draw with.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct Theme {
    pub id: String,
    pub name: LocalizedText,
    pub colors: ThemeColors,
    pub fonts: ThemeFonts,
    pub corners: Corners,
    pub headings: HeadingCase,
    pub backgrounds: ThemeBackgrounds,
    pub buzzer_colors: BuzzerColors,
}

/// A checked `theme.json` (spec 5.2). Keys set to `"default"` are left out,
/// so a value missing here comes from the parent (TH-2).
#[derive(Debug, Clone, PartialEq)]
pub struct ThemeManifest {
    pub id: String,
    /// Major, minor and patch: a higher version of an installed theme updates it (TH-1).
    pub version: [u32; 3],
    pub name: LocalizedText,
    pub author: Option<String>,
    /// The theme to take missing values from; the default theme when none.
    pub parent: Option<String>,
    pub colors: BTreeMap<ColorKey, String>,
    /// Font file paths.
    pub fonts: BTreeMap<FontKey, String>,
    pub corners: Option<Corners>,
    pub headings: Option<HeadingCase>,
    /// Picture or video file paths.
    pub backgrounds: BTreeMap<ScreenKey, String>,
    pub buzzer_colors: BTreeMap<BuzzerColorKey, String>,
}

/// What `theme.json` has that the app does not know, ignored so that newer
/// themes still load (TH-5): a key, or a named value of a known key.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ignored {
    /// The section of `theme.json` it is in, such as `backgrounds`; none
    /// for a key at the top level.
    pub section: Option<&'static str>,
    pub key: String,
    /// The value, when the key is known but not its value, such as a
    /// `corners` style of a newer version; the parent's value is used.
    pub value: Option<String>,
}

/// As a log says it: `backgrounds.lobby`, or `corners = "blob"`.
impl fmt::Display for Ignored {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if let Some(section) = self.section {
            write!(f, "{section}.")?;
        }
        f.write_str(&self.key)?;
        match &self.value {
            Some(value) => write!(f, " = {value:?}"),
            None => Ok(()),
        }
    }
}

/// Why a theme cannot be used. The wording is for logs: today only a broken
/// built-in package meets one, and the app does not start. A theme importer
/// turns them into coded `AppError`s worded in the quizmaster's language,
/// as the app does with `QuizFileError`.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ThemeError {
    #[error("theme.json is larger than {} KB", MAX_THEME_JSON_BYTES >> 10)]
    TooLarge,
    #[error("theme.json is not valid: {0}")]
    Json(String),
    #[error("theme format {0} is not known (this app reads format {THEME_FORMAT})")]
    UnknownFormat(u32),
    #[error("{field}: {value:?} is not valid")]
    BadValue { field: String, value: String },
    #[error("theme {0} is listed twice")]
    DuplicateId(String),
    #[error("theme id {0} is kept for the app's own themes")]
    ReservedId(String),
    #[error("the default theme {DEFAULT_THEME_ID} is missing")]
    NoDefault,
    #[error("the default theme sets no {0}")]
    Incomplete(String),
}

/// The fields of `theme.json` as written, before they are checked.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawManifest {
    /// Read first, on its own (`Format`).
    #[serde(rename = "format")]
    _format: IgnoredAny,
    id: String,
    version: String,
    name: LocalizedText,
    #[serde(default)]
    author: Option<String>,
    #[serde(default)]
    parent: Option<String>,
    #[serde(default)]
    colors: BTreeMap<String, String>,
    #[serde(default)]
    fonts: BTreeMap<String, String>,
    #[serde(default)]
    corners: Option<String>,
    #[serde(default)]
    headings: Option<String>,
    #[serde(default)]
    backgrounds: BTreeMap<String, String>,
    #[serde(default)]
    buzzer_colors: BTreeMap<String, String>,
    /// The keys the app does not know.
    #[serde(flatten)]
    other: BTreeMap<String, IgnoredAny>,
}

impl ThemeManifest {
    /// Reads and checks `theme.json`: a known format (TH-1), an id in reverse
    /// domain style, colours as `#rrggbb` or `#rrggbbaa` (TH-4), and file
    /// paths that stay inside the package and have a usable type (TH-3).
    /// Keys the app does not know, and corners or headings that are none of
    /// their values, are returned, not refused (TH-5).
    pub fn from_json(json: &str) -> Result<(ThemeManifest, Vec<Ignored>), ThemeError> {
        #[derive(Deserialize)]
        struct Format {
            format: u32,
        }
        if json.len() > MAX_THEME_JSON_BYTES {
            return Err(ThemeError::TooLarge);
        }
        let json_error = |e: serde_json::Error| ThemeError::Json(e.to_string());
        // The format comes first: a newer format may not have the fields below.
        let Format { format } = serde_json::from_str(json).map_err(json_error)?;
        if format != THEME_FORMAT {
            return Err(ThemeError::UnknownFormat(format));
        }
        let raw: RawManifest = serde_json::from_str(json).map_err(json_error)?;
        let mut ignored: Vec<Ignored> = raw.other.into_keys().map(|key| Ignored { section: None, key, value: None }).collect();
        let manifest = ThemeManifest {
            version: parse_version(&raw.version).ok_or_else(|| bad("version", &raw.version))?,
            name: LocalizedText { cs: label("name.cs", raw.name.cs)?, en: label("name.en", raw.name.en)? },
            author: raw.author.map(|author| label("author", author)).transpose()?,
            parent: raw.parent.map(|parent| theme_id("parent", parent)).transpose()?,
            colors: section("colors", raw.colors, ColorKey::parse, is_hex_color, &mut ignored)?,
            fonts: section("fonts", raw.fonts, FontKey::parse, |path| check_file(path, &[FONT_EXTENSIONS]), &mut ignored)?,
            corners: choice("corners", raw.corners, &mut ignored),
            headings: choice("headings", raw.headings, &mut ignored),
            backgrounds: section(
                "backgrounds",
                raw.backgrounds,
                ScreenKey::parse,
                |path| check_file(path, &[MediaKind::Image.extensions(), MediaKind::Video.extensions()]),
                &mut ignored,
            )?,
            buzzer_colors: section("buzzerColors", raw.buzzer_colors, BuzzerColorKey::parse, is_hex_color, &mut ignored)?,
            id: theme_id("id", raw.id)?,
        };
        Ok((manifest, ignored))
    }
}

impl ThemeManifest {
    /// The manifest as `theme.json`, which `from_json` reads back as it is.
    /// A key the theme takes from its parent is left out (TH-2).
    pub fn to_json(&self) -> String {
        fn keyed<K>(values: &BTreeMap<K, String>, name: fn(&K) -> &'static str) -> serde_json::Map<String, serde_json::Value> {
            values.iter().map(|(key, value)| (name(key).to_string(), value.clone().into())).collect()
        }
        let [major, minor, patch] = self.version;
        let mut json = serde_json::json!({
            "format": THEME_FORMAT,
            "id": self.id,
            "version": format!("{major}.{minor}.{patch}"),
            "name": self.name,
        });
        let fields = json.as_object_mut().expect("a JSON object was just made");
        if let Some(author) = &self.author {
            fields.insert("author".into(), author.clone().into());
        }
        if let Some(parent) = &self.parent {
            fields.insert("parent".into(), parent.clone().into());
        }
        let sections = [
            ("colors", keyed(&self.colors, |key| key.name())),
            ("fonts", keyed(&self.fonts, |key| key.name())),
            ("backgrounds", keyed(&self.backgrounds, |key| key.name())),
            ("buzzerColors", keyed(&self.buzzer_colors, |key| key.name())),
        ];
        for (name, section) in sections {
            if !section.is_empty() {
                fields.insert(name.into(), section.into());
            }
        }
        if let Some(corners) = self.corners {
            fields.insert("corners".into(), serde_json::to_value(corners).expect("a named value serializes"));
        }
        if let Some(headings) = self.headings {
            fields.insert("headings".into(), serde_json::to_value(headings).expect("a named value serializes"));
        }
        serde_json::to_string_pretty(&json).expect("a theme manifest serializes")
    }

    /// `to_json`, keeping what `old`, the `theme.json` this manifest was read
    /// from and changed, has that this app does not know (TH-5): keys and
    /// values of a newer format version, which an app that knows them reads.
    pub fn to_json_keeping(&self, old: &str) -> String {
        let (Ok((_, ignored)), Ok(serde_json::Value::Object(old))) = (ThemeManifest::from_json(old), serde_json::from_str::<serde_json::Value>(old)) else {
            return self.to_json();
        };
        let mut json: serde_json::Value = serde_json::from_str(&self.to_json()).expect("to_json writes JSON");
        let fields = json.as_object_mut().expect("to_json writes an object");
        for Ignored { section, key, value } in ignored {
            match (section, value) {
                (None, None) => {
                    if let Some(kept) = old.get(&key) {
                        fields.insert(key, kept.clone());
                    }
                }
                // A value this app does not know is kept while the theme sets none of its own there.
                (None, Some(value)) => {
                    fields.entry(key).or_insert(value.into());
                }
                (Some(section), _) => {
                    if let Some(kept) = old.get(section).and_then(|values| values.get(&key)) {
                        let values = fields.entry(section).or_insert_with(|| serde_json::json!({}));
                        if let Some(values) = values.as_object_mut() {
                            values.insert(key, kept.clone());
                        }
                    }
                }
            }
        }
        serde_json::to_string_pretty(&json).expect("a theme manifest serializes")
    }

    /// The version after this one's: its patch raised; none past the largest.
    pub fn next_version(&self) -> Option<[u32; 3]> {
        let [major, minor, patch] = self.version;
        Some([major, minor, patch.checked_add(1)?])
    }

    /// The paths of the files the theme's own package holds: its fonts and
    /// backgrounds, each once.
    pub fn files(&self) -> Vec<&str> {
        let mut files: Vec<&str> = self.fonts.values().chain(self.backgrounds.values()).map(String::as_str).collect();
        files.sort_unstable();
        files.dedup();
        files
    }
}

fn bad(field: &str, value: &str) -> ThemeError {
    ThemeError::BadValue { field: field.into(), value: value.into() }
}

/// True for an id in reverse domain style, such as `cz.example.autumn`: at
/// least two parts of lower-case letters, digits, `-` and `_`, joined by
/// dots. Such an id is also a portable folder name (TH-6).
pub fn is_theme_id(id: &str) -> bool {
    let part = |part: &str| !part.is_empty() && part.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_');
    id.len() <= MAX_THEME_ID_LEN && id.split('.').count() >= 2 && id.split('.').all(part)
}

fn theme_id(field: &str, id: String) -> Result<String, ThemeError> {
    if is_theme_id(&id) {
        Ok(id)
    } else {
        Err(bad(field, &id))
    }
}

/// `major.minor.patch`.
fn parse_version(version: &str) -> Option<[u32; 3]> {
    let mut parts = version.split('.').map(|part| part.parse::<u32>().ok());
    let parsed = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(parsed)
}

/// Whether two theme names read as one to the quizmaster in the gallery:
/// the same letters and digits of any script, whatever their case, accents,
/// width, ligatures, spaces, punctuation and invisible characters. A name of none of them is
/// compared as it is written, without case.
pub fn same_theme_name(a: &str, b: &str) -> bool {
    let key = |name: &str| -> String {
        let letters: Vec<String> = name
            .nfkd()
            .filter(|&c| !is_combining_mark(c) && !is_invisible(c))
            .flat_map(char::to_lowercase)
            .collect::<String>()
            .split(|c: char| !c.is_alphanumeric())
            .filter(|word| !word.is_empty())
            .map(str::to_owned)
            .collect();
        if letters.is_empty() { name.trim().to_lowercase() } else { letters.join(" ") }
    };
    key(a) == key(b)
}

/// Whether a name or author shows nothing: only spaces and characters that
/// take no room (`is_invisible`).
pub fn is_blank_label(text: &str) -> bool {
    text.chars().all(|c| c.is_whitespace() || is_invisible(c))
}

/// A character that takes no room in a name: a soft hyphen, a zero-width
/// space or joiner, a direction mark, a word joiner, a byte order mark, a
/// combining grapheme joiner, the Mongolian vowel separator, the Hangul
/// fillers (U+115F, U+1160, U+3164, U+FFA0, which read as letters but show
/// nothing) and the blank braille pattern.
fn is_invisible(c: char) -> bool {
    matches!(
        c,
        '\u{ad}' | '\u{34f}' | '\u{115f}' | '\u{1160}' | '\u{180e}' | '\u{200b}'..='\u{200f}' | '\u{2060}'..='\u{2064}' | '\u{2800}' | '\u{3164}' | '\u{feff}' | '\u{ffa0}'
    )
}

/// `name` in plain letters: lower-case ASCII letters and digits without
/// accents, words joined by `-`; empty when it has none.
fn plain_words(name: &str) -> String {
    let mut words = String::new();
    for c in name.nfd().filter(|&c| !is_combining_mark(c)).flat_map(char::to_lowercase) {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            words.push(c);
        } else if !words.is_empty() && !words.ends_with('-') {
            words.push('-');
        }
    }
    words.trim_end_matches('-').to_string()
}

/// The id of a new theme named `name`: `custom.` and the name in plain
/// letters (`plain_words`), then `tag` in hex, which keeps two themes of one
/// name made on different computers apart when a quiz brings one to the
/// other (TH-1).
pub fn custom_theme_id(name: &str, tag: u32) -> String {
    // Room for the prefix and the tag within `MAX_THEME_ID_LEN`.
    let words: String = plain_words(name).chars().take(MAX_THEME_ID_LEN - CUSTOM_PREFIX.len() - 10).collect();
    let words = words.trim_matches('-');
    let words = if words.is_empty() { "theme" } else { words };
    format!("{CUSTOM_PREFIX}{words}-{tag:08x}")
}

/// A name or author: not blank, and short enough for the gallery.
fn label(field: &str, text: String) -> Result<String, ThemeError> {
    if is_blank_label(&text) || text.chars().count() > MAX_LABEL_CHARS {
        return Err(bad(field, &text));
    }
    Ok(text)
}

/// One of a key's named values, such as `"square"` for `corners`; none for
/// a key left out or set to `"default"` (TH-2). A value this version does
/// not know (a newer one's, say) goes to `ignored` and the parent's value
/// is used (TH-5).
fn choice<T: DeserializeOwned>(key: &str, value: Option<String>, ignored: &mut Vec<Ignored>) -> Option<T> {
    let value = value.filter(|value| value != INHERIT)?;
    let known = serde_json::from_value(serde_json::Value::String(value.clone())).ok();
    if known.is_none() {
        ignored.push(Ignored { section: None, key: key.into(), value: Some(value) });
    }
    known
}

/// A file path inside the package (TH-3) with one of the extensions in `types`.
fn check_file(path: &str, types: &[&[&str]]) -> bool {
    let extension = extension(path);
    is_portable_path(path) && types.iter().any(|extensions| extensions.contains(&extension.as_str()))
}

/// The keys of one section that the app knows, with their values checked.
/// `"default"` leaves a key out (TH-2); unknown keys go to `ignored`.
fn section<K: Ord>(
    name: &'static str,
    raw: BTreeMap<String, String>,
    parse: fn(&str) -> Option<K>,
    valid: impl Fn(&str) -> bool,
    ignored: &mut Vec<Ignored>,
) -> Result<BTreeMap<K, String>, ThemeError> {
    let mut known = BTreeMap::new();
    for (key, value) in raw {
        let Some(parsed) = parse(&key) else {
            ignored.push(Ignored { section: Some(name), key, value: None });
            continue;
        };
        if value == INHERIT {
            continue;
        }
        if !valid(&value) {
            return Err(bad(&format!("{name}.{key}"), &value));
        }
        known.insert(parsed, value);
    }
    Ok(known)
}

/// A theme read from its package.
#[derive(Debug, Clone, PartialEq)]
pub struct ThemeSource {
    pub manifest: ThemeManifest,
    /// The package's folder, ending with a path separator.
    pub root: String,
}

/// The themes the app can draw with, and those it left out.
#[derive(Debug, Clone, PartialEq)]
pub struct ResolvedThemes {
    pub themes: Vec<Theme>,
    pub skipped: Vec<SkippedTheme>,
}

/// A theme package left out, and why.
#[derive(Debug, Clone, PartialEq)]
pub struct SkippedTheme {
    /// The package's folder.
    pub root: String,
    pub problem: ThemeError,
}

/// Every theme, the app's own (`builtin`) and then the others, in their
/// order, with all values filled in (TH-2): a key a theme leaves out comes
/// from its parent, recursively, ending at the default theme
/// (`DEFAULT_THEME_ID`), which must be among `builtin` and set every value.
/// A parent that is missing or already on the way (a loop) also ends at the
/// default theme, so a theme always draws. A screen without a background
/// takes the theme's own background of the screen it falls back to before
/// any parent's (TH-5), so a theme that sets only `default` is not mixed
/// with its parent's pictures.
///
/// The app's own themes ship with it, so any fault in them is an error.
/// Each other theme stands on its own: one with an id under
/// `BUILTIN_PREFIX`, or the id of a theme before it, is left out, and the
/// rest are still there.
pub fn resolve_themes(builtin: &[ThemeSource], others: &[ThemeSource]) -> Result<ResolvedThemes, ThemeError> {
    let mut by_id = BTreeMap::new();
    for source in builtin {
        if by_id.insert(source.manifest.id.as_str(), source).is_some() {
            return Err(ThemeError::DuplicateId(source.manifest.id.clone()));
        }
    }
    let root = *by_id.get(DEFAULT_THEME_ID).ok_or(ThemeError::NoDefault)?;
    let mut themes = builtin.iter().map(|source| resolve(source, &inheritance(source, root, &by_id))).collect::<Result<Vec<_>, _>>()?;
    let mut skipped = Vec::new();
    let mut usable = Vec::new();
    for source in others {
        let id = source.manifest.id.as_str();
        if id.starts_with(BUILTIN_PREFIX) {
            skipped.push(SkippedTheme { root: source.root.clone(), problem: ThemeError::ReservedId(id.to_string()) });
        } else if by_id.insert(id, source).is_some() {
            skipped.push(SkippedTheme { root: source.root.clone(), problem: ThemeError::DuplicateId(id.to_string()) });
        } else {
            usable.push(source);
        }
    }
    for source in usable {
        match resolve(source, &inheritance(source, root, &by_id)) {
            Ok(theme) => themes.push(theme),
            Err(problem) => skipped.push(SkippedTheme { root: source.root.clone(), problem }),
        }
    }
    Ok(ResolvedThemes { themes, skipped })
}

/// `source`, its parents, and the default theme last.
fn inheritance<'a>(source: &'a ThemeSource, root: &'a ThemeSource, by_id: &BTreeMap<&str, &'a ThemeSource>) -> Vec<&'a ThemeSource> {
    let mut chain = vec![source];
    let mut seen = HashSet::from([source.manifest.id.as_str()]);
    let mut next = source;
    while let Some(parent) = next.manifest.parent.as_deref().and_then(|id| by_id.get(id)) {
        if !seen.insert(parent.manifest.id.as_str()) {
            break;
        }
        chain.push(parent);
        next = parent;
    }
    if !seen.contains(root.manifest.id.as_str()) {
        chain.push(root);
    }
    chain
}

/// The theme `own` with each value from the first theme in `chain` (`own`,
/// its parents, the default theme) that has it.
fn resolve(own: &ThemeSource, chain: &[&ThemeSource]) -> Result<Theme, ThemeError> {
    let incomplete = |key: &str| ThemeError::Incomplete(key.to_string());
    let file = |source: &ThemeSource, path: &String| ThemeFile { root: source.root.clone(), path: path.clone() };
    Ok(Theme {
        id: own.manifest.id.clone(),
        name: own.manifest.name.clone(),
        colors: ThemeColors::try_from_fn(|key| chain.iter().find_map(|theme| theme.manifest.colors.get(&key).cloned()))
            .map_err(|key| incomplete(&format!("colors.{}", key.name())))?,
        fonts: ThemeFonts::try_from_fn(|key| chain.iter().find_map(|theme| theme.manifest.fonts.get(&key).map(|path| file(theme, path))))
            .map_err(|key| incomplete(&format!("fonts.{}", key.name())))?,
        corners: chain.iter().find_map(|theme| theme.manifest.corners).ok_or_else(|| incomplete("corners"))?,
        headings: chain.iter().find_map(|theme| theme.manifest.headings).ok_or_else(|| incomplete("headings"))?,
        backgrounds: ThemeBackgrounds::try_from_fn(|screen| {
            chain.iter().find_map(|theme| screen.fallback_path().find_map(|key| theme.manifest.backgrounds.get(&key).map(|path| file(theme, path))))
        })
        .map_err(|key| incomplete(&format!("backgrounds.{}", key.name())))?,
        buzzer_colors: BuzzerColors::try_from_fn(|key| chain.iter().find_map(|theme| theme.manifest.buzzer_colors.get(&key).cloned()))
            .map_err(|key| incomplete(&format!("buzzerColors.{}", key.name())))?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A complete default theme.
    fn root_json() -> serde_json::Value {
        let colors: serde_json::Map<String, serde_json::Value> = ColorKey::ALL.iter().map(|key| (key.name().into(), "#102030".into())).collect();
        serde_json::json!({
            "format": 1,
            "id": DEFAULT_THEME_ID,
            "version": "1.0.0",
            "name": { "cs": "Klasický", "en": "Classic" },
            "colors": colors,
            "fonts": { "heading": "fonts/Heading.woff2", "body": "fonts/Body.woff2" },
            "corners": "round",
            "headings": "asWritten",
            "backgrounds": { "default": "backgrounds/main.svg", "leaderboard": "backgrounds/scores.png" },
            "buzzerColors": { "ready": "#00ff00", "first": "#0000ff" }
        })
    }

    fn manifest(json: serde_json::Value) -> ThemeManifest {
        ThemeManifest::from_json(&json.to_string()).unwrap().0
    }

    fn source(json: serde_json::Value) -> ThemeSource {
        let manifest = manifest(json);
        let root = format!("/themes/{}/", manifest.id);
        ThemeSource { manifest, root }
    }

    fn child(id: &str, parent: Option<&str>, extra: serde_json::Value) -> ThemeSource {
        let mut json = serde_json::json!({ "format": 1, "id": id, "version": "1.0.0", "name": { "cs": id, "en": id } });
        if let Some(parent) = parent {
            json["parent"] = parent.into();
        }
        json.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        source(json)
    }

    fn resolved(sources: &[ThemeSource], id: &str) -> Theme {
        resolve_themes(sources, &[]).unwrap().themes.into_iter().find(|theme| theme.id == id).unwrap()
    }

    #[test]
    fn reads_the_example_from_the_specification() {
        let json = r##"{
            "format": 1, "id": "cz.example.autumn", "version": "1.0.0",
            "name": { "cs": "Podzim", "en": "Autumn" }, "author": "Name <email>", "parent": "builtin.classic",
            "backgrounds": { "default": "backgrounds/main.jpg", "welcome": "backgrounds/welcome.mp4" },
            "colors": { "text": "#ffffff", "panel": "#101830cc", "wrong": "default" },
            "fonts": { "heading": "fonts/Heading.woff2" }, "corners": "square", "headings": "uppercase",
            "buzzerColors": { "ready": "#00ff00" }
        }"##;
        let (theme, ignored) = ThemeManifest::from_json(json).unwrap();
        assert!(ignored.is_empty());
        assert_eq!(theme.version, [1, 0, 0]);
        assert_eq!(theme.parent.as_deref(), Some(DEFAULT_THEME_ID));
        assert_eq!(theme.colors.get(&ColorKey::Panel).map(String::as_str), Some("#101830cc"));
        // "default" takes the value from the parent.
        assert!(!theme.colors.contains_key(&ColorKey::Wrong));
        assert_eq!(theme.backgrounds.get(&ScreenKey::Welcome).map(String::as_str), Some("backgrounds/welcome.mp4"));
        assert_eq!((theme.corners, theme.headings), (Some(Corners::Square), Some(HeadingCase::Uppercase)));
    }

    #[test]
    fn refuses_a_format_it_does_not_know() {
        let json = r#"{ "format": 2, "id": "cz.example.next", "whatever": [] }"#;
        assert_eq!(ThemeManifest::from_json(json), Err(ThemeError::UnknownFormat(2)));
    }

    #[test]
    fn ignores_keys_it_does_not_know_and_says_which() {
        let mut json = root_json();
        json["backgrounds"]["lobby"] = "backgrounds/lobby.png".into();
        json["colors"]["sparkle"] = "#ffffff".into();
        json["sounds"] = serde_json::json!({ "correct": "sounds/yes.ogg" });
        let (theme, ignored) = ThemeManifest::from_json(&json.to_string()).unwrap();
        let found: Vec<String> = ignored.iter().map(ToString::to_string).collect();
        assert_eq!(found, ["sounds", "colors.sparkle", "backgrounds.lobby"]);
        assert_eq!(theme.backgrounds.len(), 2);
    }

    #[test]
    fn ignores_corners_and_headings_it_does_not_know_and_takes_the_parents() {
        let mut json = root_json();
        json["corners"] = "oval".into();
        json["headings"] = "Uppercase".into();
        let (theme, ignored) = ThemeManifest::from_json(&json.to_string()).unwrap();
        assert_eq!((theme.corners, theme.headings), (None, None));
        let found: Vec<String> = ignored.iter().map(ToString::to_string).collect();
        assert_eq!(found, [r#"corners = "oval""#, r#"headings = "Uppercase""#]);
    }

    #[test]
    fn refuses_a_theme_json_past_its_size_limit() {
        let mut json = root_json();
        json["notes"] = "x".repeat(MAX_THEME_JSON_BYTES).into();
        assert_eq!(ThemeManifest::from_json(&json.to_string()), Err(ThemeError::TooLarge));
    }

    #[test]
    fn refuses_values_that_break_the_rules() {
        let cases: [(&str, serde_json::Value); 12] = [
            ("/id", "Autumn".into()),
            ("/id", "single".into()),
            ("/id", "cz..double".into()),
            ("/version", "1.0".into()),
            ("/name/cs", "  ".into()),
            ("/colors/text", "white".into()),
            ("/colors/text", "#fff".into()),
            ("/fonts/body", "../fonts/Body.woff2".into()),
            ("/fonts/body", "fonts/Body.png".into()),
            ("/backgrounds/default", "/etc/main.png".into()),
            ("/backgrounds/default", "backgrounds\\main.png".into()),
            ("/backgrounds/default", "C:/main.png".into()),
        ];
        for (pointer, value) in cases {
            let mut json = root_json();
            *json.pointer_mut(pointer).unwrap() = value.clone();
            assert!(
                matches!(ThemeManifest::from_json(&json.to_string()), Err(ThemeError::BadValue { .. })),
                "{pointer} = {value} was accepted"
            );
        }
    }

    #[test]
    fn a_theme_id_is_a_reverse_domain_name_and_a_portable_folder_name() {
        assert!(is_theme_id("builtin.classic"));
        assert!(is_theme_id("cz.example.autumn-2_dark"));
        assert!(!is_theme_id("cz.example."));
        assert!(!is_theme_id("cz/example"));
        assert!(!is_theme_id(&format!("cz.{}", "a".repeat(MAX_THEME_ID_LEN))));
    }

    #[test]
    fn fills_in_what_a_theme_leaves_out_from_its_parents() {
        let sources = [
            source(root_json()),
            child("test.night", Some(DEFAULT_THEME_ID), serde_json::json!({ "colors": { "bar": "#222222", "tile": "#333333" } })),
            child(
                "test.neon",
                Some("test.night"),
                serde_json::json!({ "colors": { "tile": "#444444" }, "fonts": { "heading": "fonts/Exo.woff2" } }),
            ),
        ];
        let neon = resolved(&sources, "test.neon");
        assert_eq!(neon.colors.tile, "#444444");
        assert_eq!(neon.colors.bar, "#222222");
        assert_eq!(neon.colors.text, "#102030");
        assert_eq!(neon.fonts.heading, ThemeFile { root: "/themes/test.neon/".into(), path: "fonts/Exo.woff2".into() });
        // A file keeps the folder of the theme it comes from.
        assert_eq!(neon.fonts.body, ThemeFile { root: "/themes/builtin.classic/".into(), path: "fonts/Body.woff2".into() });
        assert_eq!(neon.buzzer_colors.first, "#0000ff");
    }

    #[test]
    fn corners_and_headings_come_from_the_parent_unless_a_theme_sets_them() {
        let sources = [
            source(root_json()),
            child("test.trail", Some(DEFAULT_THEME_ID), serde_json::json!({ "corners": "square", "headings": "uppercase" })),
            child("test.trail-soft", Some("test.trail"), serde_json::json!({ "corners": "round", "headings": "default" })),
        ];
        let trail = resolved(&sources, "test.trail");
        assert_eq!((trail.corners, trail.headings), (Corners::Square, HeadingCase::Uppercase));
        let soft = resolved(&sources, "test.trail-soft");
        assert_eq!((soft.corners, soft.headings), (Corners::Round, HeadingCase::Uppercase));
        let classic = resolved(&sources, DEFAULT_THEME_ID);
        assert_eq!((classic.corners, classic.headings), (Corners::Round, HeadingCase::AsWritten));
    }

    #[test]
    fn a_missing_parent_or_a_loop_ends_at_the_default_theme() {
        let sources = [
            source(root_json()),
            child("test.a", Some("test.b"), serde_json::json!({ "colors": { "text": "#aaaaaa" } })),
            child("test.b", Some("test.a"), serde_json::json!({ "colors": { "bar": "#bbbbbb" } })),
            child("test.orphan", Some("cz.example.gone"), serde_json::json!({})),
            child("test.no-parent", None, serde_json::json!({})),
        ];
        let a = resolved(&sources, "test.a");
        assert_eq!((a.colors.text.as_str(), a.colors.bar.as_str(), a.colors.wrong.as_str()), ("#aaaaaa", "#bbbbbb", "#102030"));
        let classic = resolved(&sources, DEFAULT_THEME_ID);
        assert_eq!(resolved(&sources, "test.orphan").colors, classic.colors);
        assert_eq!(resolved(&sources, "test.no-parent").backgrounds, classic.backgrounds);
    }

    #[test]
    fn a_screen_takes_the_themes_own_background_before_a_parents() {
        let sources = [
            source(root_json()),
            child("test.own", Some(DEFAULT_THEME_ID), serde_json::json!({ "backgrounds": { "default": "own.png", "answer": "answer.webm" } })),
            child("test.final", Some(DEFAULT_THEME_ID), serde_json::json!({ "backgrounds": { "final": "final.png" } })),
        ];
        let own = resolved(&sources, "test.own").backgrounds;
        // The parent has its own leaderboard picture, but this theme's default comes first.
        assert_eq!(own.leaderboard.path, "own.png");
        assert_eq!(own.round_end.path, "own.png");
        assert_eq!(own.answer.path, "answer.webm");
        assert_eq!(own.question.path, "own.png");
        let partial = resolved(&sources, "test.final").backgrounds;
        assert_eq!(partial.r#final.path, "final.png");
        assert_eq!(partial.default.path, "backgrounds/main.svg");
        assert_eq!(partial.round_end.path, "backgrounds/scores.png");
    }

    #[test]
    fn the_default_theme_must_be_there_and_complete() {
        assert_eq!(resolve_themes(&[child("test.a", None, serde_json::json!({}))], &[]), Err(ThemeError::NoDefault));
        assert_eq!(resolve_themes(&[], &[source(root_json())]), Err(ThemeError::NoDefault));
        let mut json = root_json();
        json["colors"].as_object_mut().unwrap().remove("answerF");
        assert_eq!(resolve_themes(&[source(json)], &[]), Err(ThemeError::Incomplete("colors.answerF".into())));
        let mut json = root_json();
        json.as_object_mut().unwrap().remove("headings");
        assert_eq!(resolve_themes(&[source(json)], &[]), Err(ThemeError::Incomplete("headings".into())));
        let twice = [source(root_json()), source(root_json())];
        assert_eq!(resolve_themes(&twice, &[]), Err(ThemeError::DuplicateId(DEFAULT_THEME_ID.into())));
    }

    #[test]
    fn a_theme_that_takes_the_id_of_the_app_or_of_an_earlier_theme_is_left_out_alone() {
        let builtin = [source(root_json()), child("builtin.night", Some(DEFAULT_THEME_ID), serde_json::json!({}))];
        let mut copy = child("test.autumn", None, serde_json::json!({}));
        copy.root = "/elsewhere/test.autumn/".into();
        let others = [
            child(DEFAULT_THEME_ID, None, serde_json::json!({})),
            child("test.autumn", None, serde_json::json!({})),
            copy,
            child("builtin.new", None, serde_json::json!({})),
            child("test.winter", Some("test.autumn"), serde_json::json!({})),
        ];
        let resolved = resolve_themes(&builtin, &others).unwrap();
        let ids: Vec<&str> = resolved.themes.iter().map(|theme| theme.id.as_str()).collect();
        assert_eq!(ids, [DEFAULT_THEME_ID, "builtin.night", "test.autumn", "test.winter"]);
        let skipped = |root: &str, problem: ThemeError| SkippedTheme { root: root.into(), problem };
        assert_eq!(
            resolved.skipped,
            [
                skipped("/themes/builtin.classic/", ThemeError::ReservedId(DEFAULT_THEME_ID.into())),
                skipped("/elsewhere/test.autumn/", ThemeError::DuplicateId("test.autumn".into())),
                skipped("/themes/builtin.new/", ThemeError::ReservedId("builtin.new".into())),
            ]
        );
        // The default theme is still the app's own.
        assert_eq!(resolved.themes[0].name, builtin[0].manifest.name);
    }

    #[test]
    fn every_screen_falls_back_to_default() {
        for screen in ScreenKey::ALL {
            assert_eq!(screen.fallback_path().last(), Some(ScreenKey::Default), "{screen:?}");
        }
    }

    #[test]
    fn a_manifest_written_as_json_reads_back_the_same() {
        let mut json = root_json();
        json["author"] = "Jakub".into();
        json["parent"] = "builtin.night".into();
        let written = manifest(json);
        let (read, ignored) = ThemeManifest::from_json(&written.to_json()).unwrap();
        assert_eq!(read, written);
        assert!(ignored.is_empty(), "{ignored:?}");
        // A theme that takes everything from its parent writes no sections.
        let bare = child("cz.example.bare", None, serde_json::json!({})).manifest;
        let json: serde_json::Value = serde_json::from_str(&bare.to_json()).unwrap();
        assert_eq!(json, serde_json::json!({ "format": 1, "id": "cz.example.bare", "version": "1.0.0", "name": { "cs": "cz.example.bare", "en": "cz.example.bare" } }));
    }

    #[test]
    fn a_manifest_lists_each_of_its_own_files_once() {
        let theme = manifest(root_json());
        assert_eq!(theme.files(), ["backgrounds/main.svg", "backgrounds/scores.png", "fonts/Body.woff2", "fonts/Heading.woff2"]);
    }

    #[test]
    fn a_custom_theme_id_is_the_name_in_plain_letters_and_a_tag() {
        assert_eq!(custom_theme_id("Podzimní les", 0xab12), "custom.podzimni-les-0000ab12");
        assert_eq!(custom_theme_id("  Žluťoučký kůň!!  2026 ", 1), "custom.zlutoucky-kun-2026-00000001");
        assert_eq!(custom_theme_id("ПРИВЕТ", 7), "custom.theme-00000007");
        let long = custom_theme_id(&"a".repeat(500), u32::MAX);
        assert!(is_theme_id(&long) && long.ends_with("-ffffffff"), "{long}");
        for name in ["Podzimní les", "", "...", "Ünïcödé ß"] {
            assert!(is_theme_id(&custom_theme_id(name, 3)), "{name}");
        }
    }

    #[test]
    fn a_changed_manifest_keeps_what_a_newer_app_wrote() {
        let mut json = root_json();
        json["id"] = "cz.example.newer".into();
        json["sounds"] = serde_json::json!({ "buzz": "sounds/buzz.mp3" });
        json["colors"]["halo"] = "#ffffff".into();
        json["corners"] = "blob".into();
        let old = json.to_string();
        let mut changed = ThemeManifest::from_json(&old).unwrap().0;
        changed.colors.insert(ColorKey::Accent, "#ff0000".into());
        let written: serde_json::Value = serde_json::from_str(&changed.to_json_keeping(&old)).unwrap();
        assert_eq!(written["sounds"], json["sounds"]);
        assert_eq!(written["colors"]["halo"], "#ffffff");
        assert_eq!(written["colors"]["accent"], "#ff0000");
        assert_eq!(written["corners"], "blob", "the parent's corners are used here, and a newer app's stay");
        let (read, ignored) = ThemeManifest::from_json(&written.to_string()).unwrap();
        assert_eq!(read, changed);
        assert_eq!(ignored.len(), 3, "{ignored:?}");
    }

    #[test]
    fn fillers_that_show_nothing_neither_make_a_name_new_nor_fill_a_blank_one() {
        for (a, b) in [("Night", "Night\u{3164}"), ("Night", "Nig\u{115F}ht"), ("Night", "Nig\u{1160}ht"), ("Night", "Night\u{FFA0}"), ("Night", "Night\u{2800}"), ("Night", "Night\u{180E}"), ("Night", "N\u{034F}ight")] {
            assert!(same_theme_name(a, b), "{a:?} {b:?}");
        }
        for blank in ["\u{3164}", "\u{115F}", "\u{1160}", "\u{FFA0}", "\u{2800}", " \u{3164} \u{2800}"] {
            assert!(is_blank_label(blank), "{blank:?}");
        }
        // A Hangul syllable is a letter.
        assert!(!is_blank_label("\u{D55C}") && !same_theme_name("Night", "Night\u{D55C}"));
    }

    #[test]
    fn the_next_version_raises_the_patch_until_it_cannot() {
        let mut theme = manifest(root_json());
        assert_eq!(theme.next_version(), Some([1, 0, 1]));
        theme.version = [1, 0, u32::MAX];
        assert_eq!(theme.next_version(), None);
    }

    #[test]
    fn names_that_read_as_one_are_the_same_name() {
        for (a, b) in [("Moře", "MORE!"), ("Moře", "More\u{30c}"), ("Podzimní  les", "podzimni-les"), ("Sea", "S\u{200b}ea"), ("Ночь", "НОЧЬ"), ("...", "..."), ("\u{fb01}re", "fire"), ("ＦＵＬＬ", "full")] {
            assert!(same_theme_name(a, b), "{a} {b}");
        }
        assert!(is_blank_label(" \u{200b}\u{feff} ") && !is_blank_label(" a "));
        for (a, b) in [("Moře", "Moře 2"), ("Ночь", "День"), ("...", "!!!"), ("Les", "Lesy")] {
            assert!(!same_theme_name(a, b), "{a} {b}");
        }
    }

    #[test]
    fn plain_words_are_lower_case_letters_digits_and_dashes() {
        assert_eq!(plain_words("  Moře "), plain_words("MORE"));
        assert_eq!(plain_words("Podzimní les!"), "podzimni-les");
        assert_eq!(plain_words("..."), "");
    }
}
