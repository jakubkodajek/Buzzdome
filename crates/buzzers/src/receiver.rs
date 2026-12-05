//! One USB-HID receiver, driven from a dedicated I/O thread.
//!
//! The thread owns the open device (hidapi handles are not shared across
//! threads), reads input reports with a short timeout, decodes them in arrival
//! order and sends presses and the keys of the quizmaster's remote to the app; in a fastest-finger round, presses
//! that carry the buzzer's own timer go in its order (`timer_order`). The
//! buzzer mode and lights reach it over a channel; it keeps them, and writes
//! what changed between reads, one report at a time with a gap, so a slow
//! receiver is not flooded. When the cable is unplugged the read fails, the
//! device is dropped and the thread retries until it is back, then sets the
//! receiver up again with the mode and lights the buzzers should show. With
//! no receiver chosen it takes the first one a built-in protocol knows,
//! whenever one is plugged in (`ReceiverChoice::Automatic`).

use crate::clock::ShowClock;
use crate::colours::LightColours;
use crate::edge::EdgeFilter;
use crate::hid::{DeviceInfo, DeviceSelector, HidBackend, HidDevice, Report};
use crate::protocol::{self, Protocol, ProtocolKind, ProtocolResolver};
use crate::timer_order::TimerOrder;
use crate::{BuzzerDriver, DriverError, Press, RemoteKey};
use quiz_core::{BuzzerId, BuzzerMode, Light};
use serde::Serialize;
use ts_rs::TS;
use std::collections::{BTreeMap, VecDeque};
use std::sync::mpsc::{self, Receiver as ChannelRx, RecvTimeoutError, Sender, TryRecvError};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ReceiverStatus {
    /// The receiver is closed.
    Off,
    /// Waiting for a receiver a built-in protocol knows to be plugged in.
    Looking,
    /// Waiting for the chosen receiver to be plugged in.
    #[serde(rename_all = "camelCase")]
    Searching { selector: DeviceSelector },
    #[serde(rename_all = "camelCase")]
    Connected { device: DeviceInfo, protocol: ProtocolKind, has_lights: bool, learnable: bool },
    /// The receiver cannot be used now; the thread keeps retrying. `detail`
    /// is the system's own message.
    Error { problem: ReceiverProblem, detail: String },
}

/// Why the receiver cannot be used, for the Director (which words it and,
/// for `CannotOpen`, says what to check on the platform).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum ReceiverProblem {
    CannotList,
    CannotOpen,
    ConnectionLost,
    WriteFailed,
}

/// One input report as received, with what the protocol made of it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct RawReport {
    /// When it arrived, on the show clock (`ReceiverConfig::clock`), as
    /// the presses decoded from it.
    pub at_ms: u64,
    pub bytes: Vec<u8>,
    /// Presses read that count, passed on as `ReceiverEvent::Press`.
    pub decoded: Vec<Press>,
    /// Presses read but dropped as ones that cannot count now: a buzz from
    /// a buzzer that was not ready (`Protocol::take_dropped`), one whose
    /// timer counts from before the fastest-finger round, or one the edge
    /// filter took for a press held or sent again.
    pub dropped: Vec<Press>,
    /// Keys of the quizmaster's remote read from it, sent again or not
    /// (`Protocol::take_remote`).
    pub remote: Vec<RemoteKey>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReceiverEvent {
    Status(ReceiverStatus),
    /// Sent for every report before the presses decoded from it.
    Raw(RawReport),
    /// A press edge, in the order the receiver delivered it (or the
    /// buzzers' timers gave, `timer_order`), with the time its report
    /// arrived on the show clock (`ReceiverConfig::clock`). The game scores
    /// the press by that time, however long the app takes to apply it.
    Press { press: Press, at_ms: u64 },
    /// A key of the quizmaster's remote, once however often the receiver
    /// sent it (`EdgeFilter::remote`), after the presses of its report.
    Remote { key: RemoteKey, at_ms: u64 },
}

/// How much longer than the time since a fastest-finger round began a
/// buzz's own timer may be and still count (`is_stale`): the
/// Enjoy 303S receiver reports on a 36 ms tick.
pub const ROUND_SLACK_MS: u64 = 40;

