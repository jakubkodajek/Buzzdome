// The two screens every show opens on, kept as fixed items above the
// slides in the editor's slide list: the welcome screen (spec SF-3) and
// the registration. They are no slides: they cannot be moved, copied or
// deleted, and the show opens on them in this order.

import { TEXT_LIMITS } from "../bindings/Constants";
import type { Translate } from "../i18n";
import { PeopleIcon, ScreenIcon } from "../icons";
import { keyHint, KEYS } from "../keyboard";
import { isVideo, mediaKindOf, type MediaKind } from "../media";
import type { TextField, ValidationError, Welcome } from "../types";
import { MediaPicker, TextCount } from "./controls";
import type { PanelHeader } from "./PropertiesPanel";
import type { Page } from "./property-pages";
import type { PropertyRow } from "./property-rows";
import { rowBuilders } from "./row-builders";

/** A fixed item of the slide list. */
export type FixedItem = "welcome" | "registration";

export const FIXED_ITEMS: readonly FixedItem[] = ["welcome", "registration"];

/** How a list item is badged: problems to fix, or warnings only. */
export type ProblemLevel = "problem" | "warning";

/** The welcome item's badge, from the problems the core says are on the welcome screen (`ValidationError.welcome`). */
export function welcomeProblemLevel(problems: ValidationError[], warnings: ValidationError[]): ProblemLevel | null {
  if (problems.some((p) => p.welcome)) return "problem";
  return warnings.some((p) => p.welcome) ? "warning" : null;
}

export interface WelcomeEditing {
  welcome: Welcome;
  /** The quiz's title, the heading while it has none of its own. */
  quizTitle: string;
  /** Changes the welcome screen; quick changes to one `field` are one undo step. */
  change: (change: Partial<Welcome>, field?: string) => void;
  /** Asks for a file of `kinds` from the quiz's media; null when none was picked. */
  pickMedia: (kinds: MediaKind[]) => Promise<string | null>;
}

/** The header of the panel while the welcome screen is selected. */
export function welcomeHeader(t: Translate, welcome: Welcome): PanelHeader {
  return { icon: <ScreenIcon />, title: t("welcomeScreen"), chip: welcome.on ? undefined : t("welcomeOff"), subtitle: t("welcomeItemHint") };
}

/** The welcome screen's rows, on one page: whether the show opens on it, its texts, its pictures and video. */
export function welcomePages(t: Translate, { welcome, quizTitle, change, pickMedia }: WelcomeEditing): Page[] {
  const { row, flagRow } = rowBuilders(t);
  const text = (id: string, label: "welcomeHeading" | "welcomeFooter", description: "descWelcomeHeading" | "descWelcomeFooter", field: TextField, value: string, set: (text: string) => Partial<Welcome>, placeholder?: string): PropertyRow =>
    row(
      id,
      label,
      description,
      <div className="limited-text">
        <input type="text" aria-label={t(label)} maxLength={TEXT_LIMITS[field]} placeholder={placeholder} value={value} onChange={(e) => change(set(e.target.value), id)} />
        <TextCount field={field} text={value} />
      </div>,
      { wide: true },
    );
  const media = (id: string, label: "welcomeLogo" | "welcomeIntro", description: "descWelcomeLogo" | "descWelcomeIntro", file: string | null, kinds: MediaKind[], set: (file: string | null) => Partial<Welcome>): PropertyRow =>
    row(
      id,
      label,
      description,
      <MediaPicker label={t(label)} file={file} onChoose={() => void pickMedia(kinds).then((picked) => picked && change(set(picked)))} onRemove={() => change(set(null))} />,
      {
        value: {
          kind: "media",
          value: file,
          initial: null,
          accepts: (pasted) => {
            const kind = mediaKindOf(pasted);
            return kind !== null && kinds.includes(kind);
          },
          set: (pasted) => change(set(pasted)),
        },
      },
    );
  // Whether the sound option applies (the media kind); when it sounds in a show is `Game::intro_sound`.
  const video = welcome.intro !== null && isVideo(welcome.intro);
  return [
    {
      id: "design",
      sections: [
        {
          title: "welcomeScreen",
          rows: [
            {
              ...flagRow("welcome.on", "welcomeOn", "descWelcomeOn", { value: welcome.on, initial: false, set: (on) => change({ on }) }),
              // The keyboard key for Next; the remote's keys are the quizmaster's to change, so none is named.
              description: t("descWelcomeOn", { key: keyHint(t, KEYS.next) }),
            },
            text("welcome.heading", "welcomeHeading", "descWelcomeHeading", "welcomeHeading", welcome.heading, (heading) => ({ heading }), quizTitle),
            text("welcome.footer", "welcomeFooter", "descWelcomeFooter", "welcomeFooter", welcome.footer, (footer) => ({ footer })),
          ],
        },
        {
          title: "sectionWelcomeMedia",
          rows: [
            media("welcome.logo", "welcomeLogo", "descWelcomeLogo", welcome.logo, ["image"], (logo) => ({ logo })),
            media("welcome.intro", "welcomeIntro", "descWelcomeIntro", welcome.intro, ["image", "video"], (intro) => ({ intro })),
            flagRow("welcome.introSound", "welcomeIntroSound", "welcomeIntroSoundHint", { value: welcome.introSound, initial: false, disabled: !video, set: (introSound) => change({ introSound }) }),
          ],
        },
      ],
    },
  ];
}

/** The header of the panel while the registration is selected. */
export function registrationHeader(t: Translate): PanelHeader {
  return { icon: <PeopleIcon />, title: t("lobby"), subtitle: t("registrationItemHint") };
}

/** The registration's one row: what it does, as the app draws it from the theme with nothing to set. */
export function registrationPages(t: Translate): Page[] {
  const { row } = rowBuilders(t);
  const about = row("registration.about", "registrationAbout", "descRegistration", <p className="props-note">{t("descRegistration")}</p>, { wide: true });
  return [{ id: "design", sections: [{ title: "lobby", rows: [about] }] }];
}

/** What the status bar says while `item` is selected. */
export function fixedItemStatus(t: Translate, item: FixedItem, welcome: Welcome): string {
  if (item === "registration") return t("lobby");
  return welcome.on ? t("welcomeScreen") : `${t("welcomeScreen")} · ${t("welcomeOff")}`;
}

