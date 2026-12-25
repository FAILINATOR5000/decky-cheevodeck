import { DialogButton, Focusable, PanelSectionRow } from "@decky/ui";
import { PanelSection } from "../components/ui/PanelSection";
import { useRef, useState, type ComponentType } from "react";
import { BackButton } from "../components/ui/BackButton";
import { FocusTarget } from "../components/ui/FocusTarget";
import { PageHelpButton, PageNavStrip } from "../components/ui/PageNavStrip";
import { ErrorText } from "../components/ui/ErrorText";
import { InfoText } from "../components/ui/InfoText";
import {
    OptionButton,
    OptionConfirm,
    OptionToggle,
    OptionTripleConfirm,
    OptionValueRow
} from "../components/options/OptionRows";
import { ButtonGlyph } from "../components/ui/ButtonGlyph";
import { ButtonHints } from "../components/ui/ButtonHints";
import { logFocusDebug } from "../api";
import {
    LANGUAGES,
    t,
    type LanguageCode
} from "../locales";
import type { AchievementStyle, ActivityCardAction, ButtonSpacing, ControllerGlyphStyle, HeaderStyle, HideableGameButton, MemoriesEncodePriority, MemoriesShareQuality, MemoriesVideoMoveStatus, MpSubscribeRooms, OptionsTab, Payload, QuickMenuShortcut, SavedUser, ScalePreset, ScaleStep, ShortcutAction, ShortcutButton, SocialEntryDefault, TrackedColor, UiSize } from "../types";
import {
    achievementStyleLabel,
    GAME_BUTTON_TOGGLES,
    headerStyleLabel,
    controllerGlyphStyleLabel,
    activityCacheMinutesLabel,
    activityCardActionLabel,
    activityFriendsPerTickLabel,
    bigListThresholdLabel,
    blockPaddingLabel,
    buttonSpacingLabel,
    friendRefreshDelayLabel,
    ipcSlowThresholdMsLabel,
    largeViewportBonusLabel,
    qamReturnDelayMsLabel,
    backButtonShortPressMsLabel,
    backButtonLongPressMsLabel,
    LONG_PRESS_GAP_RECOMMENDED_MS,
    longPressBlocked,
    parallelRaCallsLabel,
    parallelCdnFetchesLabel,
    maxIconWorkersLabel,
    avatarWorkersLabel,
    gameIconWorkersLabel,
    nightModeBrightnessLabel,
    gameArtCacheCapLabel,
    avatarCacheCapLabel,
    achievementIconCacheGamesLabel,
    memoriesPerPageLabel,
    subscribeRoomsLabel,
    memoriesShareQualityLabel,
    memoriesEncodePriorityLabel,
    fisTickFrequencyMinutesLabel,
    commentsCheckFrequencyLabel,
    trackedSetRefreshFrequencyLabel,
    milestonesTickMinutesLabel,
    activityCacheMonthsLabel,
    playersNearYouLookbehindLabel,
    playersNearYouLookaheadLabel,
    playersNearYouMinTickMinutesLabel,
    playersNearYouMaxTickMinutesLabel,
    gamesListCacheMinutesLabel,
    awardsListCacheMinutesLabel,
    wantToPlayCacheMinutesLabel,
    commentsServiceFetchAmountLabel,
    fisRosterRefreshIntervalHoursLabel,
    returnStaggerFramesLabel,
    socialEntryDefaultLabel,
    trickleLookbackHoursLabel,
    scaleStepLabel,
    type MainUiPreset,
    QUICK_MENU_SHORTCUTS,
    SHORTCUT_BUTTONS,
    shortcutButtonGlyphs,
    shortcutRowFocusKey,
    worksOutsidePanel,
    shortcutActionLabel,
    shortcutButtonLabel,
    unlockHistoryDaysLabel,
    unlockLookbackLabel
} from "../utils/options";
import { trackedColorHex, trackedColorLabelKey } from "../utils/achievements";
import { videoMoveErrorKey } from "../utils/memoriesTransferErrors";
import { armMainListOpenAt, type MainListOpenTarget } from "../utils/mainListOpenAt";
import { changeUnreadyStartWarning } from "../utils/multiplayerRoomState";
import { changeInputProfile } from "../utils/steamInputProfile";
import { ClearNonRaPicturesRow } from "../components/options/ClearNonRaPicturesRow";
import { LeverToggle, LEVER_ROWS } from "../components/options/SteadyWifiOptions";
import { OptionsTabBody, type OptionsLandingWindows, type RowSpec } from "../components/options/OptionsTabBody";
import type { OptionsSectionId } from "../components/options/optionsSections";
import { changeSteadyWifiOption, getWifiDriver, LCD_WIFI_DRIVER } from "../utils/steadyWifiOptions";
import { BUTTON_BUMPER_LEFT, BUTTON_BUMPER_RIGHT, BUTTON_SECONDARY } from "../utils/gamepadButtons";
import { playOkSound } from "../utils/navSound";
import { isRaGame } from "../utils/raGame";
import { bodyTextStyle, regularButtonSpacingStyle, smallTextStyle } from "../utils/style";
import { usePageLanding } from "../focusRecords";
import {
    changeFramePacing,
    changeStreamOverlay,
    changeVsync,
    pressRemoveStreaming
} from "../utils/streamPlay";

type TabIconProps = { size?: number };

type OptionsTabDef = {
    id: OptionsTab;
    Icon: ComponentType<TabIconProps>;
    labelKey: string;
    focusKey: string;
};

// Tab icons
// Font Awesome Free icon path, CC BY 4.0. See ATTRIBUTIONS.md.
function GearIcon({ size = 18 }: TabIconProps) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 512 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M495.9 166.6c3.2 8.7.5 18.4-6.4 24.6l-43.3 39.4c1.1 8.3 1.7 16.8 1.7 25.4s-.6 17.1-1.7 25.4l43.3 39.4c6.9 6.2 9.6 15.9 6.4 24.6-4.4 11.9-9.7 23.3-15.8 34.3l-4.7 8.1c-6.6 11-14 21.4-22.1 31.2-5.9 7.2-15.7 9.6-24.5 6.8l-55.7-17.7c-13.4 10.3-28.2 18.9-44 25.4l-12.5 57.1c-2 9.1-9 16.3-18.2 17.8-13.8 2.3-28 3.5-42.5 3.5s-28.7-1.2-42.5-3.5c-9.2-1.5-16.2-8.7-18.2-17.8l-12.5-57.1c-15.8-6.5-30.6-15.1-44-25.4L83.1 425.9c-8.8 2.8-18.6.3-24.5-6.8-8.1-9.8-15.5-20.2-22.1-31.2l-4.7-8.1c-6.1-11-11.4-22.4-15.8-34.3-3.2-8.7-.5-18.4 6.4-24.6l43.3-39.4C64.6 273.1 64 264.6 64 256s.6-17.1 1.7-25.4L22.4 191.2c-6.9-6.2-9.6-15.9-6.4-24.6 4.4-11.9 9.7-23.3 15.8-34.3l4.7-8.1c6.6-11 14-21.4 22.1-31.2 5.9-7.2 15.7-9.6 24.5-6.8l55.7 17.7c13.4-10.3 28.2-18.9 44-25.4l12.5-57.1c2-9.1 9-16.3 18.2-17.8C227.3 1.2 241.5 0 256 0s28.7 1.2 42.5 3.5c9.2 1.5 16.2 8.7 18.2 17.8l12.5 57.1c15.8 6.5 30.6 15.1 44 25.4l55.7-17.7c8.8-2.8 18.6-.3 24.5 6.8 8.1 9.8 15.5 20.2 22.1 31.2l4.7 8.1c6.1 11 11.4 22.4 15.8 34.3zM256 336a80 80 0 1 0 0-160 80 80 0 1 0 0 160z" />
        </svg>
    );
}

function PaletteIcon({ size = 18 }: TabIconProps) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 512 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M512 256c0 .9 0 1.8 0 2.7c-.4 36.5-33.6 61.3-70.1 61.3H344c-26.5 0-48 21.5-48 48c0 3.4 .4 6.7 1 9.9c2.1 10.2 6.5 20 10.8 29.9c6.1 13.8 12.1 27.5 12.1 42c0 31.8-21.6 60.7-53.4 62c-3.5 .1-7 .2-10.6 .2C114.6 512 0 397.4 0 256S114.6 0 256 0S512 114.6 512 256zM128 288a32 32 0 1 0 -64 0 32 32 0 1 0 64 0zm0-96a32 32 0 1 0 0-64 32 32 0 1 0 0 64zm128-96a32 32 0 1 0 -64 0 32 32 0 1 0 64 0zm96 96a32 32 0 1 0 0-64 32 32 0 1 0 0 64z" />
        </svg>
    );
}

function UsersIcon({ size = 18 }: TabIconProps) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 640 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M144 0a80 80 0 1 1 0 160A80 80 0 1 1 144 0zM512 0a80 80 0 1 1 0 160A80 80 0 1 1 512 0zM0 298.7C0 239.8 47.8 192 106.7 192h42.7c15.9 0 31 3.5 44.6 9.7c-1.3 7.2-1.9 14.7-1.9 22.3c0 38.2 16.8 72.5 43.3 96c-.2 0-.4 0-.7 0H21.3C9.6 320 0 310.4 0 298.7zM405.3 320c-.2 0-.4 0-.7 0c26.6-23.5 43.3-57.8 43.3-96c0-7.6-.7-15-1.9-22.3c13.6-6.3 28.7-9.7 44.6-9.7h42.7C592.2 192 640 239.8 640 298.7c0 11.8-9.6 21.3-21.3 21.3H405.3zM224 224a96 96 0 1 1 192 0 96 96 0 1 1 -192 0zM128 485.3C128 411.7 187.7 352 261.3 352H378.7C452.3 352 512 411.7 512 485.3c0 14.7-11.9 26.7-26.7 26.7H154.7c-14.7 0-26.7-11.9-26.7-26.7z" />
        </svg>
    );
}

function DatabaseIcon({ size = 18 }: TabIconProps) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 448 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M448 80v48c0 44.2-100.3 80-224 80S0 172.2 0 128V80C0 35.8 100.3 0 224 0S448 35.8 448 80zM393.2 214.7c20.8-7.4 39.9-16.9 54.8-28.6V288c0 44.2-100.3 80-224 80S0 332.2 0 288V186.1c14.9 11.8 34 21.2 54.8 28.6C99.7 230.7 159.5 240 224 240s124.3-9.3 169.2-25.3zM0 346.1c14.9 11.8 34 21.2 54.8 28.6C99.7 390.7 159.5 400 224 400s124.3-9.3 169.2-25.3c20.8-7.4 39.9-16.9 54.8-28.6V432c0 44.2-100.3 80-224 80S0 476.2 0 432V346.1z" />
        </svg>
    );
}

function SlidersIcon({ size = 18 }: TabIconProps) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 512 512"
            width={size}
            height={size}
            fill="currentColor"
        >
            <path d="M0 416c0 17.7 14.3 32 32 32l54.7 0c12.3 28.3 40.5 48 73.3 48s61-19.7 73.3-48L480 448c17.7 0 32-14.3 32-32s-14.3-32-32-32l-246.7 0c-12.3-28.3-40.5-48-73.3-48s-61 19.7-73.3 48L32 384c-17.7 0-32 14.3-32 32zm128 0a32 32 0 1 1 64 0 32 32 0 1 1 -64 0zM320 256a32 32 0 1 1 64 0 32 32 0 1 1 -64 0zm32-80c-32.8 0-61 19.7-73.3 48L32 224c-17.7 0-32 14.3-32 32s14.3 32 32 32l246.7 0c12.3 28.3 40.5 48 73.3 48s61-19.7 73.3-48l54.7 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-54.7 0c-12.3-28.3-40.5-48-73.3-48zM192 128a32 32 0 1 1 0-64 32 32 0 1 1 0 64zm-32-80c-32.8 0-61 19.7-73.3 48L32 96C14.3 96 0 110.3 0 128s14.3 32 32 32l54.7 0c12.3 28.3 40.5 48 73.3 48s61-19.7 73.3-48L480 160c17.7 0 32-14.3 32-32s-14.3-32-32-32L233.3 96C221 67.7 192.8 48 160 48z" />
        </svg>
    );
}

const OPTIONS_TABS: OptionsTabDef[] = [
    { id: "system", Icon: GearIcon, labelKey: "tab_system", focusKey: "options:tab:system" },
    { id: "gui", Icon: PaletteIcon, labelKey: "tab_gui", focusKey: "options:tab:gui" },
    { id: "social", Icon: UsersIcon, labelKey: "tab_social", focusKey: "options:tab:social" },
    { id: "cache", Icon: DatabaseIcon, labelKey: "tab_cache", focusKey: "options:tab:cache" },
    { id: "advanced", Icon: SlidersIcon, labelKey: "tab_advanced", focusKey: "options:tab:advanced" }
];

const MAIN_LIST_OPEN_HOOKS: { target: MainListOpenTarget; label: string }[] = [
    { target: "middle", label: "Open Main List at Middle Row" },
    { target: "last", label: "Open Main List at Last Row" },
    { target: "row689", label: "Open Main List at Row 689" }
];

// Page shapes
export type OptionsPageState = {
    activeOptionsTab: OptionsTab;
    language: LanguageCode;
    buttonSpacing: ButtonSpacing;
    loading: boolean;
    saving: boolean;
    checkingGame: boolean;
    clearingCache: boolean;
    clearingGameDataCache: boolean;
    clearingFriendsCache: boolean;
    clearingImagesCache: boolean;
    clearingOtherIconsCache: boolean;
    clearingSocialActivityCache: boolean;
    clearingGameActivityCache: boolean;
    clearingPlayersNearYouCache: boolean;
    clearingGamesListCache: boolean;
    clearingAwardsListCache: boolean;
    clearingEventsCache: boolean;
    clearingWantToPlayCache: boolean;
    clearingGameOverviewCache: boolean;
    clearingAllCache: boolean;
    clearingResolvedAvatars: boolean;
    factoryResetting: boolean;
    refreshingFriends: boolean;
    deepRefreshingFriends: boolean;
    users: SavedUser[];
    payload: Payload | null;
    unlockLookbackMinutes: number;
    unlockHistoryDays: number;
    friendRefreshDelayMs: number;
    activityCacheMinutes: number;
    trickleLookbackHours: number;
    activityFriendsPerTick: number;
    socialGameTicker: boolean;
    socialHubTicker: boolean;
    socialActivityTrickleService: boolean;
    trickleFavoritesOnly: boolean;
    friendAutoRefresh: boolean;
    showReminderTicker: boolean;
    showNotesDot: boolean;
    showBellDot: boolean;
    notifyNoteReminderEnabled: boolean;
    notifyNoteReminderToast: boolean;
    notifyTrackedSetEnabled: boolean;
    notifyTrackedSetToast: boolean;
    notifyCommentTrackerEnabled: boolean;
    notifyCommentTrackerToast: boolean;
    notifyWallEnabled: boolean;
    notifyWallToast: boolean;
    notifySystemEnabled: boolean;
    notifySystemToast: boolean;
    notifyTrackedEnabled: boolean;
    notifyTrackedToast: boolean;
    notifySocialUnlockEnabled: boolean;
    notifySocialUnlockToast: boolean;
    notifyNearYouEnabled: boolean;
    notifyNearYouToast: boolean;
    notifyMilestoneEnabled: boolean;
    notifyMilestoneToast: boolean;
    notifyPromotionEnabled: boolean;
    legacyAchievementLinks: boolean;
    legacyGameLinks: boolean;
    showDeveloperOptions: boolean;
    autoPurgeService: boolean;
    keepGuidesOffline: boolean;
    trackedSetsAutoCheck: boolean;
    trackedSetsServiceEnabled: boolean;
    trackedSetsKeepGamesFresh: boolean;
    mpStreamFull4k: boolean;
    trackedSetsRefreshMinutes: number;
    milestonesServiceEnabled: boolean;
    milestonesTickMinutes: number;
    activityCacheMonths: number;
    debugLogging: boolean;
    deferModalCleanup: boolean;
    backButtonsGlobal: boolean;
    backButtonShortPressMs: number;
    backButtonLongPressMs: number;
    browserSnapshot: boolean;
    mpFriendsEnabled: boolean;
    mpShowOnline: boolean;
    mpSuggestFriends: boolean;
    mpSubscribeRooms: MpSubscribeRooms;
    mpShortcutFallback: boolean;
    playShortcutFallback: boolean;
    playBackups: boolean;
    playTogetherBackups: boolean;
    lobbyServer: string;
    libraryBadge: boolean;
    memoriesAutoCapture: boolean;
    memoriesDeleteSource: boolean;
    memoriesPerPage: number;
    memoriesVideo: boolean;
    memoriesVideoPath: string;
    memoriesRemux: boolean;
    memoriesShareQuality: MemoriesShareQuality;
    memoriesEncodePriority: MemoriesEncodePriority;
    linksOpenInWebBrowser: boolean;
    memoriesDeleteSteamClip: boolean;
    memoriesVideoMove: MemoriesVideoMoveStatus;
    memoriesCount: number;
    legacyCommentsLoading: boolean;
    batterySaverDisablesSocialActivity: boolean;
    batterySaverDisablesComments: boolean;
    batterySaverDisablesFriendAvatars: boolean;
    batterySaverDisablesPlayersNearYou: boolean;
    batterySaverDisablesTrackedSets: boolean;
    batterySaverDisablesFileWatcher: boolean;
    batterySaverDisablesMemories: boolean;
    batterySaverDisablesMilestones: boolean;
    batterySaverDisablesEzFriends: boolean;
    doNotDisturbDisablesDot: boolean;
    doNotDisturbDisablesToast: boolean;
    nightModeBrightness: number;
    notifyDebugEnabled: boolean;
    notifyDebugToast: boolean;
    ipcSlowThresholdMs: number;
    largeViewportBonusEnabled: boolean;
    largeViewportBonus: number;
    qamReturnDelayMs: number;
    parallelRaCalls: number;
    parallelCdnFetches: number;
    maxIconWorkers: number;
    avatarWorkers: number;
    gameIconWorkers: number;
    gameArtCacheCap: number;
    avatarCacheCap: number;
    achievementIconCacheGames: number;
    friendImageService: boolean;
    validateFriendsRoster: boolean;
    fisTickFrequencyMinutes: number;
    commentsServiceTickMinutes: number;
    commentsServiceFetchAmount: number;
    commentsServiceWallCheck: boolean;
    fisRosterRefreshIntervalHours: number;
    fisVerifyFavoriteAvatars: boolean;
    fisVerifyAllAvatars: boolean;
    playersNearYouEnabled: boolean;
    playersNearYouLookbehind: number;
    playersNearYouLookahead: number;
    playersNearYouMinTickMinutes: number;
    playersNearYouMaxTickMinutes: number;
    gamesListCacheMinutes: number;
    awardsListCacheMinutes: number;
    wantToPlayCacheMinutes: number;
    bigListThreshold: number;
    alwaysStaggerMounting: boolean;
    returnStaggerFrames: number;
    dynamicLoading: boolean;
    dynamicInitialRows: number;
    dynamicRowStep: number;
    dynamicPrefetchDistance: number;
    dynamicSentinelRootMargin: number;
    dynamicTrackedListLoading: boolean;
    dynamicTrackedListInitialRows: number;
    dynamicTrackedListRowStep: number;
    dynamicTrackedListPrefetchDistance: number;
    dynamicTrackedListSentinelRootMargin: number;
    dynamicTrackedSetsListLoading: boolean;
    dynamicTrackedSetsListInitialRows: number;
    dynamicTrackedSetsListRowStep: number;
    dynamicTrackedSetsListPrefetchDistance: number;
    dynamicTrackedSetsListSentinelRootMargin: number;
    dynamicGameNotesLoading: boolean;
    dynamicGameNotesInitialRows: number;
    dynamicGameNotesRowStep: number;
    dynamicGameNotesPrefetchDistance: number;
    dynamicGameNotesSentinelRootMargin: number;
    dynamicComments: boolean;
    dynamicCommentsInitialRows: number;
    dynamicCommentsRowStep: number;
    dynamicCommentsSentinelRootMargin: number;
    dynamicFriendLoading: boolean;
    dynamicLeaderboardLoading: boolean;
    dynamicLeaderboardResults: boolean;
    dynamicActivityFeed: boolean;
    dynamicCompare: boolean;
    dynamicFriendPicker: boolean;
    dynamicAllGames: boolean;
    dynamicTrackedGames: boolean;
    dynamicBadges: boolean;
    dynamicFollowedRanking: boolean;
    blockPadding: number;
    buttonSpacingValue: ButtonSpacing;
    uiSize: UiSize;
    achievementTextScale: ScaleStep;
    commentsTextScale: ScaleStep;
    textScale: ScaleStep;
    titleScale: ScaleStep;
    headerScale: ScaleStep;
    bannerScale: ScaleStep;
    modalScale: ScaleStep;
    showIcons: boolean;
    autoRefresh: boolean;
    rememberLastPage: boolean;
    controllerGlyphStyle: ControllerGlyphStyle;
    coloredGlyphs: boolean;
    mouseKeyboardMode: boolean;
    shortcutBindings: Record<ShortcutButton, ShortcutAction>;
    showAButtonMode: boolean;
    showAButtonModeTracked: boolean;
    showAButtonModeEvents: boolean;
    showSocialHubButton: boolean;
    showTrackedSetsButton: boolean;
    showOptionsButton: boolean;
    showEventsButton: boolean;
    hiddenGameButtons: HideableGameButton[];
    showMilestonesButton: boolean;
    showMilestones: boolean;
    quickMenuShortcuts: QuickMenuShortcut[];
    quickMenuShortcutRefused: QuickMenuShortcut | null;
    showAllToggleMain: boolean;
    showAllToggleFriend: boolean;
    showTrackedNotesMain: boolean;
    showRichPresence: boolean;
    showPlayButtonMain: boolean;
    showPlayButtonGameOverview: boolean;
    showPlayButtonSearchGames: boolean;
    showPlayTogether: boolean;
    showRetroPoints: boolean;
    achievementStyle: AchievementStyle;
    trackedHeaderStyle: HeaderStyle;
    notesHeaderStyle: HeaderStyle;
    generalHeaderStyle: HeaderStyle;
    trackedEventsHeaderStyle: HeaderStyle;
    milestonesHeaderStyle: HeaderStyle;
    optionsHeaderStyle: HeaderStyle;
    optionsCollapsedSections: OptionsSectionId[];
    trackedColor: TrackedColor;
    socialEntryDefault: SocialEntryDefault;
    activityCardAction: ActivityCardAction;
    error: string | null;
};