/// Whether `press` came, in a fastest-finger round that has run
/// `since_round` ms (`None`: no round takes buzzes), from a buzzer whose
/// timer counts from before the round began: pressed while the buzzer still
/// showed the light of the step before, such as ready in the lobby, though
/// the receiver sent it on in the round, also while a buzz of it is judged.
/// A buzzer's timer counts milliseconds from its last light change, which
/// comes after the round began; `ROUND_SLACK_MS` covers the receiver's
/// report tick.
fn is_stale(press: &Press, since_round: Option<u64>) -> bool {
    since_round.is_some_and(|since| press.timer.is_some_and(|timer| u64::from(timer) > since + ROUND_SLACK_MS))
}

#[derive(Debug, Clone)]
pub struct ReceiverConfig {
    /// Wait between attempts to find or reopen the receiver.
    pub retry: Duration,
    /// Read timeout; also the longest a light command waits to be written.
    pub read_timeout_ms: i32,
    /// See [`EdgeFilter`].
    pub repeat_gap_ms: u64,
    /// What reports are stamped with: the app's show clock.
    pub clock: ShowClock,
    /// Least time between two reports written to the receiver.
    pub write_gap: Duration,
    /// How long the first press of a fastest-finger buzz that carries its
    /// buzzer's timer waits for presses made at the same moment, which the
    /// radio may deliver later (`timer_order`).
    pub timer_window: Duration,
}

impl ReceiverConfig {
    /// The usual settings, stamping reports with the app's show `clock`:
    /// there is no default clock, so presses and commands share one. The
    /// write gap is the Enjoy SDK's (`enjoy303s`). The timer window is a
    /// guess, to check on the hardware, kept well below the grace after
    /// time up (`quiz_core::PRESS_GRACE_MS`).
    pub fn new(clock: ShowClock) -> ReceiverConfig {
        ReceiverConfig {
            retry: Duration::from_secs(2),
            read_timeout_ms: 20,
            repeat_gap_ms: 150,
            clock,
            write_gap: Duration::from_millis(10),
            timer_window: Duration::from_millis(100),
        }
    }
}

/// Which receiver the thread uses.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReceiverChoice {
    /// None: the receiver is closed.
    Off,
    /// The first receiver a built-in protocol knows (`protocol::is_known`),
    /// whenever one is plugged in.
    Automatic,
    /// This receiver, whatever its protocol.
    Device(DeviceSelector),
}

impl ReceiverChoice {
    /// Whether the thread opens `device` for this choice.
    fn takes(&self, device: &DeviceInfo) -> bool {
        match self {
            ReceiverChoice::Off => false,
            ReceiverChoice::Automatic => protocol::is_known(device),
            ReceiverChoice::Device(selector) => selector.matches(device),
        }
    }

    /// The status while no receiver for it is plugged in.
    fn waiting(&self) -> ReceiverStatus {
        match self {
            ReceiverChoice::Off => ReceiverStatus::Off,
            ReceiverChoice::Automatic => ReceiverStatus::Looking,
            ReceiverChoice::Device(selector) => ReceiverStatus::Searching { selector: selector.clone() },
        }
    }
}

enum Control {
    Select(ReceiverChoice),
    Lights(Vec<(BuzzerId, Light)>),
    /// Every buzzer dark, then these lights.
    ResetLights(Vec<(BuzzerId, Light)>),
    Colours(LightColours),
    Mode(BuzzerMode),
    ReloadProtocol,
    Shutdown,
}

/// Cheap, cloneable handle to the receiver thread.
#[derive(Clone)]
pub struct ReceiverHandle {
    tx: Sender<Control>,
    status: Arc<Mutex<ReceiverStatus>>,
}

impl ReceiverHandle {
    /// Chooses the receiver to use, closing the one open. Choosing the same
    /// again opens it anew, as a replug would.
    pub fn select(&self, choice: ReceiverChoice) {
        let _ = self.tx.send(Control::Select(choice));
    }

    /// Sets these buzzers' lights, now or once a receiver connects.
    pub fn set_lights(&self, lights: Vec<(BuzzerId, Light)>) {
        let _ = self.tx.send(Control::Lights(lights));
    }

    /// Darkens every buzzer and sets these buzzers' lights, now or once a
    /// receiver connects (`BuzzerDriver::reset_lights`).
    pub fn reset_lights(&self, lights: Vec<(BuzzerId, Light)>) {
        let _ = self.tx.send(Control::ResetLights(lights));
    }

