//! "1" and "2" before a Czech noun they count, agreeing with it: "jeden
//! rok", "jednu sekundu", "po jedné hodině", "dvě hodiny", "se dvěma
//! góly", "ze dvou možností". Only nouns of a closed list are known, each
//! with its forms; before any other word the number stays as it is said
//! alone ("jedna", "dva"), as a wrong guess reads worse than none.

/// A noun's gender, living or not for a masculine one (its accusative).
#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Living,
    Thing,
    Feminine,
    Neuter,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Case {
    Nominative,
    Genitive,
    Dative,
    Accusative,
    Locative,
    Instrumental,
}

const CASES: [Case; 6] = [Case::Nominative, Case::Genitive, Case::Dative, Case::Accusative, Case::Locative, Case::Instrumental];

/// A noun: its kind, then its forms in the singular and in the plural,
/// each in the order of `CASES`.
type Noun = (Kind, &'static str, &'static str);

use Kind::{Feminine as F, Living as L, Neuter as N, Thing as T};

const NOUNS: &[Noun] = &[
    (T, "rok roku roku rok roce rokem", "roky let rokům roky letech lety"),
    (T, "den dne dni den dni dnem", "dny dnů dnům dny dnech dny"),
    (T, "týden týdne týdnu týden týdnu týdnem", "týdny týdnů týdnům týdny týdnech týdny"),
    (T, "měsíc měsíce měsíci měsíc měsíci měsícem", "měsíce měsíců měsícům měsíce měsících měsíci"),
    (T, "bod bodu bodu bod bodě bodem", "body bodů bodům body bodech body"),
    (T, "gól gólu gólu gól gólu gólem", "góly gólů gólům góly gólech góly"),
    (T, "kus kusu kusu kus kusu kusem", "kusy kusů kusům kusy kusech kusy"),
    (T, "metr metru metru metr metru metrem", "metry metrů metrům metry metrech metry"),
    (T, "kilometr kilometru kilometru kilometr kilometru kilometrem", "kilometry kilometrů kilometrům kilometry kilometrech kilometry"),
    (T, "litr litru litru litr litru litrem", "litry litrů litrům litry litrech litry"),
    (T, "dolar dolaru dolaru dolar dolaru dolarem", "dolary dolarů dolarům dolary dolarech dolary"),
    (T, "milion milionu milionu milion milionu milionem", "miliony milionů milionům miliony milionech miliony"),
    (T, "tisíc tisíce tisíci tisíc tisíci tisícem", "tisíce tisíc tisícům tisíce tisících tisíci"),
    (T, "tým týmu týmu tým týmu týmem", "týmy týmů týmům týmy týmech týmy"),
    (T, "zápas zápasu zápasu zápas zápase zápasem", "zápasy zápasů zápasům zápasy zápasech zápasy"),
    (T, "film filmu filmu film filmu filmem", "filmy filmů filmům filmy filmech filmy"),
    (T, "jazyk jazyka jazyku jazyk jazyce jazykem", "jazyky jazyků jazykům jazyky jazycích jazyky"),
    (T, "ostrov ostrova ostrovu ostrov ostrově ostrovem", "ostrovy ostrovů ostrovům ostrovy ostrovech ostrovy"),
    (T, "pokus pokusu pokusu pokus pokusu pokusem", "pokusy pokusů pokusům pokusy pokusech pokusy"),
    (T, "krok kroku kroku krok kroku krokem", "kroky kroků krokům kroky krocích kroky"),
    (T, "prst prstu prstu prst prstu prstem", "prsty prstů prstům prsty prstech prsty"),
    (T, "zub zubu zubu zub zubu zubem", "zuby zubů zubům zuby zubech zuby"),
    (T, "stát státu státu stát státě státem", "státy států státům státy státech státy"),
    (T, "most mostu mostu most mostě mostem", "mosty mostů mostům mosty mostech mosty"),
    (T, "hrad hradu hradu hrad hradě hradem", "hrady hradů hradům hrady hradech hrady"),
    (T, "titul titulu titulu titul titulu titulem", "tituly titulů titulům tituly titulech tituly"),
    (T, "lístek lístku lístku lístek lístku lístkem", "lístky lístků lístkům lístky lístcích lístky"),
    (L, "kůň koně koni koně koni koněm", "koně koní koním koně koních koňmi"),
    (L, "muž muže muži muže muži mužem", "muži mužů mužům muže mužích muži"),
    (L, "syn syna synovi syna synovi synem", "synové synů synům syny synech syny"),
    (L, "bratr bratra bratrovi bratra bratrovi bratrem", "bratři bratrů bratrům bratry bratrech bratry"),
    (L, "hráč hráče hráči hráče hráči hráčem", "hráči hráčů hráčům hráče hráčích hráči"),
    (L, "pes psa psovi psa psovi psem", "psi psů psům psy psech psy"),
    (L, "člověk člověka člověku člověka člověku člověkem", "lidé lidí lidem lidi lidech lidmi"),
    (F, "hodina hodiny hodině hodinu hodině hodinou", "hodiny hodin hodinám hodiny hodinách hodinami"),
    (F, "minuta minuty minutě minutu minutě minutou", "minuty minut minutám minuty minutách minutami"),
    (F, "sekunda sekundy sekundě sekundu sekundě sekundou", "sekundy sekund sekundám sekundy sekundách sekundami"),
    (F, "koruna koruny koruně korunu koruně korunou", "koruny korun korunám koruny korunách korunami"),
    (F, "otázka otázky otázce otázku otázce otázkou", "otázky otázek otázkám otázky otázkách otázkami"),
    (F, "žena ženy ženě ženu ženě ženou", "ženy žen ženám ženy ženách ženami"),
    (F, "dcera dcery dceři dceru dceři dcerou", "dcery dcer dcerám dcery dcerách dcerami"),
    (F, "sestra sestry sestře sestru sestře sestrou", "sestry sester sestrám sestry sestrách sestrami"),
    (F, "kniha knihy knize knihu knize knihou", "knihy knih knihám knihy knihách knihami"),
    (F, "hra hry hře hru hře hrou", "hry her hrám hry hrách hrami"),
    (F, "noha nohy noze nohu noze nohou", "nohy nohou nohám nohy nohou nohama"),
    (F, "ruka ruky ruce ruku ruce rukou", "ruce rukou rukám ruce rukou rukama"),
    (F, "řeka řeky řece řeku řece řekou", "řeky řek řekám řeky řekách řekami"),
    (F, "hora hory hoře horu hoře horou", "hory hor horám hory horách horami"),
    (F, "strana strany straně stranu straně stranou", "strany stran stranám strany stranách stranami"),
    (F, "chyba chyby chybě chybu chybě chybou", "chyby chyb chybám chyby chybách chybami"),
    (F, "cena ceny ceně cenu ceně cenou", "ceny cen cenám ceny cenách cenami"),
    (F, "hlava hlavy hlavě hlavu hlavě hlavou", "hlavy hlav hlavám hlavy hlavách hlavami"),
    (F, "kočka kočky kočce kočku kočce kočkou", "kočky koček kočkám kočky kočkách kočkami"),
    (F, "hruška hrušky hrušce hrušku hrušce hruškou", "hrušky hrušek hruškám hrušky hruškách hruškami"),
    (F, "branka branky brance branku brance brankou", "branky branek brankám branky brankách brankami"),
    (F, "miliarda miliardy miliardě miliardu miliardě miliardou", "miliardy miliard miliardám miliardy miliardách miliardami"),
    (F, "třetina třetiny třetině třetinu třetině třetinou", "třetiny třetin třetinám třetiny třetinách třetinami"),
    (F, "čtvrtina čtvrtiny čtvrtině čtvrtinu čtvrtině čtvrtinou", "čtvrtiny čtvrtin čtvrtinám čtvrtiny čtvrtinách čtvrtinami"),
    (F, "polovina poloviny polovině polovinu polovině polovinou", "poloviny polovin polovinám poloviny polovinách polovinami"),
    (F, "medaile medaile medaili medaili medaili medailí", "medaile medailí medailím medaile medailích medailemi"),
    (F, "odpověď odpovědi odpovědi odpověď odpovědi odpovědí", "odpovědi odpovědí odpovědím odpovědi odpovědích odpověďmi"),
    (F, "možnost možnosti možnosti možnost možnosti možností", "možnosti možností možnostem možnosti možnostech možnostmi"),
    (F, "noc noci noci noc noci nocí", "noci nocí nocím noci nocích nocemi"),
    (F, "věc věci věci věc věci věcí", "věci věcí věcem věci věcech věcmi"),
    (F, "píseň písně písni píseň písni písní", "písně písní písním písně písních písněmi"),
    (F, "země země zemi zemi zemi zemí", "země zemí zemím země zemích zeměmi"),
    (N, "kolo kola kolu kolo kole kolem", "kola kol kolům kola kolech koly"),
    (N, "místo místa místu místo místě místem", "místa míst místům místa místech místy"),
    (N, "město města městu město městě městem", "města měst městům města městech městy"),
    (N, "slovo slova slovu slovo slově slovem", "slova slov slovům slova slovech slovy"),
    (N, "číslo čísla číslu číslo čísle číslem", "čísla čísel číslům čísla číslech čísly"),
    (N, "auto auta autu auto autě autem", "auta aut autům auta autech auty"),
    (N, "pivo piva pivu pivo pivě pivem", "piva piv pivům piva pivech pivy"),
    (N, "jablko jablka jablku jablko jablku jablkem", "jablka jablek jablkům jablka jablkách jablky"),
    (N, "euro eura euru euro euru eurem", "eura eur eurům eura eurech eury"),
    (N, "písmeno písmena písmenu písmeno písmenu písmenem", "písmena písmen písmenům písmena písmenech písmeny"),
    (N, "oko oka oku oko oku okem", "oči očí očím oči očích očima"),
    (N, "ucho ucha uchu ucho uchu uchem", "uši uší uším uši uších ušima"),
    (N, "jezero jezera jezeru jezero jezeře jezerem", "jezera jezer jezerům jezera jezerech jezery"),
    (N, "moře moře moři moře moři mořem", "moře moří mořím moře mořích moři"),
    (N, "století století století století století stoletím", "století století stoletím století stoletích stoletími"),
    (N, "vítězství vítězství vítězství vítězství vítězství vítězstvím", "vítězství vítězství vítězstvím vítězství vítězstvích vítězstvími"),
    (N, "dítě dítěte dítěti dítě dítěti dítětem", "děti dětí dětem děti dětech dětmi"),
];