export type OptionsPageActions = {
    onBack: () => void | Promise<void>;
    onGoToAbout: () => void | Promise<void>;
    onRefreshNow: () => void | Promise<void>;
    onEditCredentials: () => void | Promise<void>;
    onOpenSetupProfiles: () => void | Promise<void>;
    onOpenPlaystylePresets: () => void | Promise<void>;
    onAddUser: () => void | Promise<void>;
    onSwitchUser: () => void | Promise<void>;
    onResetSettings: () => void | Promise<void>;
    onToggleMemoriesAutoCapture: (next: boolean) => void | Promise<void>;
    onToggleMemoriesDeleteSource: (next: boolean) => void | Promise<void>;
    onToggleMemoriesVideo: (next: boolean) => void | Promise<void>;
    onToggleMemoriesRemux: (next: boolean) => void | Promise<void>;
    onCycleMemoriesShareQuality: () => void | Promise<void>;
    onCycleMemoriesEncodePriority: () => void | Promise<void>;
    onCycleLinksOpenInWebBrowser: () => void | Promise<void>;
    onToggleMemoriesDeleteSteamClip: (next: boolean) => void | Promise<void>;
    onPickMemoriesVideoPath: () => void | Promise<void>;
    onUseDefaultMemoriesVideoPath: () => void | Promise<void>;
    onCycleMemoriesPerPage: () => void | Promise<void>;
    onToggleBatterySaverDisablesMemories: (next: boolean) => void | Promise<void>;
    onToggleBatterySaverDisablesMilestones: (next: boolean) => void | Promise<void>;
    onToggleBatterySaverDisablesEzFriends: (next: boolean) => void | Promise<void>;
    onDeleteAllMemories: () => void | Promise<void>;
    onSelectOptionsTab: (tab: OptionsTab) => void;
    onClearGameData: () => void | Promise<void>;
    onClearFriendsCache: () => void | Promise<void>;
    onManualRefreshFriends: () => void | Promise<void>;
    onDeepRosterRefresh: () => void | Promise<void>;
    onClearImages: () => void | Promise<void>;
    onClearOtherIcons: () => void | Promise<void>;
    onClearSocialActivity: () => void | Promise<void>;
    onClearGameActivity: () => void | Promise<void>;
    onClearPlayersNearYou: () => void | Promise<void>;
    onClearGamesListCache: () => void | Promise<void>;
    onClearAwardsListCache: () => void | Promise<void>;
    onClearEventsCache: () => void | Promise<void>;
    onClearWantToPlayCache: () => void | Promise<void>;
    onClearGameOverviewCache: () => void | Promise<void>;
    onClearAllCache: () => void | Promise<void>;
    onClearSetsCache: () => void | Promise<void>;
    onToggleBatterySaverDisablesFileWatcher: (next: boolean) => void | Promise<void>;
    onClearFileWatcherReport: () => void | Promise<void>;
    onClearFileWatcherMap: () => void | Promise<void>;
    onClearFileWatcherEverything: () => void | Promise<void>;
    onClearFileWatcherRunTimes: () => void | Promise<void>;
    onClearCheevoCheckResults: () => void | Promise<void>;
    onClearPickedGameFiles: () => void | Promise<void>;
    onClearCheevoCheckHashes: () => void | Promise<void>;
    onClearCheevoCheckRaData: () => void | Promise<void>;
    onUpdateCheevoCheckReferenceData: () => void | Promise<void>;
    onDeleteLeaderboardsCache: () => void | Promise<void>;
    onClearResolvedAvatars: () => void | Promise<void>;
    onClearTracked: () => void | Promise<void>;
    onClearAllTracked: () => void | Promise<void>;
    onClearAllTrackedSets: () => void | Promise<void>;
    onClearActivityCache: () => void | Promise<void>;
    onClearAllSaveBackups: () => void | Promise<void>;
    onClearMilestoneProgress: () => void | Promise<void>;
    onClearDolphinMappings: () => void | Promise<void>;
    onResetDolphinMappings: () => void | Promise<void>;
    onCleanupDirectory: () => void | Promise<void>;
    onFactoryReset: () => void | Promise<void>;
    onDeleteAllNotes: () => void | Promise<void>;
    onToggleKeepGuidesOffline: (value: boolean) => void | Promise<void>;
    onClearGuideCache: () => void | Promise<void>;
    onDeleteAllGuideData: () => void | Promise<void>;
    onDeleteAllNotifications: () => void | Promise<void>;
    onClearArchivedNotifications: () => void | Promise<void>;
    onClearSavedComments: () => void | Promise<void>;
    onCycleUnlockLookback: () => void | Promise<void>;
    onCycleUnlockHistoryDays: () => void | Promise<void>;
    onCycleFriendRefreshDelay: () => void | Promise<void>;
    onCycleActivityCacheMinutes: () => void | Promise<void>;
    onCycleTrickleLookbackHours: () => void | Promise<void>;
    onCycleActivityFriendsPerTick: () => void | Promise<void>;
    onToggleSocialGameTicker: (nextValue: boolean) => void | Promise<void>;
    onToggleSocialHubTicker: (nextValue: boolean) => void | Promise<void>;
    onToggleSocialActivityTrickleService: (nextValue: boolean) => void | Promise<void>;
    onToggleTrickleFavoritesOnly: (nextValue: boolean) => void | Promise<void>;
    onToggleFriendAutoRefresh: (nextValue: boolean) => void | Promise<void>;
    onToggleShowReminderTicker: (nextValue: boolean) => void | Promise<void>;
    onToggleShowNotesDot: (nextValue: boolean) => void | Promise<void>;
    onToggleShowBellDot: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifyNoteReminderEnabled: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifyNoteReminderToast: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifyTrackedSetEnabled: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifyTrackedSetToast: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifyCommentTrackerEnabled: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifyCommentTrackerToast: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifyWallEnabled: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifyWallToast: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifySystemEnabled: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifySystemToast: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifyTrackedEnabled: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifyTrackedToast: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifySocialUnlockEnabled: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifySocialUnlockToast: (nextValue: boolean) => void | Promise<void>;
    onTogglePlayersNearYouEnabled: (nextValue: boolean) => void | Promise<void>;
    onCyclePlayersNearYouLookbehind: () => void | Promise<void>;
    onCyclePlayersNearYouLookahead: () => void | Promise<void>;
    onCyclePlayersNearYouMinTickMinutes: () => void | Promise<void>;
    onCyclePlayersNearYouMaxTickMinutes: () => void | Promise<void>;
    onCycleGamesListCacheMinutes: () => void | Promise<void>;
    onCycleAwardsListCacheMinutes: () => void | Promise<void>;
    onCycleWantToPlayCacheMinutes: () => void | Promise<void>;
    onToggleNotifyNearYouEnabled: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifyNearYouToast: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifyMilestoneEnabled: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifyMilestoneToast: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifyPromotionEnabled: (nextValue: boolean) => void | Promise<void>;
    onToggleLegacyAchievementLinks: (nextValue: boolean) => void | Promise<void>;
    onToggleLegacyGameLinks: (nextValue: boolean) => void | Promise<void>;
    onToggleShowDeveloperOptions: (nextValue: boolean) => void | Promise<void>;
    onToggleAutoPurgeService: (nextValue: boolean) => void | Promise<void>;
    onToggleTrackedSetsAutoCheck: (nextValue: boolean) => void | Promise<void>;
    onToggleTrackedSetsServiceEnabled: (nextValue: boolean) => void | Promise<void>;
    onToggleTrackedSetsKeepGamesFresh: (nextValue: boolean) => void | Promise<void>;
    onToggleMpStreamFull4k: (nextValue: boolean) => void | Promise<void>;
    onCycleTrackedSetsRefreshMinutes: () => void | Promise<void>;
    onToggleMilestonesServiceEnabled: (nextValue: boolean) => void | Promise<void>;
    onCycleMilestonesTickMinutes: () => void | Promise<void>;
    onCycleActivityCacheMonths: () => void | Promise<void>;
    onToggleDebugLogging: (nextValue: boolean) => void | Promise<void>;
    onToggleDeferModalCleanup: (nextValue: boolean) => void | Promise<void>;
    onToggleBackButtonsGlobal: (nextValue: boolean) => void | Promise<void>;
    onCycleBackButtonShortPressMs: () => void | Promise<void>;
    onCycleBackButtonLongPressMs: () => void | Promise<void>;
    onToggleBrowserSnapshot: (nextValue: boolean) => void | Promise<void>;
    onToggleMpFriendsEnabled: (nextValue: boolean) => void | Promise<void>;
    onToggleMpShowOnline: (nextValue: boolean) => void | Promise<void>;
    onToggleMpSuggestFriends: (nextValue: boolean) => void | Promise<void>;
    onCycleMpSubscribeRooms: () => void | Promise<void>;
    onToggleMpShortcutFallback: (nextValue: boolean) => void | Promise<void>;
    onTogglePlayShortcutFallback: (nextValue: boolean) => void | Promise<void>;
    onTogglePlayBackups: (nextValue: boolean) => void | Promise<void>;
    onTogglePlayTogetherBackups: (nextValue: boolean) => void | Promise<void>;
    onEditLobbyServer: () => void;
    onToggleLibraryBadge: (nextValue: boolean) => void | Promise<void>;
    onToggleLegacyCommentsLoading: (nextValue: boolean) => void | Promise<void>;
    onToggleBatterySaverDisablesSocialActivity: (nextValue: boolean) => void | Promise<void>;
    onToggleBatterySaverDisablesComments: (nextValue: boolean) => void | Promise<void>;
    onToggleBatterySaverDisablesFriendAvatars: (nextValue: boolean) => void | Promise<void>;
    onToggleBatterySaverDisablesPlayersNearYou: (nextValue: boolean) => void | Promise<void>;
    onToggleBatterySaverDisablesTrackedSets: (nextValue: boolean) => void | Promise<void>;
    onToggleDoNotDisturbDisablesDot: (nextValue: boolean) => void | Promise<void>;
    onToggleDoNotDisturbDisablesToast: (nextValue: boolean) => void | Promise<void>;
    onCycleNightModeBrightness: () => void | Promise<void>;
    onToggleNotifyDebugEnabled: (nextValue: boolean) => void | Promise<void>;
    onToggleNotifyDebugToast: (nextValue: boolean) => void | Promise<void>;
    onFireTestNotification: () => void | Promise<void>;
    onFireTestCommentNotification: () => void | Promise<void>;
    onFireTestUpdateNotification: () => void | Promise<void>;
    onFireTestTrackedSet: () => void | Promise<void>;
    onInjectFakeSelfName: () => void | Promise<void>;
    onInjectFakeFriendName: () => void | Promise<void>;
    onSimulateNoGame: () => void | Promise<void>;
    onPreviewBootCat: () => void | Promise<void>;
    onCycleIpcSlowThresholdMs: () => void | Promise<void>;
    onToggleLargeViewportBonusEnabled: (nextValue: boolean) => void | Promise<void>;
    onCycleLargeViewportBonus: () => void | Promise<void>;
    onCycleQamReturnDelayMs: () => void | Promise<void>;
    onCycleParallelRaCalls: () => void | Promise<void>;
    onCycleParallelCdnFetches: () => void | Promise<void>;
    onCycleMaxIconWorkers: () => void | Promise<void>;
    onCycleAvatarWorkers: () => void | Promise<void>;
    onCycleGameIconWorkers: () => void | Promise<void>;
    onCycleGameArtCacheCap: () => void | Promise<void>;
    onCycleAvatarCacheCap: () => void | Promise<void>;
    onCycleAchievementIconCacheGames: () => void | Promise<void>;
    onToggleFriendImageService: (nextValue: boolean) => void | Promise<void>;
    onToggleCommentsServiceWallCheck: (nextValue: boolean) => void | Promise<void>;
    onToggleValidateFriendsRoster: (nextValue: boolean) => void | Promise<void>;
    onCycleFisTickFrequencyMinutes: () => void | Promise<void>;
    onCycleCommentsServiceTickMinutes: () => void | Promise<void>;
    onCycleCommentsServiceFetchAmount: () => void | Promise<void>;
    onCycleFisRosterRefreshIntervalHours: () => void | Promise<void>;
    onToggleFisVerifyFavoriteAvatars: (nextValue: boolean) => void | Promise<void>;
    onToggleFisVerifyAllAvatars: (nextValue: boolean) => void | Promise<void>;
    onCycleBigListThreshold: () => void | Promise<void>;
    onCycleReturnStaggerFrames: () => void | Promise<void>;
    onToggleDynamicLoading: (nextValue: boolean) => void | Promise<void>;
    onCycleDynamicInitialRows: () => void | Promise<void>;
    onCycleDynamicRowStep: () => void | Promise<void>;
    onCycleDynamicPrefetchDistance: () => void | Promise<void>;
    onCycleDynamicSentinelRootMargin: () => void | Promise<void>;
    onToggleDynamicTrackedListLoading: (nextValue: boolean) => void | Promise<void>;
    onCycleDynamicTrackedListInitialRows: () => void | Promise<void>;
    onCycleDynamicTrackedListRowStep: () => void | Promise<void>;
    onCycleDynamicTrackedListPrefetchDistance: () => void | Promise<void>;
    onCycleDynamicTrackedListSentinelRootMargin: () => void | Promise<void>;
    onToggleDynamicTrackedSetsListLoading: (nextValue: boolean) => void | Promise<void>;
    onCycleDynamicTrackedSetsListInitialRows: () => void | Promise<void>;
    onCycleDynamicTrackedSetsListRowStep: () => void | Promise<void>;
    onCycleDynamicTrackedSetsListPrefetchDistance: () => void | Promise<void>;
    onCycleDynamicTrackedSetsListSentinelRootMargin: () => void | Promise<void>;
    onToggleDynamicGameNotesLoading: (nextValue: boolean) => void | Promise<void>;
    onCycleDynamicGameNotesInitialRows: () => void | Promise<void>;
    onCycleDynamicGameNotesRowStep: () => void | Promise<void>;
    onCycleDynamicGameNotesPrefetchDistance: () => void | Promise<void>;
    onCycleDynamicGameNotesSentinelRootMargin: () => void | Promise<void>;
    onToggleDynamicComments: (nextValue: boolean) => void | Promise<void>;
    onCycleDynamicCommentsInitialRows: () => void | Promise<void>;
    onCycleDynamicCommentsRowStep: () => void | Promise<void>;
    onCycleDynamicCommentsSentinelRootMargin: () => void | Promise<void>;
    onToggleDynamicFriendLoading: (nextValue: boolean) => void | Promise<void>;
    onToggleDynamicLeaderboardLoading: (nextValue: boolean) => void | Promise<void>;
    onToggleDynamicLeaderboardResults: (nextValue: boolean) => void | Promise<void>;
    onToggleDynamicActivityFeed: (nextValue: boolean) => void | Promise<void>;
    onToggleDynamicCompare: (nextValue: boolean) => void | Promise<void>;
    onToggleDynamicFriendPicker: (nextValue: boolean) => void | Promise<void>;
    onToggleDynamicAllGames: (nextValue: boolean) => void | Promise<void>;
    onToggleDynamicTrackedGames: (nextValue: boolean) => void | Promise<void>;
    onToggleDynamicBadges: (nextValue: boolean) => void | Promise<void>;
    onToggleDynamicFollowedRanking: (nextValue: boolean) => void | Promise<void>;
    onCycleBlockPadding: () => void | Promise<void>;
    onCycleButtonSpacing: () => void | Promise<void>;
    onCycleAchievementStyle: () => void | Promise<void>;
    onCycleTrackedHeaderStyle: () => void | Promise<void>;
    onCycleNotesHeaderStyle: () => void | Promise<void>;
    onCycleGeneralHeaderStyle: () => void | Promise<void>;
    onCycleTrackedEventsHeaderStyle: () => void | Promise<void>;
    onCycleMilestonesHeaderStyle: () => void | Promise<void>;
    onCycleOptionsHeaderStyle: () => void | Promise<void>;
    onSetOptionsSectionCollapsed: (id: OptionsSectionId, collapsed: boolean) => void;
    onCycleTrackedColor: () => void | Promise<void>;
    onCycleSocialEntryDefault: () => void | Promise<void>;
    onCycleActivityCardAction: () => void | Promise<void>;
    onCycleUiSize: () => void | Promise<void>;
    onCycleAchievementTextScale: () => void | Promise<void>;
    onCycleCommentsTextScale: () => void | Promise<void>;
    onCycleTextScale: () => void | Promise<void>;
    onCycleTitleScale: () => void | Promise<void>;
    onCycleHeaderScale: () => void | Promise<void>;
    onCycleBannerScale: () => void | Promise<void>;
    onCycleModalScale: () => void | Promise<void>;
    onApplyScalePreset: (preset: ScalePreset) => void | Promise<void>;
    onApplyMainUiPreset: (preset: MainUiPreset) => void | Promise<void>;
    onToggleQuickMenuShortcut: (id: QuickMenuShortcut, nextValue: boolean) => void | Promise<void>;
    onCycleShortcutBinding: (button: ShortcutButton) => void | Promise<void>;
    onCycleShortcutBindingBack: (button: ShortcutButton) => void | Promise<void>;
    onClearShortcutBinding: (button: ShortcutButton) => void | Promise<void>;
    onOpenShortcutPicker: (button: ShortcutButton) => void | Promise<void>;
    onToggleShowIcons: (nextValue: boolean) => void | Promise<void>;
    onToggleAutoRefresh: (nextValue: boolean) => void | Promise<void>;
    onToggleRememberLastPage: (nextValue: boolean) => void | Promise<void>;
    onCycleControllerGlyphStyle: () => void | Promise<void>;
    onToggleColoredGlyphs: (value: boolean) => void | Promise<void>;
    onToggleShowAButtonMode: (nextValue: boolean) => void | Promise<void>;
    onToggleShowAButtonModeTracked: (nextValue: boolean) => void | Promise<void>;
    onToggleShowAButtonModeEvents: (nextValue: boolean) => void | Promise<void>;
    onToggleShowSocialHubButton: (nextValue: boolean) => void | Promise<void>;
    onToggleShowTrackedSetsButton: (nextValue: boolean) => void | Promise<void>;
    onToggleShowOptionsButton: (nextValue: boolean) => void | Promise<void>;
    onToggleShowEventsButton: (nextValue: boolean) => void | Promise<void>;
    onToggleGameButton: (id: HideableGameButton, shown: boolean) => void | Promise<void>;
    onToggleShowMilestonesButton: (nextValue: boolean) => void | Promise<void>;
    onToggleShowMilestones: (nextValue: boolean) => void | Promise<void>;
    onToggleShowAllToggleMain: (nextValue: boolean) => void | Promise<void>;
    onToggleShowAllToggleFriend: (nextValue: boolean) => void | Promise<void>;
    onToggleShowTrackedNotesMain: (nextValue: boolean) => void | Promise<void>;
    onToggleShowRichPresence: (nextValue: boolean) => void | Promise<void>;
    onToggleShowPlayButtonMain: (nextValue: boolean) => void | Promise<void>;
    onToggleShowPlayButtonGameOverview: (nextValue: boolean) => void | Promise<void>;
    onToggleShowPlayButtonSearchGames: (nextValue: boolean) => void | Promise<void>;
    onToggleShowPlayTogether: (nextValue: boolean) => void | Promise<void>;
    onToggleShowRetroPoints: (nextValue: boolean) => void | Promise<void>;
    onToggleAlwaysStaggerMounting: (nextValue: boolean) => void | Promise<void>;
    onOpenLanguage: () => void | Promise<void>;
    onHome: () => void | Promise<void>;
};

