import { DialogButton, Focusable, PanelSectionRow } from "@decky/ui";
import { PanelSection } from "../components/ui/PanelSection";
import { useEffect, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from "react";
// Font Awesome Free icons, CC BY 4.0. See ATTRIBUTIONS.md.
import { FaBolt, FaCalculator, FaClipboardCheck, FaClock, FaCompressArrowsAlt, FaExchangeAlt, FaExpandAlt, FaFileAlt, FaGamepad, FaGlobe, FaHistory, FaImage, FaNetworkWired, FaSyncAlt, FaThumbtack, FaTrophy, FaUsers } from "react-icons/fa";
import { AchievementList } from "../components/achievements/AchievementList";
import { openCalculatorModal } from "../components/calculator/CalculatorModal";
import { openBrowserModal } from "../components/browser/BrowserModal";
import { ButtonHints } from "../components/ui/ButtonHints";
import { playOkSound } from "../utils/navSound";
import { forgetNavAxisMemory, type NavAxisRef } from "../utils/navAxisMemory";
import { AwardStatusBadge } from "../components/achievements/AwardStatusBadge";
import { ErrorText } from "../components/ui/ErrorText";
import { FadeImage } from "../components/ui/FadeImage";
import { FocusClaim } from "../components/ui/FocusClaim";
import { FocusableItem } from "../components/ui/FocusableItem";
import { FocusTarget } from "../components/ui/FocusTarget";
import { GuidesIcon } from "../components/guides/GuidesIcon";
import { InfoText } from "../components/ui/InfoText";
import { LabeledRow } from "../components/ui/LabeledRow";
import { subTabIcon, type SubTabIconKind } from "../components/ui/SubTabIconButton";
import { NowPlayingTabBody, type NowPlayingTabBodyProps } from "../components/social/NowPlayingTabBody";
import { QuickGuideColumn, QuickGuidePin } from "../components/guides/QuickGuidePin";
import { ToggleRow } from "../components/ui/ToggleRow";
import { UserAvatar } from "../components/ui/UserAvatar";
import {
    clearGameTickerEvent,
    getGameTickerEvent,
    clearSocialHubTickerEvent,
    getSocialHubTickerEvent,
    getPendingGameNoteReminders,
    ackGameNoteReminders,
    getCachedGameImageDataUri,
    getGameImageCached
} from "../api";
import type { LanguageCode } from "../locales";
import type {
    AchievementRow,
    AchievementSort,
    AchievementStyle,
    ActivityCardAction,
    ControllerGlyphStyle,
    ButtonSpacing,
    FriendsPayload,
    GameNoteReminderFiring,
    GameSetRow,
    GameTickerEvent,
    HideableGameButton,
    MainAchievementAction,
    MainAchievementFilter,
    MainAchievementsTab,
    NowPlayingSubView,
    Payload,
    QuickMenuShortcut,
    SocialActivityEvent,
    SocialHubTickerEvent,
    TrackedColor,
    TrackedNotes,
    TrackedNotesColor,
    UiSize,
    ViewKey
} from "../types";

import { achievementUiMetrics, headerCase } from "../utils/style";
import { useQuickGuide } from "../utils/quickGuide";
import { localizeRuntimeText, t } from "../locales";
import { MAP_SHORTCUTS_FOCUS_KEY, QUICK_MENU_SHORTCUTS, type MainUiPreset } from "../utils/options";
import { rememberMultiplayerPage } from "../utils/multiplayerChoices";
import {
    achievementSortLabel,
    effectiveAchievementAction,
    mainAchievementFilterLabel,
    nextAchievementSort,
    nextMainAchievementFilter,
    parseNoteTag,
    payloadAchievementSummaryLabel
} from "../utils/achievements";
import { BUTTON_OPTIONS, BUTTON_SECONDARY } from "../utils/gamepadButtons";
import { NOTES_DOT_KEYFRAMES, NOTES_DOT_PULSE, SEARCH_FIELD_STYLES, regularButtonSpacingStyle, smallTextStyle, bodyTextStyle, achievementGreen, warnAmber, skyBlue } from "../utils/style";
import { headerSize } from "../utils/scale";
import { isNonRaGame } from "../utils/raGame";
import { consoleInlineName } from "../utils/consoles";
import { quickAccessWindow } from "../utils/quickAccess";
import { landingOwnsTop, pendingLandingKey, usePageLanding, type LandingWindows } from "../focusRecords";
import { recordMilestoneEvent } from "../utils/milestoneEvents";
import { MilestonesQuickMenuButton } from "../components/milestones/MilestonesQuickMenuButton";
import { useSetupCatchUp } from "../hooks/useSetupCatchUp";
import { skipWhileHidden } from "../components/panel/skipWhileHidden";
import { useMultiplayerRoomRole } from "../utils/multiplayerRoomState";
import { useHotspotOn } from "../utils/hotspotState";
import { PlaySplitButton } from "../components/game/PlaySplitButton";
import { RichPresenceLine } from "../components/game/RichPresenceLine";
import { FixRunLine } from "../components/multiplayer/FixRunLine";
import { QuickMenuScanStatus, readScanStatus, type ScanSnapshot } from "../components/quickMenu/QuickMenuScanStatus";
import { useGamePlayController } from "../hooks/useGamePlayController";
import { logError } from "../utils/errors";
import { SetStrip } from "../components/achievements/SetStrip";
import { useGameSets } from "../hooks/useGameSets";
import { useSetPreload } from "../hooks/useSetPreload";
import { useSetReminderDots } from "../hooks/useSetReminderDots";
import { useSetTracking } from "../hooks/useSetTracking";
import { useResilientGameIcon } from "../hooks/useResilientGameIcon";
import { useMainViewedSet, viewMainSet } from "../utils/mainViewedSet";

// Layout constants
const GAME_TICKER_FRESHNESS_MS = 60 * 60 * 1000;

const FIRST_FOCUSABLE_SCROLL_MARGIN_PX = 24;

const NAV_ENTER_PREFERRED_CHILD = 4;

const ONE_LINE: CSSProperties = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };

const TAB_UNDER_QUICK_ACTION: Record<QuickActionId, MainAchievementsTab> = {
    tracked: "achievements",
    notes: "comments",
    memories: "comments",
    guides: "activity",
    history: "activity",
    leaderboards: "compare"
};
const QUICK_ACTION_ABOVE_TAB: Record<MainAchievementsTab, QuickActionId> = {
    achievements: "tracked",
    comments: "notes",
    activity: "history",
    compare: "leaderboards"
};
const NAV_ENTER_MAINTAIN_X = 2;
const RA_QUICK_ACTIONS: QuickActionId[] = ["tracked", "history", "leaderboards"];

function quickActionFallback(id: QuickActionId): string[] {
    const at = QUICK_ACTIONS.findIndex((action) => action.id === id);
    const others = QUICK_ACTIONS.filter((action) => action.id !== id);
    others.sort((a, b) => Math.abs(QUICK_ACTIONS.indexOf(a) - at) - Math.abs(QUICK_ACTIONS.indexOf(b) - at));
    return [...others.map((action) => action.focusKey), "main:tab:achievements"];
}

const QUICK_MENU_ROW_GAP = "6px";


type QuickActionId = "tracked" | "notes" | "guides" | "history" | "leaderboards" | "memories";

type QuickAction = {
    id: QuickActionId;
    Icon: ComponentType<{ size?: number }>;
    labelKey: string;
    focusKey: string;
};

// Icons
// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function NotesIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 512 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M497.9 74.17l-60.07-60.06C428.55 4.74 416.27 0 403.99 0c-12.28 0-24.56 4.69-33.94 14.06L14.06 370.05L.41 491.2c-1.5 13.32 9.83 24.7 22.59 24.7c.83 0 1.66-.05 2.5-.15l121.13-13.46l356.06-355.98c18.71-18.75 18.71-49.16-.79-72.14zm-216.7 22.65L405 220.59L130.8 494.66l-86.97 9.66l9.7-87.02L281.2 96.82zm196.51 18.7L443.49 153L325.99 35.5l34.21-34.21c4.69-4.69 12.28-4.69 16.97 0l60.07 60.06c4.69 4.69 4.69 12.29 0 16.98z" />
        </svg>
    );
}

function LeaderboardIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 24 24"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M3 10h5v11H3zM9.5 6h5v15h-5zM16 13h5v8h-5z" />
        </svg>
    );
}

function QuickMenuIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 24 24"
            width={size}
            height={size}
            fill="currentColor"
        >
            <rect x="3" y="5" width="18" height="2.4" rx="1.2" />
            <rect x="3" y="10.8" width="18" height="2.4" rx="1.2" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function BellIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 448 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M224 512c35.32 0 63.97-28.65 63.97-64H160.03c0 35.35 28.65 64 63.97 64zm215.39-149.71c-19.32-20.76-55.47-51.99-55.47-154.29 0-77.7-54.48-139.9-127.94-155.16V32c0-17.67-14.32-32-31.98-32s-31.98 14.33-31.98 32v20.84C118.56 68.1 64.08 130.3 64.08 208c0 102.3-36.15 133.53-55.47 154.29-6 6.45-8.66 14.16-8.61 21.71.11 16.4 12.98 32 32.1 32h383.8c19.12 0 32-15.6 32.1-32 .05-7.55-2.61-15.27-8.61-21.71z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function BellSlashIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 640 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M633.82 458.1l-90.62-70.05c.19-1.38.8-2.66.8-4.06.05-7.55-2.61-15.27-8.61-21.71-19.32-20.76-55.47-51.99-55.47-154.29 0-77.7-54.48-139.9-127.94-155.16V32c0-17.67-14.32-32-31.98-32s-31.98 14.33-31.98 32v20.84c-40.33 8.38-74.66 31.07-97.59 62.57L45.47 3.37C38.49-2.05 28.43-.8 23.01 6.18L3.37 31.45C-2.05 38.42-.8 48.47 6.18 53.9l588.35 454.73c6.98 5.43 17.03 4.17 22.46-2.81l19.64-25.27c5.42-6.97 4.17-17.02-2.81-22.45zM157.23 251.54c-8.61 67.96-36.41 93.33-52.62 110.75-6 6.45-8.66 14.16-8.61 21.71.11 16.4 12.98 32 32.1 32h241.92L157.23 251.54zM320 512c35.32 0 63.97-28.65 63.97-64H256.03c0 35.35 28.65 64 63.97 64z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function TickerCloseIcon() {
    return (
        <svg
            viewBox="0 0 352 512"
            width="1.1em"
            height="1.1em"
            fill="currentColor"
            style={{ display: "block" }}
        >
            <path d="M242.72 256l100.07-100.07c12.28-12.28 12.28-32.19 0-44.48l-22.24-22.24c-12.28-12.28-32.19-12.28-44.48 0L176 189.28 75.93 89.21c-12.28-12.28-32.19-12.28-44.48 0L9.21 111.45c-12.28 12.28-12.28 32.19 0 44.48L109.28 256 9.21 356.07c-12.28 12.28-12.28 32.19 0 44.48l22.24 22.24c12.28 12.28 32.2 12.28 44.48 0L176 322.72l100.07 100.07c12.28 12.28 32.2 12.28 44.48 0l22.24-22.24c12.28-12.28 12.28-32.19 0-44.48L242.72 256z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function SearchIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 512 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M505 442.7L405.3 343c-4.5-4.5-10.6-7-17-7H372c27.6-35.3 44-79.7 44-128C416 93.1 322.9 0 208 0S0 93.1 0 208s93.1 208 208 208c48.3 0 92.7-16.4 128-44v16.3c0 6.4 2.5 12.5 7 17l99.7 99.7c9.4 9.4 24.6 9.4 33.9 0l28.3-28.3c9.4-9.4 9.4-24.6.1-34zM208 336c-70.7 0-128-57.2-128-128 0-70.7 57.2-128 128-128 70.7 0 128 57.2 128 128 0 70.7-57.2 128-128 128z" />
        </svg>
    );
}


// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function LayerGroupIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 576 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M264.5 5.2c14.9-6.9 32.1-6.9 47 0l218.6 101c8.5 3.9 13.9 12.4 13.9 21.8s-5.4 17.9-13.9 21.8l-218.6 101c-14.9 6.9-32.1 6.9-47 0L45.9 149.8C37.4 145.8 32 137.3 32 128s5.4-17.9 13.9-21.8L264.5 5.2zM476.9 209.6l53.2 24.6c8.5 3.9 13.9 12.4 13.9 21.8s-5.4 17.9-13.9 21.8l-218.6 101c-14.9 6.9-32.1 6.9-47 0L45.9 277.8C37.4 273.8 32 265.3 32 256s5.4-17.9 13.9-21.8l53.2-24.6 152 70.2c23.4 10.8 50.4 10.8 73.8 0l152-70.2zm-152 198.2l152-70.2 53.2 24.6c8.5 3.9 13.9 12.4 13.9 21.8s-5.4 17.9-13.9 21.8l-218.6 101c-14.9 6.9-32.1 6.9-47 0L45.9 405.8C37.4 401.8 32 393.3 32 384s5.4-17.9 13.9-21.8l53.2-24.6 152 70.2c23.4 10.8 50.4 10.8 73.8 0z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function FriendsIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 640 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M144 0a80 80 0 1 1 0 160A80 80 0 1 1 144 0zM512 0a80 80 0 1 1 0 160A80 80 0 1 1 512 0zM0 298.7C0 239.8 47.8 192 106.7 192h42.7c15.9 0 31 3.5 44.6 9.7c-1.3 7.2-1.9 14.7-1.9 22.3c0 38.2 16.8 72.5 43.3 96c-.2 0-.4 0-.7 0H21.3C9.6 320 0 310.4 0 298.7zM405.3 320c-.2 0-.4 0-.7 0c26.6-23.5 43.3-57.8 43.3-96c0-7.6-.7-15-1.9-22.3c13.6-6.3 28.7-9.7 44.6-9.7h42.7C592.2 192 640 239.8 640 298.7c0 11.8-9.6 21.3-21.3 21.3H405.3zM224 224a96 96 0 1 1 192 0 96 96 0 1 1 -192 0zM128 485.3C128 411.7 187.7 352 261.3 352H378.7C452.3 352 512 411.7 512 485.3c0 14.7-11.9 26.7-26.7 26.7H154.7c-14.7 0-26.7-11.9-26.7-26.7z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function MoonIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 512 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M279.135 512c78.756 0 150.982-35.804 198.844-94.775 28.27-34.831-2.558-85.722-46.249-77.401-82.348 15.683-158.272-47.268-158.272-130.792 0-48.424 26.06-92.292 67.434-115.836 38.745-22.05 28.999-80.788-15.022-88.919A257.936 257.936 0 0 0 279.135 0c-141.36 0-256 114.575-256 256 0 141.36 114.576 256 256 256z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function StandbyIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 512 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M400 54.1c63 45 104 118.6 104 201.9 0 136.8-110.8 247.7-247.5 248C120 504.3 8.2 393 8 256.4 7.9 173.1 48.9 99.3 111.8 54.2c11.7-8.3 28-4.8 35 7.7L162.6 90c5.9 10.5 3.1 23.8-6.6 31.5C112.8 156.5 84 209.9 84 270.6c0 94.4 76.5 170.9 170.9 170.9S425.8 365 425.8 270.6c0-60.7-28.8-114.1-72-149.1-9.7-7.7-12.5-21-6.6-31.5l15.8-28.1c7-12.4 23.3-16 35-7.8zM296 264V24c0-13.3-10.7-24-24-24h-32c-13.3 0-24 10.7-24 24v240c0 13.3 10.7 24 24 24h32c13.3 0 24-10.7 24-24z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function KeyboardIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 576 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M528 448H48c-26.51 0-48-21.49-48-48V112c0-26.51 21.49-48 48-48h480c26.51 0 48 21.49 48 48v288c0 26.51-21.49 48-48 48zm-48-84v-8c0-6.627-5.373-12-12-12H108c-6.627 0-12 5.373-12 12v8c0 6.627 5.373 12 12 12h360c6.627 0 12-5.373 12-12zm-24-96v-8c0-6.627-5.373-12-12-12h-40c-6.627 0-12 5.373-12 12v8c0 6.627 5.373 12 12 12h40c6.627 0 12-5.373 12-12zm-96 0v-8c0-6.627-5.373-12-12-12h-40c-6.627 0-12 5.373-12 12v8c0 6.627 5.373 12 12 12h40c6.627 0 12-5.373 12-12zm-96 0v-8c0-6.627-5.373-12-12-12h-40c-6.627 0-12 5.373-12 12v8c0 6.627 5.373 12 12 12h40c6.627 0 12-5.373 12-12zm-96 0v-8c0-6.627-5.373-12-12-12h-40c-6.627 0-12 5.373-12 12v8c0 6.627 5.373 12 12 12h40c6.627 0 12-5.373 12-12zm-96 0v-8c0-6.627-5.373-12-12-12h-40c-6.627 0-12 5.373-12 12v8c0 6.627 5.373 12 12 12h40c6.627 0 12-5.373 12-12zm384-96v-8c0-6.627-5.373-12-12-12h-40c-6.627 0-12 5.373-12 12v8c0 6.627 5.373 12 12 12h40c6.627 0 12-5.373 12-12zm-96 0v-8c0-6.627-5.373-12-12-12h-40c-6.627 0-12 5.373-12 12v8c0 6.627 5.373 12 12 12h40c6.627 0 12-5.373 12-12zm-96 0v-8c0-6.627-5.373-12-12-12h-40c-6.627 0-12 5.373-12 12v8c0 6.627 5.373 12 12 12h40c6.627 0 12-5.373 12-12zm-96 0v-8c0-6.627-5.373-12-12-12h-40c-6.627 0-12 5.373-12 12v8c0 6.627 5.373 12 12 12h40c6.627 0 12-5.373 12-12zm-96 0v-8c0-6.627-5.373-12-12-12H108c-6.627 0-12 5.373-12 12v8c0 6.627 5.373 12 12 12h40c6.627 0 12-5.373 12-12z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function OutsideIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 512 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M432,320H400a16,16,0,0,0-16,16V448H64V128H208a16,16,0,0,0,16-16V80a16,16,0,0,0-16-16H48A48,48,0,0,0,0,112V464a48,48,0,0,0,48,48H400a48,48,0,0,0,48-48V336A16,16,0,0,0,432,320ZM488,0h-128c-21.37,0-32.05,25.91-17,41l35.73,35.73L135,320.37a24,24,0,0,0,0,34L157.67,377a24,24,0,0,0,34,0L435.28,133.32,471,169c15,15,41,4.5,41-17V24A24,24,0,0,0,488,0Z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function GearIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 512 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M495.9 166.6c3.2 8.7.5 18.4-6.4 24.6l-43.3 39.4c1.1 8.3 1.7 16.8 1.7 25.4s-.6 17.1-1.7 25.4l43.3 39.4c6.9 6.2 9.6 15.9 6.4 24.6-4.4 11.9-9.7 23.3-15.8 34.3l-4.7 8.1c-6.6 11-14 21.4-22.1 31.2-5.9 7.2-15.7 9.6-24.5 6.8l-55.7-17.7c-13.4 10.3-28.2 18.9-44 25.4l-12.5 57.1c-2 9.1-9 16.3-18.2 17.8-13.8 2.3-28 3.5-42.5 3.5s-28.7-1.2-42.5-3.5c-9.2-1.5-16.2-8.7-18.2-17.8l-12.5-57.1c-15.8-6.5-30.6-15.1-44-25.4L83.1 425.9c-8.8 2.8-18.6.3-24.5-6.8-8.1-9.8-15.5-20.2-22.1-31.2l-4.7-8.1c-6.1-11-11.4-22.4-15.8-34.3-3.2-8.7-.5-18.4 6.4-24.6l43.3-39.4C64.6 273.1 64 264.6 64 256s.6-17.1 1.7-25.4L22.4 191.2c-6.9-6.2-9.6-15.9-6.4-24.6 4.4-11.9 9.7-23.3 15.8-34.3l4.7-8.1c6.6-11 14-21.4 22.1-31.2 5.9-7.2 15.7-9.6 24.5-6.8l55.7 17.7c13.4-10.3 28.2-18.9 44-25.4l12.5-57.1c2-9.1 9-16.3 18.2-17.8C227.3 1.2 241.5 0 256 0s28.7 1.2 42.5 3.5c9.2 1.5 16.2 8.7 18.2 17.8l12.5 57.1c15.8 6.5 30.6 15.1 44 25.4l55.7-17.7c8.8-2.8 18.6-.3 24.5 6.8 8.1 9.8 15.5 20.2 22.1 31.2l4.7 8.1c6.1 11 11.4 22.4 15.8 34.3zM256 336a80 80 0 1 0 0-160 80 80 0 1 0 0 160z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function InfoCircleIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 512 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M256 8C119 8 8 119 8 256s111 248 248 248 248-111 248-248S393 8 256 8zm0 110c23.196 0 42 18.804 42 42s-18.804 42-42 42-42-18.804-42-42 18.804-42 42-42zm56 254c0 6.627-5.373 12-12 12h-88c-6.627 0-12-5.373-12-12v-24c0-6.627 5.373-12 12-12h12v-64h-12c-6.627 0-12-5.373-12-12v-24c0-6.627 5.373-12 12-12h64c6.627 0 12 5.373 12 12v100h12c6.627 0 12 5.373 12 12v24z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function CircleUserIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 512 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M399 384.2C376.9 345.8 335.4 320 288 320H224c-47.4 0-88.9 25.8-111 64.2c35.2 39.2 86.2 63.8 143 63.8s107.8-24.7 143-63.8zM0 256a256 256 0 1 1 512 0A256 256 0 1 1 0 256zm256 16a72 72 0 1 0 0-144 72 72 0 1 0 0 144z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function ScrewdriverWrenchIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 512 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M78.6 5C69.1-2.4 55.6-1.5 47 7L7 47c-8.5 8.5-9.4 22-2.1 31.6l80 104c4.5 5.9 11.6 9.4 19 9.4h54.1l109 109c-14.7 29-10 65.4 14.3 89.6l112 112c12.5 12.5 32.8 12.5 45.3 0l64-64c12.5-12.5 12.5-32.8 0-45.3l-112-112c-24.2-24.2-60.6-29-89.6-14.3l-109-109V104c0-7.5-3.5-14.5-9.4-19L78.6 5zM19.9 396.1C7.2 408.8 0 426.1 0 444.1C0 481.6 30.4 512 67.9 512c18 0 35.3-7.2 48-19.9L233.7 374.3c-7.8-20.9-9-43.6-3.6-65.1l-61.7-61.7L19.9 396.1zM512 144c0-10.5-1.1-20.7-3.2-30.5c-2.4-11.2-16.1-14.1-24.2-6l-63.9 63.9c-3 3-7.1 4.7-11.3 4.7H352c-8.8 0-16-7.2-16-16V102.6c0-4.2 1.7-8.3 4.7-11.3l63.9-63.9c8.1-8.1 5.2-21.8-6-24.2C388.7 1.1 378.5 0 368 0C288.5 0 224 64.5 224 144l0 .8 85.3 85.3c36-9.1 75.8 .5 104 28.7L429 274.5c49-23 83-72.8 83-130.5zM56 432a24 24 0 1 1 48 0 24 24 0 1 1 -48 0z" />
        </svg>
    );
}

function ChevronRightIcon() {
    return (
        <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            xmlns="http://www.w3.org/2000/svg"
            focusable="false"
        >
            <path
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9 5l7 7-7 7"
            />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function NewspaperIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 576 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M552 64H88c-13.255 0-24 10.745-24 24v8H24c-13.255 0-24 10.745-24 24v272c0 30.928 25.072 56 56 56h472c26.51 0 48-21.49 48-48V88c0-13.255-10.745-24-24-24zM56 400a8 8 0 0 1-8-8V144h16v248a8 8 0 0 1-8 8zm236-16H140c-6.627 0-12-5.373-12-12v-8c0-6.627 5.373-12 12-12h152c6.627 0 12 5.373 12 12v8c0 6.627-5.373 12-12 12zm208 0H348c-6.627 0-12-5.373-12-12v-8c0-6.627 5.373-12 12-12h152c6.627 0 12 5.373 12 12v8c0 6.627-5.373 12-12 12zm-208-96H140c-6.627 0-12-5.373-12-12v-8c0-6.627 5.373-12 12-12h152c6.627 0 12 5.373 12 12v8c0 6.627-5.373 12-12 12zm208 0H348c-6.627 0-12-5.373-12-12v-8c0-6.627 5.373-12 12-12h152c6.627 0 12 5.373 12 12v8c0 6.627-5.373 12-12 12zm0-96H140c-6.627 0-12-5.373-12-12v-40c0-6.627 5.373-12 12-12h360c6.627 0 12 5.373 12 12v40c0 6.627-5.373 12-12 12z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function EventIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 448 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M128 0c17.7 0 32 14.3 32 32V64H288V32c0-17.7 14.3-32 32-32s32 14.3 32 32V64h48c26.5 0 48 21.5 48 48v48H0V112C0 85.5 21.5 64 48 64H96V32c0-17.7 14.3-32 32-32zM0 192H448V464c0 26.5-21.5 48-48 48H48c-26.5 0-48-21.5-48-48V192zM238.1 244.5l-21.7 44.2-48.7 7.1c-8.6 1.3-12 11.9-5.8 18l35.3 34.4-8.3 48.6c-1.5 8.6 7.6 15.2 15.3 11.1L224 432.6l43.6 22.9c7.7 4.1 16.7-2.5 15.3-11.1l-8.3-48.6 35.3-34.4c6.2-6.1 2.8-16.7-5.8-18l-48.7-7.1-21.7-44.2c-3.9-7.8-15-7.8-18.8 0z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function CompactDiscIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 496 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M248 8C111 8 0 119 0 256s111 248 248 248 248-111 248-248S385 8 248 8zM88 256H56c0-105.9 86.1-192 192-192v32c-88.2 0-160 71.8-160 160zm160 96c-53 0-96-43-96-96s43-96 96-96 96 43 96 96-43 96-96 96zm0-128c-17.7 0-32 14.3-32 32s14.3 32 32 32 32-14.3 32-32-14.3-32-32-32z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function CommentsIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 576 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M416 192c0-88.4-93.1-160-208-160S0 103.6 0 192c0 34.3 14.1 65.9 38 92-13.4 30.2-35.5 54.2-35.8 54.5-2.2 2.3-2.8 5.7-1.5 8.7S4.8 352 8 352c36.6 0 66.9-12.3 88.7-25 32.2 15.7 70.3 25 111.3 25 114.9 0 208-71.6 208-160zm122 220c23.9-26 38-57.7 38-92 0-66.9-53.5-124.2-129.3-148.1.9 6.6 1.3 13.3 1.3 20.1 0 105.9-107.7 192-240 192-10.8 0-21.3-.8-31.7-1.9C207.8 439.6 281.8 480 368 480c41 0 79.1-9.2 111.3-25 21.8 12.7 52.1 25 88.7 25 3.2 0 6.1-1.9 7.3-4.8 1.3-2.9.7-6.3-1.5-8.7-.3-.3-22.4-24.2-35.8-54.5z" />
        </svg>
    );
}

// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function BookmarkIcon(props: { size?: number }) {
    const size = props.size ?? 18;
    return (
        <svg
            viewBox="0 0 384 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M0 512V48C0 21.49 21.49 0 48 0h288c26.51 0 48 21.49 48 48v464L192 400 0 512z" />
        </svg>
    );
}

// Quick menu definitions
const QUICK_ACTIONS: QuickAction[] = [
    { id: "tracked", Icon: FaThumbtack, labelKey: "View Tracked", focusKey: "quick:tab:tracked" },
    { id: "notes", Icon: NotesIcon, labelKey: "Notes", focusKey: "quick:tab:notes" },
    { id: "memories", Icon: FaImage, labelKey: "Memories", focusKey: "quick:tab:memories" },
    { id: "guides", Icon: GuidesIcon, labelKey: "Guides", focusKey: "quick:tab:guides" },
    { id: "history", Icon: FaHistory, labelKey: "Unlock History", focusKey: "quick:tab:history" },
    { id: "leaderboards", Icon: LeaderboardIcon, labelKey: "Leaderboards", focusKey: "quick:tab:leaderboards" }
];

const TAB_STRIP_END_RADIUS = "6px";

const MAIN_ROW_FALLBACK = ["achievements:filter", "achievements:sort", "main:tab:achievements"];

const MAIN_TABS: { value: MainAchievementsTab; focusKey: string; icon: SubTabIconKind }[] = [
    { value: "achievements", focusKey: "main:tab:achievements", icon: "trophy" },
    { value: "comments", focusKey: "main:tab:comments", icon: "comment" },
    { value: "activity", focusKey: "main:tab:activity", icon: "activity" },
    { value: "compare", focusKey: "main:tab:compare", icon: "scale" }
];

