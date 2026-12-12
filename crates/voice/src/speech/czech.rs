//! Czech numbers in words: cardinals that agree with a gender, ordinals
//! in a gender or the genitive, decimals, digits and times.

use super::{Form, Gender};

const UNITS: [&str; 20] = [
    "nula", "jedna", "dva", "tři", "čtyři", "pět", "šest", "sedm", "osm", "devět", "deset", "jedenáct", "dvanáct", "třináct", "čtrnáct", "patnáct",
    "šestnáct", "sedmnáct", "osmnáct", "devatenáct",
];
const TENS: [&str; 10] = ["", "", "dvacet", "třicet", "čtyřicet", "padesát", "šedesát", "sedmdesát", "osmdesát", "devadesát"];
const HUNDREDS: [&str; 10] = ["", "sto", "dvě stě", "tři sta", "čtyři sta", "pět set", "šest set", "sedm set", "osm set", "devět set"];

/// Thousands, millions and billions: the size, its gender, and its word
/// for one, two to four and more.
const SCALES: [(u64, Gender, [&str; 3]); 3] = [
    (1_000_000_000, Gender::Feminine, ["miliarda", "miliardy", "miliard"]),
    (1_000_000, Gender::Masculine, ["milion", "miliony", "milionů"]),
    (1_000, Gender::Masculine, ["tisíc", "tisíce", "tisíc"]),
];

const ORDINAL_UNITS: [&str; 20] = [
    "", "první", "druhý", "třetí", "čtvrtý", "pátý", "šestý", "sedmý", "osmý", "devátý", "desátý", "jedenáctý", "dvanáctý", "třináctý", "čtrnáctý",
    "patnáctý", "šestnáctý", "sedmnáctý", "osmnáctý", "devatenáctý",
];
const ORDINAL_TENS: [&str; 10] = ["", "", "dvacátý", "třicátý", "čtyřicátý", "padesátý", "šedesátý", "sedmdesátý", "osmdesátý", "devadesátý"];
const ORDINAL_HUNDREDS: [&str; 10] = ["", "stý", "dvoustý", "třístý", "čtyřstý", "pětistý", "šestistý", "sedmistý", "osmistý", "devítistý"];

/// `n` in words. Its gender is that of what it counts, which only one and
/// two show ("jeden kilometr", "dvě koruny"); none counts ("jedna, dva").
/// Masculine nouns after "dva" with a plural in "-y" or "-e", which the
/// rule of thumb in `one_or_two` takes for feminine.
const MASCULINE_PLURALS: &[&str] = &[
    "roky", "body", "dny", "týdny", "měsíce", "góly", "týmy", "zápasy", "kusy", "metry", "litry", "kilometry", "centimetry", "milimetry", "tituly", "kroky", "koše",
    "míče", "koně", "stupně", "sety", "ročníky", "díly", "filmy", "národy", "státy", "jazyky", "světy", "pokusy", "hlasy", "domy", "vlaky", "obrazy", "zuby",
];

/// Words after a number that are not what it counts ("10 / 2 a 8").
const NOT_COUNTED: &[&str] = &[
    "nebo", "ale", "pro", "při", "před", "jako", "jsou", "byl", "byla", "bylo", "byli", "jen", "než", "krát", "plus", "minus", "děleno", "nad", "pod",
    "mezi", "který", "která", "které", "což", "tak", "také", "pak", "už", "ještě", "proti", "podle", "bude", "budou", "není", "nejsou", "mají", "zní",
    "patří", "stojí", "platí", "vede", "vyhrál", "vyhrála", "dostal", "dostala", "získal", "získala",
];

/// Feminine nouns whose plural ends in "-i" ("2 odpovědi" is "dvě").
const FEMININE_I_PLURALS: &[&str] = &["ědi", "osti", "oci", "ěci", "ši", "ice", "aně"];

/// Masculine living nouns in "-a" after "jeden" ("1 syna" is "jednoho
/// syna"), which the rule of thumb takes for feminine.
const MASCULINE_LIVING: &[&str] = &["syna", "bratra", "otce", "psa", "kluka", "muže", "hráče", "krále", "vítěze", "koně", "ptáka", "vnuka", "strýce", "dědečka", "tatínka"];