type OptionsPageProps = {
    state: OptionsPageState;
    actions: OptionsPageActions;
};

function OptionsPage(props: OptionsPageProps) {
    const { state, actions } = props;
    const landingWindowsRef = useRef<OptionsLandingWindows | null>(null);
    usePageLanding({
        view: "options",
        tabPath: [state.activeOptionsTab],
        restoreTabPath: ([tab]) => {
            const next = OPTIONS_TABS.find((entry) => entry.id === tab);
            if (!next || next.id === state.activeOptionsTab) {
                return false;
            }
            actions.onSelectOptionsTab(next.id);
            return true;
        },
        defaultKey: "options:back",
        holds: (key) => Boolean(landingWindowsRef.current?.holds(key)),
        open: (key) => landingWindowsRef.current?.open(key),
        reveal: (key) => Boolean(landingWindowsRef.current?.reveal(key))
    });
    const disabled = state.loading || state.saving || state.clearingAllCache;
    const clearCacheDisabled = disabled || state.clearingCache;
    const buttonOuterStyle = regularButtonSpacingStyle(state.buttonSpacing);

    // Tab strip state
    const [focusedTab, setFocusedTab] = useState<OptionsTab | null>(null);
    const [hoveredTab, setHoveredTab] = useState<OptionsTab | null>(null);

    function handleTabFocus(id: OptionsTab) {
        setFocusedTab(id);
    }

    function handleTabBlur(id: OptionsTab) {
        setFocusedTab((current) => {
            if (current !== id) {
                return current;
            }

            return null;
        });
    }

    function handleTabHover(id: OptionsTab) {
        if (disabled) {
            return;
        }

        setHoveredTab(id);
    }

    function handleTabUnhover(id: OptionsTab) {
        setHoveredTab((current) => {
            if (current !== id) {
                return current;
            }

            return null;
        });
    }

    function handleTabClick(id: OptionsTab) {
        if (id === state.activeOptionsTab) {
            return;
        }

        actions.onSelectOptionsTab(id);
    }

    const previewTab = hoveredTab ?? focusedTab;
    const previewedOrActive = previewTab ?? state.activeOptionsTab;
    const previewedTab = OPTIONS_TABS.find((entry) => entry.id === previewedOrActive);
    const previewLabel = previewedTab ? t(state.language, previewedTab.labelKey) : "";

    return (
        <>
        <PanelSection>
            <PageNavStrip
                title={t(state.language, "Options")}
                buttonSpacing={state.buttonSpacing}
                onHome={actions.onHome}
                help={<PageHelpButton focusKey="options:guide" guide="options" />}
            />
            <BackButton
                label={t(state.language, "← Back to Main")}
                focusKey="options:back"
                navAutoFocus
                buttonSpacing={state.buttonSpacing}
                onClick={actions.onBack}
                disabled={state.loading || state.saving}
            />

            <PanelSectionRow>
                <div
                    style={{
                        width: "100%",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: "6px",
                        padding: "14px 0 0 0"
                    }}
                >
                    <Focusable
                        flow-children="row"
                        style={{
                            display: "flex",
                            gap: "8px",
                            width: "100%",
                            justifyContent: "center"
                        }}
                    >
                        {OPTIONS_TABS.map((tab) => {
                            const isActive = state.activeOptionsTab === tab.id;
                            const isPreviewed = previewTab === tab.id;
                            const Icon = tab.Icon;

                            return (
                                <FocusTarget
                                    key={tab.focusKey}
                                    focusKey={tab.focusKey}
                                    onMouseEnter={() => handleTabHover(tab.id)}
                                    onMouseLeave={() => handleTabUnhover(tab.id)}
                                    style={{
                                        display: "flex",
                                        flexDirection: "column",
                                        alignItems: "center",
                                        width: "44px"
                                    }}
                                >
                                    <DialogButton
                                        onClick={() => handleTabClick(tab.id)}
                                        onGamepadFocus={() => handleTabFocus(tab.id)}
                                        onGamepadBlur={() => handleTabBlur(tab.id)}
                                        disabled={disabled}
                                        style={{
                                            minWidth: 0,
                                            width: "44px",
                                            height: "38px",
                                            padding: "4px 2px",
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "center",
                                            opacity: isActive || isPreviewed ? 1 : 0.7,
                                            outline: isActive ? "1px solid rgba(255,255,255,0.65)" : undefined,
                                            boxShadow: isPreviewed
                                                ? "0 0 0 2px rgba(255,255,255,0.55), 0 2px 8px rgba(0,0,0,0.35)"
                                                : undefined
                                        }}
                                    >
                                        <Icon size={18} />
                                    </DialogButton>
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
                            minHeight: "1em",
                            opacity: 0.92
                        }}
                    >
                        {previewLabel}
                    </div>
                </div>
            </PanelSectionRow>

            <Focusable key={`options:tab:${state.activeOptionsTab}`} resetNavOnEntry>
                <OptionsTabBody
                    tab={state.activeOptionsTab}
                    tabSpecs={TAB_SPECS}
                    state={state}
                    actions={actions}
                    buttonOuterStyle={buttonOuterStyle}
                    disabled={disabled}
                    clearCacheDisabled={clearCacheDisabled}
                    landingWindowsRef={landingWindowsRef}
                />
            </Focusable>
        </PanelSection>
        </>
    );
}

// Tab content components

function videoLocationValue(state: OptionsPageState): string {
    const move = state.memoriesVideoMove;
    if (move.state === "copying" && move.files > 0) {
        return t(state.language, "Copying {{done}} of {{total}}", { done: move.copied, total: move.files });
    }
    if (move.state === "checking") {
        return t(state.language, "Checking space");
    }
    if (move.state === "verifying" || move.state === "finishing") {
        return t(state.language, "Checking the copy");
    }
    if (!move.rootAvailable) {
        return t(state.language, "Drive not connected");
    }
    if (move.state === "failed") {
        return t(state.language, videoMoveErrorKey(move.error));
    }
    return t(state.language, move.picked ? "Custom" : "Default");
}

const SYSTEM_SPECS: RowSpec[] = [
    { key: "options:about", section: "system-account", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onGoToAbout}
            disabled={disabled}
            label={t(state.language, "About")}
            help={t(state.language, "help_about")}
        />
    ) },
    { key: "options:language", section: "system-account", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onOpenLanguage}
            disabled={disabled}
            label={t(state.language, "Language")}
            value={LANGUAGES[state.language]?.label ?? state.language}
            help={t(state.language, "help_language")}
        />
    ) },
    { key: "options:add-user", section: "system-account", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onAddUser}
            disabled={disabled || state.checkingGame}
            label={t(state.language, "Add User")}
            help={t(state.language, "help_add_user")}
        />
    ) },
    { key: "options:switch-user", section: "system-account", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onSwitchUser}
            disabled={disabled || state.checkingGame || state.users.length === 0}
            label={t(state.language, "User Accounts")}
            help={t(state.language, "help_switch_user")}
        />
    ) },
    { key: "options:edit", section: "system-account", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onEditCredentials}
            disabled={disabled || state.checkingGame}
            label={t(state.language, "Edit Credentials")}
            help={t(state.language, "help_edit_credentials")}
        />
    ) },
    { key: "options:setup-profiles", section: "system-account", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onOpenSetupProfiles}
            disabled={disabled || state.checkingGame}
            label={t(state.language, "Social Presets")}
            help={t(state.language, "help_setup_profiles")}
        />
    ) },
    { key: "options:playstyle-presets", section: "system-account", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onOpenPlaystylePresets}
            disabled={disabled || state.checkingGame}
            label={t(state.language, "Playstyle Presets")}
            help={t(state.language, "help_playstyle_presets")}
        />
    ) },
    { key: "options:refresh", section: "system-general", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onRefreshNow}
            disabled={disabled || state.checkingGame}
            label={state.loading ? t(state.language, "Refreshing...") : t(state.language, "Refresh Now")}
            help={t(state.language, "help_refresh_now")}
        />
    ) },
    { key: "options:toggle:autoPurgeService", section: "system-general", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Auto-Purge Service")}
            value={state.autoPurgeService}
            onChange={actions.onToggleAutoPurgeService}
            disabled={disabled}
            help={t(state.language, "help_auto_purge_service")}
        />
    ) },
    { key: "options:toggle:libraryBadge", section: "system-general", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Steam Library Badges")}
            value={state.libraryBadge}
            onChange={actions.onToggleLibraryBadge}
            disabled={disabled}
            help={t(state.language, "help_library_badge")}
        />
    ) },
    { key: "options:toggle:playShortcutFallback", section: "system-general", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Play Through Emulator Shortcuts")}
            value={state.playShortcutFallback}
            onChange={actions.onTogglePlayShortcutFallback}
            disabled={disabled}
            help={t(state.language, "help_play_shortcut_fallback")}
        />
    ) },
    { key: "options:remove-streaming", section: "system-general", render: ({ state, disabled, row }) => (
        <OptionConfirm
            {...row}
            buttonSpacing={state.buttonSpacing}
            idleLabel={t(state.language, "Remove Stream Tools")}
            armedLabel={t(state.language, "Press again to confirm")}
            onConfirm={() => void pressRemoveStreaming(state.language)}
            disabled={disabled}
            help={t(state.language, "Removes the streaming tools needed for Stream Play. If you host or join a Stream Play room again, CheevoDeck will offer to download them again.")}
        />
    ) },
    { key: "options:reset-settings", section: "system-general", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onResetSettings}
            disabled={disabled}
            label={t(state.language, "Reset Settings")}
            help={t(state.language, "help_reset_settings")}
        />
    ) },
    { key: "options:toggle:memoriesAutoCapture", section: "system-memories", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Enable Memories")}
            value={state.memoriesAutoCapture}
            onChange={actions.onToggleMemoriesAutoCapture}
            disabled={disabled}
            help={t(state.language, "help_memories_auto_capture")}
        />
    ) },
    { key: "options:memories-per-page", section: "system-memories", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleMemoriesPerPage}
            disabled={disabled}
            label={t(state.language, "Memories Per Page")}
            value={memoriesPerPageLabel(state.memoriesPerPage)}
            help={t(state.language, "help_memories_per_page")}
        />
    ) },
    { key: "options:toggle:memoriesDeleteSource", section: "system-memories", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Delete Source Screenshot")}
            value={state.memoriesDeleteSource}
            onChange={actions.onToggleMemoriesDeleteSource}
            disabled={disabled}
            help={t(state.language, "help_memories_delete_source")}
        />
    ) },
    { key: "options:toggle:memoriesVideo", section: "system-memories", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Save Clips as Memories")}
            value={state.memoriesVideo}
            onChange={actions.onToggleMemoriesVideo}
            disabled={disabled}
            help={t(state.language, "help_memories_video")}
        />
    ) },
    { key: "options:memories-video-path", section: "system-memories", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onPickMemoriesVideoPath}
            disabled={disabled || !state.memoriesVideoMove.rootAvailable}
            label={t(state.language, "Video Clip Location")}
            value={videoLocationValue(state)}
            help={t(state.language, "help_memories_video_path")}
        />
    ) },
    { key: "static:options:memories-video-root", section: "system-memories", when: ({ state }) => state.memoriesVideoMove.root !== "", render: ({ state }) => (
        <PanelSectionRow>
            <div style={{ ...bodyTextStyle(), wordBreak: "break-word" }}>
                {state.memoriesVideoMove.root}
            </div>
        </PanelSectionRow>
    ) },
    { key: "options:memories-video-default", section: "system-memories", fallbacks: ["options:memories-video-path"], when: ({ state }) => state.memoriesVideoPath !== "", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onUseDefaultMemoriesVideoPath}
            disabled={disabled || !state.memoriesVideoMove.rootAvailable}
            label={t(state.language, "Use the Default Video Location")}
            help={t(state.language, "help_memories_video_default")}
        />
    ) },
    { key: "options:toggle:memoriesDeleteSteamClip", section: "system-memories", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Delete Source Clip")}
            value={state.memoriesDeleteSteamClip}
            onChange={actions.onToggleMemoriesDeleteSteamClip}
            disabled={disabled}
            help={t(state.language, "help_memories_delete_steam_clip")}
        />
    ) },
    { key: "options:toggle:memoriesRemux", section: "system-memories", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Remux Clips")}
            value={state.memoriesRemux}
            onChange={actions.onToggleMemoriesRemux}
            disabled={disabled}
            help={t(state.language, "help_memories_remux")}
        />
    ) },
    { key: "options:memories-share-quality", section: "system-memories", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleMemoriesShareQuality}
            disabled={disabled}
            label={t(state.language, "Share Quality")}
            value={memoriesShareQualityLabel(state.memoriesShareQuality, state.language)}
            help={t(state.language, "help_memories_share_quality")}
        />
    ) },
    { key: "options:memories-encode-priority", section: "system-memories", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleMemoriesEncodePriority}
            disabled={disabled}
            label={t(state.language, "Encode Priority")}
            value={memoriesEncodePriorityLabel(state.memoriesEncodePriority, state.language)}
            help={t(state.language, "help_memories_encode_priority")}
        />
    ) },
    { key: "options:links-open-in", section: "system-web-browser", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleLinksOpenInWebBrowser}
            disabled={disabled}
            label={t(state.language, "Open Links In")}
            value={t(state.language, state.linksOpenInWebBrowser ? "Web Browser" : "Steam Browser")}
            help={t(state.language, "help_open_links_in")}
        />
    ) },
    { key: "options:toggle:trackedSetsServiceEnabled", section: "system-mastery-goals", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Mastery Goals Service")}
            value={state.trackedSetsServiceEnabled}
            onChange={actions.onToggleTrackedSetsServiceEnabled}
            disabled={disabled}
            help={t(state.language, "help_tracked_sets_service")}
        />
    ) },
    { key: "options:toggle:trackedSetsKeepGamesFresh", section: "system-mastery-goals", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Keep Games Page Fresh")}
            value={state.trackedSetsKeepGamesFresh}
            onChange={actions.onToggleTrackedSetsKeepGamesFresh}
            disabled={disabled}
            help={t(state.language, "help_tracked_sets_keep_games_fresh")}
        />
    ) },
    { key: "options:toggle:trackedSetsAutoCheck", section: "system-mastery-goals", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Auto-Check Mastery Goals")}
            value={state.trackedSetsAutoCheck}
            onChange={actions.onToggleTrackedSetsAutoCheck}
            disabled={disabled}
            help={t(state.language, "help_tracked_sets_auto_check")}
        />
    ) },
    { key: "options:toggle:milestonesServiceEnabled", section: "system-milestones", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Milestones Service")}
            value={state.milestonesServiceEnabled}
            onChange={actions.onToggleMilestonesServiceEnabled}
            disabled={disabled}
            help={t(state.language, "help_milestones_service")}
        />
    ) },
    { key: "static:options:dnd-info", section: "system-dnd", render: ({ state }) => (
        <PanelSectionRow>
            <InfoText>{t(state.language, "help_do_not_disturb_disabled_features")}</InfoText>
        </PanelSectionRow>
    ) },
    { key: "options:toggle:doNotDisturbDisablesDot", section: "system-dnd", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Notification Dot")}
            value={state.doNotDisturbDisablesDot}
            onChange={actions.onToggleDoNotDisturbDisablesDot}
            disabled={disabled}
            help={t(state.language, "help_do_not_disturb_dot")}
        />
    ) },
    { key: "options:toggle:doNotDisturbDisablesToast", section: "system-dnd", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Notification Toasts")}
            value={state.doNotDisturbDisablesToast}
            onChange={actions.onToggleDoNotDisturbDisablesToast}
            disabled={disabled}
            help={t(state.language, "help_do_not_disturb_toast")}
        />
    ) },
    { key: "options:night-mode-intensity", section: "system-night-mode", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleNightModeBrightness}
            disabled={disabled}
            label={t(state.language, "Night Mode Intensity")}
            value={nightModeBrightnessLabel(state.nightModeBrightness)}
            help={t(state.language, "help_night_mode_intensity")}
        />
    ) },
    { key: "static:options:standby-info", section: "system-standby", render: ({ state }) => (
        <PanelSectionRow>
            <InfoText>{t(state.language, "help_battery_saver_disabled_services")}</InfoText>
        </PanelSectionRow>
    ) },
    { key: "options:toggle:batterySaverDisablesSocialActivity", section: "system-standby", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Social Activity")}
            value={state.batterySaverDisablesSocialActivity}
            onChange={actions.onToggleBatterySaverDisablesSocialActivity}
            disabled={disabled}
            help={t(state.language, "help_battery_saver_social_activity")}
        />
    ) },
    { key: "options:toggle:batterySaverDisablesComments", section: "system-standby", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Comments")}
            value={state.batterySaverDisablesComments}
            onChange={actions.onToggleBatterySaverDisablesComments}
            disabled={disabled}
            help={t(state.language, "help_battery_saver_comments")}
        />
    ) },
    { key: "options:toggle:batterySaverDisablesFriendAvatars", section: "system-standby", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Friend Avatars")}
            value={state.batterySaverDisablesFriendAvatars}
            onChange={actions.onToggleBatterySaverDisablesFriendAvatars}
            disabled={disabled}
            help={t(state.language, "help_battery_saver_friend_avatars")}
        />
    ) },
    { key: "options:toggle:batterySaverDisablesPlayersNearYou", section: "system-standby", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Players Near You")}
            value={state.batterySaverDisablesPlayersNearYou}
            onChange={actions.onToggleBatterySaverDisablesPlayersNearYou}
            disabled={disabled}
            help={t(state.language, "help_battery_saver_players_near_you")}
        />
    ) },
    { key: "options:toggle:batterySaverDisablesTrackedSets", section: "system-standby", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Mastery Goals")}
            value={state.batterySaverDisablesTrackedSets}
            onChange={actions.onToggleBatterySaverDisablesTrackedSets}
            disabled={disabled}
            help={t(state.language, "help_battery_saver_tracked_sets")}
        />
    ) },
    { key: "options:toggle:batterySaverDisablesMilestones", section: "system-standby", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Milestones")}
            value={state.batterySaverDisablesMilestones}
            onChange={actions.onToggleBatterySaverDisablesMilestones}
            disabled={disabled}
            help={t(state.language, "help_battery_saver_milestones")}
        />
    ) },
    { key: "options:toggle:batterySaverDisablesEzFriends", section: "system-standby", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Play Together Friends")}
            value={state.batterySaverDisablesEzFriends}
            onChange={actions.onToggleBatterySaverDisablesEzFriends}
            disabled={disabled}
            help={t(state.language, "help_battery_saver_ez_friends")}
        />
    ) },
    { key: "options:toggle:batterySaverDisablesFileWatcher", section: "system-standby", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "File Watcher")}
            value={state.batterySaverDisablesFileWatcher}
            onChange={actions.onToggleBatterySaverDisablesFileWatcher}
            disabled={disabled}
            help={t(state.language, "help_battery_saver_file_watcher")}
        />
    ) },
    { key: "options:toggle:batterySaverDisablesMemories", section: "system-standby", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Memories")}
            value={state.batterySaverDisablesMemories}
            onChange={actions.onToggleBatterySaverDisablesMemories}
            disabled={disabled}
            help={t(state.language, "help_battery_saver_memories")}
        />
    ) },
    { key: "static:options:shortcuts-info", section: "system-mapped-shortcuts", render: ({ state }) => (
        <PanelSectionRow>
            <InfoText>{t(state.language, "help_mapped_shortcuts")}</InfoText>
        </PanelSectionRow>
    ) },
    { key: "options:toggle:backButtonsGlobal", section: "system-mapped-shortcuts", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Global Buttons")}
            value={state.backButtonsGlobal}
            onChange={actions.onToggleBackButtonsGlobal}
            disabled={disabled}
            help={t(state.language, "help_back_buttons_global")}
        />
    ) },
    { key: "options:back-button-short-press-ms", section: "system-mapped-shortcuts", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleBackButtonShortPressMs}
            disabled={disabled}
            label={t(state.language, "Short Press Time")}
            value={backButtonShortPressMsLabel(state.backButtonShortPressMs, state.language)}
            help={t(state.language, "help_short_press_time")}
        />
    ) },
    { key: "options:back-button-long-press-ms", section: "system-mapped-shortcuts", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleBackButtonLongPressMs}
            disabled={disabled}
            label={t(state.language, "Long Press Time")}
            value={backButtonLongPressMsLabel(state.backButtonLongPressMs)}
            help={
                <>
                    {t(state.language, "help_long_press_time", { ms: state.backButtonShortPressMs + state.backButtonLongPressMs })}
                    {state.backButtonLongPressMs < LONG_PRESS_GAP_RECOMMENDED_MS && (
                        <>
                            <br />
                            {t(state.language, "long_press_gap_warning")}
                        </>
                    )}
                </>
            }
        />
    ) },
    { key: "options:toggle:browserSnapshot", section: "system-mapped-shortcuts", when: ({ state }) => state.showDeveloperOptions, render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Browser Snapshot")}
            value={state.browserSnapshot}
            onChange={actions.onToggleBrowserSnapshot}
            disabled={disabled}
            help={t(state.language, "help_browser_snapshot")}
        />
    ) },
    { key: "static:options:shortcut-hints", section: "system-mapped-shortcuts", when: ({ state }) => !state.mouseKeyboardMode, render: ({ state }) => (
        <PanelSectionRow>
            <ButtonHints
                style={state.controllerGlyphStyle}
                hints={[
                    { button: "a", label: t(state.language, "Select") },
                    { button: "l1", label: t(state.language, "Previous") },
                    { button: "r1", label: t(state.language, "Next") },
                    { button: "x", label: t(state.language, "Clear") }
                ]}
            />
        </PanelSectionRow>
    ) },
    ...SHORTCUT_BUTTONS.map((entry): RowSpec => ({
        key: shortcutRowFocusKey(entry.id),
        section: "system-mapped-shortcuts",
        render: ({ state, actions, buttonOuterStyle, disabled, glyphStyle, row }) => (
            <OptionValueRow
                {...row}
                outerStyle={buttonOuterStyle}
                onClick={() => actions.onOpenShortcutPicker(entry.id)}
                onButtonDown={(evt) => {
                    if (evt?.detail?.button === BUTTON_BUMPER_LEFT) {
                        playOkSound();
                        void actions.onCycleShortcutBindingBack(entry.id);
                        return;
                    }
                    if (evt?.detail?.button === BUTTON_BUMPER_RIGHT) {
                        playOkSound();
                        void actions.onCycleShortcutBinding(entry.id);
                        return;
                    }
                    if (evt?.detail?.button === BUTTON_SECONDARY && state.shortcutBindings[entry.id] !== "none") {
                        playOkSound();
                        void actions.onClearShortcutBinding(entry.id);
                    }
                }}
                disabled={disabled || longPressBlocked(entry.id, state.shortcutBindings)}
                label={
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                        {shortcutButtonGlyphs(entry.id).map((glyph) => (
                            <ButtonGlyph key={glyph} button={glyph} style={glyphStyle} size="1.2em" />
                        ))}
                        {shortcutButtonLabel(entry.id, state.language)}
                    </span>
                }
                value={shortcutActionLabel(state.shortcutBindings[entry.id], state.language)
                    + (worksOutsidePanel(entry.id, state.shortcutBindings[entry.id]) ? "*" : "")}
                help={t(state.language, entry.helpKey)}
            />
        )
    })),
    { key: "static:options:shortcut-footnote", section: "system-mapped-shortcuts", when: ({ showGlobalFootnote }) => showGlobalFootnote, render: ({ state }) => (
        <PanelSectionRow>
            <InfoText>{t(state.language, "*Supported for Global Buttons")}</InfoText>
        </PanelSectionRow>
    ) },
    { key: "options:toggle:showDeveloperOptions", section: "system-developer", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Developer Options")}
            value={state.showDeveloperOptions}
            onChange={actions.onToggleShowDeveloperOptions}
            disabled={disabled}
            help={t(state.language, "help_show_developer_options")}
        />
    ) },
];