    /// Shows each light in its colour in `colours` from now on, on every
    /// receiver that connects too (`Protocol::set_colours`).
    pub fn set_colours(&self, colours: LightColours) {
        let _ = self.tx.send(Control::Colours(colours));
    }

    /// Puts the buzzers in `mode`, now or once a receiver connects.
    pub fn set_mode(&self, mode: BuzzerMode) {
        let _ = self.tx.send(Control::Mode(mode));
    }

    /// Re-resolves the protocol of the open device, e.g. after learning buttons.
    pub fn reload_protocol(&self) {
        let _ = self.tx.send(Control::ReloadProtocol);
    }

    pub fn status(&self) -> ReceiverStatus {
        self.status.lock().unwrap().clone()
    }

    pub fn shutdown(&self) {
        let _ = self.tx.send(Control::Shutdown);
    }
}

/// `BuzzerDriver` for the game: the mode and lights go to the receiver
/// thread, which writes them when a receiver is connected and again after
/// it reconnects.
pub struct HardwareDriver(pub ReceiverHandle);

impl BuzzerDriver for HardwareDriver {
    fn name(&self) -> &'static str {
        "hid receiver"
    }

    fn has_lights(&self) -> bool {
        matches!(self.0.status(), ReceiverStatus::Connected { has_lights: true, .. })
    }

    fn set_lights(&mut self, lights: &[(BuzzerId, Light)]) -> Result<(), DriverError> {
        self.0.set_lights(lights.to_vec());
        Ok(())
    }

    fn reset_lights(&mut self, lights: &[(BuzzerId, Light)]) -> Result<(), DriverError> {
        self.0.reset_lights(lights.to_vec());
        Ok(())
    }

    fn set_mode(&mut self, mode: BuzzerMode) {
        self.0.set_mode(mode);
    }
}

/// Starts the receiver thread. Its events go to `events`, as `E`: the app
/// sends them into the queue of its show thread with everything else.
pub fn spawn<E: From<ReceiverEvent> + Send + 'static>(
    backend: Arc<dyn HidBackend>,
    resolver: Arc<ProtocolResolver>,
    events: Sender<E>,
    config: ReceiverConfig,
) -> (ReceiverHandle, JoinHandle<()>) {
    let (tx, rx) = mpsc::channel();
    let status = Arc::new(Mutex::new(ReceiverStatus::Off));
    let handle = ReceiverHandle { tx, status: status.clone() };
    let edge = EdgeFilter::new(config.repeat_gap_ms);
    let order = TimerOrder::new(u64::try_from(config.timer_window.as_millis()).unwrap_or(u64::MAX));
    let worker = Worker {
        backend,
        resolver,
        events,
        config,
        status,
        choice: ReceiverChoice::Off,
        conn: None,
        next_try: Instant::now(),
        edge,
        order,
        mode: BuzzerMode::Off,
        round_from_ms: 0,
        lights: BTreeMap::new(),
        colours: LightColours::default(),
        outbox: VecDeque::new(),
        next_write: Instant::now(),
        heard_ms: 0,
    };
    let join = std::thread::Builder::new()
        .name("buzzer-receiver".into())
        .spawn(move || worker.run(rx))
        .expect("spawn receiver thread");
    (handle, join)
}

struct Connection {
    info: DeviceInfo,
    device: Box<dyn HidDevice>,
    protocol: Box<dyn Protocol>,
    /// The protocol's kind in the status last sent.
    kind: ProtocolKind,
}

impl Connection {
    fn new(info: DeviceInfo, device: Box<dyn HidDevice>, protocol: Box<dyn Protocol>) -> Connection {
        let kind = protocol.kind();
        Connection { info, device, protocol, kind }
    }
}