/// The cases a preposition right before the number allows; none before it
/// (a verb, a noun, the start): the nominative or the accusative.
fn cases_after(preposition: Option<&str>) -> &'static [Case] {
    use Case::*;
    match preposition {
        // "Se 2 góly" at the start; "hrálo se 2 dny" is no preposition.
        Some("s" | "Se") => &[Instrumental],
        Some("se") => &[Instrumental, Nominative, Accusative],
        Some("z" | "ze" | "do" | "od" | "ode" | "bez" | "u" | "kolem" | "okolo" | "během" | "podle" | "místo" | "vedle" | "kromě" | "uprostřed") => &[Genitive],
        Some("k" | "ke" | "kvůli" | "díky" | "proti" | "vůči") => &[Dative],
        Some("v" | "ve" | "na" | "o" | "po") => &[Locative, Accusative],
        Some("při") => &[Locative],
        Some("za" | "před" | "nad" | "pod" | "mezi") => &[Instrumental, Accusative],
        Some("přes" | "pro") => &[Accusative],
        _ => &[Nominative, Accusative],
    }
}

/// Whether the word right after a number is a noun of the list, in the
/// number `n` asks for ("Odpověď 1 bod" counts; "Otázka 1 zní" names).
pub(crate) fn names_a_noun(n: u64, word: &str) -> bool {
    find(&word.to_lowercase(), n).is_some()
}