const GUI_SPECS: RowSpec[] = [
    { key: "options:preset-portable", section: "gui-scaling-presets", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={() => actions.onApplyScalePreset("portable")}
            disabled={disabled}
            label={t(state.language, "Portable")}
            help={t(state.language, "help_preset_portable")}
        />
    ) },
    { key: "options:preset-big-screen", section: "gui-scaling-presets", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={() => actions.onApplyScalePreset("bigScreen")}
            disabled={disabled}
            label={t(state.language, "Big Screen")}
            help={t(state.language, "help_preset_big_screen")}
        />
    ) },
    { key: "options:preset-big-text", section: "gui-scaling-presets", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={() => actions.onApplyScalePreset("bigText")}
            disabled={disabled}
            label={t(state.language, "Big Text")}
            help={t(state.language, "help_preset_big_text")}
        />
    ) },
    { key: "options:main-ui-default", section: "gui-main-ui-presets", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={() => actions.onApplyMainUiPreset("default")}
            disabled={disabled}
            label={t(state.language, "Default View")}
            help={t(state.language, "help_preset_default_view")}
        />
    ) },
    { key: "options:main-ui-compact", section: "gui-main-ui-presets", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={() => actions.onApplyMainUiPreset("compact")}
            disabled={disabled}
            label={t(state.language, "Compact View")}
            help={t(state.language, "help_preset_compact_view")}
        />
    ) },
    { key: "static:options:quick-menu-info", section: "gui-quick-menu", render: ({ state }) => (
        <PanelSectionRow>
            <InfoText>{t(state.language, "help_quick_menu_shortcuts")}</InfoText>
        </PanelSectionRow>
    ) },
    ...QUICK_MENU_SHORTCUTS.flatMap((entry): RowSpec[] => [
        {
            key: `options:toggle:quickMenuShortcuts:${entry.id}`,
            section: "gui-quick-menu",
            render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
                <OptionToggle
                    {...row}
                    outerStyle={buttonOuterStyle}
                    label={t(state.language, entry.labelKey)}
                    value={state.quickMenuShortcuts.includes(entry.id)}
                    controlled
                    onChange={(nextValue) => actions.onToggleQuickMenuShortcut(entry.id, nextValue)}
                    disabled={disabled}
                    help={t(state.language, entry.helpKey)}
                />
            )
        },
        {
            key: `static:options:qm-error:${entry.id}`,
            section: "gui-quick-menu",
            when: ({ state }) => state.quickMenuShortcutRefused === entry.id,
            render: ({ state }) => (
                <PanelSectionRow>
                    <ErrorText>{t(state.language, "You can only choose up to eight customizable links.")}</ErrorText>
                </PanelSectionRow>
            )
        }
    ]),
    { key: "options:block-padding", section: "gui-layout", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleBlockPadding}
            disabled={disabled}
            label={t(state.language, "Block Padding")}
            value={`${blockPaddingLabel(state.blockPadding, state.language)} (${state.blockPadding}px)`}
            help={t(state.language, "help_block_padding")}
        />
    ) },
    { key: "options:ui-size", section: "gui-layout", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleUiSize}
            disabled={disabled}
            label={t(state.language, "Card Scale")}
            value={scaleStepLabel(state.uiSize, state.language)}
            help={t(state.language, "help_view_size")}
        />
    ) },
    { key: "options:achievement-text-scale", section: "gui-layout", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleAchievementTextScale}
            disabled={disabled}
            label={t(state.language, "Achievement Text Scale")}
            value={scaleStepLabel(state.achievementTextScale, state.language)}
            help={t(state.language, "help_achievement_text_scale")}
        />
    ) },
    { key: "options:comments-text-scale", section: "gui-layout", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleCommentsTextScale}
            disabled={disabled}
            label={t(state.language, "Comments Text Scale")}
            value={scaleStepLabel(state.commentsTextScale, state.language)}
            help={t(state.language, "help_comments_text_scale")}
        />
    ) },
    { key: "options:text-scale", section: "gui-layout", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleTextScale}
            disabled={disabled}
            label={t(state.language, "Text Scale")}
            value={scaleStepLabel(state.textScale, state.language)}
            help={t(state.language, "help_text_scale")}
        />
    ) },
    { key: "options:title-scale", section: "gui-layout", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleTitleScale}
            disabled={disabled}
            label={t(state.language, "Title Scale")}
            value={scaleStepLabel(state.titleScale, state.language)}
            help={t(state.language, "help_title_scale")}
        />
    ) },
    { key: "options:header-scale", section: "gui-layout", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleHeaderScale}
            disabled={disabled}
            label={t(state.language, "Header Scale")}
            value={scaleStepLabel(state.headerScale, state.language)}
            help={t(state.language, "help_header_scale")}
        />
    ) },
    { key: "options:banner-scale", section: "gui-layout", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleBannerScale}
            disabled={disabled}
            label={t(state.language, "Banner Scale")}
            value={scaleStepLabel(state.bannerScale, state.language)}
            help={t(state.language, "help_banner_scale")}
        />
    ) },
    { key: "options:modal-scale", section: "gui-layout", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleModalScale}
            disabled={disabled}
            label={t(state.language, "Modal Scale")}
            value={scaleStepLabel(state.modalScale, state.language)}
            help={t(state.language, "help_modal_scale")}
        />
    ) },
    { key: "options:controller-glyph-style", section: "gui-layout", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleControllerGlyphStyle}
            disabled={disabled}
            label={t(state.language, "Button Glyphs")}
            value={controllerGlyphStyleLabel(state.controllerGlyphStyle, state.language)}
            help={t(state.language, "help_controller_glyph_style")}
        />
    ) },
    { key: "options:toggle:coloredGlyphs", section: "gui-layout", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Colored Glyphs")}
            value={state.coloredGlyphs}
            onChange={actions.onToggleColoredGlyphs}
            disabled={disabled}
            help={t(state.language, "help_colored_glyphs")}
        />
    ) },
    { key: "options:toggle:showRetroPoints", section: "gui-appearance", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show RetroPoints")}
            value={state.showRetroPoints}
            onChange={actions.onToggleShowRetroPoints}
            disabled={disabled}
            help={t(state.language, "help_show_retro_points")}
        />
    ) },
    { key: "options:achievement-style", section: "gui-appearance", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleAchievementStyle}
            disabled={disabled}
            label={t(state.language, "Achievement Style")}
            value={achievementStyleLabel(state.achievementStyle, state.language)}
            help={t(state.language, "help_achievement_style")}
        />
    ) },
    { key: "options:tracked-color", section: "gui-appearance", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleTrackedColor}
            disabled={disabled}
            label={t(state.language, "Tracked Color")}
            value={t(state.language, trackedColorLabelKey(state.trackedColor))}
            accentColor={trackedColorHex(state.trackedColor)}
            help={t(state.language, "help_tracked_color")}
        />
    ) },
    { key: "options:unlock-history", section: "gui-appearance", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleUnlockHistoryDays}
            disabled={disabled}
            label={t(state.language, "Unlock History")}
            value={unlockHistoryDaysLabel(state.unlockHistoryDays, state.language)}
            help={t(state.language, "help_unlock_history")}
        />
    ) },
    { key: "options:tracked-header-style", section: "gui-formatting", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleTrackedHeaderStyle}
            disabled={disabled}
            label={t(state.language, "Tracked Header Style")}
            value={headerStyleLabel(state.trackedHeaderStyle, state.language)}
            help={t(state.language, "help_tracked_header_style")}
        />
    ) },
    { key: "options:notes-header-style", section: "gui-formatting", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleNotesHeaderStyle}
            disabled={disabled}
            label={t(state.language, "Notes Header Style")}
            value={headerStyleLabel(state.notesHeaderStyle, state.language)}
            help={t(state.language, "help_notes_header_style")}
        />
    ) },
    { key: "options:tracked-events-header-style", section: "gui-formatting", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleTrackedEventsHeaderStyle}
            disabled={disabled}
            label={t(state.language, "Tracked Events Header Style")}
            value={headerStyleLabel(state.trackedEventsHeaderStyle, state.language)}
            help={t(state.language, "help_tracked_events_header_style")}
        />
    ) },
    { key: "options:milestones-header-style", section: "gui-formatting", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleMilestonesHeaderStyle}
            disabled={disabled}
            label={t(state.language, "Milestones Header Style")}
            value={headerStyleLabel(state.milestonesHeaderStyle, state.language)}
            help={t(state.language, "help_milestones_header_style")}
        />
    ) },
    { key: "options:options-header-style", section: "gui-formatting", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleOptionsHeaderStyle}
            disabled={disabled}
            label={t(state.language, "Options Header Style")}
            value={headerStyleLabel(state.optionsHeaderStyle, state.language)}
            help={t(state.language, "help_options_header_style")}
        />
    ) },
    { key: "options:general-header-style", section: "gui-formatting", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleGeneralHeaderStyle}
            disabled={disabled}
            label={t(state.language, "General Header Style")}
            value={headerStyleLabel(state.generalHeaderStyle, state.language)}
            help={t(state.language, "help_general_header_style")}
        />
    ) },
    { key: "options:toggle:showMilestones", section: "gui-main-menu", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Milestones Button")}
            value={state.showMilestones}
            onChange={actions.onToggleShowMilestones}
            disabled={disabled}
            help={t(state.language, "help_show_milestones_button")}
        />
    ) },
    { key: "options:toggle:showMilestonesButton", section: "gui-main-menu", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Milestones on Main Menu")}
            value={state.showMilestonesButton}
            onChange={actions.onToggleShowMilestonesButton}
            disabled={disabled || !state.showMilestones}
            help={t(state.language, "help_milestones_on_main_menu")}
        />
    ) },
    { key: "options:toggle:showSocialHubButton", section: "gui-main-menu", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Social Hub Button")}
            value={state.showSocialHubButton}
            onChange={actions.onToggleShowSocialHubButton}
            disabled={disabled}
            help={t(state.language, "help_show_social_hub_button")}
        />
    ) },
    { key: "options:toggle:showEventsButton", section: "gui-main-menu", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Events Button")}
            value={state.showEventsButton}
            onChange={actions.onToggleShowEventsButton}
            disabled={disabled}
            help={t(state.language, "help_show_events_button")}
        />
    ) },
    { key: "options:toggle:showTrackedSetsButton", section: "gui-main-menu", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Mastery Goals Button")}
            value={state.showTrackedSetsButton}
            onChange={actions.onToggleShowTrackedSetsButton}
            disabled={disabled}
            help={t(state.language, "help_show_mastery_goals_button")}
        />
    ) },
    { key: "options:toggle:showOptionsButton", section: "gui-main-menu", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Options Button")}
            value={state.showOptionsButton}
            onChange={actions.onToggleShowOptionsButton}
            disabled={disabled}
            help={t(state.language, "help_show_options_button")}
        />
    ) },
    { key: "options:toggle:showAllToggleMain", section: "gui-main-menu", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Main Show All Toggle")}
            value={state.showAllToggleMain}
            onChange={actions.onToggleShowAllToggleMain}
            disabled={disabled}
            help={t(state.language, "help_show_all_toggle_main")}
        />
    ) },
    { key: "options:toggle:showAllToggleFriend", section: "gui-main-menu", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Friend Show All Toggle")}
            value={state.showAllToggleFriend}
            onChange={actions.onToggleShowAllToggleFriend}
            disabled={disabled}
            help={t(state.language, "help_show_all_toggle_friend")}
        />
    ) },
    { key: "options:toggle:showTrackedNotesMain", section: "gui-main-menu", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Tracked Notes - Main")}
            value={state.showTrackedNotesMain}
            onChange={actions.onToggleShowTrackedNotesMain}
            disabled={disabled}
            help={t(state.language, "help_show_tracked_notes_main")}
        />
    ) },
    { key: "options:toggle:showRichPresence", section: "gui-main-menu", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Rich Presence")}
            value={state.showRichPresence}
            onChange={actions.onToggleShowRichPresence}
            disabled={disabled}
            help={t(state.language, "help_show_rich_presence")}
        />
    ) },
    { key: "options:toggle:showPlayButtonMain", section: "gui-main-menu", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Play Button - Main")}
            value={state.showPlayButtonMain}
            onChange={actions.onToggleShowPlayButtonMain}
            disabled={disabled}
            help={t(state.language, "help_show_play_button_main")}
        />
    ) },
    { key: "options:toggle:showPlayButtonGameOverview", section: "gui-main-menu", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Play Button - Game Overview")}
            value={state.showPlayButtonGameOverview}
            onChange={actions.onToggleShowPlayButtonGameOverview}
            disabled={disabled}
            help={t(state.language, "help_show_play_button_game_overview")}
        />
    ) },
    { key: "options:toggle:showPlayButtonSearchGames", section: "gui-main-menu", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Play Button - Search Game")}
            value={state.showPlayButtonSearchGames}
            onChange={actions.onToggleShowPlayButtonSearchGames}
            disabled={disabled}
            help={t(state.language, "help_show_play_button_search_games")}
        />
    ) },
    ...GAME_BUTTON_TOGGLES.map((entry): RowSpec => ({
        key: `options:toggle:gameButton:${entry.id}`,
        section: "gui-game-visibility",
        render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
            <OptionToggle
                {...row}
                outerStyle={buttonOuterStyle}
                label={t(state.language, entry.labelKey)}
                value={!state.hiddenGameButtons.includes(entry.id)}
                onChange={(shown) => actions.onToggleGameButton(entry.id, shown)}
                disabled={disabled}
                help={t(state.language, entry.helpKey)}
            />
        )
    })),
    { key: "options:toggle:showBellDot", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Dot on Notifications Bell")}
            value={state.showBellDot}
            onChange={actions.onToggleShowBellDot}
            disabled={disabled}
            help={t(state.language, "help_show_bell_dot")}
            separator
        />
    ) },
    { key: "options:toggle:notifyNoteReminderEnabled", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Note Reminder Notifications")}
            value={state.notifyNoteReminderEnabled}
            onChange={actions.onToggleNotifyNoteReminderEnabled}
            disabled={disabled}
            help={t(state.language, "help_note_reminder_notifications")}
        />
    ) },
    { key: "options:toggle:notifyNoteReminderToast", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Note Reminder Toasts")}
            value={state.notifyNoteReminderToast}
            onChange={actions.onToggleNotifyNoteReminderToast}
            disabled={disabled}
            help={t(state.language, "help_note_reminder_toasts")}
        />
    ) },
    { key: "options:toggle:showReminderTicker", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Reminder Ticker")}
            value={state.showReminderTicker}
            onChange={actions.onToggleShowReminderTicker}
            disabled={disabled}
            help={t(state.language, "help_show_reminder_ticker")}
        />
    ) },
    { key: "options:toggle:showNotesDot", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Dot on Notes")}
            value={state.showNotesDot}
            onChange={actions.onToggleShowNotesDot}
            disabled={disabled}
            help={t(state.language, "help_show_notes_dot")}
            separator
        />
    ) },
    { key: "options:toggle:notifyTrackedSetEnabled", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Mastery Goal Notifications")}
            value={state.notifyTrackedSetEnabled}
            onChange={actions.onToggleNotifyTrackedSetEnabled}
            disabled={disabled}
            help={t(state.language, "help_tracked_set_notifications")}
        />
    ) },
    { key: "options:toggle:notifyTrackedSetToast", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Mastery Goal Toasts")}
            value={state.notifyTrackedSetToast}
            onChange={actions.onToggleNotifyTrackedSetToast}
            disabled={disabled}
            help={t(state.language, "help_tracked_set_toasts")}
            separator
        />
    ) },
    { key: "options:toggle:notifyCommentTrackerEnabled", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Comment Tracker Notifications")}
            value={state.notifyCommentTrackerEnabled}
            onChange={actions.onToggleNotifyCommentTrackerEnabled}
            disabled={disabled}
            help={t(state.language, "help_comment_tracker_notifications")}
        />
    ) },
    { key: "options:toggle:notifyCommentTrackerToast", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Comment Tracker Toasts")}
            value={state.notifyCommentTrackerToast}
            onChange={actions.onToggleNotifyCommentTrackerToast}
            disabled={disabled}
            help={t(state.language, "help_comment_tracker_toasts")}
            separator
        />
    ) },
    { key: "options:toggle:notifyWallEnabled", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Wall Notifications")}
            value={state.notifyWallEnabled}
            onChange={actions.onToggleNotifyWallEnabled}
            disabled={disabled}
            help={t(state.language, "help_wall_notifications")}
        />
    ) },
    { key: "options:toggle:notifyWallToast", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Wall Toasts")}
            value={state.notifyWallToast}
            onChange={actions.onToggleNotifyWallToast}
            disabled={disabled}
            help={t(state.language, "help_wall_toasts")}
            separator
        />
    ) },
    { key: "options:toggle:notifySystemEnabled", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "System Notifications")}
            value={state.notifySystemEnabled}
            onChange={actions.onToggleNotifySystemEnabled}
            disabled={disabled}
            help={t(state.language, "help_system_notifications")}
        />
    ) },
    { key: "options:toggle:notifySystemToast", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "System Toasts")}
            value={state.notifySystemToast}
            onChange={actions.onToggleNotifySystemToast}
            disabled={disabled}
            help={t(state.language, "help_system_toasts")}
            separator
        />
    ) },
    { key: "options:toggle:notifyTrackedEnabled", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Tracked Achievement Notifications")}
            value={state.notifyTrackedEnabled}
            onChange={actions.onToggleNotifyTrackedEnabled}
            disabled={disabled}
            help={t(state.language, "help_tracked_achievement_notifications")}
        />
    ) },
    { key: "options:toggle:notifyTrackedToast", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Tracked Achievement Toasts")}
            value={state.notifyTrackedToast}
            onChange={actions.onToggleNotifyTrackedToast}
            disabled={disabled}
            help={t(state.language, "help_tracked_achievement_toasts")}
            separator
        />
    ) },
    { key: "options:toggle:notifySocialUnlockEnabled", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Social Activity Notifications")}
            value={state.notifySocialUnlockEnabled}
            onChange={actions.onToggleNotifySocialUnlockEnabled}
            disabled={disabled}
            help={t(state.language, "help_social_activity_notifications")}
        />
    ) },
    { key: "options:toggle:notifySocialUnlockToast", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Social Activity Toasts")}
            value={state.notifySocialUnlockToast}
            onChange={actions.onToggleNotifySocialUnlockToast}
            disabled={disabled}
            help={t(state.language, "help_social_activity_toasts")}
        />
    ) },
    { key: "options:toggle:socialGameTicker", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Social Game Ticker")}
            value={state.socialGameTicker}
            onChange={actions.onToggleSocialGameTicker}
            disabled={disabled}
            help={t(state.language, "help_social_game_ticker")}
        />
    ) },
    { key: "options:toggle:socialHubTicker", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Social Hub Ticker")}
            value={state.socialHubTicker}
            onChange={actions.onToggleSocialHubTicker}
            disabled={disabled}
            help={t(state.language, "help_social_hub_ticker")}
            separator
        />
    ) },
    { key: "options:toggle:notifyNearYouEnabled", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Players Near You Notifications")}
            value={state.notifyNearYouEnabled}
            onChange={actions.onToggleNotifyNearYouEnabled}
            disabled={disabled}
            help={t(state.language, "help_players_near_you_notifications")}
        />
    ) },
    { key: "options:toggle:notifyNearYouToast", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Players Near You Toasts")}
            value={state.notifyNearYouToast}
            onChange={actions.onToggleNotifyNearYouToast}
            disabled={disabled}
            help={t(state.language, "help_players_near_you_toasts")}
            separator
        />
    ) },
    { key: "options:toggle:notifyMilestoneEnabled", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Milestone Notifications")}
            value={state.notifyMilestoneEnabled}
            onChange={actions.onToggleNotifyMilestoneEnabled}
            disabled={disabled}
            help={t(state.language, "help_milestone_notifications")}
        />
    ) },
    { key: "options:toggle:notifyMilestoneToast", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Milestone Toasts")}
            value={state.notifyMilestoneToast}
            onChange={actions.onToggleNotifyMilestoneToast}
            disabled={disabled}
            help={t(state.language, "help_milestone_toasts")}
            separator
        />
    ) },
    { key: "options:toggle:notifyPromotionEnabled", section: "gui-notifications", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Newly Supported Game Notifications")}
            value={state.notifyPromotionEnabled}
            onChange={actions.onToggleNotifyPromotionEnabled}
            disabled={disabled}
            help={t(state.language, "help_notify_promotion")}
        />
    ) },
];

