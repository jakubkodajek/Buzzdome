//! The read-aloud corpus: text as a quiz writes it and how it is read,
//! one row each for the findings of the reading reviews (BF322-BF383) and
//! for the text each rule must leave as it was. Where the right reading
//! could not be told, the row keeps the plainer one ("jedna", "dva", a
//! masculine ordinal).

use quiz_core::QuizLanguage::{self, Cs, En};
use voice::Line;

const READINGS: &[(QuizLanguage, &str, &str)] = &[
    // "1" and "2" agree with a noun they count, in its case (BF336, BF371, BF373).
    (Cs, "Se 2 góly vyhrál.", "Se dvěma góly vyhrál."),
    (Cs, "Před 2 lety.", "Před dvěma lety."),
    (Cs, "Po 1 hodině skončil.", "Po jedné hodině skončil."),
    (Cs, "Vyhrál 1 medaili.", "Vyhrál jednu medaili."),
    (Cs, "Vyber ze 2 možností.", "Vyber ze dvou možností."),
    (Cs, "Postavili 2 mosty a 2 hrady.", "Postavili dva mosty a dva hrady."),
    (Cs, "Má 2 syny.", "Má dva syny."),
    (Cs, "Má 2 děti, 2 oči, 2 uši a 2 ruce.", "Má dvě děti, dvě oči, dvě uši a dvě ruce."),
    (Cs, "Vyberte 2 správné odpovědi.", "Vyberte dvě správné odpovědi."),
    (Cs, "Trvalo to 1 století.", "Trvalo to jedno století."),
    (Cs, "Trvá 1 den a 2 noci.", "Trvá jeden den a dvě noci."),
    (Cs, "Má 1 hlavní město.", "Má jedno hlavní město."),
    (Cs, "Žije tu 2 miliony lidí a 2 tisíce psů.", "Žije tu dva miliony lidí a dva tisíce psů."),
    (Cs, "Mám 1 otázku a 2 odpovědi.", "Mám jednu otázku a dvě odpovědi."),
    (Cs, "Uveďte 1 příklad.", "Uveďte jeden příklad."),
    (Cs, "Má 2 koně a 1 koně.", "Má dva koně a jednoho koně."),
    (Cs, "Snědl 2 jablka, 1 jablko, 2 hrušky a 1 hrušku.", "Snědl dvě jablka, jedno jablko, dvě hrušky a jednu hrušku."),
    // ... and stay as said alone before anything else.
    (Cs, "Hrálo se 2 dny.", "Hrálo se dva dny."),
    (Cs, "Formule 1 patří k nejsledovanějším sportům.", "Formule jedna patří k nejsledovanějším sportům."),
    (Cs, "Typ 1 diabetes a typ 2 diabetes.", "Typ jedna diabetes a typ dva diabetes."),
    (Cs, "Formuli 1 závodil.", "Formuli jedna závodil."),
    (Cs, "Praha 1 leží v centru.", "Praha jedna leží v centru."),
    (Cs, "Pouze 1 odpověď je správná.", "Pouze jedna odpověď je správná."),
    (Cs, "Je 1 větší než 2?", "Je jedna větší než dva?"),
    (Cs, "Zbývá 1 poslední otázka.", "Zbývá jedna poslední otázka."),
    (Cs, "Kolik je 1 + 2?", "Kolik je jedna plus dva?"),
    (Cs, "Otázka 1 zní: kdo? Odpověď 2 patří Brnu.", "Otázka jedna zní: kdo? Odpověď dva patří Brnu."),
    // A dash down to a smaller number is a range only before Christ (BF372).
    (Cs, "Kolik je 500 - 200 = ?", "Kolik je pět set minus dvě stě rovná se ?"),
    (Cs, "Kolik je 100 - 1?", "Kolik je sto minus jedna?"),
    (Cs, "Lakers vyhráli 112–108.", "Lakers vyhráli sto dvanáct–sto osm."),
    (Cs, "Vládl 264–146 př. n. l.", "Vládl dvě stě šedesát čtyři až sto čtyřicet šest před naším letopočtem."),
    (Cs, "Válka 1939–45.", "Válka tisíc devět set třicet devět až čtyřicet pět."),
    (Cs, "Sleva 10 - 15 %.", "Sleva deset až patnáct procent."),
    (Cs, "Hráli 4-3-3.", "Hráli čtyři-tři-tři."),
    (Cs, "Kolik je 5 – 3?", "Kolik je pět minus tři?"),
    (En, "What is 100 - 1?", "What is one hundred minus one?"),
    (En, "The Lakers won 112–108.", "The Lakers won one hundred and twelve–one hundred and eight."),
    // An ordinal agrees with the adjective after it (BF374) and the noun it belongs to (BF337, BF380, BF382).
    (Cs, "Stal se 1. prezidentem.", "Stal se prvním prezidentem."),
    (Cs, "V 1. českém filmu hrál.", "V prvním českém filmu hrál."),
    (Cs, "Ve 3. největším městě.", "Ve třetím největším městě."),
    (Cs, "Na 2. letních olympijských hrách.", "Na druhých letních olympijských hrách."),
    (Cs, "Malíř 17. století.", "Malíř sedmnáctého století."),
    (Cs, "Hráč 2. ligy.", "Hráč druhé ligy."),
    (Cs, "Diabetes 2. typu.", "Diabetes druhého typu."),
    (Cs, "Zápas o 3. místo.", "Zápas o třetí místo."),
    (Cs, "Boj o 1. místo.", "Boj o první místo."),
    (Cs, "Slaví 18. narozeniny.", "Slaví osmnácté narozeniny."),
    (Cs, "O Karlu IV.", "O Karlu čtvrtém."),
    (Cs, "Karel IV. vládl.", "Karel čtvrtý vládl."),
    (Cs, "Po 10 letech 1. vítězství.", "Po deset letech první vítězství."),
    (Cs, "Výročí 1. světové války.", "Výročí první světové války."),
    // No noun to agree with: the masculine stays (BF381).
    (Cs, "Která řeka je 2. nejdelší?", "Která řeka je druhý nejdelší?"),
    (Cs, "Který 2. nejdelší most?", "Který druhý nejdelší most?"),
    // Text in capitals (BF360, BF379).
    (Cs, "KOLIK STOJÍ 1 KG?", "Kolik stojí jeden kilogram?"),
    (Cs, "VLK A SEDM KŮZLÁTEK", "Vlk a sedm kůzlátek"),
    (Cs, "KTERÝ PRST?", "Který prst?"),
    (Cs, "KRK A HRB", "Krk a hrb"),
    (Cs, "PLNÝ KRB", "Plný krb"),
    (Cs, "2. KOLO: SPORT", "druhé kolo: sport"),
    (Cs, "KDY ZAČALA 2. SVĚTOVÁ VÁLKA?", "Kdy začala druhá světová válka?"),
    (Cs, "FILMY 80. LET", "Filmy osmdesátých let"),
    (Cs, "HLAVNÍ MĚSTO ČR", "Hlavní město čé er"),
    (Cs, "LOH A ZOH", "LOH A ZOH"),
    (Cs, "VLK, KRK A SMRK V ČR", "Vlk, krk a smrk v čé er"),
    (Cs, "Honda CL a Mercedes CLS.", "Honda cé el a Mercedes cé el es."),
    (En, "MR SMITH AND DR NO", "Mr smith and Dr no"),
    // One digit and one dot group is a decimal, a round or counted one thousands (BF375).
    (Cs, "Pí je 3.142.", "Pí je tři celé sto čtyřicet dva."),
    (Cs, "Rekord je 9.580 s.", "Rekord je devět celých pět set osmdesát sekundy."),
    (Cs, "Stojí 1.500 Kč.", "Stojí tisíc pět set korun."),
    (Cs, "Měří 8.848 m.", "Měří osm tisíc osm set čtyřicet osm metrů."),
    (Cs, "Má 10.000 obyvatel.", "Má deset tisíc obyvatel."),
    (Cs, "Stojí 10.000 Kč a 1.500 Kč, má 1.300 obyvatel", "Stojí deset tisíc korun a tisíc pět set korun, má tisíc tři sta obyvatel"),
    // Roman numerals counted, asked about, or a size (BF376).
    (Cs, "Kapitola XL.", "Kapitola čtyřicet."),
    (Cs, "Žalm CXIX.", "Žalm sto devatenáct."),
    (Cs, "Kdo vyhrál Super Bowl LVII?", "Kdo vyhrál Super Bowl padesát sedm?"),
    (Cs, "Jaká je římská číslice XL?", "Jaká je římská číslice iks el?"),
    (Cs, "Tričko XL.", "Tričko iks el."),
    (En, "Psalm CXIX.", "Psalm one hundred and nineteen."),
    (En, "Super Bowl LVII", "Super Bowl fifty-seven"),
    (Cs, "Je to 6,022 × 10²³.", "Je to šest celých nula dva dva krát deset na dvacátou třetí."),
    (Cs, "10³ a x²", "deset na třetí a x na druhou"),
    // "sv." by the case of the saint's name (BF342).
    (Cs, "Kdo byl sv. Václav?", "Kdo byl svatý Václav?"),
    (Cs, "sv. Václav a sv. Ludmila.", "svatý Václav a svatá Ludmila."),
    (Cs, "Katedrála sv. Víta.", "Katedrála svatého Víta."),
    (Cs, "Kostel sv. Barbory.", "Kostel svaté Barbory."),
    // "s" after a number: seconds, but not before a number, a name or an instrumental (BF323, BF378).
    (Cs, "V roce 1990 s 15 miliony.", "V roce tisíc devět set devadesát s patnáct miliony."),
    (Cs, "Tým č. 7 s 38 body.", "Tým číslo sedm s třicet osm body."),
    (Cs, "Vyhráli 3 s převahou.", "Vyhráli tři s převahou."),
    (Cs, "Máte 30 s na odpověď.", "Máte třicet sekund na odpověď."),
    (Cs, "Za 5 s začínáme.", "Za pět sekund začínáme."),
    (Cs, "Limit 20 s na otázku.", "Limit dvacet sekund na otázku."),
    (En, "You have 30 s to answer.", "You have thirty seconds to answer."),
    // A unit with no number is said only after "kolik" (BF338).
    (Cs, "Výška v cm.", "Výška v cm."),
    (Cs, "Několik km od Prahy.", "Několik km od Prahy."),
    (Cs, "Kolik je to km?", "Kolik je to km?"),
    (Cs, "Kolik km měří?", "Kolik kilometrů měří?"),
    // Initials, abbreviations and signs (BF382).
    (Cs, "L. van Beethoven a V. van Gogh.", "el van Beethoven a vé van Gogh."),
    (Cs, "Stalo se v r. 1357.", "Stalo se v roce tisíc tři sta padesát sedm."),
    (Cs, "Uveďte v %.", "Uveďte v procentech."),
    (En, "He lives at no. 10. No. 10 is famous.", "He lives at number ten. Number ten is famous."),
    (En, "He lives on Elm Dr. now.", "He lives on Elm Drive now."),
    (En, "Dr. Watson, e.g. a doctor", "Doctor Watson, for example a doctor"),
    (En, "The Wall St. Journal.", "The Wall Street Journal."),
    (En, "Mr. St. John.", "Mister Saint John."),
    (En, "Broad St. Station and Mount St. Helens", "Broad Street Station and Mount Saint Helens"),
];

