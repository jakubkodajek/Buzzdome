// Simple line icons drawn for this app.

import type { ReactNode } from "react";

type IconProps = { className?: string };

export function CheckIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 12.5l5 5L20 6.5" />
    </svg>
  );
}

export function CrossIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

/** A minus sign: one fewer. */
export function MinusIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round">
      <path d="M5 12h14" />
    </svg>
  );
}

/** Three dots: more choices. */
export function MoreIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <circle cx="5" cy="12" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="19" cy="12" r="2" />
    </svg>
  );
}

/** An exclamation mark: something to look at. */
export function ExclamationIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <rect x="10.25" y="3.5" width="3.5" height="11" rx="1.75" />
      <circle cx="12" cy="18.6" r="2" />
    </svg>
  );
}

export function WarningIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3.5L22 20.5H2z" />
      <path d="M12 10v4.5" />
      <circle cx="12" cy="17.5" r="0.6" fill="currentColor" />
    </svg>
  );
}

export function QuestionIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
      <path d="M9 9a3 3 0 1 1 4.2 2.75c-.75.33-1.2 1.08-1.2 1.9V14" />
      <circle cx="12" cy="18" r="0.6" fill="currentColor" />
    </svg>
  );
}

export function PeopleIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <circle cx="12" cy="7.5" r="3.2" />
      <path d="M5.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6z" />
      <circle cx="5" cy="9" r="2.2" opacity="0.7" />
      <circle cx="19" cy="9" r="2.2" opacity="0.7" />
      <path d="M0.5 18.5c0-2.6 1.8-4.4 4.2-4.4 0.8 0 1.4 0.2 2 0.5-1.2 1.1-1.9 2.4-2.1 3.9z" opacity="0.7" />
      <path d="M23.5 18.5c0-2.6-1.8-4.4-4.2-4.4-0.8 0-1.4 0.2-2 0.5 1.2 1.1 1.9 2.4 2.1 3.9z" opacity="0.7" />
    </svg>
  );
}

export function TrophyIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M7 3h10v5a5 5 0 0 1-10 0z" />
      <path d="M7 4.5H3.5v1.5a4 4 0 0 0 4 4M17 4.5h3.5v1.5a4 4 0 0 1-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10.8 13h2.4v3.5h-2.4z" />
      <path d="M7.5 21v-1.6c0-1.2 1-2.1 2.1-2.1h4.8c1.2 0 2.1 1 2.1 2.1V21z" />
    </svg>
  );
}

export function NextIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h13M13 6l6 6-6 6" />
    </svg>
  );
}

/** A buzzer's big button, seen from above. */
export function BigButtonIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" stroke="none">
      <circle cx="12" cy="12" r="7" />
    </svg>
  );
}

/** Next's arrow the other way: back a slide. */
export function PreviousIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 12H6M11 6l-6 6 6 6" />
    </svg>
  );
}

export function PauseIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  );
}

export function PlayIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M8 5.5v13l10.5-6.5z" />
    </svg>
  );
}

export function StopIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <rect x="6.5" y="6.5" width="11" height="11" rx="1.5" />
    </svg>
  );
}

export function ListIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <path d="M9 6.5h11M9 12h11M9 17.5h11" />
      <circle cx="4.5" cy="6.5" r="1" fill="currentColor" />
      <circle cx="4.5" cy="12" r="1" fill="currentColor" />
      <circle cx="4.5" cy="17.5" r="1" fill="currentColor" />
    </svg>
  );
}

export function ScreenIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
      <rect x="3" y="4.5" width="18" height="12" rx="1.5" />
      <path d="M9 20h6M12 16.5V20" />
    </svg>
  );
}

export function FolderIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
      <path d="M3 6a1.5 1.5 0 0 1 1.5-1.5H9L11 7h8.5A1.5 1.5 0 0 1 21 8.5V18a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18z" />
    </svg>
  );
}

export function PowerIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
      <path d="M12 3.5v8" />
      <path d="M7 6.5a7.5 7.5 0 1 0 10 0" />
    </svg>
  );
}

export function SoundIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round">
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
    </svg>
  );
}

/** A speaker with a cross for its sound: a sound level muted. */
export function MutedIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round">
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
      <path d="M15.5 9.5l5 5M20.5 9.5l-5 5" />
    </svg>
  );
}

/** A voice speaking: reading a question out. */
export function SpeakIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round">
      <circle cx="9" cy="8.5" r="3.5" />
      <path d="M3 19.5a6 6 0 0 1 12 0" />
      <path d="M17.5 6.5a4 4 0 0 1 0 5M19.5 4a7.5 7.5 0 0 1 0 10" />
    </svg>
  );
}

export function EditIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.5 19.5h4l11-11-4-4-11 11v4z" />
      <path d="M14 6l4 4" />
    </svg>
  );
}

// Editor ribbon. Stroke icons at 1.8 width, drawn for this app.

function LineIcon({ className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

export function SaveIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M5 4h11l3 3v13H5z" />
      <path d="M8 4v5h7V4M8 20v-6h8v6" />
    </LineIcon>
  );
}