const SOCIAL_SPECS: RowSpec[] = [
    { key: "options:activity-card-action", section: "social-behavior", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleActivityCardAction}
            disabled={disabled}
            label={t(state.language, "Ticker Click Mode")}
            value={activityCardActionLabel(state.activityCardAction, state.language)}
            help={t(state.language, "help_activity_card_action")}
        />
    ) },
    { key: "options:social-entry-default", section: "social-behavior", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleSocialEntryDefault}
            disabled={disabled}
            label={t(state.language, "Default Social Hub Tab")}
            value={socialEntryDefaultLabel(state.socialEntryDefault, state.language)}
            help={t(state.language, "help_social_entry_default")}
        />
    ) },
    { key: "options:toggle:friendAutoRefresh", section: "social-friends", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Auto-refresh friend info")}
            value={state.friendAutoRefresh}
            onChange={actions.onToggleFriendAutoRefresh}
            disabled={disabled}
            help={t(state.language, "help_friend_auto_refresh")}
        />
    ) },
    { key: "options:friend-refresh-delay", section: "social-friends", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleFriendRefreshDelay}
            disabled={disabled || !state.friendAutoRefresh}
            label={t(state.language, "Friend Refresh Time")}
            value={friendRefreshDelayLabel(state.friendRefreshDelayMs)}
            help={t(state.language, "help_friend_refresh_time")}
        />
    ) },
    { key: "options:manual-refresh-friends", section: "social-friends", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onManualRefreshFriends}
            onGamepadFocus={() => {
                row.onGamepadFocus?.();
                logFocusDebug("gate", "options:manual-refresh-friends", "ButtonItem onGamepadFocus fired");
            }}
            disabled={disabled || state.refreshingFriends}
            label={state.refreshingFriends
                    ? t(state.language, "Refreshing Friends...")
                    : t(state.language, "Refresh Friends Now")}
            help={t(state.language, "help_refresh_friends_now")}
        />
    ) },
    { key: "options:deep-roster-refresh", section: "social-friends", render: ({ state, actions, disabled, row }) => (
        <OptionConfirm
            {...row}
            buttonSpacing={state.buttonSpacing}
            idleLabel={
                state.deepRefreshingFriends
                    ? t(state.language, "Deep Refreshing...")
                    : t(state.language, "Deep Roster Refresh")
            }
            armedLabel={t(state.language, "Press again to confirm")}
            onConfirm={actions.onDeepRosterRefresh}
            disabled={disabled || state.deepRefreshingFriends}
            help={t(state.language, "help_deep_roster_refresh")}
        />
    ) },
    { key: "options:toggle:friendImageService", section: "social-roster", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Roster Sync")}
            value={state.friendImageService}
            onChange={actions.onToggleFriendImageService}
            disabled={disabled}
            help={t(state.language, "help_friend_image_service")}
        />
    ) },
    { key: "options:fis-tick-frequency", section: "social-roster", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleFisTickFrequencyMinutes}
            disabled={disabled}
            label={t(state.language, "Roster - Tick Frequency")}
            value={fisTickFrequencyMinutesLabel(state.fisTickFrequencyMinutes, state.language)}
            help={t(state.language, "help_fis_tick_frequency")}
        />
    ) },
    { key: "options:fis-roster-refresh", section: "social-roster", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleFisRosterRefreshIntervalHours}
            disabled={disabled}
            label={t(state.language, "Roster - Refresh")}
            value={fisRosterRefreshIntervalHoursLabel(state.fisRosterRefreshIntervalHours, state.language)}
            help={t(state.language, "help_fis_roster_refresh")}
        />
    ) },
    { key: "options:toggle:fisVerifyFavoriteAvatars", section: "social-roster", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Roster - Verify Favorites")}
            value={state.fisVerifyFavoriteAvatars}
            onChange={actions.onToggleFisVerifyFavoriteAvatars}
            disabled={disabled || state.fisVerifyAllAvatars}
            help={t(state.language, "help_roster_verify_favorites")}
        />
    ) },
    { key: "options:toggle:fisVerifyAllAvatars", section: "social-roster", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Roster - Verify All")}
            value={state.fisVerifyAllAvatars}
            onChange={actions.onToggleFisVerifyAllAvatars}
            disabled={disabled}
            help={t(state.language, "help_roster_verify_all")}
        />
    ) },
    { key: "options:toggle:socialActivityTrickleService", section: "social-activity-feed", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Social Activity Trickle Service")}
            value={state.socialActivityTrickleService}
            onChange={actions.onToggleSocialActivityTrickleService}
            disabled={disabled}
            help={t(state.language, "help_social_activity_trickle_service")}
        />
    ) },
    { key: "options:toggle:trickleFavoritesOnly", section: "social-activity-feed", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Limit Service to Favorites")}
            value={state.trickleFavoritesOnly}
            onChange={actions.onToggleTrickleFavoritesOnly}
            disabled={disabled}
            help={t(state.language, "help_limit_service_to_favorites")}
        />
    ) },
    { key: "options:activity-cache-time", section: "social-activity-feed", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleActivityCacheMinutes}
            disabled={disabled}
            label={t(state.language, "Activity Check Frequency")}
            value={activityCacheMinutesLabel(state.activityCacheMinutes, state.language)}
            help={t(state.language, "help_activity_check_frequency")}
        />
    ) },
    { key: "options:trickle-lookback", section: "social-activity-feed", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleTrickleLookbackHours}
            disabled={disabled}
            label={t(state.language, "Trickle Lookback")}
            value={trickleLookbackHoursLabel(state.trickleLookbackHours, state.language)}
            help={t(state.language, "help_trickle_lookback")}
        />
    ) },
    { key: "options:activity-per-tick", section: "social-activity-feed", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleActivityFriendsPerTick}
            disabled={disabled}
            label={t(state.language, "Activity Per Tick")}
            value={activityFriendsPerTickLabel(state.activityFriendsPerTick)}
            help={t(state.language, "help_activity_per_tick")}
        />
    ) },
    { key: "options:toggle:commentsServiceWallCheck", section: "social-comments", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Comments Service Wall Check")}
            value={state.commentsServiceWallCheck}
            onChange={actions.onToggleCommentsServiceWallCheck}
            disabled={disabled}
            help={t(state.language, "help_comments_service_wall_check")}
        />
    ) },
    { key: "options:toggle:playersNearYouEnabled", section: "social-players-near-you", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Players Near You Feed")}
            value={state.playersNearYouEnabled}
            onChange={actions.onTogglePlayersNearYouEnabled}
            disabled={disabled}
            help={t(state.language, "help_players_near_you")}
        />
    ) },
    { key: "options:players-near-you-lookbehind", section: "social-players-near-you", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCyclePlayersNearYouLookbehind}
            disabled={disabled}
            label={t(state.language, "Players Near You - Lookbehind")}
            value={playersNearYouLookbehindLabel(state.playersNearYouLookbehind)}
            help={t(state.language, "help_players_near_you_lookbehind")}
        />
    ) },
    { key: "options:players-near-you-lookahead", section: "social-players-near-you", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCyclePlayersNearYouLookahead}
            disabled={disabled}
            label={t(state.language, "Players Near You - Lookahead")}
            value={playersNearYouLookaheadLabel(state.playersNearYouLookahead)}
            help={t(state.language, "help_players_near_you_lookahead")}
        />
    ) },
    { key: "options:players-near-you-min-tick", section: "social-players-near-you", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCyclePlayersNearYouMinTickMinutes}
            disabled={disabled}
            label={t(state.language, "Players Near You - Min Tick")}
            value={playersNearYouMinTickMinutesLabel(state.playersNearYouMinTickMinutes, state.language)}
            help={t(state.language, "help_players_near_you_min_tick")}
        />
    ) },
    { key: "options:players-near-you-max-tick", section: "social-players-near-you", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCyclePlayersNearYouMaxTickMinutes}
            disabled={disabled}
            label={t(state.language, "Players Near You - Max Tick")}
            value={playersNearYouMaxTickMinutesLabel(state.playersNearYouMaxTickMinutes, state.language)}
            help={t(state.language, "help_players_near_you_max_tick")}
        />
    ) },
    { key: "options:toggle:showPlayTogether", section: "social-play-together", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Play Together")}
            value={state.showPlayTogether}
            onChange={actions.onToggleShowPlayTogether}
            disabled={disabled}
            help={t(state.language, "help_show_play_together")}
        />
    ) },
    { key: "options:lobby-server", section: "social-play-together", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onEditLobbyServer}
            disabled={disabled}
            label={t(state.language, "Lobby Server")}
            value={state.lobbyServer || t(state.language, "Off")}
            help={t(state.language, "help_lobby_server")}
        />
    ) },
    { key: "options:toggle:mpShortcutFallback", section: "social-play-together", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Use Emulator Shortcuts")}
            value={state.mpShortcutFallback}
            onChange={actions.onToggleMpShortcutFallback}
            disabled={disabled}
            help={t(state.language, "help_mp_shortcut_fallback")}
        />
    ) },
    { key: "options:toggle:mpUnreadyStartWarning", section: "social-play-together", render: ({ state, buttonOuterStyle, disabled, unreadyStartWarning, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Ready Notification")}
            value={unreadyStartWarning}
            onChange={(next: boolean) => void changeUnreadyStartWarning(next)}
            disabled={disabled}
            help={t(state.language, "If enabled, starting the game while some guests aren't ready yet asks you first.")}
        />
    ) },
    { key: "options:toggle:mpStreamVsync", section: "social-play-together", render: ({ state, buttonOuterStyle, disabled, vsync, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "V-Sync")}
            value={vsync}
            onChange={(next: boolean) => void changeVsync(next)}
            disabled={disabled}
            help={t(state.language, "help_mp_stream_vsync")}
        />
    ) },
    { key: "options:toggle:mpStreamFramePacing", section: "social-play-together", render: ({ state, buttonOuterStyle, disabled, vsync, framePacing, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Frame Pacing")}
            value={framePacing}
            onChange={(next: boolean) => void changeFramePacing(next)}
            disabled={disabled || !vsync}
            help={t(state.language, "help_mp_stream_frame_pacing")}
        />
    ) },
    { key: "options:toggle:mpFriendsEnabled", section: "social-play-together", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Friends Service")}
            value={state.mpFriendsEnabled}
            onChange={actions.onToggleMpFriendsEnabled}
            disabled={disabled}
            help={t(state.language, "help_mp_friends_enabled")}
        />
    ) },
    { key: "options:toggle:mpShowOnline", section: "social-play-together", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Me Online")}
            value={state.mpShowOnline}
            onChange={actions.onToggleMpShowOnline}
            disabled={disabled || !state.mpFriendsEnabled}
            help={t(state.language, "help_mp_show_online")}
        />
    ) },
    { key: "options:toggle:mpSuggestFriends", section: "social-play-together", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Suggest RA Friends")}
            value={state.mpSuggestFriends}
            onChange={actions.onToggleMpSuggestFriends}
            disabled={disabled || !state.mpFriendsEnabled}
            help={t(state.language, "help_mp_suggest_friends")}
        />
    ) },
    { key: "options:toggle:mpSubscribeRooms", section: "social-play-together", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleMpSubscribeRooms}
            disabled={disabled}
            label={t(state.language, "Subscribe to Rooms")}
            value={subscribeRoomsLabel(state.mpSubscribeRooms, state.language)}
            help={t(state.language, "help_mp_subscribe_rooms")}
        />
    ) },
];