struct Worker<E> {
    backend: Arc<dyn HidBackend>,
    resolver: Arc<ProtocolResolver>,
    events: Sender<E>,
    config: ReceiverConfig,
    status: Arc<Mutex<ReceiverStatus>>,
    choice: ReceiverChoice,
    conn: Option<Connection>,
    next_try: Instant,
    edge: EdgeFilter,
    order: TimerOrder,
    /// The mode and lights the buzzers should show, and the lights'
    /// colours, as the app last set them.
    mode: BuzzerMode,
    /// When a fastest-finger round began (the mode turned `FastestFinger`
    /// from one that takes no buzzes), on the show clock: the round's
    /// lights change after it (`is_stale`). A buzz judged in the round
    /// (`Buzzed`) does not move it, as the buzzers still ready keep their
    /// timers (rules version 8).
    round_from_ms: u64,
    lights: BTreeMap<BuzzerId, Light>,
    colours: LightColours,
    /// Reports waiting to be written, in order.
    outbox: VecDeque<Report>,
    next_write: Instant,
    /// When the last report came, on the show clock: what the protocol
    /// holds back of a message waits for its rest from then
    /// (`Protocol::decode_quiet`).
    heard_ms: u64,
}

impl<E: From<ReceiverEvent>> Worker<E> {
    fn run(mut self, rx: ChannelRx<Control>) {
        let mut buf = [0u8; 256];
        loop {
            if !self.take_controls(&rx) {
                return;
            }
            self.write_due();
            let timeout_ms = self.read_timeout_ms();
            if let Some(conn) = self.conn.as_mut() {
                match conn.device.read_timeout(&mut buf, timeout_ms) {
                    Ok(0) => {}
                    Ok(n) => {
                        // A report is read in the mode the app set by the
                        // time it came: a press made while dark and read as
                        // the round begins must meet the round's checks, not
                        // pass under the mode before (`Protocol::decode`).
                        let at_ms = self.config.clock.now_ms();
                        if !self.take_controls(&rx) {
                            return;
                        }
                        self.report(&buf[..n], at_ms);
                    }
                    Err(e) => self.lost(ReceiverProblem::ConnectionLost, &e),
                }
                let now_ms = self.config.clock.now_ms();
                self.quiet(now_ms);
                if let Some(conn) = self.conn.as_mut() {
                    let reports = conn.protocol.follow_up(now_ms);
                    self.queue(reports);
                }
                let due = self.order.release(now_ms);
                self.send_presses(due);
                continue;
            }
            if self.choice != ReceiverChoice::Off && Instant::now() >= self.next_try {
                self.try_connect();
                continue;
            }
            // Idle: wait for a control message or the next retry.
            let wait = self.next_try.saturating_duration_since(Instant::now()).clamp(Duration::from_millis(10), Duration::from_millis(200));
            match rx.recv_timeout(wait) {
                Ok(Control::Shutdown) | Err(RecvTimeoutError::Disconnected) => return,
                Ok(c) => self.control(c),
                Err(RecvTimeoutError::Timeout) => {}
            }
        }
    }

    /// Takes the control messages waiting; false once the thread is to end.
    fn take_controls(&mut self, rx: &ChannelRx<Control>) -> bool {
        loop {
            match rx.try_recv() {
                Ok(Control::Shutdown) | Err(TryRecvError::Disconnected) => return false,
                Ok(c) => self.control(c),
                Err(TryRecvError::Empty) => return true,
            }
        }
    }

    fn control(&mut self, c: Control) {
        match c {
            Control::Select(choice) => {
                self.close();
                self.choice = choice;
                self.next_try = Instant::now();
                self.set_status(self.choice.waiting());
            }
            Control::Lights(lights) => {
                let changed: Vec<_> = lights.into_iter().filter(|&(buzzer, light)| self.lights.insert(buzzer, light) != Some(light)).collect();
                if let Some(conn) = self.conn.as_mut() {
                    let reports = conn.protocol.encode_lights(&changed);
                    self.queue(reports);
                }
            }
            Control::ResetLights(lights) => {
                self.lights = lights.iter().copied().collect();
                if let Some(conn) = self.conn.as_mut() {
                    let reports = conn.protocol.reset_lights(&lights);
                    self.queue(reports);
                }
            }
            Control::Colours(colours) => {
                self.colours = colours;
                if let Some(conn) = self.conn.as_mut() {
                    let reports = conn.protocol.set_colours(&colours);
                    self.queue(reports);
                }
            }
            Control::Mode(mode) => {
                if mode == self.mode {
                    return;
                }
                let began = mode.takes_buzzes() && !self.mode.takes_buzzes();
                self.mode = mode;
                // Buzzes waiting for the timers' order go on as the round ends.
                if !mode.takes_buzzes() {
                    let held = self.order.flush();
                    self.send_presses(held);
                }
                // A press the game did not take (before the round or the
                // question's clock, or while a buzz was judged) must not
                // hide the next one as a held button's repeat: the round
                // goes on afresh after a wrong buzz under rules before
                // version 8 (BF115), and the first answer as the clock runs.
                if matches!(mode, BuzzerMode::FastestFinger | BuzzerMode::Answers) {
                    self.edge.reset();
                }
                if began {
                    self.round_from_ms = self.config.clock.now_ms();
                }
                if let Some(conn) = self.conn.as_mut() {
                    let reports = conn.protocol.encode_mode(mode);
                    self.queue(reports);
                }
            }
            Control::ReloadProtocol => {
                if let Some(conn) = self.conn.take() {
                    let protocol = (self.resolver)(&conn.info);
                    self.set_up(Connection::new(conn.info, conn.device, protocol));
                }
            }
            Control::Shutdown => {}
        }
    }