export function UndoIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M9 14.5l-5-5 5-5" />
      <path d="M4 9.5h11a5 5 0 0 1 0 10h-3" />
    </LineIcon>
  );
}

export function RedoIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M15 14.5l5-5-5-5" />
      <path d="M20 9.5H9a5 5 0 0 0 0 10h3" />
    </LineIcon>
  );
}

/** Two panes side by side, or one above the other (`vertical`): the layout of the Questions tab. */
export function LayoutIcon({ vertical, ...props }: IconProps & { vertical: boolean }) {
  return (
    <LineIcon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="1" />
      {vertical ? <path d="M3 12h18" /> : <path d="M12 4v16" />}
    </LineIcon>
  );
}

export function SlideAddIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="2.5" y="4" width="14" height="10" rx="1" />
      <path d="M18.5 14v6M15.5 17h6" />
    </LineIcon>
  );
}

export function PictureIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="3" y="5" width="18" height="14" rx="1.5" />
      <circle cx="8.5" cy="10" r="1.5" />
      <path d="M21 16l-5-5-8 8" />
    </LineIcon>
  );
}

export function VideoIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="3" y="6" width="13" height="12" rx="1.5" />
      <path d="M16 10l5-3v10l-5-3z" />
    </LineIcon>
  );
}

export function TrimIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M2 12h2M6 8v8M9 5v14M12 9v6M15 6v12M18 10v4M20 12h2" />
      <path d="M7.5 3v18M16.5 3v18" strokeDasharray="2 2" />
    </LineIcon>
  );
}

export function LoudnessIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M4.5 19.5v-6M9.5 19.5v-11M14.5 19.5v-8M19.5 19.5v-15" />
      <path d="M3 9.5h18" strokeDasharray="2 2" />
    </LineIcon>
  );
}

export function BackgroundIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M3 15l5-4 4 3 3-2 6 4" />
      <rect x="8" y="7" width="8" height="5" rx="0.5" />
    </LineIcon>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="8" y="8" width="12" height="12" rx="1.5" />
      <path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />
    </LineIcon>
  );
}

/** Two slides, one over the other: a copy of the slide. */
export function DuplicateIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="7.5" y="9" width="14" height="10" rx="1" />
      <path d="M4.5 15.5h-1a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v1" />
    </LineIcon>
  );
}

export function CutIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <circle cx="6" cy="18" r="2.5" />
      <circle cx="18" cy="18" r="2.5" />
      <path d="M8 16L18 4M16 16L6 4" />
    </LineIcon>
  );
}

export function PasteIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M9 4h6v3H9z" />
      <path d="M15 5h3v15H6V5h3" />
      <path d="M9 12h6M9 16h4" />
    </LineIcon>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
      <path d="M10 11v6M14 11v6" />
    </LineIcon>
  );
}

export function ArrowUpIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M12 19V5M6 11l6-6 6 6" />
    </LineIcon>
  );
}

export function ArrowDownIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M12 5v14M6 13l6 6 6-6" />
    </LineIcon>
  );
}

export function TableIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="3" y="5" width="18" height="14" rx="1" />
      <path d="M3 10h18M3 15h18M9 5v14" />
    </LineIcon>
  );
}

export function SlideIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="3" y="5" width="18" height="14" rx="1" />
      <path d="M7 9h10M8 13h3M13 13h3M8 16h3M13 16h3" />
    </LineIcon>
  );
}

export function PanelIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="1" />
      <path d="M15 4v16M17 8h2M17 11h2M17 14h2" />
    </LineIcon>
  );
}

export function NotesIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="1" />
      <path d="M3 14h18M6 17h8" />
    </LineIcon>
  );
}

export function PreviewIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4" />
      <path d="M10 9l5 3-5 3z" />
    </LineIcon>
  );
}

export function BackIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M13 8l-4 4 4 4M9 12h7" />
    </LineIcon>
  );
}

export function GamepadIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M7 7h10a5 5 0 0 1 0 10c-1.6 0-2.4-1.5-3.5-1.5h-3C9.4 15.5 8.6 17 7 17A5 5 0 0 1 7 7z" />
      <path d="M7 10v4M5 12h4M15.5 11h.01M17.5 13h.01" />
    </LineIcon>
  );
}

/** Two sparkles: the AI assistant. */
export function SparkleIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M10 3.5l1.6 4.4 4.4 1.6-4.4 1.6L10 15.5l-1.6-4.4L4 9.5l4.4-1.6z" />
      <path d="M17.5 13.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z" />
    </LineIcon>
  );
}

export function StarIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
    </LineIcon>
  );
}

export function PaletteIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.3-1.2-1.6-1.2-2.8 0-1 .8-1.6 1.8-1.6h2.2a3.9 3.9 0 0 0 3.9-3.9c0-4-3.8-7-8.5-7z" />
      <path d="M7.5 12h.01M9 8h.01M13 6.5h.01M16.5 9h.01" />
    </LineIcon>
  );
}

/** A tag: a category of slides. */
export function CategoryIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1 1 0 0 1 0 1.4l-7 7a1 1 0 0 1-1.4 0z" />
      <path d="M8 8h.01" />
    </LineIcon>
  );
}

