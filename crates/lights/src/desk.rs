//! The lighting desk: which look shows now and the fades between looks.
//! The quizmaster's blackout wins over all, then a look they hold, then a
//! cue's flash, then the look of the show's stage. Time comes in with
//! every call, so a desk plays the same in a test as in a show.

use crate::dmx::Universe;
use crate::look::{dark, draw, Slots};
use crate::setup::{LightsSetup, LookId};
use quiz_core::{Cue, Stage};
use std::collections::{BTreeMap, BTreeSet};

/// Which look each stage of a setup takes, and which looks it has: what
/// decides the look of the show's stage. The one rule for it, for the desk
/// and for the app, which keeps the stage's look for a resume after a crash.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct StageLooks {
    stages: BTreeMap<Stage, LookId>,
    looks: BTreeSet<LookId>,
}

impl StageLooks {
    pub fn new(setup: &LightsSetup) -> StageLooks {
        StageLooks { stages: setup.stages.clone(), looks: setup.looks.iter().map(|look| look.id).collect() }
    }

    /// The look `stage` shows: its own, or else `before` (the look of the
    /// last stage that had one) while the setup has it.
    pub fn look(&self, stage: Stage, before: Option<LookId>) -> Option<LookId> {
        self.stages.get(&stage).copied().or(self.known(before))
    }

    /// The look a show resumed in `stage` shows: its own, or else `kept`,
    /// the look its stage showed before the app stopped, or else
    /// `before` when the setup lacks that.
    pub fn resumed(&self, stage: Stage, kept: Option<LookId>, before: Option<LookId>) -> Option<LookId> {
        self.look(stage, self.known(kept).or(before))
    }

    /// `look` while the setup has it.
    pub fn known(&self, look: Option<LookId>) -> Option<LookId> {
        look.filter(|id| self.looks.contains(id))
    }
}

/// What the lights show, apart from how far a fade is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Shown {
    Dark,
    Look(LookId),
}

#[derive(Debug, Clone)]
struct Fade {
    from: Universe,
    start_ms: u64,
    ms: u32,
}

#[derive(Debug, Clone)]
pub struct Desk {
    setup: LightsSetup,
    stage: Stage,
    /// The setup's looks for the stages.
    stage_looks: StageLooks,
    /// The look of the stage, or of the last stage that had one.
    stage_look: Option<LookId>,
    /// A cue's look and when it ends.
    flash: Option<(LookId, u64)>,
    hold: Option<LookId>,
    blackout: bool,
    shown: Shown,
    /// When `shown` began, for its effect.
    since_ms: u64,
    fade: Option<Fade>,
    last: Universe,
    /// What each DMX slot of the setup is to a fade.
    slots: Slots,
}

impl Desk {
    /// A desk with no show, dark until its first frame fades to the no-show look.
    pub fn new(setup: LightsSetup) -> Desk {
        let last = dark(&setup);
        let stage_looks = StageLooks::new(&setup);
        let stage_look = stage_looks.look(Stage::NoShow, None);
        let slots = Slots::new(&setup);
        Desk { setup, stage: Stage::NoShow, stage_looks, stage_look, flash: None, hold: None, blackout: false, shown: Shown::Dark, since_ms: 0, fade: None, last, slots }
    }

    pub fn setup(&self) -> &LightsSetup {
        &self.setup
    }

    /// Takes a new setup. The stage takes its look from it, and a look held
    /// or flashed that is gone ends.
    pub fn set_setup(&mut self, setup: LightsSetup) {
        let exists = |id: &LookId| setup.look(*id).is_some();
        self.stage_looks = StageLooks::new(&setup);
        self.stage_look = self.stage_looks.look(self.stage, self.stage_look);
        self.hold = self.hold.filter(exists);
        self.flash = self.flash.filter(|(id, _)| exists(id));
        let slots = Slots::new(&setup);
        if setup.fixtures != self.setup.fixtures {
            // A fade running on goes from what the new fixtures would show.
            if let Some(fade) = &mut self.fade {
                fade.from = slots.rebase(&self.slots, &fade.from);
            }
            self.last = slots.rebase(&self.slots, &self.last);
        }
        self.slots = slots;
        self.setup = setup;
        // A look changed in place shows as changed from the next frame.
    }