const CACHE_SPECS: RowSpec[] = [
    { key: "options:game-art-cache", section: "cache-sizes", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleGameArtCacheCap}
            disabled={disabled}
            label={t(state.language, "Game art cache")}
            value={gameArtCacheCapLabel(state.gameArtCacheCap)}
            help={t(state.language, "help_game_art_cache")}
        />
    ) },
    { key: "options:avatar-cache", section: "cache-sizes", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleAvatarCacheCap}
            disabled={disabled}
            label={t(state.language, "Avatar cache")}
            value={avatarCacheCapLabel(state.avatarCacheCap)}
            help={t(state.language, "help_avatar_cache")}
        />
    ) },
    { key: "options:achievement-icon-cache", section: "cache-sizes", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleAchievementIconCacheGames}
            disabled={disabled}
            label={t(state.language, "Achievement icon cache")}
            value={achievementIconCacheGamesLabel(state.achievementIconCacheGames)}
            help={t(state.language, "help_achievement_icon_cache")}
        />
    ) },
    { key: "options:activity-cache", section: "cache-sizes", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleActivityCacheMonths}
            disabled={disabled}
            label={t(state.language, "Activity cache")}
            value={activityCacheMonthsLabel(state.activityCacheMonths, state.language)}
            help={t(state.language, "help_activity_cache")}
        />
    ) },
    { key: "options:clear-game-data", section: "cache-clear", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearGameData}
            disabled={clearCacheDisabled}
            label={state.clearingGameDataCache
                    ? t(state.language, "Clearing...")
                    : t(state.language, "Clear Game Data")}
            help={t(state.language, "help_clear_game_data")}
        />
    ) },
    { key: "options:clear-friends", section: "cache-clear", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearFriendsCache}
            disabled={clearCacheDisabled}
            label={state.clearingFriendsCache
                    ? t(state.language, "Clearing...")
                    : t(state.language, "Clear Friends")}
            help={t(state.language, "help_clear_friends")}
        />
    ) },
    { key: "options:clear-images", section: "cache-clear", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearImages}
            disabled={clearCacheDisabled}
            label={state.clearingImagesCache
                    ? t(state.language, "Clearing...")
                    : t(state.language, "Clear Images")}
            help={t(state.language, "help_clear_images")}
        />
    ) },
    {
        key: "options:clear-non-ra-images",
        section: "cache-clear",
        when: ({ state }) => state.showPlayButtonMain || state.showPlayButtonGameOverview || state.showPlayButtonSearchGames || state.showPlayTogether,
        render: ({ state, clearCacheDisabled, row }) => (
            <ClearNonRaPicturesRow {...row} language={state.language} buttonSpacing={state.buttonSpacing} disabled={clearCacheDisabled} />
        )
    },
    { key: "options:clear-other-icons", section: "cache-clear", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearOtherIcons}
            disabled={clearCacheDisabled}
            label={state.clearingOtherIconsCache
                    ? t(state.language, "Clearing...")
                    : t(state.language, "Clear Other Icons")}
            help={t(state.language, "help_clear_other_icons")}
        />
    ) },
    { key: "options:clear-social-activity", section: "cache-clear", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearSocialActivity}
            disabled={clearCacheDisabled}
            label={state.clearingSocialActivityCache
                    ? t(state.language, "Clearing...")
                    : t(state.language, "Clear Activity Feed")}
            help={t(state.language, "help_clear_social_activity")}
        />
    ) },
    { key: "options:clear-game-activity", section: "cache-clear", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearGameActivity}
            disabled={clearCacheDisabled}
            label={state.clearingGameActivityCache
                    ? t(state.language, "Clearing...")
                    : t(state.language, "Clear Game Activity")}
            help={t(state.language, "help_clear_game_activity")}
        />
    ) },
    { key: "options:clear-players-near-you", section: "cache-clear", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearPlayersNearYou}
            disabled={clearCacheDisabled}
            label={state.clearingPlayersNearYouCache
                    ? t(state.language, "Clearing...")
                    : t(state.language, "Clear Players Near You")}
            help={t(state.language, "help_clear_players_near_you")}
        />
    ) },
    { key: "options:clear-games-list-cache", section: "cache-clear", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearGamesListCache}
            disabled={clearCacheDisabled}
            label={state.clearingGamesListCache
                    ? t(state.language, "Clearing...")
                    : t(state.language, "Clear Games List Cache")}
            help={t(state.language, "help_clear_games_list_cache")}
        />
    ) },
    { key: "options:clear-awards-list-cache", section: "cache-clear", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearAwardsListCache}
            disabled={clearCacheDisabled}
            label={state.clearingAwardsListCache
                    ? t(state.language, "Clearing...")
                    : t(state.language, "Clear Awards List Cache")}
            help={t(state.language, "help_clear_awards_list_cache")}
        />
    ) },
    { key: "options:clear-events-cache", section: "cache-clear", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearEventsCache}
            disabled={clearCacheDisabled}
            label={state.clearingEventsCache
                    ? t(state.language, "Clearing...")
                    : t(state.language, "Clear Events Cache")}
            help={t(state.language, "help_clear_events_cache")}
        />
    ) },
    { key: "options:clear-want-to-play-cache", section: "cache-clear", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearWantToPlayCache}
            disabled={clearCacheDisabled}
            label={state.clearingWantToPlayCache
                    ? t(state.language, "Clearing...")
                    : t(state.language, "Clear Want to Play Cache")}
            help={t(state.language, "help_clear_want_to_play_cache")}
        />
    ) },
    { key: "options:clear-game-overview-cache", section: "cache-clear", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearGameOverviewCache}
            disabled={clearCacheDisabled}
            label={state.clearingGameOverviewCache
                    ? t(state.language, "Clearing...")
                    : t(state.language, "Clear Game Overview Cache")}
            help={t(state.language, "help_clear_game_overview_cache")}
        />
    ) },
    { key: "options:delete-leaderboards-cache", section: "cache-clear", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onDeleteLeaderboardsCache}
            disabled={clearCacheDisabled}
            label={t(state.language, "Delete Leaderboards Cache")}
            help={t(state.language, "help_delete_leaderboards_cache")}
        />
    ) },
    { key: "options:delete-all-notifications", section: "cache-clear", render: ({ state, actions, disabled, row }) => (
        <OptionConfirm
            {...row}
            buttonSpacing={state.buttonSpacing}
            idleLabel={t(state.language, "Delete Notifications")}
            armedLabel={t(state.language, "Press again to confirm")}
            onConfirm={actions.onDeleteAllNotifications}
            disabled={disabled}
            help={t(state.language, "help_delete_all_notifications")}
            separator
        />
    ) },
    { key: "options:clear-archived-posts", section: "cache-clear", render: ({ state, actions, disabled, row }) => (
        <OptionConfirm
            {...row}
            buttonSpacing={state.buttonSpacing}
            idleLabel={t(state.language, "Delete Archived Notifications")}
            armedLabel={t(state.language, "Press again to confirm")}
            onConfirm={actions.onClearArchivedNotifications}
            disabled={disabled}
            help={t(state.language, "help_clear_archived_posts")}
            separator
        />
    ) },
    { key: "options:clear-saved-comments", section: "cache-clear", render: ({ state, actions, disabled, row }) => (
        <OptionConfirm
            {...row}
            buttonSpacing={state.buttonSpacing}
            idleLabel={t(state.language, "Clear Saved Comments")}
            armedLabel={t(state.language, "Press again to confirm")}
            onConfirm={actions.onClearSavedComments}
            disabled={disabled}
            help={t(state.language, "help_clear_saved_comments")}
        />
    ) },
    { key: "options:clear-tracked", section: "cache-tracked-notes", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearTracked}
            disabled={disabled || !isRaGame(state.payload?.gameId)}
            label={t(state.language, "Clear Tracked")}
            help={t(state.language, "help_clear_tracked")}
        />
    ) },
    { key: "options:clear-all-tracked", section: "cache-tracked-notes", render: ({ state, actions, disabled, row }) => (
        <OptionConfirm
            {...row}
            buttonSpacing={state.buttonSpacing}
            idleLabel={t(state.language, "Clear All Tracked")}
            armedLabel={t(state.language, "Press again to confirm")}
            onConfirm={actions.onClearAllTracked}
            disabled={disabled}
            help={t(state.language, "help_clear_all_tracked")}
        />
    ) },
    { key: "options:delete-all-notes", section: "cache-tracked-notes", render: ({ state, actions, disabled, row }) => (
        <OptionConfirm
            {...row}
            buttonSpacing={state.buttonSpacing}
            idleLabel={t(state.language, "Delete All Notes")}
            armedLabel={t(state.language, "Press again to confirm")}
            onConfirm={actions.onDeleteAllNotes}
            disabled={disabled}
            help={t(state.language, "help_delete_all_notes")}
        />
    ) },
    { key: "options:toggle:keepGuidesOffline", section: "cache-guides", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Offline Guides")}
            value={state.keepGuidesOffline}
            onChange={actions.onToggleKeepGuidesOffline}
            disabled={disabled}
            help={t(state.language, "help_truly_offline_guides")}
        />
    ) },
    { key: "options:clear-guide-cache", section: "cache-guides", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearGuideCache}
            disabled={clearCacheDisabled}
            label={t(state.language, "Clear Guide Cache")}
            help={t(state.language, "help_clear_guide_cache")}
        />
    ) },
    { key: "options:delete-all-guide-data", section: "cache-guides", render: ({ state, actions, disabled, row }) => (
        <OptionConfirm
            {...row}
            buttonSpacing={state.buttonSpacing}
            idleLabel={t(state.language, "Delete All Guide Data")}
            armedLabel={t(state.language, "Press again to confirm")}
            onConfirm={actions.onDeleteAllGuideData}
            disabled={disabled}
            help={t(state.language, "help_delete_all_guide_data")}
        />
    ) },
    { key: "options:clear-sets-cache", section: "cache-mastery-goals", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearSetsCache}
            disabled={clearCacheDisabled}
            label={t(state.language, "Clear Game List Cache")}
            help={t(state.language, "help_clear_sets_cache")}
        />
    ) },
    { key: "options:delete-all-tracked-sets", section: "cache-mastery-goals", render: ({ state, actions, disabled, row }) => (
        <OptionConfirm
            {...row}
            buttonSpacing={state.buttonSpacing}
            idleLabel={t(state.language, "Delete All Mastery Goals")}
            armedLabel={t(state.language, "Press again to confirm")}
            onConfirm={actions.onClearAllTrackedSets}
            disabled={disabled}
            help={t(state.language, "help_delete_all_tracked_sets")}
        />
    ) },
    { key: "options:clear-activity-cache", section: "cache-milestones-activity", render: ({ state, actions, disabled, row }) => (
        <OptionConfirm
            {...row}
            buttonSpacing={state.buttonSpacing}
            idleLabel={t(state.language, "Clear Activity Cache")}
            armedLabel={t(state.language, "Press again to confirm")}
            onConfirm={actions.onClearActivityCache}
            disabled={disabled}
            help={t(state.language, "help_clear_activity_cache")}
        />
    ) },
    { key: "options:clear-milestone-progress", section: "cache-milestones-activity", render: ({ state, actions, disabled, row }) => (
        <OptionTripleConfirm
            {...row}
            buttonSpacing={state.buttonSpacing}
            idleLabel={t(state.language, "Clear Milestone Progress")}
            armedLabel2={t(state.language, "Press again to clear your progress")}
            armedLabel3={t(state.language, "Last chance: This clears everything")}
            onConfirm={actions.onClearMilestoneProgress}
            disabled={disabled}
            help={t(state.language, "help_clear_milestone_progress")}
        />
    ) },
    { key: "options:toggle:playBackups", section: "cache-save-backups", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Play Backups")}
            value={state.playBackups}
            onChange={actions.onTogglePlayBackups}
            disabled={disabled}
            help={t(state.language, "help_play_backups")}
        />
    ) },
    { key: "options:toggle:playTogetherBackups", section: "cache-save-backups", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Play Together Backups")}
            value={state.playTogetherBackups}
            onChange={actions.onTogglePlayTogetherBackups}
            disabled={disabled}
            help={t(state.language, "help_play_together_backups")}
        />
    ) },
    { key: "options:clear-all-save-backups", section: "cache-save-backups", render: ({ state, actions, disabled, row }) => (
        <OptionConfirm
            {...row}
            buttonSpacing={state.buttonSpacing}
            idleLabel={t(state.language, "Clear All Backups")}
            armedLabel={t(state.language, "Press again to confirm")}
            onConfirm={actions.onClearAllSaveBackups}
            disabled={disabled}
            help={t(state.language, "help_clear_all_save_backups")}
        />
    ) },
    { key: "options:clear-cheevo-check-results", section: "cache-cheevo-check", render: ({ state, actions, clearCacheDisabled, row }) => (
        <OptionConfirm
            {...row}
            idleLabel={t(state.language, "Clear Last Scan Results")}
            armedLabel={t(state.language, "Press again to confirm")}
            onConfirm={actions.onClearCheevoCheckResults}
            disabled={clearCacheDisabled}
            buttonSpacing={state.buttonSpacing}
            help={t(state.language, "help_clear_cheevo_check_results")}
        />
    ) },
    { key: "options:clear-picked-game-files", section: "cache-cheevo-check", render: ({ state, actions, clearCacheDisabled, row }) => (
        <OptionConfirm
            {...row}
            idleLabel={t(state.language, "Clear Picked Game Files")}
            armedLabel={t(state.language, "Press again to confirm")}
            onConfirm={actions.onClearPickedGameFiles}
            disabled={clearCacheDisabled}
            buttonSpacing={state.buttonSpacing}
            help={t(state.language, "help_clear_picked_game_files")}
        />
    ) },
    { key: "options:clear-cheevo-check-hashes", section: "cache-cheevo-check", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearCheevoCheckHashes}
            disabled={clearCacheDisabled}
            label={t(state.language, "Clear Local Hash Cache")}
            help={t(state.language, "help_clear_cheevo_check_hashes")}
        />
    ) },
    { key: "options:clear-cheevo-check-ra-data", section: "cache-cheevo-check", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearCheevoCheckRaData}
            disabled={clearCacheDisabled}
            label={t(state.language, "Clear Saved RetroAchievements Data")}
            help={t(state.language, "help_clear_cheevo_check_ra_data")}
        />
    ) },
    { key: "options:update-cheevo-check-reference-data", section: "cache-cheevo-check", render: ({ state, actions, buttonOuterStyle, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onUpdateCheevoCheckReferenceData}
            label={t(state.language, "Update Dump Lists")}
            help={t(state.language, "help_update_cheevo_check_reference_data")}
        />
    ) },
    { key: "options:clear-file-watcher-run-times", section: "cache-file-watcher", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearFileWatcherRunTimes}
            disabled={clearCacheDisabled}
            label={t(state.language, "Clear Last Run Times")}
            help={t(state.language, "help_clear_file_watcher_run_times")}
        />
    ) },
    { key: "options:clear-file-watcher-report", section: "cache-file-watcher", render: ({ state, actions, clearCacheDisabled, row }) => (
        <OptionConfirm
            {...row}
            idleLabel={t(state.language, "Clear Last Report")}
            armedLabel={t(state.language, "Press again to confirm")}
            onConfirm={actions.onClearFileWatcherReport}
            disabled={clearCacheDisabled}
            buttonSpacing={state.buttonSpacing}
            help={t(state.language, "help_clear_file_watcher_report")}
        />
    ) },
    { key: "options:clear-file-watcher-map", section: "cache-file-watcher", render: ({ state, actions, clearCacheDisabled, row }) => (
        <OptionConfirm
            {...row}
            idleLabel={t(state.language, "Forget All Recorded Hashes")}
            armedLabel={t(state.language, "Press again — this erases your corruption history")}
            onConfirm={actions.onClearFileWatcherMap}
            disabled={clearCacheDisabled}
            buttonSpacing={state.buttonSpacing}
            help={t(state.language, "help_clear_file_watcher_map")}
        />
    ) },
    { key: "options:clear-file-watcher-everything", section: "cache-file-watcher", render: ({ state, actions, clearCacheDisabled, row }) => (
        <OptionConfirm
            {...row}
            idleLabel={t(state.language, "Remove File Watcher Data")}
            armedLabel={t(state.language, "Press again to remove everything")}
            onConfirm={actions.onClearFileWatcherEverything}
            disabled={clearCacheDisabled}
            buttonSpacing={state.buttonSpacing}
            help={t(state.language, "help_clear_file_watcher_everything")}
        />
    ) },
    { key: "options:clear-dolphin-mappings", section: "cache-dolphin", render: ({ state, actions, disabled, row }) => (
        <OptionConfirm
            {...row}
            idleLabel={t(state.language, "Clear Mappings")}
            armedLabel={t(state.language, "Press again to clear every mapping")}
            onConfirm={actions.onClearDolphinMappings}
            disabled={disabled}
            buttonSpacing={state.buttonSpacing}
            help={t(state.language, "help_clear_dolphin_mappings")}
        />
    ) },
    { key: "options:reset-dolphin-mappings", section: "cache-dolphin", render: ({ state, actions, disabled, row }) => (
        <OptionConfirm
            {...row}
            idleLabel={t(state.language, "Reset Mappings")}
            armedLabel={t(state.language, "Press again — this deletes your own mappings")}
            onConfirm={actions.onResetDolphinMappings}
            disabled={disabled}
            buttonSpacing={state.buttonSpacing}
            help={t(state.language, "help_reset_dolphin_mappings")}
        />
    ) },
    { key: "options:delete-all-memories", section: "cache-memories", render: ({ state, actions, disabled, row }) => (
        <OptionTripleConfirm
            {...row}
            buttonSpacing={state.buttonSpacing}
            idleLabel={t(state.language, "Delete All Memories ({{count}})", { count: state.memoriesCount })}
            armedLabel2={t(state.language, "Press again to delete everything")}
            armedLabel3={t(state.language, "Last chance: This erases everything")}
            onConfirm={actions.onDeleteAllMemories}
            disabled={disabled}
            help={t(state.language, "help_delete_all_memories")}
        />
    ) },
    { key: "options:clear-all-cache", section: "cache-maintenance", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearAllCache}
            disabled={clearCacheDisabled}
            label={state.clearingAllCache
                    ? t(state.language, "Clearing Cache...")
                    : t(state.language, "Clear All Cache")}
            help={t(state.language, "help_clear_all_cache")}
        />
    ) },
    { key: "options:clear-resolved-avatars", section: "cache-maintenance", render: ({ state, actions, buttonOuterStyle, clearCacheDisabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onClearResolvedAvatars}
            disabled={clearCacheDisabled}
            label={state.clearingResolvedAvatars
                    ? t(state.language, "Clearing...")
                    : t(state.language, "Clear Resolved Avatars")}
            help={t(state.language, "help_clear_resolved_avatars")}
        />
    ) },
    { key: "options:cleanup-directory", section: "cache-maintenance", render: ({ state, actions, disabled, row }) => (
        <OptionConfirm
            {...row}
            buttonSpacing={state.buttonSpacing}
            idleLabel={t(state.language, "Cleanup Directory")}
            armedLabel={t(state.language, "Press again to confirm")}
            onConfirm={actions.onCleanupDirectory}
            disabled={disabled}
            help={t(state.language, "help_cleanup_directory")}
        />
    ) },
    { key: "options:factory-reset", section: "cache-reset", render: ({ state, actions, disabled, row }) => (
        <OptionTripleConfirm
            {...row}
            buttonSpacing={state.buttonSpacing}
            idleLabel={t(state.language, "Factory Reset")}
            armedLabel2={t(state.language, "Press again -- this wipes everything")}
            armedLabel3={t(state.language, "Last chance: press to erase all accounts")}
            busy={state.factoryResetting}
            busyLabel={t(state.language, "Resetting...")}
            onConfirm={actions.onFactoryReset}
            disabled={disabled}
            help={t(state.language, "help_factory_reset")}
        />
    ) },
];