/// Whether `word` is a preposition `cases_after` knows.
pub(crate) fn is_preposition(word: &str) -> bool {
    !std::ptr::eq(cases_after(Some(&word.to_lowercase())), cases_after(None)) || word == "Se"
}

fn one(kind: Kind, case: Case) -> &'static str {
    let feminine = kind == F;
    match case {
        Case::Nominative => match kind {
            L | T => "jeden",
            F => "jedna",
            N => "jedno",
        },
        Case::Accusative => match kind {
            L => "jednoho",
            T => "jeden",
            F => "jednu",
            N => "jedno",
        },
        Case::Genitive => if feminine { "jedné" } else { "jednoho" },
        Case::Dative => if feminine { "jedné" } else { "jednomu" },
        Case::Locative => if feminine { "jedné" } else { "jednom" },
        Case::Instrumental => if feminine { "jednou" } else { "jedním" },
    }
}

fn two(kind: Kind, case: Case) -> &'static str {
    match case {
        Case::Nominative | Case::Accusative => if matches!(kind, L | T) { "dva" } else { "dvě" },
        Case::Genitive | Case::Locative => "dvou",
        Case::Dative | Case::Instrumental => "dvěma",
    }
}

/// Whether `word` reads as an adjective that may stand between the number
/// and its noun ("1 poslední otázka", "2 správné odpovědi").
fn is_adjective(word: &str) -> bool {
    ["í", "ý", "á", "é", "ou", "ého", "ých", "ými", "ým", "ém", "ích", "ími", "ému"].iter().any(|end| word.ends_with(end))
}