    pub fn set_stage(&mut self, stage: Stage) {
        if stage != self.stage {
            self.stage = stage;
            self.stage_look = self.stage_looks.look(stage, self.stage_look);
        }
    }

    /// Takes the stage of a show resumed after the app stopped, with
    /// `kept`, the look its stage showed then (`StageLooks::resumed`): a
    /// stage that keeps the look before shows that one again, not the
    /// no-show look.
    pub fn resume(&mut self, stage: Stage, kept: Option<LookId>) {
        self.stage = stage;
        self.stage_look = self.stage_looks.resumed(stage, kept, self.stage_look);
    }

    /// The look of the show's stage, whatever a flash, hold or blackout shows.
    pub fn stage_look(&self) -> Option<LookId> {
        self.stage_look
    }

    /// Flashes the look of `cue`, if it has one, from `now`.
    pub fn cue(&mut self, cue: Cue, now: u64) {
        if let Some(flash) = self.setup.flashes.get(&cue) {
            self.flash = Some((flash.look, now.saturating_add(u64::from(flash.ms))));
        }
    }

    /// Holds a look whatever the show does, or lets go of it.
    pub fn hold(&mut self, look: Option<LookId>) {
        self.hold = look.filter(|id| self.setup.look(*id).is_some());
    }

    pub fn held(&self) -> Option<LookId> {
        self.hold
    }

    pub fn blackout(&mut self, on: bool) {
        self.blackout = on;
    }

    pub fn is_blacked_out(&self) -> bool {
        self.blackout
    }

    /// The look showing, if any.
    pub fn look(&self) -> Option<LookId> {
        match self.shown {
            Shown::Look(id) => Some(id),
            Shown::Dark => None,
        }
    }

