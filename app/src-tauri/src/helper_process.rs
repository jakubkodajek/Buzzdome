//! The app started again as a helper process with no window (the voice,
//! `read_aloud.rs`; the listener, `listen.rs`): how it is started, how it
//! ends with the app's hold on it, and how it gives way to a show.

use std::path::Path;
use std::process::{Child, Command, Stdio};

/// How much a helper process lowers its priority on macOS and Linux
/// (`run_quietly`); on Windows it starts below normal (`command`).
#[cfg(unix)]
pub(crate) const NICENESS: i32 = 10;

/// The app `exe` started as the helper `flag` asks for: its input and
/// output piped, its errors dropped, and on Windows below normal priority,
/// so it gives way to a running show.
pub(crate) fn command(exe: &Path, flag: &str) -> Command {
    let mut command = Command::new(exe);
    command.arg(flag).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut command, windows_sys::Win32::System::Threading::BELOW_NORMAL_PRIORITY_CLASS);
    command
}

/// A child process that is ended when this is dropped: killed, and its
/// exit taken, so no process is left behind.
pub(crate) struct Ended(pub Child);

impl Drop for Ended {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// Called first by a helper process: a crash ends it quietly (the app
/// notices it is gone, and no Windows error dialog waits on the
/// quizmaster's screen), and on macOS and Linux it lowers its priority.
pub(crate) fn run_quietly() {
    #[cfg(windows)]
    // SAFETY: SetErrorMode only changes how this process reports errors.
    unsafe {
        use windows_sys::Win32::System::Diagnostics::Debug::{SetErrorMode, SEM_FAILCRITICALERRORS, SEM_NOGPFAULTERRORBOX};
        SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX);
    }
    #[cfg(unix)]
    // SAFETY: nice only changes this process's priority.
    unsafe {
        libc::nice(NICENESS);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    #[test]
    fn a_helper_that_runs_on_is_ended_when_its_hold_goes() {
        #[cfg(unix)]
        let mut long = Command::new("sleep");
        #[cfg(unix)]
        long.arg("60");
        #[cfg(windows)]
        let mut long = Command::new("ping");
        #[cfg(windows)]
        long.args(["-n", "60", "127.0.0.1"]);
        let child = Ended(long.stdout(Stdio::null()).spawn().unwrap());
        let began = Instant::now();
        drop(child);
        assert!(began.elapsed() < Duration::from_secs(10), "killed, not waited for");
    }

    #[test]
    fn a_helper_is_started_with_its_flag_and_pipes() {
        let command = command(Path::new("/app"), "--voice");
        assert_eq!(command.get_program(), "/app");
        assert_eq!(command.get_args().collect::<Vec<_>>(), ["--voice"]);
    }
}