/** A category's tag with a plus: a new category. */
export function CategoryAddIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M8.5 10.7V4.5a1 1 0 0 1 1-1h6.2l5.3 5.3a1 1 0 0 1 0 1.4l-5.6 5.6a1 1 0 0 1-1.4 0z" />
      <path d="M12.5 7.5h.01M6 14.5v6M3 17.5h6" />
    </LineIcon>
  );
}

export function ChevronLeftIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M15.25 5.5 8.75 12l6.5 6.5" />
    </LineIcon>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M8.75 5.5 15.25 12l-6.5 6.5" />
    </LineIcon>
  );
}

/** A letter T: text. */
export function TextIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M4.5 4h15v4.5h-1.6l-.6-2.6h-4.3V18l2.2.4V20H8.8v-1.6L11 18V5.9H6.7l-.6 2.6H4.5z" />
    </svg>
  );
}

/** Braces: the advanced settings. */
export function BracesIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M9 4C7 4 6 5 6 7v2.5C6 10.5 5.2 12 4 12c1.2 0 2 1.5 2 2.5V17c0 2 1 3 3 3" />
      <path d="M15 4c2 0 3 1 3 3v2.5c0 1 .8 2.5 2 2.5-1.2 0-2 1.5-2 2.5V17c0 2-1 3-3 3" />
    </LineIcon>
  );
}

/** Cross hairs: a point picked on the screen. */
export function CrosshairIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <circle cx="12" cy="12" r="6.5" />
      <path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5" />
    </LineIcon>
  );
}

/** A stopwatch: a question's clock. */
export function TimerIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <circle cx="12" cy="13.5" r="7" />
      <path d="M10 3h4M12 3v3.5M12 13.5V10M18 6.5l1.5-1.5" />
    </LineIcon>
  );
}

/** A globe: the internet. */
export function GlobeIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.4 2.3 3.5 5.2 3.5 8.5s-1.1 6.2-3.5 8.5c-2.4-2.3-3.5-5.2-3.5-8.5s1.1-6.2 3.5-8.5z" />
    </LineIcon>
  );
}

export function AddIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M12 5v14M5 12h14" />
    </LineIcon>
  );
}

export function RewindIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M6 6v12M18 6l-8 6 8 6z" />
    </LineIcon>
  );
}

export function GridIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1" />
    </LineIcon>
  );
}

/** The buzzers' receiver: a box with an aerial and its signal. */
export function ReceiverIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="4" y="13" width="16" height="7" rx="1.5" />
      <path d="M8 13V7M8 16.5h.01M12 16.5h4" />
      <path d="M12 6.5a4 4 0 0 1 4 4M12 3a7.5 7.5 0 0 1 7.5 7.5" />
    </LineIcon>
  );
}

/** Stage lights: a bulb. */
export function LightIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.1V17h5v-1.1c0-.8.4-1.6 1.1-2.1A6 6 0 0 0 12 3z" />
      <path d="M9.5 20h5" />
    </LineIcon>
  );
}

/** Settings: a cog. */
export function GearIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <path d="M18.4 10.6L21.1 10.6L21.1 13.4L18.4 13.4L17.6 15.5L19.4 17.5L17.5 19.4L15.5 17.6L13.4 18.4L13.4 21.1L10.6 21.1L10.6 18.4L8.5 17.6L6.5 19.4L4.6 17.5L6.4 15.5L5.6 13.4L2.9 13.4L2.9 10.6L5.6 10.6L6.4 8.5L4.6 6.5L6.5 4.6L8.5 6.4L10.6 5.6L10.6 2.9L13.4 2.9L13.4 5.6L15.5 6.4L17.5 4.6L19.4 6.5L17.6 8.5z" />
      <circle cx="12" cy="12" r="3" />
    </LineIcon>
  );
}

/** A box with lines of text: a text box placed anywhere on a slide. */
export function TextBoxIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="3" y="5" width="18" height="14" rx="1" strokeDasharray="3 2" />
      <path d="M8 9h8M12 9v7" />
    </LineIcon>
  );
}

/** One square over another: brought to the front. */
export function BringFrontIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="3" y="3" width="11" height="11" rx="1" strokeDasharray="2.5 2" />
      <rect x="10" y="10" width="11" height="11" rx="1" fill="currentColor" fillOpacity="0.25" />
    </LineIcon>
  );
}

/** One square under another: sent to the back. */
export function SendBackIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="3" y="3" width="11" height="11" rx="1" fill="currentColor" fillOpacity="0.25" />
      <rect x="10" y="10" width="11" height="11" rx="1" strokeDasharray="2.5 2" />
    </LineIcon>
  );
}

/** A slide's parts back in their places: the automatic layout again. */
export function ResetLayoutIcon(props: IconProps) {
  return (
    <LineIcon {...props}>
      <rect x="3" y="5" width="18" height="14" rx="1" />
      <path d="M7 9h10M9 15h6" />
      <path d="M17 13.5l2 1.5-2 1.5" />
    </LineIcon>
  );
}