type QuickMenuId = "useraccounts" | "utilities" | "trackedsets" | "socialhub" | "options" | "about" | "news" | "events" | "newsets" | "subscribeddiscussions" | "savedcomments";

type StripButtonId =
    | "profile" | "quickmenu" | "quickguide" | "notifications"
    | "useraccounts" | "utilities" | "trackedsets" | "socialhub" | "options" | "about"
    | "refresh" | "news" | "events" | "newsets" | "subscribeddiscussions" | "savedcomments"
    | "dnd" | "nightmode" | "batterysaver" | "backbuttons" | "mkmode"
    | QuickMenuShortcut;

type QuickMenuEntry = {
    id: QuickMenuId;
    Icon: ComponentType<{ size?: number }>;
    labelKey: string;
    focusKey: string;
};

const QUICK_MENU_TOP_ROW: QuickMenuEntry[] = [
    { id: "socialhub", Icon: FriendsIcon, labelKey: "Social Hub", focusKey: "action:socialhub" },
    { id: "news", Icon: NewspaperIcon, labelKey: "News", focusKey: "action:news" },
    { id: "events", Icon: EventIcon, labelKey: "Events", focusKey: "action:events" },
    { id: "newsets", Icon: CompactDiscIcon, labelKey: "Set Feed", focusKey: "action:newsets" },
    { id: "subscribeddiscussions", Icon: CommentsIcon, labelKey: "Subscribed Discussions", focusKey: "action:subscribeddiscussions" },
    { id: "savedcomments", Icon: BookmarkIcon, labelKey: "Saved Comments", focusKey: "action:savedcomments" }
];

const QUICK_MENU_BOTTOM_ROW: QuickMenuEntry[] = [
    { id: "trackedsets", Icon: LayerGroupIcon, labelKey: "Mastery Goals", focusKey: "action:trackedsets" },
    { id: "utilities", Icon: ScrewdriverWrenchIcon, labelKey: "Utilities", focusKey: "action:utilities" },
    { id: "useraccounts", Icon: CircleUserIcon, labelKey: "User Accounts", focusKey: "action:useraccounts" },
    { id: "options", Icon: GearIcon, labelKey: "Options", focusKey: "action:optionsmenu" },
    { id: "about", Icon: InfoCircleIcon, labelKey: "About", focusKey: "action:aboutmenu" }
];

const QUICK_MENU_SHORTCUT_ICONS: Record<QuickMenuShortcut, ComponentType<{ size?: number }>> = {
    dolphinMapper: FaGamepad,
    cheevoCheck: FaClipboardCheck,
    smbShares: FaNetworkWired,
    fileWatcher: FaFileAlt,
    stormbreaker: FaBolt,
    memories: FaImage,
    calculator: FaCalculator,
    browser: FaGlobe,
    socialActivity: FaClock,
    playTogether: FaUsers,
    mapShortcuts: FaExchangeAlt,
    visitRa: FaTrophy,
    uiDefault: FaExpandAlt,
    uiCompact: FaCompressArrowsAlt
};

const QUICK_ACTION_REFRESH_SPIN = `
@keyframes da-quick-refresh-spin {
    to { transform: rotate(360deg); }
}
`;

// Page props
type MainAchievementsPageProps = {
    state: {
        view: ViewKey;
        language: LanguageCode;
        buttonSpacing: ButtonSpacing;
        metrics: ReturnType<typeof achievementUiMetrics>;
        pendingFocusKey: string | null;
        achievementsInitialAutoFocusDone: boolean;
        mainEntryToken: number;
        mainStripClaim?: {
            token: number;
            armed: boolean;
        };
        mainEntryFromView: ViewKey | null;
        friendsPayload: FriendsPayload | null;
        saving: boolean;
        loading: boolean;
        checkingGame: boolean;
        payload: Payload | null;
        viewedSetPayload: Payload | null;
        viewedSetError: string | null;
        trackedIds: number[];
        notesByAchievementId: TrackedNotes;
        notesColorByAchievementId: TrackedNotesColor;
        error: string | null;
        achievementsResumeToken: number;
        showAllAchievements: boolean;
        showAllToggleMain: boolean;
        showTrackedNotesMain: boolean;
        showRichPresence: boolean;
        richPresenceExpanded: boolean;
        showPlayButton: boolean;
        showHost: boolean;
        showRetroPoints: boolean;
        showAButtonMode: boolean;
        controllerGlyphStyle: ControllerGlyphStyle;
        showSocialHubButton: boolean;
        showTrackedSetsButton: boolean;
        showOptionsButton: boolean;
        showEventsButton: boolean;
        hiddenGameButtons: HideableGameButton[];
        showMilestonesButton: boolean;
        showMilestones: boolean;
        quickMenuShortcuts: QuickMenuShortcut[];
        achievementStyle: AchievementStyle;
        trackedColor: TrackedColor;
        mainAchievementFilter: MainAchievementFilter;
        mainAchievementSort: AchievementSort;
        mainAchievementAction: MainAchievementAction;
        mainFilteredAchievementCount: number;
        socialGameTicker: boolean;
        socialHubTicker: boolean;
        showReminderTicker: boolean;
        ownUsername: string;
        showIcons: boolean;
        gameIconDataUri: string | null;
        gameIngameDataUri: string | null;
        gameIconCold: boolean;
        gameIngameCold: boolean;
        uiSize: UiSize;
        topPadding: number;
        blockPadding: number;
        bigListThreshold: number;
        alwaysStaggerMounting: boolean;
        returnStaggerFrames: number;
        dynamicLoading: boolean;
        dynamicInitialRows: number;
        dynamicRowStep: number;
        dynamicPrefetchDistance: number;
        dynamicSentinelRootMargin: number;
        notesPendingReminderBadge: boolean;
        showNotesDot: boolean;
        notificationsHasUnread: boolean;
        updateAvailable: boolean;
        mainTab: MainAchievementsTab;
        nightMode: boolean;
        doNotDisturb: boolean;
        batterySaver: boolean;
        mouseKeyboardMode: boolean;
        backButtonsGlobal: boolean;
        nowPlayingBody: NowPlayingTabBodyProps;
    };
    actions: {
        goToFriends: () => void | Promise<void>;
        onChangeRichPresenceExpanded: (expanded: boolean) => void;
        onOpenProfile: () => void | Promise<void>;
        goToLeaderboards: () => void | Promise<void>;
        goToOptions: (focusKey?: string) => void | Promise<void>;
        goToAbout: () => void | Promise<void>;
        goToUnlockHistory: () => void | Promise<void>;
        goToGuides: () => void | Promise<void>;
        goToTracked: () => void | Promise<void>;
        goToTrackedSets: () => void | Promise<void>;
        openUserAccounts: () => void | Promise<void>;
        openSetupCatchUp: (layout: MainUiPreset, milestones: boolean) => void;
        openUtils: () => void | Promise<void>;
        goToSocialNews: () => void | Promise<void>;
        goToSocialEvents: () => void | Promise<void>;
        goToSocialNewSets: () => void | Promise<void>;
        goToSocialSubscribed: () => void | Promise<void>;
        goToSocialSavedComments: () => void | Promise<void>;
        goToSocialActivity: () => void | Promise<void>;
        openDolphinMapper: () => void | Promise<void>;
        openCheevoCheck: () => void | Promise<void>;
        openSmbShares: () => void | Promise<void>;
        openFileWatcher: () => void | Promise<void>;
        openStormbreaker: () => void;
        openMultiplayer: () => void;
        openMemories: () => void | Promise<void>;
        openRaSite: () => void | Promise<void>;
        onApplyMainUiPreset: (preset: MainUiPreset) => void | Promise<void>;
        goToGameNotes: (focusKeyAfter?: string, gameId?: number | null) => void | Promise<void>;
        onViewGameOverview: () => void | Promise<void>;
        onOpenNotifications: () => void;
        onManualRefresh: () => void | Promise<void>;
        onShowAllChange: (nextValue: boolean) => void | Promise<void>;
        onMainAchievementFilterChange: (nextValue: MainAchievementFilter) => void | Promise<void>;
        onMainAchievementSortChange: (nextValue: AchievementSort) => void | Promise<void>;
        onMainAchievementActionChange: (nextValue: MainAchievementAction) => void | Promise<void>;
        onAchievementClick: (achievement: AchievementRow) => void | Promise<void>;
        onAchievementTrackToggle: (achievement: AchievementRow) => void | Promise<void>;
        onSocialActivityClick: (event: SocialActivityEvent, action?: ActivityCardAction) => void | Promise<void>;
        onChangeMainTab: (tab: MainAchievementsTab) => void;
        onToggleNightMode: (next: boolean) => void | Promise<void>;
        onToggleDoNotDisturb: (next: boolean) => void | Promise<void>;
        onToggleBatterySaver: (next: boolean) => void | Promise<void>;
        onToggleMouseKeyboardMode: (next: boolean) => void | Promise<void>;
        onToggleBackButtonsGlobal: (next: boolean) => void | Promise<void>;
        onOpenGameSearch: () => void;
        onOpenMilestones: () => void;
        onSpendMainStripClaim: () => void;
        onViewSetAchievement: (achievement: AchievementRow, gameId: number) => void;
    };
};

// Ticker helpers
function tickerEventKey(event: GameTickerEvent) {
    return [
        String(event.username || ""),
        String(event.achievementId ?? ""),
        String(event.gameId ?? ""),
        String(event.occurredAt ?? "")
    ].join("|");
}

function socialHubTickerEventKey(event: SocialHubTickerEvent) {
    return [
        String(event.username || ""),
        String(event.achievementId ?? ""),
        String(event.gameId ?? ""),
        String(event.occurredAt ?? "")
    ].join("|");
}

function isTickerEventFresh(event: { occurredAt?: string | null }) {
    const occurredAt = String(event.occurredAt || "").trim();
    if (!occurredAt) {
        return false;
    }
    const normalized = occurredAt.includes("T") ? occurredAt : occurredAt.replace(" ", "T");
    const withZone = normalized.endsWith("Z") || /[+-]\d\d:?\d\d$/.test(normalized)
        ? normalized
        : `${normalized}Z`;
    const eventMs = new Date(withZone).getTime();
    if (Number.isNaN(eventMs)) {
        return false;
    }
    return Date.now() - eventMs <= GAME_TICKER_FRESHNESS_MS;
}

type TickerVariant = "just" | "recently" | "earned" | "unlocked";

const TICKER_VARIANTS: TickerVariant[] = ["just", "recently", "earned", "unlocked"];

function pickTickerVariant(): TickerVariant {
    return TICKER_VARIANTS[Math.floor(Math.random() * TICKER_VARIANTS.length)];
}

const GAME_TICKER_TEMPLATES: Record<TickerVariant, string> = {
    just: "{{user}} just unlocked {{achievement}}",
    recently: "{{user}} recently unlocked {{achievement}}",
    earned: "{{user}} earned {{achievement}}",
    unlocked: "{{user}} unlocked {{achievement}}"
};

const SOCIAL_HUB_TICKER_TEMPLATES: Record<TickerVariant, string> = {
    just: "{{user}} just unlocked {{achievement}} in {{game}}",
    recently: "{{user}} recently unlocked {{achievement}} in {{game}}",
    earned: "{{user}} earned {{achievement}} in {{game}}",
    unlocked: "{{user}} unlocked {{achievement}} in {{game}}"
};

function renderGameTickerLine(
    language: LanguageCode,
    event: GameTickerEvent,
    variant: TickerVariant
) {
    const userToken = "__TICKER_USER__";
    const achievementToken = "__TICKER_ACHIEVEMENT__";

    const text = t(language, GAME_TICKER_TEMPLATES[variant], {
        user: userToken,
        achievement: achievementToken
    });

    const username = String(event.username || "").trim();
    const achievementTitle = String(event.achievementTitle || "").trim();

    const userSpan = (
        <span style={{ fontWeight: 700 }}>
            {username}
        </span>
    );
    const achievementSpan = (
        <span style={{ color: achievementGreen, fontWeight: 800 }}>
            {`“${achievementTitle}”`}
        </span>
    );

    const pattern = /(__TICKER_(?:USER|ACHIEVEMENT)__)/g;
    return text.split(pattern).map(function pickPart(piece, index) {
        if (piece === userToken) {
            return <span key={`u:${index}`}>{userSpan}</span>;
        }
        if (piece === achievementToken) {
            return <span key={`a:${index}`}>{achievementSpan}</span>;
        }
        return piece;
    });
}

function renderSocialHubTickerLine(
    language: LanguageCode,
    event: SocialHubTickerEvent,
    variant: TickerVariant
) {
    const userToken = "__TICKER_USER__";
    const achievementToken = "__TICKER_ACHIEVEMENT__";
    const gameToken = "__TICKER_GAME__";

    const text = t(language, SOCIAL_HUB_TICKER_TEMPLATES[variant], {
        user: userToken,
        achievement: achievementToken,
        game: gameToken
    });

    const username = String(event.username || "").trim();
    const achievementTitle = String(event.achievementTitle || "").trim();
    const gameTitle = String(event.gameTitle || "").trim();

    const userSpan = (
        <span style={{ fontWeight: 700 }}>
            {username}
        </span>
    );
    const achievementSpan = (
        <span style={{ color: achievementGreen, fontWeight: 800 }}>
            {`“${achievementTitle}”`}
        </span>
    );
    const gameSpan = (
        <span style={{ color: skyBlue, fontWeight: 700 }}>
            {gameTitle}
        </span>
    );

    const pattern = /(__TICKER_(?:USER|ACHIEVEMENT|GAME)__)/g;
    return text.split(pattern).map(function pickPart(piece, index) {
        if (piece === userToken) {
            return <span key={`u:${index}`}>{userSpan}</span>;
        }
        if (piece === achievementToken) {
            return <span key={`a:${index}`}>{achievementSpan}</span>;
        }
        if (piece === gameToken) {
            return <span key={`g:${index}`}>{gameSpan}</span>;
        }
        return piece;
    });
}

function renderReminderTickerLine(
    language: LanguageCode,
    reminder: GameNoteReminderFiring
) {
    const title = String(reminder.title || "").trim();
    const rawBody = String(reminder.body || "").trim();
    const body = parseNoteTag(rawBody).body.trim();

    const prefixSpan = (
        <span style={{ color: warnAmber, fontWeight: 800 }}>
            {`${t(language, "Reminder:")} `}
        </span>
    );

    if (title && body) {
        return (
            <>
                {prefixSpan}
                <span style={{ fontWeight: 700 }}>{`${title} — `}</span>
                <span>{body}</span>
            </>
        );
    }

    return (
        <>
            {prefixSpan}
            <span>{body || title}</span>
        </>
    );
}

