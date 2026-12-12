import { useEffect, useRef, useState } from "react";
import { linearGain, playerLevel } from "../audio/clip-player";
import { DEFAULT_WELCOME, MAX_SOUND_VOLUME } from "../bindings/Constants";
import { useApp } from "../app-context";
import { useLatest, useNowPlaying, usePlayerVolume, useQuiz, useSoundLevels } from "../hooks";
import { isVideo, useMediaUrl } from "../media";
import { soundsOf } from "../quiz";
import { Picture, type ScreenMode } from "../slide-media";
import { useTheme } from "../theme/context";
import type { GameView } from "../types";
import { useFitText } from "./fit-text";
import { introSounds } from "./welcome";

/**
 * The welcome screen the show opens on (spec SF-3): the heading by the
 * quiz's logo, the intro picture or video in the middle, and the footer on
 * a strip, over the theme's welcome background. The heading and the
 * footer take up to two lines each, drawn smaller (each on its own) where
 * they need it. In the show the video
 * plays over and over, with its sound while the core says it sounds in
 * place of the music (`GameView.introSound`) and nothing else plays.
 */
export function WelcomeScreen({ view, mode }: { view: GameView; mode: ScreenMode }) {
  const welcome = view.welcome ?? DEFAULT_WELCOME;
  const toUrl = useMediaUrl();
  const logo = toUrl(welcome.logo);
  const intro = toUrl(welcome.intro);
  // The kind of file only chooses the element; whether it sounds is the core's.
  const video = welcome.intro !== null && isVideo(welcome.intro);
  const heading = welcome.heading || view.quizTitle;
  const screen = useRef<HTMLDivElement>(null);
  const themeId = useTheme()?.id ?? null;
  // The logo takes its width once it has loaded, which narrows the heading's room: the heading is fitted again then (`media`).
  useFitText(screen, { boxes: ".welcome-heading, .welcome-footer-text", apart: true, media: ".welcome-logo" }, JSON.stringify([heading, welcome.footer, logo, themeId]));
  return (
    <div ref={screen} className="welcome welcome-screen">
      <header className="welcome-header">
        {logo && (
          <span className="welcome-logo">
            <Picture key={logo} src={logo} />
          </span>
        )}
        <span className="welcome-heading">{heading}</span>
      </header>
      <div className="welcome-body">
        {intro && <div className="welcome-intro">{video ? <IntroVideo key={intro} src={intro} mode={mode} view={view} /> : <Picture key={intro} src={intro} />}</div>}
      </div>
      {welcome.footer && (
        <footer className="welcome-footer">
          <span className="welcome-footer-text">{welcome.footer}</span>
        </footer>
      )}
    </div>
  );
}

/** The intro video: in the show it loops from the start; elsewhere it stands on its first frame, or plays muted in a preview. */
function IntroVideo({ src, mode, view }: { src: string; mode: ScreenMode; view: GameView }) {
  // A missing file shows nothing rather than a broken video on the projector.
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  if (mode === "show") return <ShowIntroVideo src={src} view={view} onError={() => setFailed(true)} />;
  return <video src={src} loop muted playsInline controls={mode === "preview"} preload="metadata" onError={() => setFailed(true)} />;
}

/**
 * The intro video in the show: one element that loops all the time, so the
 * picture never starts over as its sound comes and goes. The sound is on
 * while `introSounds` says so, at the music's volume times the player's
 * volume. A web view that refuses to start the sound by itself still plays
 * the picture, muted, and the Director is told once.
 */
function ShowIntroVideo({ src, view, onError }: { src: string; view: GameView; onError: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const { t, caution } = useApp();
  const tell = useLatest(() => caution(t("introSoundRefused")));
  const told = useRef(false);
  const quiz = useQuiz();
  const heard = useNowPlaying();
  const sound = introSounds(view, heard?.now ?? null);
  // The music volume once the quiz is read; full until then, so the sound is never lost.
  const volume = linearGain(quiz ? soundsOf(quiz).musicVolume : MAX_SOUND_VOLUME, 0) * playerLevel(useSoundLevels().music) * playerLevel(usePlayerVolume());
  useEffect(() => {
    if (video.current) video.current.volume = Math.min(1, volume);
  }, [volume]);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const playMuted = () => {
      element.muted = true;
      element.play().catch(() => {});
    };
    if (!sound) {
      playMuted();
      return;
    }
    let current = true;
    element.muted = false;
    element.play().catch((error: unknown) => {
      if (!current) return;
      playMuted();
      if (error instanceof DOMException && error.name === "NotAllowedError" && !told.current) {
        told.current = true;
        tell.current();
      }
    });
    return () => {
      current = false;
    };
  }, [sound, tell]);
  return <video ref={video} src={src} loop muted playsInline preload="auto" onError={onError} />;
}
