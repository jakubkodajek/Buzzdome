//! Receiver protocols: raw HID reports in, presses and remote keys out;
//! lights and the buzzer mode in, reports out.

use crate::colours::LightColours;
use crate::enjoy303s::Enjoy303s;
use crate::hid::{DeviceInfo, Report};
use crate::learned::{LearnedMapping, LearnedProtocol};
use crate::{Press, RemoteKey};
use quiz_core::{BuzzerId, BuzzerMode, Light};
use serde::Serialize;
use ts_rs::TS;

/// Which protocol reads the receiver, for the Director (which words it).
/// Vendor protocols add a variant each.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ProtocolKind {
    /// Reports are shown but not decoded.
    RawOnly,
    /// Buttons learned from recorded presses (see `learned`).
    Learned { buttons: usize },
    /// Enjoy 303S RGB buzzers (see `enjoy303s`). `answered` once the
    /// receiver answered its set-up.
    Enjoy303s { answered: bool },
}

pub trait Protocol: Send {
    fn kind(&self) -> ProtocolKind;

    /// Decodes one input report. Several presses in one report must be returned
    /// in the order the receiver registered them (earliest first), so the app
    /// never re-orders presses by its own clock; presses carrying the
    /// buzzer's own timer are ordered by it in fastest finger (`timer_order`).
    fn decode(&mut self, report: &[u8]) -> Vec<Press>;

    /// The presses in what `decode` holds back as the start of a message
    /// whose rest has not come, once the receiver has been quiet long
    /// enough that it will not: the last report came at `heard_ms`, and it
    /// is `now_ms` now, both on the show clock. Taken after every read;
    /// remote keys and dropped presses are taken as after `decode`.
    fn decode_quiet(&mut self, _heard_ms: u64, _now_ms: u64) -> Vec<Press> {
        Vec::new()
    }

    /// The presses `decode` read but did not pass on, as ones that cannot
    /// count now, since this was last asked: for the raw log only.
    fn take_dropped(&mut self) -> Vec<Press> {
        Vec::new()
    }

    /// The keys of the quizmaster's remote `decode` read since this was
    /// last asked, in the order they came.
    fn take_remote(&mut self) -> Vec<RemoteKey> {
        Vec::new()
    }

    /// Reports that set the receiver up, sent once after the device is opened.
    fn init_reports(&self) -> Vec<Report> {
        Vec::new()
    }

    /// Reports to write now, taken after every read, whether a report came
    /// or the read timed out, at `now_ms` on the show clock: what the
    /// receiver's messages call for, as the next step of its set-up and the
    /// lights and mode that waited for it, or a step again whose answer is
    /// overdue. Written after the reports already waiting.
    fn follow_up(&mut self, _now_ms: u64) -> Vec<Report> {
        Vec::new()
    }

    /// Reports that set the lights of these buzzers, whose lights changed.
    /// Empty when unsupported.
    fn encode_lights(&mut self, _lights: &[(BuzzerId, Light)]) -> Vec<Report> {
        Vec::new()
    }

    /// Reports that darken every buzzer, whatever it showed before, and
    /// light these (`BuzzerDriver::reset_lights`). By default they only
    /// light these, so a protocol with lights must override it.
    fn reset_lights(&mut self, lights: &[(BuzzerId, Light)]) -> Vec<Report> {
        self.encode_lights(lights)
    }

    /// Reports that show each light in its colour in `colours` from now on,
    /// on the buzzers whose light changes colour: for receivers whose
    /// buzzers show the colours the quizmaster picks.
    fn set_colours(&mut self, _colours: &LightColours) -> Vec<Report> {
        Vec::new()
    }

    /// Reports that tell the receiver `mode`, which changed: for receivers
    /// that take presses only while told to.
    fn encode_mode(&mut self, _mode: BuzzerMode) -> Vec<Report> {
        Vec::new()
    }

    fn has_lights(&self) -> bool {
        false
    }

    /// Whether buttons can be taught for this receiver (`learned`): only
    /// while the app does not know its vendor's protocol.
    fn learnable(&self) -> bool {
        false
    }
}

/// Picks the protocol for a device. Called on every (re)connect, so changes such
/// as newly learned buttons apply without restarting.
pub type ProtocolResolver = dyn Fn(&DeviceInfo) -> Box<dyn Protocol> + Send + Sync;

/// The protocol for `device`: its vendor's when it is known, else the
/// buttons learned for its model, else raw reports only.
pub fn for_device(learned: &[LearnedMapping], device: &DeviceInfo) -> Box<dyn Protocol> {
    if let Some(protocol) = built_in(device) {
        return protocol;
    }
    match learned.iter().find(|m| m.for_device(device) && !m.signatures.is_empty()) {
        Some(mapping) => Box::new(LearnedProtocol::new(mapping.clone())),
        None => Box::new(RawOnly),
    }
}

/// Whether a protocol built into the app knows `device`, by its vendor and
/// product ID: such a receiver is used without being chosen
/// (`receiver::ReceiverChoice::Automatic`).
pub fn is_known(device: &DeviceInfo) -> bool {
    built_in(device).is_some()
}

/// The protocol built into the app for `device`'s vendor and product, if any.
fn built_in(device: &DeviceInfo) -> Option<Box<dyn Protocol>> {
    Enjoy303s::handles(device).then(|| Box::new(Enjoy303s::default()) as Box<dyn Protocol>)
}

/// Used when no protocol knows the device: decodes nothing, so the raw reports
/// can still be inspected and learned.
#[derive(Debug, Default)]
pub struct RawOnly;

impl Protocol for RawOnly {
    fn kind(&self) -> ProtocolKind {
        ProtocolKind::RawOnly
    }

    fn decode(&mut self, _report: &[u8]) -> Vec<Press> {
        Vec::new()
    }

    fn learnable(&self) -> bool {
        true
    }
}

pub fn format_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect::<Vec<_>>().join(" ")
}