    fn try_connect(&mut self) {
        self.next_try = Instant::now() + self.config.retry;
        let devices = match self.backend.list() {
            Ok(d) => d,
            Err(e) => return self.set_status(error_status(ReceiverProblem::CannotList, &e)),
        };
        let Some(info) = devices.into_iter().find(|d| self.choice.takes(d)) else {
            return self.set_status(self.choice.waiting());
        };
        let device = match self.backend.open(&info.path) {
            Ok(d) => d,
            Err(e) => return self.set_status(error_status(ReceiverProblem::CannotOpen, &e)),
        };
        let protocol = (self.resolver)(&info);
        self.set_up(Connection::new(info, device, protocol));
    }

    /// Sets up the receiver on `conn` with its protocol's init reports,
    /// written one after another with the write gap before the connection
    /// is announced. Then the mode and lights the buzzers should show wait
    /// to be written, in the order the app sends a change in; a protocol
    /// that must first hear from the receiver keeps them until it has
    /// (`Protocol::follow_up`).
    fn set_up(&mut self, mut conn: Connection) {
        self.outbox.clear();
        self.edge.reset();
        for (i, report) in conn.protocol.init_reports().iter().enumerate() {
            if i > 0 {
                std::thread::sleep(self.config.write_gap);
            }
            if let Err(e) = report.send(conn.device.as_mut()) {
                return self.lost(ReceiverProblem::WriteFailed, &e);
            }
        }
        self.next_write = Instant::now() + self.config.write_gap;
        // Every light as a reset: nothing says what the buzzers kept.
        let lights: Vec<_> = self.lights.iter().map(|(&buzzer, &light)| (buzzer, light)).collect();
        let mut shown = conn.protocol.set_colours(&self.colours);
        shown.extend(conn.protocol.encode_mode(self.mode));
        shown.extend(conn.protocol.reset_lights(&lights));
        let status = connected_status(&conn);
        self.conn = Some(conn);
        self.queue(shown);
        self.set_status(status);
    }

    fn report(&mut self, bytes: &[u8], at_ms: u64) {
        let Some(conn) = self.conn.as_mut() else { return };
        self.heard_ms = at_ms;
        let read = conn.protocol.decode(bytes);
        self.decoded(bytes, read, at_ms);
    }

    /// Reads what the protocol held back of a message whose rest did not
    /// come (`Protocol::decode_quiet`), as a report without bytes; nothing
    /// when it held nothing back.
    fn quiet(&mut self, now_ms: u64) {
        let Some(conn) = self.conn.as_mut() else { return };
        let read = conn.protocol.decode_quiet(self.heard_ms, now_ms);
        self.decoded(&[], read, now_ms);
    }