/// `n` (1 or 2) as it agrees with the noun of `words` (the words after it,
/// one adjective allowed before the noun), in the case `preposition`
/// (the word right before it, if any) allows. None when the noun is not
/// one the list knows, or its case cannot be told.
pub(crate) fn one_or_two(n: u64, preposition: Option<&str>, words: &[&str]) -> Option<&'static str> {
    let preposition = preposition.map(|word| if word == "Se" { word.to_string() } else { word.to_lowercase() });
    let preposition = preposition.as_deref();
    let lower: Vec<String> = words.iter().take(2).map(|word| word.to_lowercase()).collect();
    let noun = match lower.as_slice() {
        [first, ..] if find(first, n).is_some() => first,
        [first, second] if is_adjective(first) && find(second, n).is_some() => second,
        [first, ..] if n == 1 && preposition.is_none() && is_masculine_thing(first) => return Some("jeden"),
        _ => return None,
    };
    let (kind, forms) = find(noun, n)?;
    let allowed = cases_after(preposition);
    let said: Vec<&'static str> = CASES
        .iter()
        .zip(forms.split(' '))
        .filter(|(case, form)| *form == noun.as_str() && allowed.contains(case))
        .map(|(case, _)| if n == 1 { one(kind, *case) } else { two(kind, *case) })
        .collect();
    match said.as_slice() {
        [first, rest @ ..] if rest.iter().all(|other| other == first) => Some(first),
        _ => None,
    }
}

/// Whether `word`, not in the list, can only be a masculine noun as it is
/// said after "1" with no preposition: one ending in a hard consonant
/// ("1 příklad", "1 život"), but a past tense ("1 závodil"), a feminine
/// noun ("část", "-ost", "-ev") or a word of a sum ("1 krát 2") may end
/// so too.
fn is_masculine_thing(word: &str) -> bool {
    const NOT_NOUNS: &[&str] = &["krát", "plus", "minus", "než", "nebo", "jen", "víc", "méně", "tak", "pak", "část", "smrt", "proti", "pod", "nad", "před", "přes", "mezi", "jako", "už", "až", "jsem", "jsme", "jest", "mít", "být", "dnes"];
    let past = ["al", "il", "el", "ěl", "yl", "ul", "ál", "íl", "ýl", "ůl", "lo", "la"].iter().any(|end| word.ends_with(end));
    word.chars().count() >= 3
        && word.ends_with(|c: char| "bdfghkmnprstvz".contains(c))
        && !word.ends_with("ost")
        && !word.ends_with("ev")
        && !past
        && !NOT_NOUNS.contains(&word)
}

/// The noun of the list with the form `word` in the number `n` asks for
/// (the singular after 1, the plural after 2), and those forms.
fn find(word: &str, n: u64) -> Option<(Kind, &'static str)> {
    NOUNS.iter().find_map(|(kind, singular, plural)| {
        let forms = if n == 1 { singular } else { plural };
        forms.split(' ').any(|form| form == word).then_some((*kind, *forms))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_and_two_agree_only_with_nouns_the_list_knows() {
        assert_eq!(one_or_two(1, None, &["rok"]), Some("jeden"));
        assert_eq!(one_or_two(1, None, &["medaili"]), Some("jednu"));
        assert_eq!(one_or_two(1, Some("po"), &["hodině"]), Some("jedné"));
        assert_eq!(one_or_two(1, None, &["odpověď", "je"]), None, "nominative or accusative: jedna or jednu");
        assert_eq!(one_or_two(1, None, &["hlavní", "město"]), Some("jedno"));
        assert_eq!(one_or_two(2, Some("Se"), &["góly"]), Some("dvěma"));
        assert_eq!(one_or_two(2, Some("se"), &["dny"]), None, "hrálo se 2 dny");
        assert_eq!(one_or_two(2, Some("před"), &["lety"]), Some("dvěma"));
        assert_eq!(one_or_two(2, Some("ze"), &["možností"]), Some("dvou"));
        assert_eq!(one_or_two(2, None, &["děti"]), Some("dvě"));
        assert_eq!(one_or_two(2, None, &["mosty"]), Some("dva"));
        assert_eq!(one_or_two(2, None, &["hrady"]), Some("dva"));
        assert_eq!(one_or_two(2, None, &["neznámé", "slovo"]), None, "a singular after two");
        assert_eq!(one_or_two(1, None, &["leží", "v"]), None);
        assert_eq!(one_or_two(1, None, &["příklad"]), Some("jeden"));
        assert_eq!(one_or_two(1, None, &["závodil"]), None);
        assert_eq!(one_or_two(1, None, &["krát", "dva"]), None);
        assert_eq!(one_or_two(1, Some("v"), &["případě"]), None);
        assert!(is_preposition("ze") && !is_preposition("má"));
    }
}