/// Answers and the letters written before them (BF368).
const ANSWERS: &[(&str, &[&str], &[&str])] = &[
    ("Kdo to byl?", &["A. Lincoln", "C. S. Lewis"], &["Kdo to byl?", "Á.", "A. Lincoln.", "Bé.", "cé es Lewis."]),
    ("Který klub?", &["A. C. Milán", "B. Mnichov"], &["Který klub?", "Á.", "á cé Milán.", "Bé.", "B. Mnichov."]),
    ("Kolik?", &["a. s.", "b) dvě", "C: tři", "d. čtyři"], &["Kolik?", "Á.", "a. s.", "Bé.", "dvě.", "Cé.", "tři.", "Dé.", "čtyři."]),
    ("Co?", &["A. 5", "B: 10"], &["Co?", "Á.", "pět.", "Bé.", "deset."]),
];

#[test]
fn the_corpus_reads_as_it_should() {
    let wrong: Vec<String> = READINGS
        .iter()
        .filter_map(|(language, text, expected)| {
            let said = voice::speech::spoken(text, *language);
            (said != *expected).then(|| format!("{text}\n   said: {said}\n   want: {expected}"))
        })
        .collect();
    assert!(wrong.is_empty(), "{} of {} read wrong:\n{}", wrong.len(), READINGS.len(), wrong.join("\n"));
}

#[test]
fn answers_keep_initials_and_drop_their_letter() {
    for (question, answers, expected) in ANSWERS {
        let line = Line {
            title: String::new(),
            question: (*question).to_string(),
            answers: answers.iter().map(|answer| (*answer).to_string()).collect(),
            correct: false,
            language: Cs,
            voice: 0,
            speed: 100,
        };
        let said: Vec<String> = line.parts().into_iter().map(|part| part.words).collect();
        assert_eq!(said, *expected, "{question}");
    }
}