    /// Passes on the presses `read` from `bytes` at `at_ms`, and the
    /// remote keys and dropped presses read with them; a report without
    /// bytes that read nothing is not logged.
    fn decoded(&mut self, bytes: &[u8], read: Vec<Press>, at_ms: u64) {
        let Some(conn) = self.conn.as_mut() else { return };
        let mut dropped = conn.protocol.take_dropped();
        let remote = conn.protocol.take_remote();
        // The report may have changed what the protocol knows of the receiver.
        let kind = conn.protocol.kind();
        if bytes.is_empty() && read.is_empty() && dropped.is_empty() && remote.is_empty() && kind == conn.kind {
            return;
        }
        let status = (kind != conn.kind).then(|| {
            conn.kind = kind;
            connected_status(conn)
        });
        // Stale buzzes never count, and the edge filter does not note them
        // as the report before (they would hide the same buzzer's real
        // press). It still learns their timers, in the receiver's order, so
        // that one sent again, once the round ran longer than its timer, is
        // known as sent again and not taken for a buzz in the round.
        let since_round = self.mode.takes_buzzes().then(|| at_ms.saturating_sub(self.round_from_ms));
        let presses = self.edge.filter_stale(read.clone(), at_ms, |press| is_stale(press, since_round));
        // The log has what counts as decoded and every other press read as
        // dropped: first those the protocol dropped (a buzzer not ready),
        // then the stale, held and sent-again ones in the receiver's order.
        let mut counted = presses.iter().peekable();
        dropped.extend(read.into_iter().filter(|press| counted.next_if_eq(&press).is_none()));
        let decoded = presses.clone();
        if let Some(status) = status {
            self.set_status(status);
        }
        let keys: Vec<RemoteKey> = remote.iter().copied().filter(|&key| self.edge.remote(key, at_ms)).collect();
        let _ = self.events.send(ReceiverEvent::Raw(RawReport { at_ms, bytes: bytes.to_vec(), decoded, dropped, remote }).into());
        let presses = self.order.take(presses, at_ms, self.mode.takes_buzzes());
        self.send_presses(presses);
        for key in keys {
            let _ = self.events.send(ReceiverEvent::Remote { key, at_ms }.into());
        }
    }

    fn send_presses(&self, presses: Vec<(Press, u64)>) {
        for (press, at_ms) in presses {
            let _ = self.events.send(ReceiverEvent::Press { press, at_ms }.into());
        }
    }

    /// Adds `reports` to those waiting to be written, but for one that
    /// repeats the report before it.
    fn queue(&mut self, reports: Vec<Report>) {
        for report in reports {
            if self.outbox.back() != Some(&report) {
                self.outbox.push_back(report);
            }
        }
    }

    /// Writes the next waiting report, once its time has come.
    fn write_due(&mut self) {
        let now = Instant::now();
        let Some(conn) = self.conn.as_mut() else { return };
        if now < self.next_write {
            return;
        }
        let Some(report) = self.outbox.pop_front() else { return };
        match report.send(conn.device.as_mut()) {
            Ok(()) => self.next_write = now + self.config.write_gap,
            Err(e) => self.lost(ReceiverProblem::WriteFailed, &e),
        }
    }

    /// How long the next read may wait: no longer than the read timeout,
    /// nor than until the next waiting report or buzz is due.
    fn read_timeout_ms(&self) -> i32 {
        let write_ms = (!self.outbox.is_empty()).then(|| self.next_write.saturating_duration_since(Instant::now()).as_micros().div_ceil(1_000));
        let buzz_ms = self.order.due_ms().map(|due| u128::from(due.saturating_sub(self.config.clock.now_ms())));
        let wait_ms = write_ms.into_iter().chain(buzz_ms).min();
        let longest = self.config.read_timeout_ms;
        wait_ms.map_or(longest, |ms| i32::try_from(ms).map_or(longest, |ms| ms.min(longest)))
    }

    /// Drops the receiver. Buzzes waiting for the timers' order go on: they
    /// were pressed.
    fn close(&mut self) {
        self.conn = None;
        self.outbox.clear();
        self.edge.reset();
        let held = self.order.flush();
        self.send_presses(held);
    }

    fn lost(&mut self, problem: ReceiverProblem, error: &DriverError) {
        self.close();
        self.next_try = Instant::now() + self.config.retry;
        self.set_status(error_status(problem, error));
    }

    fn set_status(&mut self, status: ReceiverStatus) {
        let mut current = self.status.lock().unwrap();
        if *current != status {
            *current = status.clone();
            let _ = self.events.send(ReceiverEvent::Status(status).into());
        }
    }
}

fn connected_status(conn: &Connection) -> ReceiverStatus {
    ReceiverStatus::Connected {
        device: conn.info.clone(),
        protocol: conn.kind.clone(),
        has_lights: conn.protocol.has_lights(),
        learnable: conn.protocol.learnable(),
    }
}

fn error_status(problem: ReceiverProblem, error: &DriverError) -> ReceiverStatus {
    ReceiverStatus::Error { problem, detail: error.to_string() }
}