/// "1" or "2" before the noun `word` they count, agreeing with it by a
/// rule of thumb on its ending: "jeden rok", "jedna hodina", "jednu
/// sekundu", "jedno oko", "jednoho syna", "dva roky", "dvě hodiny",
/// "dvě kola". None for another number or no telling ending.
pub(crate) fn one_or_two(n: u64, word: &str) -> Option<&'static str> {
    let word = word.to_lowercase();
    if word.chars().count() < 3 || NOT_COUNTED.contains(&word.as_str()) {
        return None;
    }
    let last = word.chars().last()?;
    match n {
        1 if MASCULINE_LIVING.contains(&word.as_str()) => Some("jednoho"),
        1 => Some(match last {
            'a' => "jedna",
            'u' => "jednu",
            'o' | 'e' | 'ě' => "jedno",
            c if c.is_alphabetic() && !"áéiyýóúů".contains(c) => "jeden",
            _ => return None,
        }),
        2 if MASCULINE_PLURALS.contains(&word.as_str()) => Some("dva"),
        2 if FEMININE_I_PLURALS.iter().any(|end| word.ends_with(end)) => Some("dvě"),
        2 => Some(match last {
            'y' | 'e' | 'ě' | 'a' => "dvě",
            'i' => "dva",
            _ => return None,
        }),
        _ => None,
    }
}

pub(crate) fn cardinal(n: u64, gender: Option<Gender>) -> String {
    match (n, gender) {
        (0, _) => UNITS[0].into(),
        (1, Some(Gender::Masculine)) => "jeden".into(),
        (1, Some(Gender::Neuter)) => "jedno".into(),
        (2, Some(Gender::Feminine | Gender::Neuter)) => "dvě".into(),
        _ => {
            let mut words = Vec::new();
            let mut rest = n;
            for (size, scale_gender, names) in SCALES {
                let count = rest / size;
                rest %= size;
                match count {
                    0 => {}
                    1 => words.push(names[0].to_string()),
                    2..=4 => words.push(format!("{} {}", cardinal(count, Some(scale_gender)), names[1])),
                    _ => words.push(format!("{} {}", cardinal(count, None), names[2])),
                }
            }
            if rest > 0 {
                words.push(below_thousand(rest));
            }
            words.join(" ")
        }
    }
}

fn below_thousand(n: u64) -> String {
    let (hundreds, rest) = ((n / 100) as usize, (n % 100) as usize);
    let mut words = Vec::new();
    if hundreds > 0 {
        words.push(HUNDREDS[hundreds]);
    }
    if rest >= 20 {
        words.push(TENS[rest / 10]);
        if rest % 10 > 0 {
            words.push(UNITS[rest % 10]);
        }
    } else if rest > 0 {
        words.push(UNITS[rest]);
    }
    words.join(" ")
}

/// The ending of an adjective such as "takzvaný" in `gender`.
pub(crate) fn ending(gender: Gender) -> &'static str {
    match gender {
        Gender::Masculine => "ý",
        Gender::Feminine => "á",
        Gender::Neuter => "é",
    }
}

/// `n`th in words, 1 to 999, in `form`; none for others, which are read
/// as numbers.
pub(crate) fn ordinal(n: u64, form: Form) -> Option<String> {
    if n == 1000 {
        // "1000. výročí"
        return Some(inflected("tisící", form));
    }
    if !(1..1000).contains(&n) {
        return None;
    }
    let (hundreds, rest) = ((n / 100) as usize, (n % 100) as usize);
    let mut words = Vec::new();
    if hundreds > 0 {
        words.push(ORDINAL_HUNDREDS[hundreds]);
    }
    if rest >= 20 {
        words.push(ORDINAL_TENS[rest / 10]);
        if rest % 10 > 0 {
            words.push(ORDINAL_UNITS[rest % 10]);
        }
    } else if rest > 0 {
        words.push(ORDINAL_UNITS[rest]);
    }
    Some(words.into_iter().map(|word| inflected(word, form)).collect::<Vec<_>>().join(" "))
}

/// An ordinal's word, written masculine, in `form`: "druhý" is "druhá",
/// "druhé", "druhého" or "druhém"; "třetí" stays but for "třetího" and
/// "třetím".
fn inflected(word: &str, form: Form) -> String {
    let (stem, soft) = match (word.strip_suffix('ý'), word.strip_suffix('í')) {
        (Some(stem), _) => (stem, false),
        (None, Some(stem)) => (stem, true),
        _ => return word.into(),
    };
    let end = match (form, soft) {
        (Form::PluralNominative, false) => "á",
        (Form::PluralNominative, true) => "í",
        (Form::PluralGenitive, false) => "ých",
        (Form::PluralGenitive, true) => "ích",
        (Form::PluralInstrumental, false) => "ými",
        (Form::PluralInstrumental, true) => "ími",
        (Form::Instrumental(Gender::Feminine), false) => "ou",
        (Form::Instrumental(Gender::Feminine), true) => "í",
        (Form::Instrumental(_), false) => "ým",
        (Form::Instrumental(_), true) => "ím",
        (Form::Nominative(gender), false) => ending(gender),
        (Form::Nominative(_) | Form::Genitive(Gender::Feminine) | Form::Locative(Gender::Feminine), true) => "í",
        (Form::Genitive(Gender::Feminine) | Form::Locative(Gender::Feminine), false) => "é",
        (Form::Genitive(_), false) => "ého",
        (Form::Genitive(_), true) => "ího",
        (Form::Locative(_), false) => "ém",
        (Form::Locative(_), true) => "ím",
    };
    format!("{stem}{end}")
}