    /// What the lights should show at `now`.
    pub fn frame(&mut self, now: u64) -> Universe {
        if self.flash.is_some_and(|(_, until)| now >= until) {
            self.flash = None;
        }
        let flashing = self.flash.map(|(id, _)| id);
        let wanted = match () {
            _ if self.blackout => Shown::Dark,
            _ if self.hold.is_some() => self.hold.map_or(Shown::Dark, Shown::Look),
            _ if flashing.is_some() => flashing.map_or(Shown::Dark, Shown::Look),
            _ => self.stage_look.map_or(Shown::Dark, Shown::Look),
        };
        if wanted != self.shown {
            // A flash and a blackout come at once; any other look in its own time.
            let instant = self.blackout || (flashing.is_some() && self.hold.is_none());
            let ms = match wanted {
                Shown::Look(id) if !instant => self.setup.look(id).map_or(0, |look| look.fade_ms),
                _ => 0,
            };
            self.fade = Some(Fade { from: self.last.clone(), start_ms: now, ms });
            self.shown = wanted;
            self.since_ms = now;
        }
        let look = match self.shown {
            Shown::Look(id) => self.setup.look(id),
            Shown::Dark => None,
        };
        let target = match look {
            Some(look) => draw(&self.setup, look, now.saturating_sub(self.since_ms), self.setup.master),
            None => dark(&self.setup),
        };
        let frame = match &self.fade {
            Some(fade) if now < fade.start_ms + u64::from(fade.ms) => {
                let extra: Vec<u16> = look.map_or_else(Vec::new, |look| look.channels.iter().map(|c| c.address).collect());
                self.slots.fade(&fade.from, &target, (now - fade.start_ms) as f32 / fade.ms as f32, &extra)
            }
            _ => {
                self.fade = None;
                target
            }
        };
        self.last = frame.clone();
        frame
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::setup::{Channel, Fixture, Flash, Look, LookEffect};
    use quiz_core::Color;
    use std::collections::BTreeMap;

    fn look(id: LookId, hex: &str, fade_ms: u32) -> Look {
        Look {
            id,
            name: format!("L{id}"),
            colors: vec![Color::try_from(hex.to_owned()).unwrap()],
            intensity: 100,
            effect: LookEffect::Static,
            step_ms: 1_000,
            fade_ms,
            fixtures: Vec::new(),
            strobe: 0,
            channels: Vec::new(),
        }
    }

    /// One dimmer at channel 1; looks 1 (full, 1 s fade in), 2 (dark red,
    /// no fade) and 3 (flash). The lobby takes look 1, a question look 2.
    fn desk() -> Desk {
        let setup = LightsSetup {
            fixtures: vec![Fixture { id: 1, name: "Dimmer".into(), address: 1, channels: vec![Channel::Dimmer, Channel::Red], labels: Vec::new() }],
            looks: vec![look(1, "#FFFFFF", 1_000), look(2, "#800000", 0), look(3, "#00FF00", 500)],
            stages: BTreeMap::from([(Stage::Lobby, 1), (Stage::QuestionReady, 2)]),
            flashes: BTreeMap::from([(Cue::Correct, Flash { look: 3, ms: 1_000 })]),
            ..LightsSetup::default()
        };
        Desk::new(setup)
    }

    fn red(desk: &mut Desk, now: u64) -> u8 {
        desk.frame(now).get(2)
    }

    #[test]
    fn a_stage_fades_into_its_look_and_a_stage_without_one_keeps_the_look_before() {
        let mut desk = desk();
        assert_eq!(red(&mut desk, 0), 0, "no look for no show");
        desk.set_stage(Stage::Lobby);
        assert_eq!(red(&mut desk, 1_000), 0);
        assert_eq!(red(&mut desk, 1_500), 128);
        assert_eq!(red(&mut desk, 2_000), 255);
        desk.set_stage(Stage::Answering);
        assert_eq!((red(&mut desk, 3_000), desk.look()), (255, Some(1)));
        desk.set_stage(Stage::QuestionReady);
        assert_eq!((red(&mut desk, 3_000), desk.look()), (128, Some(2)));
    }

    #[test]
    fn a_flash_comes_at_once_and_fades_back_into_the_stage_look() {
        let mut desk = desk();
        desk.set_stage(Stage::QuestionReady);
        desk.frame(0);
        desk.cue(Cue::Correct, 100);
        assert_eq!((desk.frame(100).get(2), desk.look()), (0, Some(3)));
        assert_eq!(desk.look(), Some(3));
        // Look 2 has no fade, so the stage's look is back at once when the flash ends.
        assert_eq!((red(&mut desk, 1_100), desk.look()), (128, Some(2)));
        // A cue with no flash changes nothing.
        desk.cue(Cue::Buzz, 1_200);
        assert_eq!(desk.look(), Some(2));
    }

    #[test]
    fn a_blackout_wins_over_a_held_look_which_wins_over_the_show() {
        let mut desk = desk();
        desk.set_stage(Stage::QuestionReady);
        desk.hold(Some(1));
        desk.cue(Cue::Correct, 0);
        desk.frame(0);
        assert_eq!(red(&mut desk, 1_000), 255);
        desk.blackout(true);
        assert_eq!((red(&mut desk, 1_000), desk.look()), (0, None));
        desk.blackout(false);
        desk.hold(None);
        assert_eq!(desk.look(), None);
        assert_eq!((red(&mut desk, 1_000), desk.look()), (128, Some(2)));
        // A look that is not there is not held.
        desk.hold(Some(99));
        assert_eq!(desk.held(), None);
    }

    /// Fixture 1 at 1: dimmer, red, shutter (open 200, closed 10), strobe,
    /// a fixed mode channel 42. Fixture 2 at 10: dimmer, shutter (open 250,
    /// closed 5). Looks fade in 2 s: 1 lights both (strobe 77, extra
    /// channel 100 at 200), 2 only fixture 1, 3 none (intensity 0).
    fn moving_heads() -> Desk {
        let fixtures = vec![
            Fixture {
                id: 1,
                name: "Head".into(),
                address: 1,
                channels: vec![Channel::Dimmer, Channel::Red, Channel::Shutter { open: 200, closed: 10 }, Channel::Strobe, Channel::Fixed { value: 42 }],
                labels: Vec::new(),
            },
            Fixture { id: 2, name: "Beam".into(), address: 10, channels: vec![Channel::Dimmer, Channel::Shutter { open: 250, closed: 5 }], labels: Vec::new() },
        ];
        let mut both = look(1, "#FF0000", 2_000);
        both.strobe = 77;
        both.channels = vec![crate::setup::ChannelValue { address: 100, value: 200 }];
        let mut first_only = look(2, "#FF0000", 2_000);
        first_only.fixtures = vec![1];
        first_only.strobe = 77;
        let mut none = look(3, "#FF0000", 2_000);
        none.intensity = 0;
        let setup = LightsSetup {
            fixtures,
            looks: vec![both, first_only, none],
            stages: BTreeMap::from([(Stage::Lobby, 1), (Stage::QuestionReady, 2), (Stage::Answering, 3)]),
            ..LightsSetup::default()
        };
        Desk::new(setup)
    }

    /// Channel `address` of every frame, each 25 ms from `from` to the end of a 2 s fade.
    fn over_a_fade(desk: &mut Desk, from: u64, address: usize) -> Vec<u8> {
        (0..=80).map(|i| desk.frame(from + i * 25).get(address)).collect()
    }

    fn frames_over_a_fade(desk: &mut Desk, from: u64) -> Vec<Universe> {
        (0..=80).map(|i| desk.frame(from + i * 25)).collect()
    }

    fn column(frames: &[Universe], address: usize) -> Vec<u8> {
        frames.iter().map(|u| u.get(address)).collect()
    }

    #[test]
    fn a_fade_dims_and_colours_gradually_but_switches_shutters_strobes_and_extra_channels() {
        let mut desk = moving_heads();
        desk.frame(0);
        // Dark to lit: shutters and strobe switch at the fade's start, so
        // the shutter is open while the dimmer rises.
        desk.set_stage(Stage::Lobby);
        let up = frames_over_a_fade(&mut desk, 1_000);
        assert!(column(&up, 1).iter().any(|&v| v > 0 && v < 255), "the dimmer rises gradually: {:?}", column(&up, 1));
        assert!(column(&up, 2).iter().any(|&v| v > 0 && v < 255), "the colour rises gradually");
        assert!(column(&up, 3).iter().all(|&v| v == 200), "the shutter only open: {:?}", column(&up, 3));
        assert!(column(&up, 4).iter().all(|&v| v == 77), "the strobe switches at the start: {:?}", column(&up, 4));
        assert!(column(&up, 5).iter().all(|&v| v == 42), "a fixed channel never changes");
        assert!(column(&up, 11).iter().all(|&v| v == 250));
        assert!(column(&up, 100).iter().all(|&v| v == 200), "a look's extra channel switches at the start: {:?}", column(&up, 100));
        // Lit to dark: the dimmer falls first and the shutter closes, the
        // strobe stops, at the fade's end.
        desk.set_stage(Stage::Answering);
        let down = frames_over_a_fade(&mut desk, 4_000);
        assert!(column(&down, 1).iter().any(|&v| v > 0 && v < 255), "the dimmer falls gradually");
        let shutter = column(&down, 3);
        assert!(shutter.iter().all(|&v| v == 200 || v == 10), "the shutter only open or closed: {shutter:?}");
        assert_eq!((shutter[0], shutter[79], shutter[80]), (200, 200, 10), "the shutter closes at the end");
        let strobe = column(&down, 4);
        assert!(strobe.iter().all(|&v| v == 77 || v == 0), "the strobe only its source or target value: {strobe:?}");
        assert_eq!((strobe[79], strobe[80]), (77, 0));
        assert!(column(&down, 5).iter().all(|&v| v == 42));
        assert_eq!(desk.frame(10_000).get(100), 0, "the extra channel is gone after the look");
    }

    #[test]
    fn a_look_that_lights_some_fixtures_closes_the_others_after_their_fade() {
        let mut desk = moving_heads();
        desk.set_stage(Stage::Lobby);
        desk.frame(0);
        desk.frame(3_000);
        desk.set_stage(Stage::QuestionReady);
        let frames = frames_over_a_fade(&mut desk, 4_000);
        // Fixture 2 goes dark: its dimmer falls with its shutter open, which closes at the end.
        assert!(column(&frames, 10).iter().any(|&v| v > 0 && v < 255));
        let shutter = column(&frames, 11);
        assert!(shutter.iter().all(|&v| v == 250 || v == 5), "{shutter:?}");
        assert_eq!((shutter[79], shutter[80]), (250, 5));
        // Fixture 1 stays lit and open.
        assert!(column(&frames, 3).iter().all(|&v| v == 200));
    }

    #[test]
    fn released_from_a_blackout_the_shutters_open_as_the_fade_begins() {
        let mut desk = moving_heads();
        desk.set_stage(Stage::Lobby);
        desk.frame(0);
        desk.frame(3_000);
        desk.blackout(true);
        assert_eq!([desk.frame(3_100).get(1), desk.frame(3_100).get(3), desk.frame(3_100).get(5)], [0, 10, 42], "a blackout comes at once");
        desk.blackout(false);
        let back = over_a_fade(&mut desk, 4_000, 3);
        assert!(back.iter().all(|&v| v == 200), "{back:?}");
        assert!(over_a_fade(&mut desk, 6_100, 5).iter().all(|&v| v == 42));
    }

    #[test]
    fn a_library_beams_shutter_sends_only_open_or_closed_as_the_app_starts() {
        let library = crate::library::built_in();
        let model = library.fixtures.iter().find(|f| f.key == "eliminator/stealth-beam").expect("model in the built-in library");
        let mode = model.modes.iter().find(|m| m.channels.iter().any(|c| matches!(c, Channel::Shutter { .. }))).expect("a mode with a shutter");
        let at = mode.channels.iter().position(|c| matches!(c, Channel::Shutter { .. })).expect("a shutter");
        let Some(&Channel::Shutter { open, closed }) = mode.channels.get(at) else { panic!("a shutter") };
        let fixture = Fixture { id: 1, name: model.name.clone(), address: 1, channels: mode.channels.clone(), labels: mode.labels.clone() };
        // The default looks: dark into the no-show look (2 s), then the lobby's.
        let mut desk = Desk::new(LightsSetup { fixtures: vec![fixture], ..LightsSetup::default() });
        let mut sent: Vec<u8> = (0..100).map(|i| desk.frame(i * 25).get(at + 1)).collect();
        desk.set_stage(Stage::Lobby);
        sent.extend((100..200).map(|i| desk.frame(i * 25).get(at + 1)));
        assert!(sent.iter().all(|&v| v == open || v == closed), "between closed {closed} and open {open}: {sent:?}");
    }

    /// The default setup with "Answering" set to keep the look before.
    fn answering_keeps_the_look_before() -> LightsSetup {
        let mut setup = LightsSetup::default();
        setup.stages.remove(&Stage::Answering);
        assert_eq!(setup.check(), Ok(()));
        setup
    }

    #[test]
    fn a_show_resumed_in_a_stage_that_keeps_the_look_before_shows_the_look_it_had() {
        let setup = answering_keeps_the_look_before();
        let question = setup.stages[&Stage::QuestionReady];
        let mut played = Desk::new(setup.clone());
        played.set_stage(Stage::Lobby);
        played.set_stage(Stage::QuestionReady);
        played.set_stage(Stage::Answering);
        played.frame(0);
        assert_eq!((played.look(), played.stage_look()), (Some(question), Some(question)));
        // The app restarts: before the show resumes the room shows the no-show look.
        let no_show = setup.stages[&Stage::NoShow];
        let mut resumed = Desk::new(setup.clone());
        resumed.frame(0);
        assert_eq!(resumed.look(), Some(no_show));
        resumed.resume(Stage::Answering, Some(question));
        resumed.frame(10_000);
        assert_eq!(resumed.look(), Some(question));
        // With no look kept it is the look before, as ever.
        let mut none_kept = Desk::new(setup);
        none_kept.resume(Stage::Answering, None);
        none_kept.frame(0);
        assert_eq!(none_kept.look(), Some(no_show));
    }

    #[test]
    fn a_resumed_stage_with_its_own_look_or_a_kept_look_that_is_gone_ignores_it() {
        let setup = answering_keeps_the_look_before();
        let lobby = setup.stages[&Stage::Lobby];
        let mut own = Desk::new(setup.clone());
        own.resume(Stage::Lobby, Some(2));
        own.frame(0);
        assert_eq!(own.look(), Some(lobby));
        let mut gone = Desk::new(setup.clone());
        gone.resume(Stage::Answering, Some(99));
        gone.frame(0);
        assert_eq!(gone.look(), Some(setup.stages[&Stage::NoShow]));
        let looks = StageLooks::new(&setup);
        assert_eq!(looks.known(Some(99)), None);
        assert_eq!(looks.resumed(Stage::Answering, Some(99), Some(3)), Some(3));
        assert_eq!(looks.look(Stage::Answering, Some(4)), Some(4));
        assert_eq!(looks.look(Stage::Lobby, Some(4)), Some(lobby));
    }

    #[test]
    fn a_new_setup_keeps_the_stage_and_drops_what_is_gone() {
        let mut desk = desk();
        desk.set_stage(Stage::Lobby);
        desk.hold(Some(3));
        let mut setup = desk.setup().clone();
        setup.looks.retain(|look| look.id != 3);
        setup.flashes.clear();
        setup.stages.insert(Stage::Lobby, 2);
        desk.set_setup(setup);
        assert_eq!(desk.held(), None);
        assert_eq!((red(&mut desk, 0), desk.look()), (128, Some(2)));
    }

    #[test]
    fn a_fixture_replaced_mid_fade_never_gets_the_old_layouts_value_on_its_shutter() {
        // Two Dimmer + RGB heads at 1 and 5; the question's look lights only
        // the first and fades in over 800 ms.
        let par = |id, address| Fixture { id, name: format!("PAR{id}"), address, channels: vec![Channel::Dimmer, Channel::Red, Channel::Green, Channel::Blue], labels: Vec::new() };
        let setup = LightsSetup {
            fixtures: vec![par(1, 1), par(2, 5)],
            looks: vec![look(1, "#FFFFFF", 0), Look { fixtures: vec![1], ..look(2, "#FF0000", 800) }],
            stages: BTreeMap::from([(Stage::Lobby, 1), (Stage::QuestionReady, 2)]),
            ..LightsSetup::default()
        };
        let mut desk = Desk::new(setup.clone());
        desk.set_stage(Stage::Lobby);
        desk.frame(0);
        assert!(desk.frame(5_000).get(5) > 0, "the second head is lit in the lobby");
        desk.set_stage(Stage::QuestionReady);
        desk.frame(5_100);
        // Mid-fade, head 2 is replaced by one with a shutter where the dimmer was.
        let mut replaced = setup;
        replaced.fixtures[1].channels = vec![Channel::Shutter { open: 8, closed: 0 }, Channel::Dimmer, Channel::Red, Channel::Green];
        desk.set_setup(replaced);
        for now in (5_125..6_000).step_by(25) {
            let shutter = desk.frame(now).get(5);
            assert!(shutter == 8 || shutter == 0, "shutter {shutter} at {now}");
        }
    }
}