const ADVANCED_SPECS: RowSpec[] = [
    { key: "options:toggle:deferModalCleanup", section: "adv-rendering", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Modal Auto-Cleanup")}
            value={state.deferModalCleanup}
            onChange={actions.onToggleDeferModalCleanup}
            disabled={disabled}
            help={t(state.language, "help_defer_modal_cleanup")}
        />
    ) },
    { key: "options:qam-return-delay", section: "adv-rendering", when: ({ state }) => state.showDeveloperOptions, render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleQamReturnDelayMs}
            disabled={disabled}
            label={t(state.language, "Post-Modal QAM Delay")}
            value={qamReturnDelayMsLabel(state.qamReturnDelayMs, state.language)}
            help={t(state.language, "help_post_modal_qam_delay")}
        />
    ) },
    { key: "options:toggle:largeViewportBonusEnabled", section: "adv-rendering", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Notification Body - Large Viewport Bonus")}
            value={state.largeViewportBonusEnabled}
            onChange={actions.onToggleLargeViewportBonusEnabled}
            disabled={disabled}
            help={t(state.language, "help_large_viewport_bonus_enabled")}
        />
    ) },
    { key: "options:large-viewport-bonus", section: "adv-rendering", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleLargeViewportBonus}
            disabled={disabled}
            label={t(state.language, "Large Viewport Bonus")}
            value={largeViewportBonusLabel(state.largeViewportBonus)}
            help={t(state.language, "help_large_viewport_bonus")}
        />
    ) },
    { key: "options:parallel-ra-calls", section: "adv-rendering", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleParallelRaCalls}
            disabled={disabled}
            label={t(state.language, "Parallel RA Calls")}
            value={parallelRaCallsLabel(state.parallelRaCalls)}
            help={t(state.language, "help_parallel_ra_calls")}
        />
    ) },
    { key: "options:parallel-cdn-fetches", section: "adv-rendering", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleParallelCdnFetches}
            disabled={disabled}
            label={t(state.language, "Parallel CDN Fetches")}
            value={parallelCdnFetchesLabel(state.parallelCdnFetches)}
            help={t(state.language, "help_parallel_cdn_fetches")}
        />
    ) },
    { key: "options:max-icon-workers", section: "adv-rendering", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleMaxIconWorkers}
            disabled={disabled}
            label={t(state.language, "RA Achievement Workers")}
            value={maxIconWorkersLabel(state.maxIconWorkers)}
            help={t(state.language, "help_max_icon_workers")}
        />
    ) },
    { key: "options:avatar-workers", section: "adv-rendering", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleAvatarWorkers}
            disabled={disabled}
            label={t(state.language, "Avatar Workers")}
            value={avatarWorkersLabel(state.avatarWorkers)}
            help={t(state.language, "help_avatar_workers")}
        />
    ) },
    { key: "options:game-icon-workers", section: "adv-rendering", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleGameIconWorkers}
            disabled={disabled}
            label={t(state.language, "Game Icon Workers")}
            value={gameIconWorkersLabel(state.gameIconWorkers)}
            help={t(state.language, "help_game_icon_workers")}
        />
    ) },
    { key: "options:toggle:mpInputProfile", section: "adv-controls", render: ({ state, buttonOuterStyle, disabled, inputProfile, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Emulator's Controller Layout")}
            value={inputProfile}
            onChange={(next: boolean) => void changeInputProfile(next)}
            disabled={disabled}
            help={t(state.language, "help_mp_input_profile")}
        />
    ) },
    { key: "options:comments-check-frequency", section: "adv-background-services", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleCommentsServiceTickMinutes}
            disabled={disabled}
            label={t(state.language, "Comments Check Frequency")}
            value={commentsCheckFrequencyLabel(state.commentsServiceTickMinutes, state.language)}
            help={t(state.language, "help_comments_check_frequency")}
        />
    ) },
    { key: "options:comments-service-fetch-amount", section: "adv-background-services", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleCommentsServiceFetchAmount}
            disabled={disabled}
            label={t(state.language, "Comments Service Fetch Amount")}
            value={commentsServiceFetchAmountLabel(state.commentsServiceFetchAmount)}
            help={t(state.language, "help_comments_service_fetch_amount")}
        />
    ) },
    { key: "options:tracked-set-refresh-frequency", section: "adv-background-services", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleTrackedSetsRefreshMinutes}
            disabled={disabled}
            label={t(state.language, "Mastery Goal Refresh Frequency")}
            value={trackedSetRefreshFrequencyLabel(state.trackedSetsRefreshMinutes, state.language)}
            help={t(state.language, "help_tracked_set_refresh_frequency")}
        />
    ) },
    { key: "options:milestones-tick-frequency", section: "adv-background-services", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleMilestonesTickMinutes}
            disabled={disabled}
            label={t(state.language, "Milestones Tick Frequency")}
            value={milestonesTickMinutesLabel(state.milestonesTickMinutes, state.language)}
            help={t(state.language, "help_milestones_tick_frequency")}
        />
    ) },
    { key: "options:games-list-cache-minutes", section: "adv-background-services", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleGamesListCacheMinutes}
            disabled={disabled}
            label={t(state.language, "Games List Cache Time")}
            value={gamesListCacheMinutesLabel(state.gamesListCacheMinutes, state.language)}
            help={t(state.language, "help_games_list_cache_minutes")}
        />
    ) },
    { key: "options:awards-list-cache-minutes", section: "adv-background-services", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleAwardsListCacheMinutes}
            disabled={disabled}
            label={t(state.language, "Awards Cache Time")}
            value={awardsListCacheMinutesLabel(state.awardsListCacheMinutes, state.language)}
            help={t(state.language, "help_awards_list_cache_minutes")}
        />
    ) },
    { key: "options:want-to-play-cache-minutes", section: "adv-background-services", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleWantToPlayCacheMinutes}
            disabled={disabled}
            label={t(state.language, "Want to Play Cache Time")}
            value={wantToPlayCacheMinutesLabel(state.wantToPlayCacheMinutes, state.language)}
            help={t(state.language, "help_want_to_play_cache_minutes")}
        />
    ) },
    { key: "options:toggle:mpSteadyWifi", section: "adv-steady-wifi", render: ({ state, buttonOuterStyle, disabled, steadyWifiOn, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Steady Wi-Fi")}
            value={steadyWifiOn}
            onChange={(next: boolean) => void changeSteadyWifiOption("mpSteadyWifi", next)}
            disabled={disabled}
            help={t(state.language, "help_mp_steady_wifi")}
        />
    ) },
    ...LEVER_ROWS.map((lever): RowSpec => ({
        key: `options:toggle:${lever.key}`,
        section: "adv-steady-wifi",
        fallbacks: lever.key === "steadyWifiDriver" ? ["options:toggle:steadyWifiPcie"] : undefined,
        when: () => lever.key !== "steadyWifiDriver" || getWifiDriver() === LCD_WIFI_DRIVER,
        render: ({ state, buttonOuterStyle, disabled, steadyWifiOn, row }) => (
            <LeverToggle
                row={lever}
                windowRow={row}
                language={state.language}
                disabled={disabled || !steadyWifiOn}
                outerStyle={buttonOuterStyle}
            />
        )
    })),
    { key: "options:toggle:rememberLastPage", section: "adv-behavior-legacy", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Remember Last Page")}
            value={state.rememberLastPage}
            onChange={actions.onToggleRememberLastPage}
            disabled={disabled}
            help={t(state.language, "help_remember_last_page")}
        />
    ) },
    { key: "options:toggle:autoRefresh", section: "adv-behavior-legacy", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Auto-Refresh")}
            value={state.autoRefresh}
            onChange={actions.onToggleAutoRefresh}
            disabled={disabled}
            help={t(state.language, "help_auto_refresh")}
        />
    ) },
    { key: "options:unlock-lookback", section: "adv-behavior-legacy", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleUnlockLookback}
            disabled={disabled}
            label={t(state.language, "Unlock Lookback")}
            value={unlockLookbackLabel(state.unlockLookbackMinutes, state.language)}
            help={t(state.language, "help_unlock_lookback")}
            separator
        />
    ) },
    { key: "options:toggle:legacyAchievementLinks", section: "adv-behavior-legacy", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Legacy Achievement Links")}
            value={state.legacyAchievementLinks}
            onChange={actions.onToggleLegacyAchievementLinks}
            disabled={disabled}
            help={t(state.language, "help_legacy_achievement_links")}
        />
    ) },
    { key: "options:toggle:legacyGameLinks", section: "adv-behavior-legacy", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Legacy Game Links")}
            value={state.legacyGameLinks}
            onChange={actions.onToggleLegacyGameLinks}
            disabled={disabled}
            help={t(state.language, "help_legacy_game_links")}
        />
    ) },
    { key: "options:toggle:legacyCommentsLoading", section: "adv-behavior-legacy", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Legacy Comments Loading")}
            value={state.legacyCommentsLoading}
            onChange={actions.onToggleLegacyCommentsLoading}
            disabled={disabled}
            help={t(state.language, "help_legacy_comments_loading")}
        />
    ) },
    { key: "options:toggle:showIcons", section: "adv-behavior-legacy", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Icons")}
            value={state.showIcons}
            onChange={actions.onToggleShowIcons}
            disabled={disabled}
            help={t(state.language, "help_show_icons")}
        />
    ) },
    { key: "options:toggle:showAButtonMode", section: "adv-behavior-legacy", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Click Row - Main")}
            value={state.showAButtonMode}
            onChange={actions.onToggleShowAButtonMode}
            disabled={disabled}
            help={t(state.language, "help_show_a_button_mode")}
        />
    ) },
    { key: "options:toggle:showAButtonModeTracked", section: "adv-behavior-legacy", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Click Row - Tracked")}
            value={state.showAButtonModeTracked}
            onChange={actions.onToggleShowAButtonModeTracked}
            disabled={disabled}
            help={t(state.language, "help_show_a_button_mode_tracked")}
        />
    ) },
    { key: "options:toggle:showAButtonModeEvents", section: "adv-behavior-legacy", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Show Click Row - Events")}
            value={state.showAButtonModeEvents}
            onChange={actions.onToggleShowAButtonModeEvents}
            disabled={disabled}
            help={t(state.language, "help_show_a_button_mode_events")}
        />
    ) },
    { key: "options:button-spacing", section: "adv-behavior-legacy", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleButtonSpacing}
            disabled={disabled}
            label={t(state.language, "Button Spacing")}
            value={buttonSpacingLabel(state.buttonSpacingValue, state.language)}
            help={t(state.language, "help_button_spacing")}
        />
    ) },
    { key: "options:toggle:dynamicLoading", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Dynamic Achievement Loading")}
            value={state.dynamicLoading}
            onChange={actions.onToggleDynamicLoading}
            disabled={disabled}
            help={t(state.language, "help_dynamic_loading")}
        />
    ) },
    { key: "options:toggle:dynamicFriendLoading", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Dynamic Friend Loading")}
            value={state.dynamicFriendLoading}
            onChange={actions.onToggleDynamicFriendLoading}
            disabled={disabled}
            help={t(state.language, "help_dynamic_friend_loading")}
        />
    ) },
    { key: "options:toggle:dynamicFriendPicker", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Dynamic Friend Picker")}
            value={state.dynamicFriendPicker}
            onChange={actions.onToggleDynamicFriendPicker}
            disabled={disabled}
            help={t(state.language, "help_dynamic_friend_picker")}
        />
    ) },
    { key: "options:toggle:dynamicLeaderboardLoading", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Dynamic Leaderboard Loading")}
            value={state.dynamicLeaderboardLoading}
            onChange={actions.onToggleDynamicLeaderboardLoading}
            disabled={disabled}
            help={t(state.language, "help_dynamic_leaderboard_loading")}
        />
    ) },
    { key: "options:toggle:dynamicLeaderboardResults", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Dynamic Leaderboard Results")}
            value={state.dynamicLeaderboardResults}
            onChange={actions.onToggleDynamicLeaderboardResults}
            disabled={disabled}
            help={t(state.language, "help_dynamic_leaderboard_results")}
        />
    ) },
    { key: "options:toggle:dynamicCompare", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Dynamic Compare")}
            value={state.dynamicCompare}
            onChange={actions.onToggleDynamicCompare}
            disabled={disabled}
            help={t(state.language, "help_dynamic_compare")}
        />
    ) },
    { key: "options:toggle:dynamicActivityFeed", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Dynamic Activity Feed")}
            value={state.dynamicActivityFeed}
            onChange={actions.onToggleDynamicActivityFeed}
            disabled={disabled}
            help={t(state.language, "help_dynamic_activity_feed")}
        />
    ) },
    { key: "options:toggle:dynamicAllGames", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Dynamic All Games")}
            value={state.dynamicAllGames}
            onChange={actions.onToggleDynamicAllGames}
            disabled={disabled}
            help={t(state.language, "help_dynamic_all_games")}
        />
    ) },
    { key: "options:toggle:dynamicFollowedRanking", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Dynamic Followed Ranking")}
            value={state.dynamicFollowedRanking}
            onChange={actions.onToggleDynamicFollowedRanking}
            disabled={disabled}
            help={t(state.language, "help_dynamic_followed_ranking")}
        />
    ) },
    { key: "options:toggle:dynamicTrackedGames", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Dynamic Other Games List")}
            value={state.dynamicTrackedGames}
            onChange={actions.onToggleDynamicTrackedGames}
            disabled={disabled}
            help={t(state.language, "help_dynamic_tracked_games")}
        />
    ) },
    { key: "options:toggle:dynamicBadges", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Dynamic Badges")}
            value={state.dynamicBadges}
            onChange={actions.onToggleDynamicBadges}
            disabled={disabled}
            help={t(state.language, "help_dynamic_badges")}
            separator
        />
    ) },
    { key: "options:toggle:alwaysStaggerMounting", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Always Stagger Mounting")}
            value={state.alwaysStaggerMounting}
            onChange={actions.onToggleAlwaysStaggerMounting}
            disabled={disabled}
            help={t(state.language, "help_always_stagger_mounting")}
        />
    ) },
    { key: "options:big-list-threshold", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleBigListThreshold}
            disabled={disabled}
            label={t(state.language, "Big List Threshold")}
            value={bigListThresholdLabel(state.bigListThreshold, state.language)}
            help={t(state.language, "help_big_list_threshold")}
        />
    ) },
    { key: "options:return-stagger-frames", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleReturnStaggerFrames}
            disabled={disabled}
            label={t(state.language, "Return Stagger Frames")}
            value={returnStaggerFramesLabel(state.returnStaggerFrames, state.language)}
            help={t(state.language, "help_return_stagger_frames")}
            separator
        />
    ) },
    { key: "options:dynamic-initial-rows", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicInitialRows}
            disabled={disabled}
            label={t(state.language, "General List Rows Loaded First")}
            value={`${state.dynamicInitialRows}`}
            help={t(state.language, "help_dynamic_initial_rows")}
        />
    ) },
    { key: "options:dynamic-row-step", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicRowStep}
            disabled={disabled}
            label={t(state.language, "General List Rows Added Each Time")}
            value={`${state.dynamicRowStep}`}
            help={t(state.language, "help_dynamic_row_step")}
        />
    ) },
    { key: "options:dynamic-prefetch-distance", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicPrefetchDistance}
            disabled={disabled}
            label={t(state.language, "General List Load-Ahead Rows")}
            value={`${state.dynamicPrefetchDistance}`}
            help={t(state.language, "help_dynamic_prefetch_distance")}
        />
    ) },
    { key: "options:dynamic-sentinel-root-margin", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicSentinelRootMargin}
            disabled={disabled}
            label={t(state.language, "General List Scroll Load-Ahead Distance")}
            value={`${state.dynamicSentinelRootMargin}px`}
            help={t(state.language, "help_dynamic_sentinel_root_margin")}
            separator
        />
    ) },
    { key: "options:toggle:dynamicTrackedListLoading", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Dynamic Tracked List Loading")}
            value={state.dynamicTrackedListLoading}
            onChange={actions.onToggleDynamicTrackedListLoading}
            disabled={disabled}
            help={t(state.language, "help_dynamic_tracked_list_loading")}
        />
    ) },
    { key: "options:dynamic-tracked-list-initial-rows", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicTrackedListInitialRows}
            disabled={disabled}
            label={t(state.language, "Tracked List Rows Loaded First")}
            value={`${state.dynamicTrackedListInitialRows}`}
            help={t(state.language, "help_dynamic_tracked_list_initial_rows")}
        />
    ) },
    { key: "options:dynamic-tracked-list-row-step", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicTrackedListRowStep}
            disabled={disabled}
            label={t(state.language, "Tracked List Rows Added Each Time")}
            value={`${state.dynamicTrackedListRowStep}`}
            help={t(state.language, "help_dynamic_tracked_list_row_step")}
        />
    ) },
    { key: "options:dynamic-tracked-list-prefetch-distance", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicTrackedListPrefetchDistance}
            disabled={disabled}
            label={t(state.language, "Tracked List Load-Ahead Rows")}
            value={`${state.dynamicTrackedListPrefetchDistance}`}
            help={t(state.language, "help_dynamic_tracked_list_prefetch_distance")}
        />
    ) },
    { key: "options:dynamic-tracked-list-sentinel-root-margin", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicTrackedListSentinelRootMargin}
            disabled={disabled}
            label={t(state.language, "Tracked List Scroll Load-Ahead Distance")}
            value={`${state.dynamicTrackedListSentinelRootMargin}px`}
            help={t(state.language, "help_dynamic_tracked_list_sentinel_root_margin")}
            separator
        />
    ) },
    { key: "options:toggle:dynamicTrackedSetsListLoading", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Dynamic Mastery Goals List Loading")}
            value={state.dynamicTrackedSetsListLoading}
            onChange={actions.onToggleDynamicTrackedSetsListLoading}
            disabled={disabled}
            help={t(state.language, "help_dynamic_tracked_sets_list_loading")}
        />
    ) },
    { key: "options:dynamic-tracked-sets-list-initial-rows", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicTrackedSetsListInitialRows}
            disabled={disabled}
            label={t(state.language, "Mastery Goals List Rows Loaded First")}
            value={`${state.dynamicTrackedSetsListInitialRows}`}
            help={t(state.language, "help_dynamic_tracked_sets_list_initial_rows")}
        />
    ) },
    { key: "options:dynamic-tracked-sets-list-row-step", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicTrackedSetsListRowStep}
            disabled={disabled}
            label={t(state.language, "Mastery Goals List Rows Added Each Time")}
            value={`${state.dynamicTrackedSetsListRowStep}`}
            help={t(state.language, "help_dynamic_tracked_sets_list_row_step")}
        />
    ) },
    { key: "options:dynamic-tracked-sets-list-prefetch-distance", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicTrackedSetsListPrefetchDistance}
            disabled={disabled}
            label={t(state.language, "Mastery Goals List Load-Ahead Rows")}
            value={`${state.dynamicTrackedSetsListPrefetchDistance}`}
            help={t(state.language, "help_dynamic_tracked_sets_list_prefetch_distance")}
        />
    ) },
    { key: "options:dynamic-tracked-sets-list-sentinel-root-margin", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicTrackedSetsListSentinelRootMargin}
            disabled={disabled}
            label={t(state.language, "Mastery Goals List Scroll Load-Ahead Distance")}
            value={`${state.dynamicTrackedSetsListSentinelRootMargin}px`}
            help={t(state.language, "help_dynamic_tracked_sets_list_sentinel_root_margin")}
            separator
        />
    ) },
    { key: "options:toggle:dynamicGameNotesLoading", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Dynamic Game Notes Loading")}
            value={state.dynamicGameNotesLoading}
            onChange={actions.onToggleDynamicGameNotesLoading}
            disabled={disabled}
            help={t(state.language, "help_dynamic_game_notes_loading")}
        />
    ) },
    { key: "options:dynamic-game-notes-initial-rows", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicGameNotesInitialRows}
            disabled={disabled}
            label={t(state.language, "Game Notes Rows Loaded First")}
            value={`${state.dynamicGameNotesInitialRows}`}
            help={t(state.language, "help_dynamic_game_notes_initial_rows")}
        />
    ) },
    { key: "options:dynamic-game-notes-row-step", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicGameNotesRowStep}
            disabled={disabled}
            label={t(state.language, "Game Notes Rows Added Each Time")}
            value={`${state.dynamicGameNotesRowStep}`}
            help={t(state.language, "help_dynamic_game_notes_row_step")}
        />
    ) },
    { key: "options:dynamic-game-notes-prefetch-distance", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicGameNotesPrefetchDistance}
            disabled={disabled}
            label={t(state.language, "Game Notes Load-Ahead Rows")}
            value={`${state.dynamicGameNotesPrefetchDistance}`}
            help={t(state.language, "help_dynamic_game_notes_prefetch_distance")}
        />
    ) },
    { key: "options:dynamic-game-notes-sentinel-root-margin", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicGameNotesSentinelRootMargin}
            disabled={disabled}
            label={t(state.language, "Game Notes Scroll Load-Ahead Distance")}
            value={`${state.dynamicGameNotesSentinelRootMargin}px`}
            help={t(state.language, "help_dynamic_game_notes_sentinel_root_margin")}
            separator
        />
    ) },
    { key: "options:toggle:dynamicComments", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Dynamic Comments")}
            value={state.dynamicComments}
            onChange={actions.onToggleDynamicComments}
            disabled={disabled}
            help={t(state.language, "help_dynamic_comments")}
        />
    ) },
    { key: "options:dynamic-comments-initial-rows", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicCommentsInitialRows}
            disabled={disabled}
            label={t(state.language, "Comments Rows Loaded First")}
            value={`${state.dynamicCommentsInitialRows}`}
            help={t(state.language, "help_dynamic_comments_initial_rows")}
        />
    ) },
    { key: "options:dynamic-comments-row-step", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicCommentsRowStep}
            disabled={disabled}
            label={t(state.language, "Comments Rows Added Each Time")}
            value={`${state.dynamicCommentsRowStep}`}
            help={t(state.language, "help_dynamic_comments_row_step")}
        />
    ) },
    { key: "options:dynamic-comments-sentinel-root-margin", section: "adv-dynamic-loading", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleDynamicCommentsSentinelRootMargin}
            disabled={disabled}
            label={t(state.language, "Comments Scroll Load-Ahead Distance")}
            value={`${state.dynamicCommentsSentinelRootMargin}px`}
            help={t(state.language, "help_dynamic_comments_sentinel_root_margin")}
        />
    ) },
    { key: "options:toggle:mpStreamFull4k", section: "adv-stream-play", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Full 4K Stream")}
            value={state.mpStreamFull4k}
            onChange={actions.onToggleMpStreamFull4k}
            disabled={disabled}
            help={t(state.language, "help_mp_stream_full_4k")}
        />
    ) },
    { key: "options:toggle:mpStreamOverlay", section: "adv-stream-play", render: ({ state, buttonOuterStyle, disabled, streamOverlay, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Performance Overlay")}
            value={streamOverlay}
            onChange={(next: boolean) => void changeStreamOverlay(next)}
            disabled={disabled}
            help={t(state.language, "help_mp_stream_overlay")}
        />
    ) },
    { key: "options:toggle:debugLogging", section: "adv-diagnostics", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Debug Logging")}
            value={state.debugLogging}
            onChange={actions.onToggleDebugLogging}
            disabled={disabled}
            help={t(state.language, "help_debug_logging")}
        />
    ) },
    { key: "options:toggle:notifyDebugEnabled", section: "adv-diagnostics", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Debug Notifications")}
            value={state.notifyDebugEnabled}
            onChange={actions.onToggleNotifyDebugEnabled}
            disabled={disabled}
            help={t(state.language, "help_debug_notifications")}
        />
    ) },
    { key: "options:toggle:notifyDebugToast", section: "adv-diagnostics", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Debug Toasts")}
            value={state.notifyDebugToast}
            onChange={actions.onToggleNotifyDebugToast}
            disabled={disabled}
            help={t(state.language, "help_debug_toasts")}
        />
    ) },
    { key: "options:ipc-slow-threshold-ms", section: "adv-diagnostics", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionValueRow
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onCycleIpcSlowThresholdMs}
            disabled={disabled}
            label={t(state.language, "Slow Call Threshold")}
            value={ipcSlowThresholdMsLabel(state.ipcSlowThresholdMs)}
            help={t(state.language, "help_slow_call_threshold")}
        />
    ) },
    { key: "options:fire-test-notification", section: "adv-test-hooks", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onFireTestNotification}
            disabled={disabled}
            label={t(state.language, "Fire Test Notification")}
            help={t(state.language, "help_fire_test_notification")}
        />
    ) },
    { key: "options:fire-test-comment-notification", section: "adv-test-hooks", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onFireTestCommentNotification}
            disabled={disabled}
            label={t(state.language, "Fire Test Comment Notification")}
            help={t(state.language, "help_fire_test_comment_notification")}
        />
    ) },
    { key: "options:fire-test-update-notification", section: "adv-test-hooks", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onFireTestUpdateNotification}
            disabled={disabled}
            label={t(state.language, "Fire Test Update Notification")}
            help={t(state.language, "help_fire_test_update_notification")}
        />
    ) },
    { key: "options:fire-test-tracked-set", section: "adv-test-hooks", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onFireTestTrackedSet}
            disabled={disabled}
            label={t(state.language, "Fire Test Mastery Goal Completion")}
            help={t(state.language, "help_fire_test_tracked_set")}
        />
    ) },
    { key: "options:toggle:validateFriendsRoster", section: "adv-test-hooks", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionToggle
            {...row}
            outerStyle={buttonOuterStyle}
            label={t(state.language, "Validate Friends Roster")}
            value={state.validateFriendsRoster}
            onChange={actions.onToggleValidateFriendsRoster}
            disabled={disabled}
            help={t(state.language, "help_validate_friends_roster")}
        />
    ) },
    { key: "options:inject-fake-self-name", section: "adv-test-hooks", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onInjectFakeSelfName}
            disabled={disabled}
            label={t(state.language, "Inject Fake Name (Me)")}
            help={t(state.language, "help_inject_fake_self_name")}
        />
    ) },
    { key: "options:inject-fake-friend-name", section: "adv-test-hooks", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onInjectFakeFriendName}
            disabled={disabled}
            label={t(state.language, "Inject Fake Friend Name")}
            help={t(state.language, "help_inject_fake_friend_name")}
        />
    ) },
    { key: "options:simulate-no-game", section: "adv-test-hooks", render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
        <OptionButton
            {...row}
            outerStyle={buttonOuterStyle}
            onClick={actions.onSimulateNoGame}
            disabled={disabled}
            label={t(state.language, "Wipe Loaded Game")}
            help={t(state.language, "help_simulate_no_game")}
        />
    ) },
    ...MAIN_LIST_OPEN_HOOKS.map((hook): RowSpec => ({
        key: `options:open-main-list-${hook.target}`,
        section: "adv-test-hooks",
        when: ({ state }) => state.debugLogging,
        render: ({ state, actions, buttonOuterStyle, disabled, row }) => (
            <OptionButton
                {...row}
                outerStyle={buttonOuterStyle}
                onClick={() => {
                    armMainListOpenAt(hook.target);
                    void actions.onBack();
                }}
                disabled={disabled}
                label={t(state.language, hook.label)}
                help={t(state.language, "help_open_main_list_at_row")}
            />
        )
    })),
];

const TAB_SPECS: Record<OptionsTab, RowSpec[]> = {
    system: SYSTEM_SPECS,
    gui: GUI_SPECS,
    social: SOCIAL_SPECS,
    cache: CACHE_SPECS,
    advanced: ADVANCED_SPECS
};

export default OptionsPage;