/// A decimal number: "tři celé čtrnáct". A part after the comma that
/// starts with a nought is read digit by digit.
pub(crate) fn decimal(whole: u64, fraction: &str) -> String {
    let point = match whole {
        1 => "celá",
        2..=4 => "celé",
        _ => "celých",
    };
    let after = match fraction.parse::<u64>() {
        Ok(n) if !fraction.starts_with('0') && fraction.len() <= 3 => cardinal(n, None),
        _ => digits(fraction),
    };
    format!("{} {point} {after}", cardinal(whole, Some(Gender::Feminine)))
}

/// Each digit on its own: "nula nula sedm".
pub(crate) fn digits(digits: &str) -> String {
    digits.chars().filter_map(|c| c.to_digit(10)).map(|d| UNITS[d as usize]).collect::<Vec<_>>().join(" ")
}

/// A time of day: "dvanáct třicet", "osm nula pět".
pub(crate) fn time(hours: u64, minutes: u64) -> String {
    format!("{} {}", cardinal(hours, None), two_digits(minutes))
}

/// Minutes or seconds as a clock shows them: "nula nula", "nula pět", "třicet".
pub(crate) fn two_digits(n: u64) -> String {
    match n {
        0 => "nula nula".to_string(),
        1..=9 => format!("nula {}", UNITS[n as usize]),
        _ => cardinal(n, None),
    }
}

/// The case a whole hour is said in: after "v" ("v osm hodin"), after a
/// preposition that takes the genitive ("od osmi hodin"), or alone.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum HourCase {
    Accusative,
    Genitive,
    Nominative,
}

/// The hours 0 to 23 in the genitive, as "od osmi hodin" says them.
const HOURS_GENITIVE: [&str; 24] = [
    "nula", "jedné", "dvou", "tří", "čtyř", "pěti", "šesti", "sedmi", "osmi", "devíti", "deseti", "jedenácti", "dvanácti", "třinácti", "čtrnácti",
    "patnácti", "šestnácti", "sedmnácti", "osmnácti", "devatenácti", "dvaceti", "dvaceti jedné", "dvaceti dvou", "dvaceti tří",
];

/// A whole hour, 0 to 23, with the word "hodina" in `case`: "v osm
/// hodin", "ve dvě hodiny", "v jednu hodinu", "od osmi hodin".
pub(crate) fn whole_hour(hours: u64, case: HourCase) -> String {
    match (case, hours) {
        (HourCase::Genitive, 1) => "jedné hodiny".into(),
        (HourCase::Genitive, _) => format!("{} hodin", HOURS_GENITIVE.get(hours as usize).copied().unwrap_or("nula")),
        (HourCase::Accusative, 1) => "jednu hodinu".into(),
        (HourCase::Nominative, 1) => "jedna hodina".into(),
        (_, 2..=4) => format!("{} hodiny", cardinal(hours, Some(Gender::Feminine))),
        _ => format!("{} hodin", cardinal(hours, None)),
    }
}