function reminderKey(reminder: GameNoteReminderFiring) {
    return `${reminder.noteId}|${reminder.firedAt}`;
}

function TickerCancelScope(props: {
    armed: boolean;
    onDismiss: () => void;
    children: ReactNode;
}) {
    if (!props.armed) {
        return <>{props.children}</>;
    }

    return (
        <Focusable onCancelButton={props.onDismiss}>
            {props.children}
        </Focusable>
    );
}

function MainAchievementsPage(props: MainAchievementsPageProps) {
    const {
        state: {
            view,
            language,
            buttonSpacing,
            metrics,
            friendsPayload,
            saving,
            loading,
            checkingGame,
            payload,
            viewedSetPayload,
            viewedSetError,
            trackedIds,
            notesByAchievementId,
            notesColorByAchievementId,
            error,
            achievementsResumeToken,
            showAllAchievements,
            showAllToggleMain,
            showTrackedNotesMain,
            showRichPresence,
            richPresenceExpanded,
            showPlayButton,
            showHost,
            showRetroPoints,
            showAButtonMode,
            controllerGlyphStyle,
            showSocialHubButton,
            showTrackedSetsButton,
            showOptionsButton,
            showEventsButton,
            hiddenGameButtons,
            showMilestonesButton,
            showMilestones,
            quickMenuShortcuts,
            achievementStyle,
            trackedColor,
            mainAchievementFilter,
            mainAchievementSort,
            mainAchievementAction,
            mainFilteredAchievementCount,
            socialGameTicker,
            socialHubTicker,
            showReminderTicker,
            ownUsername,
            showIcons,
            gameIconDataUri,
            gameIngameDataUri,
            gameIconCold,
            gameIngameCold,
            uiSize,
            topPadding,
            blockPadding,
            bigListThreshold,
            alwaysStaggerMounting,
            returnStaggerFrames,
            dynamicLoading,
            dynamicInitialRows,
            dynamicRowStep,
            dynamicPrefetchDistance,
            dynamicSentinelRootMargin,
            mainEntryToken,
            mainStripClaim,
            mainEntryFromView,
            showNotesDot,
            notesPendingReminderBadge,
            notificationsHasUnread,
            updateAvailable,
            mainTab,
            nightMode,
            doNotDisturb,
            batterySaver,
            mouseKeyboardMode,
            backButtonsGlobal,
            nowPlayingBody
        },
        actions: {
            goToFriends,
            onChangeRichPresenceExpanded,
            onOpenProfile,
            goToLeaderboards,
            goToOptions,
            goToAbout,
            goToUnlockHistory,
            goToGuides,
            goToTracked,
            goToTrackedSets,
            openUserAccounts,
            openSetupCatchUp,
            openUtils,
            goToSocialNews,
            goToSocialEvents,
            goToSocialNewSets,
            goToSocialSubscribed,
            goToSocialSavedComments,
            goToSocialActivity,
            openDolphinMapper,
            openCheevoCheck,
            openSmbShares,
            openFileWatcher,
            openStormbreaker,
            openMultiplayer,
            openMemories,
            openRaSite,
            onApplyMainUiPreset,
            goToGameNotes,
            onViewGameOverview,
            onOpenNotifications,
            onManualRefresh,
            onShowAllChange,
            onMainAchievementFilterChange,
            onMainAchievementSortChange,
            onMainAchievementActionChange,
            onAchievementClick,
            onAchievementTrackToggle,
            onSocialActivityClick,
            onChangeMainTab,
            onToggleNightMode,
            onToggleDoNotDisturb,
            onToggleBatterySaver,
            onToggleMouseKeyboardMode,
            onToggleBackButtonsGlobal,
            onOpenGameSearch,
            onOpenMilestones,
            onSpendMainStripClaim,
            onViewSetAchievement
        }
    } = props;
    const [landingAtMount] = useState(() => pendingLandingKey("achievements"));
    const [entryOwned] = useState(landingOwnsTop);

    // Navigation handlers
    function handleGoToTracked() {
        void goToTracked();
    }

    function handleGoToGameNotes() {
        void goToGameNotes(undefined, limited ? viewedId : undefined);
    }

    function handleManualRefresh() {
        void onManualRefresh();
    }

    function handleGoToUnlockHistory() {
        void goToUnlockHistory();
    }

    function handleGoToGuides() {
        void goToGuides();
    }

    function handleGoToLeaderboards() {
        void goToLeaderboards();
    }

    function handleAButtonClick() {
        void onMainAchievementActionChange(mainAchievementAction === "track" ? "info" : "track");
    }

    function handleFilterClick() {
        void onMainAchievementFilterChange(nextMainAchievementFilter(mainAchievementFilter));
    }

    function handleSortClick() {
        void onMainAchievementSortChange(nextAchievementSort(mainAchievementSort));
    }

    const BIG_LIST_MOUNT_DELAY_MS = 500;
    const initialAchievementCount = payload?.achievements?.length ?? 0;
    const effectiveShowAll = showAllToggleMain ? showAllAchievements : true;
    const shouldDeferList =
        alwaysStaggerMounting || (effectiveShowAll && initialAchievementCount > bigListThreshold);

    // Page state
    const [listMounted, setListMounted] = useState<boolean>(!shouldDeferList || landingAtMount !== null);
    const [, setResumeMountReadyToken] = useState(0);
    const lastResumeTokenRef = useRef(achievementsResumeToken);

    const [focusedQuickAction, setFocusedQuickAction] = useState<QuickActionId | null>(null);
    const [focusedMainTab, setFocusedMainTab] = useState<MainAchievementsTab | null>(null);
    const [hoveredQuickAction, setHoveredQuickAction] = useState<QuickActionId | null>(null);

    const quickGuide = useQuickGuide();
    const [focusedStripButton, setFocusedStripButton] =
        useState<StripButtonId | null>(null);
    const [hoveredStripButton, setHoveredStripButton] =
        useState<StripButtonId | null>(null);

    const [quickMenuExpanded, setQuickMenuExpanded] = useState(false);
    const [scanSnapshot, setScanSnapshot] = useState<ScanSnapshot | null>(null);
    useSetupCatchUp({
        onMain: view === "achievements",
        loading,
        checkingGame,
        layout: showSocialHubButton && showTrackedSetsButton ? "default" : "compact",
        open: openSetupCatchUp
    });
    const quickMenuNavRef = useRef(null) as NavAxisRef;
    const tabBodyRef = useRef<HTMLDivElement | null>(null);
    const [heldBodyHeight, setHeldBodyHeight] = useState<number | null>(null);
    const releaseHeldBodyHeightRef = useRef<(() => void) | null>(null);
    const quickMenuButtonNavRef = useRef<any>(null);

    const entryFromComparePicker = mainEntryToken > 0 && mainEntryFromView === "comparePicker";
    const entryFromNavigation = mainEntryToken > 0 && !entryFromComparePicker;

    function collapseQuickMenuToHamburger() {
        playOkSound();
        quickMenuButtonNavRef.current?.TakeFocus(true);
        setQuickMenuExpanded(false);
    }

    const [tickerEvent, setTickerEvent] = useState<GameTickerEvent | null>(null);
    const [tickerVariant, setTickerVariant] = useState<TickerVariant>("just");
    const tickerClearedRef = useRef<string | null>(null);

    const [socialHubTickerEvent, setSocialHubTickerEvent] = useState<SocialHubTickerEvent | null>(null);
    const [socialHubTickerVariant, setSocialHubTickerVariant] = useState<TickerVariant>("just");
    const socialHubTickerClearedRef = useRef<string | null>(null);

    const [reminderEvent, setReminderEvent] = useState<GameNoteReminderFiring | null>(null);
    const reminderAckedRef = useRef<string | null>(null);
    const reminderAskRef = useRef<{ key: string; ids: string } | null>(null);

    const waitingForResumePaint =
        returnStaggerFrames > 0 && achievementsResumeToken !== lastResumeTokenRef.current;

    const [landingOpenKey, setLandingOpenKey] = useState<string | null>(null);
    const [, setLandingOpenHeld] = useState(0);
    const [bodySettledFor, setBodySettledFor] = useState<NowPlayingSubView | null>(null);
    const bodyWindowsRef = useRef<LandingWindows | null>(null);
    const hamburgerDisabled = saving || loading;
    const nonRa = isNonRaGame(payload?.gameId);
    const shownTab = nonRa ? "achievements" : mainTab;
    const mainDefaultKey = !hamburgerDisabled ? "action:quickmenu" : nonRa ? "main:currentgame:overview" : `main:tab:${mainTab}`;

    // Set strip
    const runningId = payload?.gameId ?? null;
    const { sets, ready: setsReady } = useGameSets(runningId, view === "achievements");
    const stripShown = sets.length > 1;
    const reminderSetIds = stripShown ? sets.map((set) => set.gameId).join(",") : "";
    const mainViewed = useMainViewedSet(runningId);
    const limited = mainViewed != null && sets.some((set) => set.gameId === mainViewed.gameId);
    const viewedId = limited ? mainViewed.gameId : runningId;
    const heldSetPayloadRef = useRef<Payload | null>(null);
    const viewedReady = limited ? (viewedSetPayload?.gameId === viewedId ? viewedSetPayload : null) : payload;
    const heldSetPayload = heldSetPayloadRef.current;
    const savedSet = useSetPreload(sets, "", view === "achievements", viewedReady);
    const quickSet = limited && viewedReady == null ? savedSet(viewedId) : null;
    const shownPayload = viewedReady
        ?? quickSet
        ?? (heldSetPayload && sets.some((set) => set.gameId === heldSetPayload.gameId) ? heldSetPayload : payload);
    if (viewedReady) {
        heldSetPayloadRef.current = viewedReady;
    }
    const setShown = limited && shownPayload != null;
    const setTracking = useSetTracking(setShown ? shownPayload : null, view === "achievements" && setShown);
    const shownTrackedIds = setShown ? setTracking.trackedIds : trackedIds;
    const reminderDots = useSetReminderDots(sets, view === "achievements" && showNotesDot);
    const notesDot = stripShown ? Boolean(reminderDots[String(viewedId)]) : notesPendingReminderBadge;

    useEffect(() => {
        if (setsReady && mainViewed != null && !sets.some((set) => set.gameId === mainViewed.gameId)) {
            viewMainSet(null);
        }
    }, [setsReady, mainViewed, sets]);

    const { iconDataUri: setIconDataUri, cold: setIconCold } = useResilientGameIcon(
        limited ? viewedId : null,
        limited ? sets.find((set) => set.gameId === viewedId)?.imageIcon ?? null : null,
        "main set icon"
    );
    const [setIngameDataUri, setSetIngameDataUri] = useState<string | null>(null);
    const viewedLoaded = viewedReady != null;
    const viewedIngame = viewedReady?.imageIngame;
    const heldSetIconRef = useRef<string | null>(null);
    if (setIconDataUri) {
        heldSetIconRef.current = setIconDataUri;
    }
    useEffect(() => {
        if (!limited || viewedId == null || !showIcons) {
            return;
        }
        const cached = getCachedGameImageDataUri(viewedId, "ingame");
        if (cached) {
            setSetIngameDataUri(cached);
        }
        if (!viewedLoaded) {
            return;
        }
        let canceled = false;
        void (async () => {
            try {
                const result = await getGameImageCached(viewedId, "ingame", viewedIngame ?? null);
                if (!canceled) {
                    setSetIngameDataUri(result?.dataUri ?? null);
                }
            }
            catch (e) {
                logError(`main set ingame ${viewedId}`, e);
            }
        })();
        return () => {
            canceled = true;
        };
    }, [limited, viewedId, showIcons, viewedLoaded, viewedIngame]);
    const artIconDataUri = limited ? setIconDataUri ?? heldSetIconRef.current ?? gameIconDataUri : gameIconDataUri;
    const artIngameDataUri = limited ? setIngameDataUri ?? gameIngameDataUri : gameIngameDataUri;
    const listPayload = shownPayload ?? payload;
    const setFailed = limited && viewedReady == null && viewedSetError != null;

    function viewSet(set: GameSetRow) {
        if (runningId == null) {
            return;
        }
        viewMainSet(set.gameId === runningId ? null : { runningId, gameId: set.gameId });
    }

    const play = useGamePlayController({
        gameId: viewedId,
        coreGameId: sets[0]?.gameId ?? runningId,
        sets,
        setsReady,
        title: shownPayload?.title ?? "",
        consoleName: shownPayload?.consoleName ?? null,
        isActive: view === "achievements" && showPlayButton,
        language,
        openMultiplayer,
        showHost: showHost && !nonRa
    });
    usePageLanding({
        view: "achievements",
        active: view === "achievements",
        subject: payload?.gameId,
        tabPath: nonRa ? [] : [mainTab],
        defaultKey: mainDefaultKey,
        ready: (payload != null || !loading) && (setsReady || runningId == null) && (!limited || viewedReady != null || setFailed)
            && (nonRa || (shownTab === "achievements" ? listMounted && !waitingForResumePaint : bodySettledFor === shownTab)),
        restoreTabPath: (tabs) => {
            const tab = MAIN_TABS.find((entry) => entry.value === tabs[0]);
            if (!tab || tab.value === mainTab) {
                return false;
            }
            onChangeMainTab(tab.value);
            return true;
        },
        holds: (key) => (shownTab === "achievements"
            ? key.startsWith("achievement:") && Boolean(shownPayload?.achievements?.some((achievement) => `achievement:${achievement.id}` === key))
            : Boolean(bodyWindowsRef.current?.holds(key))),
        open: (key) => {
            if (shownTab === "achievements") {
                setLandingOpenKey(key);
            }
            else {
                bodyWindowsRef.current?.open(key);
            }
        },
        ownLanding: {
            pending: Boolean(nowPlayingBody.restorePending) && shownTab === "comments",
            settled: !nowPlayingBody.holdCommentsBody
                && ((nowPlayingBody.commentsCardClaim ?? nowPlayingBody.commentsPostClaim)?.token ?? 0) > 0
                && !(nowPlayingBody.commentsCardClaim ?? nowPlayingBody.commentsPostClaim)?.armed
        }
    });

    const visibleQuickActions = QUICK_ACTIONS.filter((action) => !hiddenGameButtons.some((id) => id === action.id)
        && !(nonRa && RA_QUICK_ACTIONS.includes(action.id)));
    const gridByPosition = visibleQuickActions.length < QUICK_ACTIONS.length;

    // Quick action handlers
    function handleQuickActionClick(id: QuickActionId) {
        if (id === "tracked") {
            handleGoToTracked();
            return;
        }

        if (id === "notes") {
            handleGoToGameNotes();
            return;
        }

        if (id === "guides") {
            handleGoToGuides();
            return;
        }

        if (id === "history") {
            handleGoToUnlockHistory();
            return;
        }

        if (id === "leaderboards") {
            handleGoToLeaderboards();
            return;
        }

        if (id === "memories") {
            void openMemories();
            return;
        }
    }

    function handleMainTabFocus(value: MainAchievementsTab) {
        setFocusedMainTab(value);
    }

    function handleMainTabBlur(value: MainAchievementsTab) {
        setFocusedMainTab((current) => {
            if (current !== value) {
                return current;
            }

            return null;
        });
    }

    function previewedQuickActionLabel(): string {
        const id = hoveredQuickAction ?? focusedQuickAction;
        const action = QUICK_ACTIONS.find((candidate) => candidate.id === id);
        if (!action) {
            return "\u00a0";
        }
        if (action.id === "tracked") {
            return t(language, "Tracked ({{count}})", { count: shownTrackedIds.length });
        }
        return t(language, action.labelKey);
    }

    function handleQuickActionFocus(id: QuickActionId) {
        setFocusedQuickAction(id);
    }

    function handleQuickActionBlur(id: QuickActionId) {
        setFocusedQuickAction((current) => {
            if (current !== id) {
                return current;
            }

            return null;
        });
    }

    function handleQuickActionHover(id: QuickActionId) {
        if (loading || saving) {
            return;
        }

        setHoveredQuickAction(id);
    }

    function handleQuickActionUnhover(id: QuickActionId) {
        setHoveredQuickAction((current) => {
            if (current !== id) {
                return current;
            }

            return null;
        });
    }

    const previewStripButton = hoveredStripButton ?? focusedStripButton;

    function hoverStripButton(id: StripButtonId) {
        if (saving || loading) {
            return;
        }

        setHoveredStripButton(id);
    }

    function unhoverStripButton(id: StripButtonId) {
        setHoveredStripButton((current) => current === id ? null : current);
    }

    function focusStripButton(id: StripButtonId) {
        setFocusedStripButton(id);
    }

    function focusDrawerButton(id: StripButtonId) {
        forgetNavAxisMemory(quickMenuNavRef);
        focusStripButton(id);
    }

    function blurStripButton(id: StripButtonId) {
        setFocusedStripButton((current) => current === id ? null : current);
    }

    const focusedTopRowEntry = QUICK_MENU_TOP_ROW.find((entry) => entry.id === previewStripButton) || null;
    const focusedBottomRowEntry = QUICK_MENU_BOTTOM_ROW.find((entry) => entry.id === previewStripButton) || null;
    const focusedShortcut = QUICK_MENU_SHORTCUTS.find((entry) => entry.id === previewStripButton) || null;
    const pinnedShortcuts = QUICK_MENU_SHORTCUTS.filter((entry) => quickMenuShortcuts.includes(entry.id));
    const pillRows = [pinnedShortcuts.slice(0, 4), pinnedShortcuts.slice(4, 8)].filter((row) => row.length > 0);
    const lowerRowShortcut = pinnedShortcuts.slice(4).find((entry) => entry.id === previewStripButton) ?? null;

    const gamepadCardActions = !mouseKeyboardMode;

    const pillLabelKey = previewStripButton === "dnd" ? "Do Not Disturb"
        : previewStripButton === "nightmode" ? "Night Mode"
            : previewStripButton === "batterysaver" ? "Standby"
                : previewStripButton === "backbuttons" ? "Global Buttons"
                    : previewStripButton === "mkmode" ? "Mouse & Keyboard Mode"
                        : null;
    const topRowMenuLabel = pillLabelKey
        ? t(language, pillLabelKey)
        : (focusedTopRowEntry ? t(language, focusedTopRowEntry.labelKey) : "");
    const bottomRowMenuLabel = previewStripButton === "refresh"
        ? t(language, "Refresh")
        : focusedShortcut && !lowerRowShortcut
            ? t(language, focusedShortcut.labelKey)
            : (focusedBottomRowEntry ? t(language, focusedBottomRowEntry.labelKey) : "");
    const lowerRowMenuLabel = lowerRowShortcut ? t(language, lowerRowShortcut.labelKey) : "";

    // Quick menu rendering
    function renderQuickMenuCaption(label: string, marginTop: string, marginBottom = "2px") {
        return (
            <div
                style={{
                    ...smallTextStyle(),
                    fontWeight: 700,
                    minHeight: "17px",
                    marginTop,
                    marginBottom,
                    textAlign: "center",
                    whiteSpace: "nowrap",
                    opacity: label ? 0.95 : 0
                }}
            >
                {label}
            </div>
        );
    }

    function renderStatePill(
        id: Extract<StripButtonId, "dnd" | "nightmode" | "batterysaver" | "backbuttons" | "mkmode">,
        icon: ReactNode,
        on: boolean,
        onToggle: (nextValue: boolean) => void | Promise<void>
    ) {
        const previewed = previewStripButton === id;
        return (
            <FocusTarget
                focusKey={`action:${id}`}
                onMouseEnter={() => hoverStripButton(id)}
                onMouseLeave={() => unhoverStripButton(id)}
                style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center"
                }}
            >
                <DialogButton
                    onClick={() => { void onToggle(!on); }}
                    onGamepadFocus={() => focusDrawerButton(id)}
                    onGamepadBlur={() => blurStripButton(id)}
                    disabled={saving || loading}
                    style={{
                        minWidth: 0,
                        width: "36px",
                        height: "36px",
                        padding: "2px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        borderRadius: "50%",
                        background: on ? skyBlue : undefined,
                        opacity: on || previewed ? 1 : 0.82,
                        boxShadow: previewed
                            ? "0 0 0 2px rgba(255,255,255,0.55), 0 2px 8px rgba(0,0,0,0.35)"
                            : undefined
                    }}
                >
                    {icon}
                </DialogButton>
            </FocusTarget>
        );
    }

    function pressShortcut(id: QuickMenuShortcut) {
        if (id === "uiDefault") {
            void onApplyMainUiPreset("default");
            return;
        }
        if (id === "uiCompact") {
            void onApplyMainUiPreset("compact");
            return;
        }
        if (id === "playTogether") {
            rememberMultiplayerPage("play");
            openMultiplayer();
            return;
        }

        setQuickMenuExpanded(false);
        if (id === "dolphinMapper") {
            void openDolphinMapper();
            return;
        }
        if (id === "cheevoCheck") {
            void openCheevoCheck();
            return;
        }
        if (id === "smbShares") {
            void openSmbShares();
            return;
        }
        if (id === "fileWatcher") {
            void openFileWatcher();
            return;
        }
        if (id === "stormbreaker") {
            openStormbreaker();
            return;
        }
        if (id === "memories") {
            void openMemories();
            return;
        }
        if (id === "calculator") {
            openCalculatorModal(language);
            return;
        }
        if (id === "browser") {
            openBrowserModal(language);
            return;
        }
        if (id === "socialActivity") {
            void goToSocialActivity();
            return;
        }
        if (id === "mapShortcuts") {
            void goToOptions(MAP_SHORTCUTS_FOCUS_KEY);
            return;
        }
        if (id === "visitRa") {
            void openRaSite();
        }
    }

    function renderShortcutPill(entry: { id: QuickMenuShortcut; labelKey: string }) {
        const Icon = QUICK_MENU_SHORTCUT_ICONS[entry.id];
        const previewed = previewStripButton === entry.id;
        return (
            <FocusTarget
                key={entry.id}
                focusKey={`action:${entry.id}`}
                onMouseEnter={() => hoverStripButton(entry.id)}
                onMouseLeave={() => unhoverStripButton(entry.id)}
                style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center"
                }}
            >
                <DialogButton
                    onClick={() => pressShortcut(entry.id)}
                    onGamepadFocus={() => focusDrawerButton(entry.id)}
                    onGamepadBlur={() => blurStripButton(entry.id)}
                    disabled={saving || loading}
                    style={{
                        minWidth: 0,
                        width: "58px",
                        height: "36px",
                        padding: "2px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        borderRadius: "999px",
                        opacity: previewed ? 1 : 0.82,
                        boxShadow: previewed
                            ? "0 0 0 2px rgba(255,255,255,0.55), 0 2px 8px rgba(0,0,0,0.35)"
                            : undefined
                    }}
                >
                    <Icon size={18} />
                </DialogButton>
            </FocusTarget>
        );
    }

    function renderQuickMenuTile(entry: QuickMenuEntry, rowTopMargin?: string) {
        const Icon = entry.Icon;
        const focused = previewStripButton === entry.id;
        return (
            <FocusTarget
                key={entry.focusKey}
                focusKey={entry.focusKey}
                onMouseEnter={() => hoverStripButton(entry.id)}
                onMouseLeave={() => unhoverStripButton(entry.id)}
                style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    marginTop: rowTopMargin,
                    position: "relative"
                }}
            >
                <DialogButton
                    onClick={() => {
                        if (entry.id === "useraccounts") {
                            setQuickMenuExpanded(false);
                            void openUserAccounts();
                            return;
                        }
                        if (entry.id === "utilities") {
                            setQuickMenuExpanded(false);
                            void openUtils();
                            return;
                        }
                        if (entry.id === "trackedsets") {
                            setQuickMenuExpanded(false);
                            void goToTrackedSets();
                            return;
                        }
                        if (entry.id === "socialhub") {
                            setQuickMenuExpanded(false);
                            void goToFriends();
                            return;
                        }
                        if (entry.id === "options") {
                            setQuickMenuExpanded(false);
                            void goToOptions();
                            return;
                        }
                        if (entry.id === "about") {
                            setQuickMenuExpanded(false);
                            void goToAbout();
                            return;
                        }
                        if (entry.id === "news") {
                            setQuickMenuExpanded(false);
                            void goToSocialNews();
                            return;
                        }
                        if (entry.id === "events") {
                            setQuickMenuExpanded(false);
                            void goToSocialEvents();
                            return;
                        }
                        if (entry.id === "newsets") {
                            setQuickMenuExpanded(false);
                            void goToSocialNewSets();
                            return;
                        }
                        if (entry.id === "subscribeddiscussions") {
                            setQuickMenuExpanded(false);
                            void goToSocialSubscribed();
                            return;
                        }
                        if (entry.id === "savedcomments") {
                            setQuickMenuExpanded(false);
                            void goToSocialSavedComments();
                            return;
                        }
                    }}
                    onGamepadFocus={() => focusDrawerButton(entry.id)}
                    onGamepadBlur={() => blurStripButton(entry.id)}
                    disabled={saving || loading}
                    style={{
                        minWidth: 0,
                        width: "36px",
                        height: "36px",
                        padding: "2px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        opacity: focused ? 1 : 0.82,
                        boxShadow: focused
                            ? "0 0 0 2px rgba(255,255,255,0.55), 0 2px 8px rgba(0,0,0,0.35)"
                            : undefined
                    }}
                >
                    <Icon size={20} />
                </DialogButton>
                {entry.id === "about" && updateAvailable && (
                    <div
                        className="da-notes-dot"
                        style={{
                            position: "absolute",
                            top: "-2px",
                            right: "-2px",
                            width: "8px",
                            height: "8px",
                            borderRadius: "50%",
                            background: warnAmber,
                            boxShadow: "0 0 0 1px rgba(0,0,0,0.4)",
                            animation: NOTES_DOT_PULSE
                        }}
                    >
                        <style>{NOTES_DOT_KEYFRAMES}</style>
                    </div>
                )}
            </FocusTarget>
        );
    }

    // Mount timing helpers
    function waitFrames(frameCount: number, callback: () => void): () => void {
        let cancelled = false;
        let frameId = 0;

        function step(framesLeft: number): void {
            if (cancelled) {
                return;
            }

            if (framesLeft <= 0) {
                callback();
                return;
            }

            frameId = requestAnimationFrame(function onFrame() {
                step(framesLeft - 1);
            });
        }

        step(frameCount);

        return function cancelWait(): void {
            cancelled = true;

            if (frameId !== 0) {
                cancelAnimationFrame(frameId);
            }
        };
    }

    function holdBodyHeightThroughTabChange(nextTab: MainAchievementsTab) {
        if (nextTab === mainTab) {
            return;
        }

        const height = tabBodyRef.current?.offsetHeight ?? 0;
        if (height <= 0) {
            return;
        }

        releaseHeldBodyHeightRef.current?.();
        setHeldBodyHeight(height);
        releaseHeldBodyHeightRef.current = waitFrames(6, () => {
            releaseHeldBodyHeightRef.current = null;
            setHeldBodyHeight(null);
        });
    }

    // Effects
    useEffect(() => {
        return () => {
            releaseHeldBodyHeightRef.current?.();
            releaseHeldBodyHeightRef.current = null;
        };
    }, []);

    useEffect(() => {
        if (listMounted) {
            return;
        }
        const timeoutId = window.setTimeout(() => {
            setListMounted(true);
        }, BIG_LIST_MOUNT_DELAY_MS);
        return () => {
            window.clearTimeout(timeoutId);
        };
    }, [listMounted]);

    useEffect(function allowListMountAfterResumePaint() {
        if (achievementsResumeToken === lastResumeTokenRef.current) {
            return;
        }

        if (returnStaggerFrames <= 0) {
            lastResumeTokenRef.current = achievementsResumeToken;
            return;
        }

        return waitFrames(returnStaggerFrames, function finishResumePaint() {
            lastResumeTokenRef.current = achievementsResumeToken;
            setResumeMountReadyToken(function bumpToken(current) {
                return current + 1;
            });
        });
    }, [achievementsResumeToken, returnStaggerFrames]);

    useEffect(() => {
        if (view === "achievements") {
            setFocusedQuickAction(null);
        }
    }, [view]);

    useEffect(() => {
        if (nonRa) {
            setFocusedMainTab(null);
            setHoveredQuickAction(null);
        }
    }, [nonRa]);

    useEffect(() => {
        if (!socialGameTicker) {
            setTickerEvent(null);
            return;
        }
        if (view !== "achievements") {
            setTickerEvent(null);
            return;
        }
        if (!payload?.gameId) {
            return;
        }
        if (nonRa) {
            setTickerEvent(null);
            return;
        }

        let cancelled = false;
        async function loadTickerEvent() {
            try {
                const result = await getGameTickerEvent();
                if (cancelled) {
                    return;
                }
                const event = result?.event ?? null;
                if (!event) {
                    setTickerEvent(null);
                    return;
                }

                if ((event.coreGameId ?? event.gameId) !== payload?.gameId) {
                    setTickerEvent(null);
                    return;
                }
                const ownKey = ownUsername.trim().toLowerCase();
                const eventKey = String(event.username || "").trim().toLowerCase();
                if (!eventKey || eventKey === ownKey) {
                    setTickerEvent(null);
                    return;
                }
                if (!isTickerEventFresh(event)) {
                    setTickerEvent(null);
                    return;
                }

                if (tickerClearedRef.current === tickerEventKey(event)) {
                    setTickerEvent(null);
                    return;
                }

                setTickerEvent(event);
                setTickerVariant(pickTickerVariant());
            }
            catch {
                if (!cancelled) {
                    setTickerEvent(null);
                }
            }
        }

        void loadTickerEvent();
        return () => {
            cancelled = true;
        };
    }, [socialGameTicker, view, payload?.gameId, ownUsername, achievementsResumeToken]);

    useEffect(() => {
        if (!tickerEvent) {
            return;
        }
        const eventKey = tickerEventKey(tickerEvent);
        if (tickerClearedRef.current === eventKey) {
            return;
        }
        tickerClearedRef.current = eventKey;
        void clearGameTickerEvent().catch(function ignoreClearFailure() {
        });
    }, [tickerEvent]);

    useEffect(() => {
        if (!socialHubTicker) {
            setSocialHubTickerEvent(null);
            return;
        }
        if (view !== "achievements") {
            setSocialHubTickerEvent(null);
            return;
        }

        let cancelled = false;
        async function loadSocialHubEvent() {
            try {
                const result = await getSocialHubTickerEvent();
                if (cancelled) {
                    return;
                }
                const event = result?.event ?? null;
                if (!event) {
                    setSocialHubTickerEvent(null);
                    return;
                }

                const currentGameId = payload?.gameId;
                if (currentGameId != null && event.gameId === currentGameId) {
                    setSocialHubTickerEvent(null);
                    return;
                }
                const ownKey = ownUsername.trim().toLowerCase();
                const eventKey = String(event.username || "").trim().toLowerCase();
                if (!eventKey || eventKey === ownKey) {
                    setSocialHubTickerEvent(null);
                    return;
                }
                if (!isTickerEventFresh(event)) {
                    setSocialHubTickerEvent(null);
                    return;
                }

                if (socialHubTickerClearedRef.current === socialHubTickerEventKey(event)) {
                    setSocialHubTickerEvent(null);
                    return;
                }

                setSocialHubTickerEvent(event);
                setSocialHubTickerVariant(pickTickerVariant());
            }
            catch {
                if (!cancelled) {
                    setSocialHubTickerEvent(null);
                }
            }
        }

        void loadSocialHubEvent();
        return () => {
            cancelled = true;
        };
    }, [socialHubTicker, view, payload?.gameId, ownUsername, achievementsResumeToken]);

    useEffect(() => {
        if (!socialHubTickerEvent) {
            return;
        }
        const eventKey = socialHubTickerEventKey(socialHubTickerEvent);
        if (socialHubTickerClearedRef.current === eventKey) {
            return;
        }
        socialHubTickerClearedRef.current = eventKey;
        void clearSocialHubTickerEvent().catch(function ignoreClearFailure() {
        });
    }, [socialHubTickerEvent]);

    useEffect(() => {
        if (view !== "achievements") {
            setReminderEvent(null);
            return;
        }
        if (!payload?.gameId) {
            setReminderEvent(null);
            return;
        }

        if (!setsReady) {
            setReminderEvent(null);
            return;
        }
        const ids = reminderSetIds ? reminderSetIds.split(",").map(Number) : [payload.gameId];
        const askKey = `${view}|${payload.gameId}|${achievementsResumeToken}`;
        const stripOnly = reminderAskRef.current?.key === askKey && reminderAskRef.current.ids !== reminderSetIds;
        reminderAskRef.current = { key: askKey, ids: reminderSetIds };
        let cancelled = false;
        async function loadPendingReminder() {
            try {
                const results = await Promise.all(ids.map((id) => getPendingGameNoteReminders(id)));
                if (cancelled) {
                    return;
                }
                const reminders = results.flatMap((result) => result?.reminders ?? [])
                    .sort((a, b) => (a.firedAt ?? 0) - (b.firedAt ?? 0));
                if (reminders.length === 0) {
                    if (!stripOnly) {
                        setReminderEvent(null);
                    }
                    return;
                }

                const head = reminders[0];

                if (reminderAckedRef.current === reminderKey(head)) {
                    if (!stripOnly) {
                        setReminderEvent(null);
                    }
                    return;
                }

                setReminderEvent((shown) => (stripOnly && shown ? shown : head));
            }
            catch {
                if (!cancelled && !stripOnly) {
                    setReminderEvent(null);
                }
            }
        }

        void loadPendingReminder();
        return () => {
            cancelled = true;
        };
    }, [view, payload?.gameId, achievementsResumeToken, setsReady, reminderSetIds]);

    useEffect(() => {
        if (!reminderEvent) {
            return;
        }
        const key = reminderKey(reminderEvent);
        if (reminderAckedRef.current === key) {
            return;
        }
        reminderAckedRef.current = key;
        void ackGameNoteReminders(reminderEvent.gameId, [reminderEvent.noteId]).catch(
            function ignoreAckFailure() {
            }
        );
    }, [reminderEvent]);

    useEffect(() => {
        const panel = quickAccessWindow()?.document;
        if (!panel) {
            return;
        }
        function onVisibilityChange() {
            if (panel?.visibilityState !== "hidden") {
                return;
            }
            setTickerEvent(null);
            setSocialHubTickerEvent(null);
            setReminderEvent(null);
        }

        panel.addEventListener("visibilitychange", onVisibilityChange);
        return () => {
            panel.removeEventListener("visibilitychange", onVisibilityChange);
        };
    }, []);

    const roomRole = useMultiplayerRoomRole();
    const inRoom = roomRole !== null;
    const hotspotOn = useHotspotOn();

    if (view !== "achievements") {
        return null;
    }

    const buttonOuterStyle = regularButtonSpacingStyle(buttonSpacing);

    // Ticker handlers
    function syntheticTickerEvent(event: SocialHubTickerEvent): SocialActivityEvent {
        return {
            id: `ticker:${event.username}:${event.achievementId ?? "noach"}`,
            username: event.username,
            kind: "achievementUnlocked",
            gameId: event.gameId ?? null,
            gameTitle: event.gameTitle ?? null,
            achievementId: event.achievementId ?? null,
            achievementTitle: event.achievementTitle,
            achievementIcon: event.achievementIcon ?? null,
            achievementDescription: event.achievementDescription ?? null,
            points: event.points ?? null,
            trueRatio: event.trueRatio ?? null,
            hardcore: event.hardcore,
            timestamp: event.occurredAt ?? null,
            discoveredAt: event.discoveredAt ?? new Date().toISOString(),
            isFavorite: false
        };
    }

    function handleTickerClick() {
        if (reminderEvent && showReminderTicker) {
            void goToGameNotes(undefined, reminderEvent.gameId !== payload?.gameId ? reminderEvent.gameId : undefined);
            return;
        }
        if (!socialHubTickerEvent) {
            return;
        }
        void onSocialActivityClick(
            syntheticTickerEvent(socialHubTickerEvent),
            gamepadCardActions ? "achievement" : undefined
        );
    }

    function handleTickerButtonDown(evt: { detail?: { button?: number } }) {
        if (!gamepadCardActions || !socialHubTickerEvent || showReminderInTicker) {
            return;
        }
        const button = evt?.detail?.button;
        if (button === BUTTON_SECONDARY) {
            playOkSound();
            void onSocialActivityClick(syntheticTickerEvent(socialHubTickerEvent), "game");
            return;
        }
        if (button === BUTTON_OPTIONS) {
            playOkSound();
            void onSocialActivityClick(syntheticTickerEvent(socialHubTickerEvent), "profile");
        }
    }

    function dismissTicker() {
        playOkSound();
        quickMenuButtonNavRef.current?.TakeFocus(true);
        if (showReminderInTicker) {
            setReminderEvent(null);
        }
        else {
            setSocialHubTickerEvent(null);
        }
    }

    const showReminderInTicker = reminderEvent !== null && showReminderTicker;

    const tickerVisible = showReminderInTicker || Boolean(socialHubTickerEvent);

    const showGameArtRow = Boolean(artIconDataUri || artIngameDataUri)
        || (showIcons && Boolean(shownPayload?.imageIcon || shownPayload?.imageIngame));

    // Header buttons
    const profileButton = (
        <FocusTarget
            focusKey="action:profilestrip"
            onMouseEnter={() => hoverStripButton("profile")}
            onMouseLeave={() => unhoverStripButton("profile")}
            style={{ position: "relative" }}
        >
            <DialogButton
                onClick={onOpenProfile}
                onGamepadFocus={() => focusStripButton("profile")}
                onGamepadBlur={() => blurStripButton("profile")}
                disabled={saving || loading}
                style={{
                    minWidth: 0,
                    width: "36px",
                    height: "36px",
                    padding: "2px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: "50%",
                    scrollMarginTop: `${FIRST_FOCUSABLE_SCROLL_MARGIN_PX}px`,
                    opacity: previewStripButton === "profile" ? 1 : 0.82,
                    boxShadow: previewStripButton === "profile"
                        ? "0 0 0 2px rgba(255,255,255,0.55), 0 2px 8px rgba(0,0,0,0.35)"
                        : undefined
                }}
            >
                <UserAvatar
                    username={ownUsername}
                    size={28}
                    fontSize={13}
                />
            </DialogButton>
        </FocusTarget>
    );

    const quickMenuButton = (
        <FocusClaim
            token={mainStripClaim?.token ?? 0}
            armed={Boolean(mainStripClaim?.armed)}
            onSpent={onSpendMainStripClaim}
        >
            <FocusTarget
                focusKey="action:quickmenu"
                onMouseEnter={() => hoverStripButton("quickmenu")}
                onMouseLeave={() => unhoverStripButton("quickmenu")}
                style={{ position: "relative" }}
            >
                <DialogButton
                    onClick={() => {
                        if (quickMenuExpanded) {
                            setQuickMenuExpanded(false);
                            return;
                        }
                        recordMilestoneEvent("quick_menu_open");
                        void readScanStatus().then((snapshot) => {
                            setScanSnapshot(snapshot);
                            setQuickMenuExpanded(true);
                        });
                    }}
                    navRef={quickMenuButtonNavRef}
                    onGamepadFocus={() => focusStripButton("quickmenu")}
                    onGamepadBlur={() => blurStripButton("quickmenu")}
                    preferredFocus={true}
                    disabled={saving || loading}
                    style={{
                        minWidth: 0,
                        width: "36px",
                        height: "36px",
                        padding: "2px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        scrollMarginTop: `${FIRST_FOCUSABLE_SCROLL_MARGIN_PX}px`,
                        opacity: previewStripButton === "quickmenu" ? 1 : 0.82,
                        boxShadow: previewStripButton === "quickmenu"
                            ? "0 0 0 2px rgba(255,255,255,0.55), 0 2px 8px rgba(0,0,0,0.35)"
                            : undefined
                    }}
                >
                    <QuickMenuIcon size={18} />
                </DialogButton>
            </FocusTarget>
        </FocusClaim>
    );

    const notificationsButton = (
        <FocusTarget
            focusKey="action:notifications"
            onMouseEnter={() => hoverStripButton("notifications")}
            onMouseLeave={() => unhoverStripButton("notifications")}
            style={{ position: "relative" }}
        >
            <DialogButton
                onClick={() => {
                    onOpenNotifications();
                }}
                onGamepadFocus={() => focusStripButton("notifications")}
                onGamepadBlur={() => blurStripButton("notifications")}
                disabled={saving || loading}
                style={{
                    minWidth: 0,
                    width: "36px",
                    height: "36px",
                    padding: "2px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    scrollMarginTop: `${FIRST_FOCUSABLE_SCROLL_MARGIN_PX}px`,
                    opacity: previewStripButton === "notifications" ? 1 : 0.82,
                    color: inRoom ? achievementGreen : hotspotOn ? skyBlue : undefined,
                    boxShadow: previewStripButton === "notifications"
                        ? "0 0 0 2px rgba(255,255,255,0.55), 0 2px 8px rgba(0,0,0,0.35)"
                        : undefined
                }}
            >
                {doNotDisturb ? <BellSlashIcon size={18} /> : <BellIcon size={18} />}
            </DialogButton>
            {notificationsHasUnread && (
                <div
                    className="da-notes-dot"
                    style={{
                        position: "absolute",
                        top: "-4px",
                        right: "-4px",
                        width: "8px",
                        height: "8px",
                        borderRadius: "50%",
                        background: warnAmber,
                        boxShadow: "0 0 0 1px rgba(0,0,0,0.4)",
                        animation: NOTES_DOT_PULSE
                    }}
                >
                    <style>{NOTES_DOT_KEYFRAMES}</style>
                </div>
            )}
        </FocusTarget>
    );

    const iconRow = (
        <Focusable
            key={`iconrow:${mainEntryToken}`}
            flow-children="row"
            navEntryPreferPosition={NAV_ENTER_PREFERRED_CHILD}
            resetNavOnEntry={true}
            autoFocus={(entryFromNavigation && !entryOwned) || undefined}
            style={{ display: "flex", gap: "6px" }}
        >
            {profileButton}
            {quickMenuButton}
            {notificationsButton}
        </Focusable>
    );

    const headerIconRow = quickGuide.visible ? (
        <QuickGuideColumn>
            <FocusTarget
                focusKey="action:quickguide"
                onMouseEnter={() => hoverStripButton("quickguide")}
                onMouseLeave={() => unhoverStripButton("quickguide")}
                style={{ display: "flex", justifyContent: "flex-end" }}
            >
                <div style={{ display: "flex", width: "78px" }}>
                    <QuickGuidePin
                        onPress={quickGuide.onPress}
                        onGamepadFocus={() => focusStripButton("quickguide")}
                        onGamepadBlur={() => blurStripButton("quickguide")}
                        disabled={saving || loading}
                        previewed={previewStripButton === "quickguide"}
                    />
                </div>
            </FocusTarget>
            {iconRow}
        </QuickGuideColumn>
    ) : iconRow;

    // Render
    return (
        <>
            <PanelSection>
                <div
                    style={{
                        display: "flex",
                        alignItems: "flex-end",
                        justifyContent: "space-between",
                        width: "100%",
                        ...buttonOuterStyle
                    }}
                >
                    <div
                        style={{
                            textTransform: headerCase(),
                            fontWeight: 700,
                            color: "#ffffff",
                            letterSpacing: "0.5px",
                            display: "flex",
                            alignItems: "center",
                            height: "36px"
                        }}
                    >
                        {t(language, "Main Menu")}
                    </div>
                    <div style={{ display: "flex" }}>
                        {headerIconRow}
                    </div>
                </div>
                {quickMenuExpanded && (
                    <div
                        data-focus-record-as="action:quickmenu"
                        style={{
                            ...buttonOuterStyle,
                            marginTop: "6px"
                        }}
                    >
                        <style>{QUICK_ACTION_REFRESH_SPIN}</style>
                        <style>{SEARCH_FIELD_STYLES}</style>
                        <Focusable
                            flow-children="column"
                            autoFocus
                            onCancelButton={mouseKeyboardMode ? undefined : collapseQuickMenuToHamburger}
                            onCancelActionDescription={mouseKeyboardMode ? undefined : t(language, "Close Menu")}
                            style={{
                                display: "flex",
                                flexDirection: "column",
                                alignItems: "stretch",
                                gap: "2px",
                                width: "100%"
                            }}
                        >
                            <PanelSectionRow>
                                <FocusableItem
                                    focusKey="quickmenu:search"
                                    bottomSeparator="none"
                                    onClick={() => {
                                        onOpenGameSearch();
                                    }}
                                    outerStyle={{ width: "100%", minWidth: 0 }}
                                >
                                    <div
                                        className="da-search-field"
                                        style={{
                                            width: "100%",
                                            boxSizing: "border-box",
                                            display: "flex",
                                            flexDirection: "row",
                                            alignItems: "center",
                                            gap: "8px",
                                            padding: "7px 10px",
                                            borderRadius: "8px",
                                            minWidth: 0
                                        }}
                                    >
                                        <SearchIcon size={16} />
                                        <span
                                            style={{
                                                ...smallTextStyle(),
                                                flex: 1,
                                                minWidth: 0,
                                                textAlign: "left",
                                                opacity: 0.75,
                                                whiteSpace: "nowrap",
                                                overflow: "hidden",
                                                textOverflow: "ellipsis"
                                            }}
                                        >
                                            {t(language, "Search Game")}
                                        </span>
                                    </div>
                                </FocusableItem>
                            </PanelSectionRow>
                            {scanSnapshot !== null && (
                                <QuickMenuScanStatus
                                    language={language}
                                    snapshot={scanSnapshot}
                                    onLeave={() => setQuickMenuExpanded(false)}
                                    openCheevoCheck={openCheevoCheck}
                                    openFileWatcher={openFileWatcher}
                                />
                            )}
                            <Focusable
                                flow-children="grid"
                                navRef={quickMenuNavRef}
                                navEntryPreferPosition={NAV_ENTER_MAINTAIN_X}
                                style={{
                                    display: "grid",
                                    gridTemplateColumns: "repeat(6, 36px)",
                                    justifyContent: "center",
                                    columnGap: "8px",
                                    rowGap: "0",
                                    marginTop: "2px"
                                }}
                            >
                                <div style={{ gridColumn: "1 / -1", marginBottom: "2px" }}>
                                    <div
                                        style={{
                                            display: "flex",
                                            flexDirection: "row",
                                            justifyContent: "space-between"
                                        }}
                                    >
                                        {renderStatePill("dnd", <BellSlashIcon size={18} />, doNotDisturb, onToggleDoNotDisturb)}
                                        {renderStatePill("nightmode", <MoonIcon size={18} />, nightMode, onToggleNightMode)}
                                        {renderStatePill("batterysaver", <StandbyIcon size={18} />, batterySaver, onToggleBatterySaver)}
                                        {renderStatePill("backbuttons", <OutsideIcon size={18} />, backButtonsGlobal, onToggleBackButtonsGlobal)}
                                        {renderStatePill("mkmode", <KeyboardIcon size={18} />, mouseKeyboardMode, onToggleMouseKeyboardMode)}
                                    </div>
                                    {batterySaver && (
                                        <InfoText centered>
                                            {t(language, "Background services paused")}
                                        </InfoText>
                                    )}
                                    {renderQuickMenuCaption(topRowMenuLabel, "0px", "0px")}
                                </div>
                                {QUICK_MENU_TOP_ROW.map((entry) => renderQuickMenuTile(entry))}
                                {QUICK_MENU_BOTTOM_ROW.map((entry) => renderQuickMenuTile(entry, QUICK_MENU_ROW_GAP))}
                                <FocusTarget
                                    focusKey="action:refresh"
                                    onMouseEnter={() => hoverStripButton("refresh")}
                                    onMouseLeave={() => unhoverStripButton("refresh")}
                                    style={{
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        marginTop: QUICK_MENU_ROW_GAP
                                    }}
                                >
                                    <DialogButton
                                        onClick={() => handleManualRefresh()}
                                        onGamepadFocus={() => focusDrawerButton("refresh")}
                                        onGamepadBlur={() => blurStripButton("refresh")}
                                        disabled={saving || loading}
                                        style={{
                                            minWidth: 0,
                                            width: "36px",
                                            height: "36px",
                                            padding: "2px",
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "center",
                                            opacity: previewStripButton === "refresh" ? 1 : 0.82,
                                            boxShadow: previewStripButton === "refresh"
                                                ? "0 0 0 2px rgba(255,255,255,0.55), 0 2px 8px rgba(0,0,0,0.35)"
                                                : undefined
                                        }}
                                    >
                                        <span
                                            style={{
                                                display: "inline-flex",
                                                animation: loading
                                                    ? "da-quick-refresh-spin 0.9s linear infinite"
                                                    : undefined
                                            }}
                                        >
                                            <FaSyncAlt size={20} />
                                        </span>
                                    </DialogButton>
                                </FocusTarget>
                                <div style={{ gridColumn: "1 / -1" }}>
                                    {renderQuickMenuCaption(bottomRowMenuLabel, "4px")}
                                    {pillRows.map((row, index) => (
                                        <div
                                            key={index}
                                            style={{
                                                display: "flex",
                                                flexDirection: "row",
                                                justifyContent: "center",
                                                gap: "8px",
                                                marginTop: index === 0 ? "2px" : QUICK_MENU_ROW_GAP,
                                                marginBottom: pillRows.length === 1 ? "4px" : "0"
                                            }}
                                        >
                                            {row.map(renderShortcutPill)}
                                        </div>
                                    ))}
                                    {pillRows.length > 1 && renderQuickMenuCaption(lowerRowMenuLabel, "4px", "4px")}
                                </div>
                            </Focusable>
                            {showMilestones && !showMilestonesButton && (
                                <PanelSectionRow>
                                    <MilestonesQuickMenuButton
                                        language={language}
                                        onOpen={() => {
                                            setQuickMenuExpanded(false);
                                            onOpenMilestones();
                                        }}
                                    />
                                </PanelSectionRow>
                            )}
                        </Focusable>
                    </div>
                )}
                {tickerVisible && (
                    <>
                        <PanelSectionRow>
                            <TickerCancelScope
                                armed={gamepadCardActions}
                                onDismiss={dismissTicker}
                            >
                                <FocusableItem
                                    focusKey="ticker:top"
                                    onButtonDown={gamepadCardActions ? handleTickerButtonDown : undefined}
                                    bottomSeparator="none"
                                    outerStyle={{
                                        ...regularButtonSpacingStyle(buttonSpacing),
                                        borderLeft: showReminderInTicker
                                            ? `3px solid ${warnAmber}`
                                            : `3px solid ${achievementGreen}`
                                    }}
                                    onClick={handleTickerClick}
                                >
                                    <div
                                        style={{
                                            ...bodyTextStyle(),
                                            textAlign: "left",
                                            paddingLeft: "8px"
                                        }}
                                    >
                                        {showReminderInTicker
                                            ? renderReminderTickerLine(language, reminderEvent!)
                                            : renderSocialHubTickerLine(
                                                language,
                                                socialHubTickerEvent!,
                                                socialHubTickerVariant
                                            )}
                                    </div>
                                </FocusableItem>
                            </TickerCancelScope>
                        </PanelSectionRow>
                        {gamepadCardActions && (
                            <PanelSectionRow>
                                <ButtonHints
                                    dense
                                    style={controllerGlyphStyle}
                                    hints={showReminderInTicker
                                        ? [
                                            { button: "a", label: t(language, "Notes") },
                                            { button: "b", label: <TickerCloseIcon /> }
                                        ]
                                        : [
                                            { button: "a", label: t(language, "legend_cheevo") },
                                            { button: "x", label: t(language, "Game") },
                                            { button: "y", label: t(language, "Profile") },
                                            { button: "b", label: <TickerCloseIcon /> }
                                        ]}
                                />
                            </PanelSectionRow>
                        )}
                    </>
                )}
                {showMilestones && showMilestonesButton && (
                    <MilestonesQuickMenuButton
                        language={language}
                        focusKey="action:milestones"
                        flush={false}
                        outerStyle={buttonOuterStyle}
                        onOpen={onOpenMilestones}
                    />
                )}
                {showSocialHubButton && (
                    <LabeledRow
                        outerStyle={buttonOuterStyle}
                        focusKey="action:friends"
                        onClick={goToFriends}
                        disabled={saving || loading}
                        label={t(language, "Social Hub")}
                        value={
                            friendsPayload?.count
                                ? t(language, "{{count}} followed", { count: friendsPayload.count })
                                : t(language, "Open")
                        }
                        gap={metrics.iconGap}
                        bottomSeparator="none"
                    />
                )}
                {showEventsButton && (
                    <LabeledRow
                        outerStyle={buttonOuterStyle}
                        focusKey="action:eventsmain"
                        onClick={() => void goToSocialEvents()}
                        disabled={saving || loading}
                        label={t(language, "Events")}
                        value={t(language, "Open")}
                        gap={metrics.iconGap}
                        bottomSeparator="none"
                    />
                )}
                {showTrackedSetsButton && (
                    <LabeledRow
                        outerStyle={buttonOuterStyle}
                        focusKey="action:trackedsetsmain"
                        onClick={goToTrackedSets}
                        disabled={saving || loading}
                        label={t(language, "Mastery Goals")}
                        value={t(language, "Open")}
                        gap={metrics.iconGap}
                        bottomSeparator="none"
                    />
                )}
                {showOptionsButton && (
                    <LabeledRow
                        outerStyle={buttonOuterStyle}
                        focusKey="action:options"
                        onClick={() => goToOptions()}
                        disabled={loading || saving}
                        label={t(language, "Options")}
                        value={t(language, "Open")}
                        gap={metrics.iconGap}
                        bottomSeparator="none"
                    />
                )}
                {error && (
                    <PanelSectionRow>
                        <ErrorText>
                            {localizeRuntimeText(language, error)}
                        </ErrorText>
                    </PanelSectionRow>
                )}
            </PanelSection>

            {payload && (
                <PanelSection
                    key={`achievements:game:${payload.gameId ?? "none"}`}
                    title={t(language, "Currently Playing")}
                >
                    <PanelSectionRow>
                        <div
                            style={{
                                width: "100%",
                                display: "flex",
                                flexDirection: "column",
                                gap: "6px",
                                alignItems: "flex-start"
                            }}
                        >
                            {(showGameArtRow || nonRa) && (
                                <div
                                    style={{
                                        display: "flex",
                                        flexDirection: "row",
                                        alignItems: "center",
                                        gap: "8px",
                                        minWidth: 0,
                                        minHeight: "64px"
                                    }}
                                >
                                    {artIconDataUri && (
                                        <FadeImage
                                            src={artIconDataUri}
                                            fadeOnLoad={limited ? setIconCold : gameIconCold}
                                            style={{
                                                width: "64px",
                                                height: "64px",
                                                borderRadius: "8px",
                                                objectFit: "cover",
                                                display: "block",
                                                flexShrink: 0
                                            }}
                                        />
                                    )}
                                    {artIconDataUri && artIngameDataUri && (
                                        <div
                                            style={{
                                                width: "1px",
                                                alignSelf: "stretch",
                                                background: "rgba(255,255,255,0.18)",
                                                flexShrink: 0
                                            }}
                                        />
                                    )}
                                    {artIngameDataUri && (
                                        <FadeImage
                                            src={artIngameDataUri}
                                            fadeOnLoad={limited ? false : gameIngameCold}
                                            style={{
                                                height: "64px",
                                                width: "auto",
                                                borderRadius: "8px",
                                                objectFit: "contain",
                                                display: "block",
                                                flexShrink: 0
                                            }}
                                        />
                                    )}
                                    {payload?.gameId != null && (
                                        <FocusTarget
                                            focusKey="main:currentgame:overview"
                                            style={{
                                                alignSelf: "stretch",
                                                display: "flex",
                                                flexShrink: 0
                                            }}
                                        >
                                            <DialogButton
                                                onClick={() => { void onViewGameOverview(); }}
                                                style={{
                                                    minWidth: 0,
                                                    width: "16px",
                                                    height: "100%",
                                                    padding: "0",
                                                    display: "flex",
                                                    alignItems: "center",
                                                    justifyContent: "center"
                                                }}
                                            >
                                                <ChevronRightIcon />
                                            </DialogButton>
                                        </FocusTarget>
                                    )}
                                </div>
                            )}
                            <div
                                style={{
                                    fontSize: `${headerSize(18)}px`,
                                    pointerEvents: "all",
                                    fontWeight: 700,
                                    lineHeight: 1.2,
                                    textAlign: "left",
                                    wordBreak: "break-word"
                                }}
                            >
                                {stripShown ? sets[0].title : payload.title ?? t(language, "No game found")}
                            </div>
                            {!stripShown && (
                                <AwardStatusBadge
                                    language={language}
                                    kind={payload.highestAwardKind}
                                    style={{ marginTop: "4px" }}
                                />
                            )}
                            <div style={{ ...bodyTextStyle(), textAlign: "left", ...(stripShown ? ONE_LINE : null) }}>
                                {shownPayload?.consoleName ? consoleInlineName(shownPayload.consoleName) : ""}
                                {shownPayload?.consoleName && (nonRa || (shownPayload.userCompletion && !setFailed)) ? " • " : ""}
                                {nonRa
                                    ? t(language, "Non-RA")
                                    : shownPayload?.userCompletion && !setFailed
                                    ? t(language, "Completion: {{value}}", { value: shownPayload.userCompletion })
                                    : ""}
                            </div>
                            {setFailed ? (
                                <div style={{ ...bodyTextStyle(), ...ONE_LINE, textAlign: "left", color: "#ff8080", opacity: 1 }}>
                                    {localizeRuntimeText(language, viewedSetError ?? "")}
                                </div>
                            ) : (!nonRa || Boolean(payload.tags?.length)) && (
                                <div style={{ ...bodyTextStyle(), textAlign: "left", ...(stripShown ? ONE_LINE : null) }}>
                                    {payloadAchievementSummaryLabel(shownPayload ?? payload, language)}
                                </div>
                            )}
                            {stripShown && (
                                <SetStrip
                                    sets={sets}
                                    viewedId={viewedId}
                                    keyPrefix="main"
                                    fallbackKey="main:currentgame:overview"
                                    language={language}
                                    onView={viewSet}
                                    badge={setFailed ? null : <AwardStatusBadge language={language} kind={(viewedReady ?? quickSet)?.highestAwardKind} />}
                                    dots={showNotesDot ? reminderDots : undefined}
                                />
                            )}
                            {tickerEvent && (
                                <div
                                    style={{
                                        ...bodyTextStyle(),
                                        textAlign: "left",
                                        marginTop: "6px",
                                        borderLeft: `3px solid ${achievementGreen}`,
                                        paddingLeft: "8px"
                                    }}
                                >
                                    {renderGameTickerLine(language, tickerEvent, tickerVariant)}
                                </div>
                            )}
                            {showRichPresence && payload?.gameId != null && !nonRa && (
                                <RichPresenceLine
                                    language={language}
                                    gameId={payload.gameId}
                                    gameTitle={payload.title ?? null}
                                    expanded={richPresenceExpanded}
                                    selfRow={friendsPayload?.friends.find((row) => row.isSelf) ?? null}
                                    onToggle={() => onChangeRichPresenceExpanded(!richPresenceExpanded)}
                                    focusKey="main:currentgame:status"
                                    focusFallback={["main:play:play", "action:quickmenu"]}
                                />
                            )}
                            {showPlayButton && payload?.gameId != null && (
                                <PlaySplitButton
                                    focusKeyBase="main:play"
                                    backKey="action:quickmenu"
                                    mode={play.mode}
                                    label={play.label}
                                    stop={play.stop}
                                    disabled={play.disabled}
                                    onPress={play.onPress}
                                    onToggleMode={play.onToggleMode}
                                    style={{ marginTop: "6px" }}
                                />
                            )}
                            {showPlayButton && play.fixRun !== null && <FixRunLine language={language} run={play.fixRun} />}
                            {payload?.gameId && (
                                <div
                                    style={{
                                        width: "100%",
                                        marginTop: "4px",
                                        marginBottom: "0px"
                                    }}
                                >
                                    <style>{QUICK_ACTION_REFRESH_SPIN}</style>
                                    <Focusable
                                        flow-children="row"
                                        navEntryPreferPosition={focusedMainTab ? (gridByPosition ? NAV_ENTER_MAINTAIN_X : NAV_ENTER_PREFERRED_CHILD) : undefined}
                                        style={{
                                            display: "flex",
                                            gap: "8px",
                                            width: "100%",
                                            justifyContent: "flex-start"
                                        }}
                                    >
                                        {visibleQuickActions.map((action) => {
                                            const previewed = (hoveredQuickAction ?? focusedQuickAction) === action.id;
                                            const buttonDisabled = loading || saving;
                                            const Icon = action.Icon;

                                            return (
                                                <FocusTarget
                                                    key={action.focusKey}
                                                    focusKey={action.focusKey}
                                                    focusFallback={quickActionFallback(action.id)}
                                                    onMouseEnter={() => handleQuickActionHover(action.id)}
                                                    onMouseLeave={() => handleQuickActionUnhover(action.id)}
                                                    style={{
                                                        position: "relative",
                                                        display: "flex",
                                                        flexDirection: "column",
                                                        alignItems: "center",
                                                        flex: 1,
                                                        minWidth: 0
                                                    }}
                                                >
                                                    <DialogButton
                                                        onClick={() => handleQuickActionClick(action.id)}
                                                        preferredFocus={(!gridByPosition && focusedMainTab && QUICK_ACTION_ABOVE_TAB[focusedMainTab] === action.id) || undefined}
                                                        onGamepadFocus={() => handleQuickActionFocus(action.id)}
                                                        onGamepadBlur={() => handleQuickActionBlur(action.id)}
                                                        disabled={buttonDisabled}
                                                        style={{
                                                            minWidth: 0,
                                                            width: "100%",
                                                            height: "38px",
                                                            padding: "4px 2px",
                                                            display: "flex",
                                                            alignItems: "center",
                                                            justifyContent: "center",
                                                            opacity: previewed ? 1 : 0.72,
                                                            boxShadow: previewed
                                                                ? "0 0 0 2px rgba(255,255,255,0.55), 0 2px 8px rgba(0,0,0,0.35)"
                                                                : undefined
                                                        }}
                                                    >
                                                        <span style={{ display: "inline-flex" }}>
                                                            <Icon size={18} />
                                                        </span>
                                                    </DialogButton>
                                                    {action.id === "notes" && notesDot && showNotesDot && (
                                                        <div
                                                            className="da-notes-dot"
                                                            style={{
                                                                position: "absolute",
                                                                top: "-4px",
                                                                right: "-4px",
                                                                width: "8px",
                                                                height: "8px",
                                                                borderRadius: "50%",
                                                                background: warnAmber,
                                                                boxShadow: "0 0 0 1px rgba(0,0,0,0.4)",
                                                                animation: NOTES_DOT_PULSE
                                                            }}
                                                        >
                                                            <style>{NOTES_DOT_KEYFRAMES}</style>
                                                        </div>
                                                    )}
                                                </FocusTarget>
                                            );
                                        })}
                                    </Focusable>
                                    <div
                                        style={{
                                            ...smallTextStyle(),
                                            fontWeight: 700,
                                            textAlign: "center",
                                            whiteSpace: "nowrap",
                                            marginTop: "1px",
                                            opacity: 0.95
                                        }}
                                    >
                                        {previewedQuickActionLabel()}
                                    </div>
                                </div>
                            )}
                        </div>
                    </PanelSectionRow>
                    {payload?.gameId && !nonRa && (
                        <Focusable
                            flow-children="row"
                            navEntryPreferPosition={focusedQuickAction ? (gridByPosition ? NAV_ENTER_MAINTAIN_X : NAV_ENTER_PREFERRED_CHILD) : undefined}
                            style={{
                                display: "flex",
                                width: "100%",
                                marginTop: "10px",
                                gap: "1px"
                            }}
                        >
                            {MAIN_TABS.map((tab, index) => {
                                const selected = mainTab === tab.value;
                                const startRadius = index === 0 ? TAB_STRIP_END_RADIUS : 0;
                                const endRadius = index === MAIN_TABS.length - 1 ? TAB_STRIP_END_RADIUS : 0;
                                return (
                                    <FocusTarget
                                        key={tab.value}
                                        focusKey={tab.focusKey}
                                        style={{
                                            display: "flex",
                                            flex: 1,
                                            borderBottomLeftRadius: startRadius,
                                            borderBottomRightRadius: endRadius,
                                            borderBottom: selected
                                                ? "2px solid #1a9fff"
                                                : "2px solid rgba(255, 255, 255, 0.14)"
                                        }}
                                    >
                                        <DialogButton
                                            onClick={() => {
                                                if (tab.value !== "achievements" && tab.value !== mainTab) {
                                                    recordMilestoneEvent("main_tab", tab.value);
                                                }
                                                holdBodyHeightThroughTabChange(tab.value);
                                                onChangeMainTab(tab.value);
                                            }}
                                            preferredFocus={(!gridByPosition && focusedQuickAction && TAB_UNDER_QUICK_ACTION[focusedQuickAction] === tab.value) || undefined}
                                            onGamepadFocus={() => handleMainTabFocus(tab.value)}
                                            onGamepadBlur={() => handleMainTabBlur(tab.value)}
                                            style={{
                                                minWidth: 0,
                                                width: "100%",
                                                padding: "6px 10px",
                                                display: "flex",
                                                alignItems: "center",
                                                justifyContent: "center",
                                                borderTopLeftRadius: startRadius,
                                                borderBottomLeftRadius: startRadius,
                                                borderTopRightRadius: endRadius,
                                                borderBottomRightRadius: endRadius,
                                                opacity: selected || focusedMainTab === tab.value ? 1 : 0.6
                                            }}
                                        >
                                            {subTabIcon(tab.icon)}
                                        </DialogButton>
                                    </FocusTarget>
                                );
                            })}
                        </Focusable>
                    )}
                </PanelSection>
            )}

            <div
                ref={tabBodyRef}
                style={{ minHeight: heldBodyHeight === null ? undefined : `${heldBodyHeight}px` }}
            >
                {listPayload && !nonRa && shownTab === "achievements" && (
                    <>
                        <PanelSection title={t(language, "View Options")}>
                            {mouseKeyboardMode && showAButtonMode && (
                                <LabeledRow
                                    outerStyle={buttonOuterStyle}
                                    focusKey="achievements:action-mode"
                                    onClick={handleAButtonClick}
                                    disabled={loading || saving}
                                    label={t(language, "Click")}
                                    value={
                                        mainAchievementAction === "info"
                                            ? t(language, "View Info")
                                            : t(language, "Track / Untrack")
                                    }
                                    gap={metrics.iconGap}
                                    bottomSeparator="none"
                                />
                            )}
                            <LabeledRow
                                outerStyle={buttonOuterStyle}
                                focusKey="achievements:sort"
                                onClick={handleSortClick}
                                disabled={loading || saving}
                                label={t(language, "Sort")}
                                value={achievementSortLabel(mainAchievementSort, language)}
                                bottomSeparator="none"
                            />
                            <LabeledRow
                                outerStyle={buttonOuterStyle}
                                focusKey="achievements:filter"
                                onClick={handleFilterClick}
                                disabled={loading || saving}
                                label={t(language, "Filter")}
                                value={mainAchievementFilterLabel(mainAchievementFilter, language)}
                                bottomSeparator="none"
                            />
                            {showAllToggleMain && (
                                <PanelSectionRow>
                                    <ToggleRow
                                        label={t(language, "Show All")}
                                        value={showAllAchievements}
                                        onChange={onShowAllChange}
                                        disabled={loading || saving}
                                        outerStyle={buttonOuterStyle}
                                        focusKey="achievements:toggle:showAllAchievements"
                                        bottomSeparator="none"
                                    />
                                </PanelSectionRow>
                            )}
                            {showAllToggleMain && !showAllAchievements && mainFilteredAchievementCount > 50 && !limited && (
                                <PanelSectionRow>
                                    <div style={bodyTextStyle()}>
                                        {t(language, "Showing first 50 of {{count}} achievements.", {
                                            count: mainFilteredAchievementCount
                                        })}
                                    </div>
                                </PanelSectionRow>
                            )}
                        </PanelSection>
                        {listMounted && !waitingForResumePaint && !setFailed && (
                            <AchievementList
                                key={`achievements:${listPayload.gameId ?? "none"}`}
                                payload={listPayload}
                                language={language}
                                showIcons={showIcons}
                                achievementStyle={achievementStyle}
                                trackedColor={trackedColor}
                                uiSize={uiSize}
                                topPadding={topPadding}
                                blockPadding={blockPadding}
                                showAll={limited || !showAllToggleMain ? true : showAllAchievements}
                                mode="main"
                                windowId={limited ? `achievements:set:${listPayload.gameId}` : undefined}
                                rowFocusFallback={MAIN_ROW_FALLBACK}
                                trackedIds={shownTrackedIds}
                                notesByAchievementId={setShown ? setTracking.notes : notesByAchievementId}
                                notesColorByAchievementId={setShown ? setTracking.notesColor : notesColorByAchievementId}
                                showTrackedNotesMain={showTrackedNotesMain}
                                showRetroPoints={showRetroPoints}
                                mainFilter={mainAchievementFilter}
                                mainSort={mainAchievementSort}
                                dynamicLoading={dynamicLoading}
                                dynamicInitialRows={dynamicInitialRows}
                                dynamicRowStep={dynamicRowStep}
                                dynamicPrefetchDistance={dynamicPrefetchDistance}
                                dynamicSentinelRootMargin={dynamicSentinelRootMargin}
                                onAchievementClick={setShown
                                    ? (achievement) => {
                                        if (effectiveAchievementAction(mouseKeyboardMode, showAButtonMode, mainAchievementAction) !== "info") {
                                            void setTracking.toggle(achievement);
                                        }
                                        else if (listPayload.gameId != null) {
                                            onViewSetAchievement(achievement, listPayload.gameId);
                                        }
                                    }
                                    : onAchievementClick}
                                onAchievementTrackToggle={mouseKeyboardMode ? undefined : setShown ? setTracking.toggle : onAchievementTrackToggle}
                                openFirstKey={landingAtMount ?? undefined}
                                openAtKey={landingOpenKey ?? undefined}
                                onOpenAtHeld={() => setLandingOpenHeld((count) => count + 1)}
                                preRows={!mouseKeyboardMode && (
                                    <PanelSectionRow>
                                        <ButtonHints
                                            style={controllerGlyphStyle}
                                            hints={[
                                                { button: "a", label: t(language, "View Info") },
                                                { button: "x", label: t(language, "Track / Untrack") }
                                            ]}
                                        />
                                    </PanelSectionRow>
                                )}
                            />
                        )}
                    </>
                )}

                {payload?.gameId && shownTab !== "achievements" && (
                    <NowPlayingTabBody
                        {...nowPlayingBody}
                        subView={shownTab as NowPlayingSubView}
                        comparePickerEntryToken={entryFromComparePicker && !entryOwned ? mainEntryToken : 0}
                        onContentSettled={setBodySettledFor}
                        landingWindowsRef={bodyWindowsRef}
                    />
                )}
            </div>
        </>
    );
}

export default skipWhileHidden(MainAchievementsPage, (props) => props.state.view === "achievements");
