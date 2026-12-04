import { useEffect, useRef, useState } from "react";
import { linearGain, playerLevel } from "../audio/clip-player";
import { DEFAULT_WELCOME, MAX_SOUND_VOLUME } from "../bindings/Constants";
import { usePlayerVolume, useQuiz } from "../hooks";
import { isVideo, useMediaUrl } from "../media";
import { soundsOf } from "../quiz";
import { Picture, type ScreenMode } from "../slide-media";
import type { GameView } from "../types";

/**
 * The welcome screen the show opens on (spec SF-3): the heading by the
 * quiz's logo, the intro picture or video in the middle, and the footer on
 * a strip, over the theme's welcome background. In the show the video
 * plays over and over, without its sound as the welcome music plays, or
 * with it in place of the music when the quiz asks for it.
 */
export function WelcomeScreen({ view, mode }: { view: GameView; mode: ScreenMode }) {
  const welcome = view.welcome ?? DEFAULT_WELCOME;
  const toUrl = useMediaUrl();
  const logo = toUrl(welcome.logo);
  const intro = toUrl(welcome.intro);
  const video = welcome.intro !== null && isVideo(welcome.intro);
  return (
    <div className="welcome welcome-screen">
      <header className="welcome-header">
        {logo && (
          <span className="welcome-logo">
            <Picture key={logo} src={logo} />
          </span>
        )}
        <span className="welcome-heading">{welcome.heading || view.quizTitle}</span>
      </header>
      <div className="welcome-body">
        {intro && <div className="welcome-intro">{video ? <IntroVideo key={intro} src={intro} mode={mode} sound={welcome.introSound} /> : <Picture key={intro} src={intro} />}</div>}
      </div>
      {welcome.footer && <footer className="welcome-footer">{welcome.footer}</footer>}
    </div>
  );
}

/** The intro video: in the show it loops from the start, with its sound when asked for; elsewhere it stands on its first frame, or plays muted in a preview. */
function IntroVideo({ src, mode, sound }: { src: string; mode: ScreenMode; sound: boolean }) {
  // A missing file shows nothing rather than a broken video on the projector.
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  if (mode === "show" && sound) return <SoundingIntroVideo src={src} onError={() => setFailed(true)} />;
  const show = mode === "show";
  return <video src={src} autoPlay={show} loop muted playsInline controls={mode === "preview"} preload={show ? "auto" : "metadata"} onError={() => setFailed(true)} />;
}

/**
 * The intro video in the show with its own sound, which plays in place of
 * the welcome music (`Welcome::plays_intro_sound`), at the music's volume
 * times the player's volume. A web view that refuses to start sound by
 * itself still plays the picture, muted.
 */
function SoundingIntroVideo({ src, onError }: { src: string; onError: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const quiz = useQuiz();
  // The music volume once the quiz is read; full until then, so the sound is never lost.
  const volume = linearGain(quiz ? soundsOf(quiz).musicVolume : MAX_SOUND_VOLUME, 0) * playerLevel(usePlayerVolume());
  useEffect(() => {
    if (video.current) video.current.volume = Math.min(1, volume);
  }, [volume]);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    element.muted = false;
    element.play().catch(() => {
      element.muted = true;
      element.play().catch(() => {});
    });
  }, []);
  return <video ref={video} src={src} loop playsInline preload="auto" onError={onError} />;
}