/// The name of a capital letter as it is said when a word is spelled out
/// ("ČT" is "čé té"); none for anything else.
pub(crate) fn letter_name(letter: char) -> Option<&'static str> {
    const NAMES: [(char, &str); 41] = [
        ('A', "á"), ('Á', "dlouhé á"), ('B', "bé"), ('C', "cé"), ('Č', "čé"), ('D', "dé"), ('Ď', "ďé"), ('E', "é"), ('É', "dlouhé é"), ('Ě', "ije"),
        ('F', "ef"), ('G', "gé"), ('H', "há"), ('I', "í"), ('Í', "dlouhé í"), ('J', "jé"), ('K', "ká"), ('L', "el"), ('M', "em"), ('N', "en"),
        ('Ň', "eň"), ('O', "ó"), ('Ó', "dlouhé ó"), ('P', "pé"), ('Q', "kvé"), ('R', "er"), ('Ř', "eř"), ('S', "es"), ('Š', "eš"), ('T', "té"),
        ('Ť', "ťé"), ('U', "ú"), ('Ú', "dlouhé ú"), ('Ů', "ú s kroužkem"), ('V', "vé"), ('W', "vé"), ('X', "iks"), ('Y', "ypsilon"),
        ('Ý', "dlouhé ypsilon"), ('Z', "zet"), ('Ž', "žet"),
    ];
    NAMES.iter().find(|(c, _)| *c == letter).map(|(_, name)| *name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cardinals() {
        let cases = [
            (0, "nula"),
            (13, "třináct"),
            (21, "dvacet jedna"),
            (100, "sto"),
            (200, "dvě stě"),
            (345, "tři sta čtyřicet pět"),
            (1000, "tisíc"),
            (2000, "dva tisíce"),
            (5000, "pět tisíc"),
            (1348, "tisíc tři sta čtyřicet osm"),
            (1_000_000, "milion"),
            (3_500_000, "tři miliony pět set tisíc"),
            (2_000_000_000, "dvě miliardy"),
            (7_000_000_000, "sedm miliard"),
        ];
        for (n, words) in cases {
            assert_eq!(cardinal(n, None), words, "{n}");
        }
        assert_eq!((cardinal(1, Some(Gender::Masculine)), cardinal(2, Some(Gender::Feminine)), cardinal(2, None)), ("jeden".into(), "dvě".into(), "dva".into()));
    }

    #[test]
    fn ordinals() {
        assert_eq!(ordinal(1, Form::Nominative(Gender::Feminine)).unwrap(), "první");
        assert_eq!(ordinal(2, Form::Nominative(Gender::Feminine)).unwrap(), "druhá");
        assert_eq!(ordinal(14, Form::Nominative(Gender::Neuter)).unwrap(), "čtrnácté");
        assert_eq!(ordinal(17, Form::DATE).unwrap(), "sedmnáctého");
        assert_eq!(ordinal(3, Form::DATE).unwrap(), "třetího");
        assert_eq!(ordinal(2, Form::Genitive(Gender::Feminine)).unwrap(), "druhé");
        assert_eq!(ordinal(14, Form::Locative(Gender::Neuter)).unwrap(), "čtrnáctém");
        assert_eq!(ordinal(3, Form::Locative(Gender::Masculine)).unwrap(), "třetím");
        assert_eq!(ordinal(3, Form::Locative(Gender::Feminine)).unwrap(), "třetí");
        assert_eq!(ordinal(21, Form::Nominative(Gender::Masculine)).unwrap(), "dvacátý první");
        assert_eq!(ordinal(100, Form::Nominative(Gender::Masculine)).unwrap(), "stý");
        assert_eq!(ordinal(1000, Form::Nominative(Gender::Neuter)).unwrap(), "tisící", "1000. výročí");
        assert_eq!(ordinal(1001, Form::DATE), None);
    }

    #[test]
    fn decimals_and_times() {
        assert_eq!(decimal(1, "5"), "jedna celá pět");
        assert_eq!(decimal(2, "25"), "dvě celé dvacet pět");
        assert_eq!(decimal(10, "05"), "deset celých nula pět");
        assert_eq!(time(0, 0), "nula nula nula");
        assert_eq!(whole_hour(8, HourCase::Accusative), "osm hodin");
        assert_eq!(whole_hour(2, HourCase::Accusative), "dvě hodiny");
        assert_eq!(whole_hour(1, HourCase::Accusative), "jednu hodinu");
        assert_eq!(whole_hour(8, HourCase::Genitive), "osmi hodin");
        assert_eq!(whole_hour(21, HourCase::Genitive), "dvaceti jedné hodin");
        assert_eq!(whole_hour(1, HourCase::Nominative), "jedna hodina");
    }

    #[test]
    fn plural_and_instrumental_ordinals() {
        assert_eq!(ordinal(90, Form::PluralNominative).unwrap(), "devadesátá");
        assert_eq!(ordinal(60, Form::PluralGenitive).unwrap(), "šedesátých");
        assert_eq!(ordinal(80, Form::PluralInstrumental).unwrap(), "osmdesátými");
        assert_eq!(ordinal(2, Form::Instrumental(Gender::Feminine)).unwrap(), "druhou");
        assert_eq!(ordinal(3, Form::Instrumental(Gender::Feminine)).unwrap(), "třetí");
        assert_eq!(ordinal(1, Form::Instrumental(Gender::Masculine)).unwrap(), "prvním");
    }
}
