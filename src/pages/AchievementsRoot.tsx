import { Focusable, PanelSectionRow } from "@decky/ui";
import { PanelSection } from "../components/ui/PanelSection";
import { addEventListener, removeEventListener, toaster } from "@decky/api";
import { useCallback, useEffect, useInsertionEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
    cleanupUserDirectories,
    clearResumeState,
    clearCurrentGame,
    clearAllNotifications,
    clearArchivedNotifications,
    clearSavedComments,
    deleteAllNotes,
    clearGuideCache,
    clearAllGuideData,
    getAchievementComments,
    getBootState,
    getCachedFriendGame,
    getCachedFriends,
    getCachedGameIconDataUri,
    getCachedGameImageDataUri,
    getGameIconCached,
    getGameImageCached,
    getPlayersNearYou,
    getSettings,
    getSocialActivity,
    getUserComments,
    loadGameGuides,
    manualRefreshFriends,
    deepRefreshFriends,
    NOTIFICATION_EVENT,
    clearDolphinMappings,
    resetDolphinMappings,
    saveLastOptionsTab,
    saveMilestonesSort,
    saveLastSocialView,
    saveBadgesSortOrder,
    saveSavedCommentsPrefs,
    saveLastTrackedTab,
    saveTrackedAchievementAction,
    saveTrackedSetAButtonMode,
    saveDolphinMapperMode,
    updateCheevoCheckReferenceData,
    saveFriendAchievementFilter,
    saveGameOverviewAchievementFilter,
    saveGameOverviewAchievementSort,
    saveFriendAchievementSort,
    saveFriendShowAllAchievements,
    savePlayersNearYouTapMode,
    savePlayersNearYouCollapsed,
    saveRichPresenceExpanded,
    savePlayersNearYouMode,
    saveDolphinAdvancedCollapsed,
    saveDolphinSystemFilter,
    saveKeepGuidesOffline,
    savePinLatestGuides,
    logCommentsDebug,
    logFocusDebug,
    deleteAllMemories,
    logNavDebug,
    setFriendFavorite
} from "../api";
import MainAchievementsPage from "./MainAchievementsPage";
import TrackedPage from "./TrackedPage";
import OptionsPage from "./OptionsPage";
import AboutPage from "./AboutPage";
import UnlockHistoryPage, { type UnlockHistorySource } from "./UnlockHistoryPage";
import SocialHubPage from "./SocialHubPage";
import AllGamesPage from "./AllGamesPage";
import BadgesPage from "./BadgesPage";
import WantToPlayPage from "./WantToPlayPage";
import FollowedRankingPage from "./FollowedRankingPage";
import TrackedSetsPage from "./TrackedSetsPage";
import ComparePickerPage from "./ComparePickerPage";
import FriendProfilePage from "./FriendProfilePage";
import FriendCompareGamePage from "./FriendCompareGamePage";
import LeaderboardDetailPage from "./LeaderboardDetailPage";
import LeaderboardsPage from "./LeaderboardsPage";
import { GameNotesPage } from "./GameNotesPage";
import { GuidesPage } from "./GuidesPage";
import { GuidesReaderModal } from "../components/guides/GuidesReaderModal";
import GameOverviewPage from "./GameOverviewPage";
import EventViewerPage from "./EventViewerPage";
import AchievementOverviewPage from "./AchievementOverviewPage";
import SetupPage from "./SetupPage";
import UtilsPage from "./UtilsPage";
import QamGuardPage, { openStormbreakerOnStatus } from "./QamGuardPage";
import DolphinMapperPage from "./DolphinMapperPage";
import SmbSharesPage from "./SmbSharesPage";
import CheevoCheckPage from "./CheevoCheckPage";
import FileWatcherPage from "./FileWatcherPage";
import MemoriesTransferPage from "./MemoriesTransferPage";
import DataTransferPage from "./DataTransferPage";
import OfflineHotspotPage from "./OfflineHotspotPage";
import EmulatorsPage from "./EmulatorsPage";
import MultiplayerPage from "./MultiplayerPage";
import MemoriesPage from "./MemoriesPage";
import { CheevoCheckGamesModal } from "../components/pickers/CheevoCheckGamesModal";
import { CommentViewModal, type CommentSaveControl } from "../components/comments/CommentViewModal";
import { GameNoteEditModal } from "../components/notes/GameNoteEditModal";
import { GameSearchModal } from "../components/pickers/GameSearchModal";
import { FriendGamesSearchModal } from "../components/pickers/FriendGamesSearchModal";
import { BootFocusAnchor } from "../components/ui/BootFocusAnchor";
import { TextViewerModal } from "../components/ui/TextViewerModal";
import { CornerProbe } from "../components/ui/CornerProbe";
import { LoadingOverlay } from "../components/ui/LoadingOverlay";
import { InlineSpinner } from "../components/ui/InlineSpinner";
import { BOOT_CAT_IMAGE, BOOT_CAT_LINES } from "../components/ui/bootCat";
import { NoteEditModal, type SaveTrackedNoteFn } from "../components/notes/NoteEditModal";
import { NotificationsModal } from "../components/notifications/NotificationsModal";
import { openNoticesFirst } from "../components/multiplayer/ImportantNoticeModal";
import { NotificationsProvider } from "../components/notifications/NotificationsContext";
import { NotificationsMultipathModal, type MultipathOption } from "../components/notifications/NotificationsMultipathModal";
import { useAboutController } from "../hooks/useAboutController";
import { useFocusPaintWake } from "../hooks/useFocusPaintWake";
import { useMenuCombos } from "../hooks/useMenuCombos";
import { usePaddleHold } from "../hooks/usePaddleHold";
import { useAccountActions } from "../hooks/useAccountActions";
import { useAchievementsController } from "../hooks/useAchievementsController";
import { useFocusController } from "../hooks/useFocusController";
import { useFriendsController } from "../hooks/useFriendsController";
import { useFrontendMirrorWipe } from "../hooks/useFrontendMirrorWipe";
import { useCacheClearing } from "../hooks/useCacheClearing";
import { useGameDataController } from "../hooks/useGameDataController";
import { useGuidesController, type GuidesResumeTarget } from "../hooks/useGuidesController";
import { useGameNotesController } from "../hooks/useGameNotesController";
import { useGameOverviewController } from "../hooks/useGameOverviewController";
import { useMainSetController } from "../hooks/useMainSetController";
import { useGameCommentsController } from "../hooks/useGameCommentsController";
import { useAchievementOverviewController } from "../hooks/useAchievementOverviewController";
import { useLeaderboardsController } from "../hooks/useLeaderboardsController";
import { useNowPlayingController } from "../hooks/useNowPlayingController";
import type { NowPlayingTabBodyProps } from "../components/social/NowPlayingTabBody";
import { useNewsEventsController } from "../hooks/useNewsEventsController";
import { useNotificationsController } from "../hooks/useNotificationsController";
import { useSavedCommentsController } from "../hooks/useSavedCommentsController";
import {
    achievementCommentSource,
    buildSaveCommentPayload,
    gameCommentSource,
    matchKeyForComment,
    nextSavedSort,
    wallCommentSource,
    type SavedCommentSourceInput
} from "../utils/savedComments";
import { SavedCommentsFilterModal } from "../components/comments/SavedCommentsFilterModal";
import { useTrackedSetsController } from "../hooks/useTrackedSetsController";
import { buildOptionsController } from "../hooks/useOptionsController";
import { useResumeController } from "../hooks/useResumeController";
import { useResumeSnapshot } from "../hooks/useResumeSnapshot";
import { useSettingsController } from "../hooks/useSettingsController";
import { useSocialIntents } from "../hooks/useSocialIntents";
import { useUnlockHistoryController } from "../hooks/useUnlockHistoryController";
import { useTrackedController } from "../hooks/useTrackedController";
import { useTrackedForGameController } from "../hooks/useTrackedForGameController";
import { useLatestRef } from "../hooks/useLatestRef";
import { getSavedMainAchievementsTab } from "../resume/achievementsResume";
import { getSavedGuidesSubView } from "../resume/guidesResume";
import { computeBootView, getSavedNavStack } from "../resume/bootView";
import { getSavedEventViewerSource, getSavedEventViewerTab, getSavedEventViewerTarget } from "../resume/eventViewerResume";
import {
    getSavedGameOverviewGameId,
    getSavedGameOverviewSource,
    getSavedGameOverviewSubView,
    getSavedGameOverviewViewedUserRef,
    getSavedGameOverviewViewedUsername
} from "../resume/gameOverviewResume";
import { PanelProviders } from "../components/panel/PanelProviders";
import { openCalculatorModal } from "../components/calculator/CalculatorModal";
import { openLastMemory } from "../components/memories/openLastMemory";
import { MAP_SHORTCUTS_FOCUS_KEY, currentPlaystyle, voiceShortcutFocusKey } from "../utils/options";
import { openBrowserModal } from "../components/browser/BrowserModal";
import { describeStack, initialNav, previousView, type NavIntent } from "../nav";
import { setCover } from "../covers";
import { beginRootMount, landOnArrival, landOnTop, landingOwnsTop, restoreTrail, rootMountReason, settleTrail, subPopWouldLand, topEntryId, useFocusRecordWriter } from "../focusRecords";
import { LandingCurtain } from "../components/ui/LandingCurtain";
import { ROUTES, type RouteBackActions } from "../routes";
import type {
    AchievementRow,
    AchievementSort,
    AchievementOverviewSnapshot,
    ActivityCardAction,
    AllGamesLetterRangeKey,
    AllGamesStatusFilter,
    AOSource,
    AotwComment,
    BadgeFilter,
    CheevoCheckBrowseRow,
    CheevoCheckListKind,
    FollowedRankingMetric,
    FriendAchievementFilter,
    MainAchievementFilter,
    FriendGameSource,
    FriendProfileSubView,
    GuidesSubView,
    GameGuidesRecord,
    FriendRow,
    GameComment,
    GameNote,
    SavedComment,
    SavedCommentsFilter,
    SavedCommentsPrefs,
    GameOverviewIdentity,
    GameOverviewSource,
    EventViewerSource,
    EventViewerTab,
    MilestonesTab,
    ActivitySubject,
    EventViewerTarget,
    FriendProfileBackSource,
    GameOverviewSubView,
    FriendGamePayload,
    MainAchievementsTab,
    NoteColor,
    NowPlayingProps,
    OptionsTab,
    Payload,
    PlayersNearYouItem,
    PlayersNearYouMode,
    PlayersNearYouTapMode,
    QuickMenuShortcut,
    ResumeState,
    SocialActivityEvent,
    TrackedAchievementAction,
    DolphinMapperMode,
    DolphinSystemFilter,
    TrackedSetAButtonMode,
    TrackedTab,
    ViewKey,
    ShortcutAction,
    SocialView
} from "../types";

import { achievementUiMetrics, bodyTextStyle, FADE_IN_KEYFRAMES } from "../utils/style";
import { logError } from "../utils/errors";
import { multiplayerChoices, rememberMultiplayerOverview, rememberMultiplayerPage, rememberMultiplayerSource } from "../utils/multiplayerChoices";
import { BUTTON_OK, BUTTON_OPTIONS, BUTTON_SECONDARY, SHORTCUT_BUTTON_BY_CODE } from "../utils/gamepadButtons";
import { requestJumpToTop } from "../utils/jumpToTop";
import { captureSnapshot } from "../utils/snapshot";
import { playOkSound, playToggleSound, PRESS_TOAST_DELAY_MS } from "../utils/navSound";
import { toggleScreenDarken } from "../components/darken/screenDarken";
import { guardFooterPrompts, rememberPageBack, setFooterBack } from "../utils/footerPrompts";
import {
    drainOpenModals,
    restoreOpenModals,
    modalEchoPending,
    showManagedModal,
    MODAL_ECHO_WINDOW_MS,
    MODAL_REAP_DELAY_MS
} from "../utils/modalRegistry";
import {
    clearAotwCarry,
    clearCommentsSnapshot,
    dropCloseCommentsSnapshot,
    hasCommentsPostReturnFor,
    hasCommentsRestoreForSurface,
    hasCommentsSnapshotFor,
    putAotwCarry,
    putCommentsPostReturn,
    putCommentsSnapshot,
    setCommentsSnapshotUser
} from "../utils/commentsSnapshot";
import { useMemoriesController } from "../hooks/useMemoriesController";
import { useMemoriesVideoController } from "../hooks/useMemoriesVideoController";
import { notePanelMount, notePanelUnmount, samplePanelEntryFrames } from "../utils/panelLifecycle";
import { measureCommentWindow } from "../utils/commentGeometry";
import { currentQuickGuideVisible, flushOpenReader, setQuickGuide } from "../utils/quickGuide";
import { lastOpenedGuide } from "../utils/guidesResolve";
import { requestPanelEntry, takePanelEntry, takeRoute, type PanelEntry, type PanelRoute } from "../utils/pendingPanelEntry";
import { showToggleToast } from "../utils/toggleToast";
import { openExternalUrl, openRaGamePage, raAchievementUrl, raAchievementCommentsUrl, raGameCommentsUrl, raHomeUrl, raLookupSearchUrl, raUserUrl, raUserCommentsUrl } from "../utils/navigation";
import { userRefFor } from "../utils/friends";
import { markFreshFriendEntry } from "../utils/friendViewedSet";
import { loadCachedImage } from "../utils/loadCachedImage";
import { beginGuardedRun } from "../utils/runGuard";
import { SCROLL_WITH_STEAM_ANIMATION } from "../utils/steam/scroll";
import { quickAccessWindow } from "../utils/quickAccess";
import type { NotificationNav } from "../notifications/registry";
import { t } from "../locales";
import { BOOT_CAT_LINE_KINDS, recordMilestoneEvent } from "../utils/milestoneEvents";
import { getSavedMilestonesTab } from "../resume/milestonesResume";
import MilestonesPage from "./MilestonesPage";
import { getSavedActivityDay, getSavedActivityMonth, getSavedActivitySubject } from "../resume/activityResume";
import ActivityPage from "./ActivityPage";
import { dropCurrentActivityMonth } from "../utils/activityCache";



// Module helpers
function notificationAoSnapshot(achievementId: number): AchievementOverviewSnapshot {
    return {
        id: achievementId,
        title: "",
        description: "",
        points: 0,
        badgeName: "",
        imageIcon: null,
        isLocked: true,
        dateEarned: null,
        dateEarnedHardcore: null
    };
}

let pendingSearchGameId: number | null = null;

let pendingSearchBackSource: GameOverviewSource = "search";

let pendingFriendGameSearch: { username: string; ulid: string | null; gameId: number } | null = null;

let pendingCheevoCheckGameId: number | null = null;

let overviewUnderCheevoCheck: GameOverviewIdentity | null = null;

function consumePendingRouteOverrides(resumeState: ResumeState | null): { resumeState: ResumeState | null; entry: PanelEntry | null; land: string | null; routeOverride: boolean; pushOpener: boolean; route: PanelRoute | null } {
    let nextResumeState = resumeState;
    const route = takeRoute();
    const routeOverride = route != null || pendingSearchGameId != null || pendingFriendGameSearch != null || pendingCheevoCheckGameId != null;
    const pushOpener = route != null || pendingSearchGameId != null || pendingCheevoCheckGameId != null;
    const tappedSearchGameId = pendingSearchGameId;
    pendingSearchGameId = null;
    if (tappedSearchGameId != null) {
        const searchBackSource = pendingSearchBackSource;
        pendingSearchBackSource = "search";
        nextResumeState = {
            ...(nextResumeState ?? ({} as ResumeState)),
            view: "gameOverview",
            gameOverviewSource: searchBackSource,
            gameOverviewGameId: tappedSearchGameId,
            gameOverviewViewedUsername: null,
            gameOverviewViewedUserRef: null,
            gameOverviewSubView: "achievements",
            focusKey: "gameoverview:back"
        };
    }
    const tappedFriendGameSearch = pendingFriendGameSearch;
    pendingFriendGameSearch = null;
    let routeLand: string | null = null;
    if (tappedFriendGameSearch != null) {
        markFreshFriendEntry(tappedFriendGameSearch.gameId);
        nextResumeState = {
            ...(nextResumeState ?? ({} as ResumeState)),
            view: "friendGame",
            selectedFriendUsername: tappedFriendGameSearch.username,
            selectedFriendUlid: tappedFriendGameSearch.ulid,
            friendGameSelectionMode: "explicit",
            friendGameId: tappedFriendGameSearch.gameId,
            friendGameSource: "allGames",
            friendProfileSubView: "game",
            focusKey: "friendgame:back"
        };
        routeLand = "friendgame:selected";
    }
    const tappedCheevoCheckGameId = pendingCheevoCheckGameId;
    pendingCheevoCheckGameId = null;
    if (tappedCheevoCheckGameId != null) {
        nextResumeState = {
            ...(nextResumeState ?? ({} as ResumeState)),
            view: "gameOverview",
            gameOverviewSource: "cheevoCheck",
            gameOverviewGameId: tappedCheevoCheckGameId,
            gameOverviewViewedUsername: null,
            gameOverviewViewedUserRef: null,
            gameOverviewSubView: "achievements",
            focusKey: "gameoverview:back"
        };
    }
    if (route?.kind === "profile") {
        nextResumeState = {
            ...(nextResumeState ?? ({} as ResumeState)),
            view: "friendGame",
            selectedFriendUsername: route.username,
            selectedFriendUlid: route.ulid,
            friendProfileBackSource: route.backSource,
            friendGameSelectionMode: "auto",
            friendGameId: null,
            friendGameSource: "recentGames",
            friendProfileSubView: "game",
            focusKey: "friendgame:back"
        };
    }
    if (route?.kind === "cheevoCheck") {
        const gameId = nextResumeState?.view === "gameOverview" ? getSavedGameOverviewGameId(nextResumeState) : null;
        overviewUnderCheevoCheck = nextResumeState && gameId !== null
            ? {
                gameId,
                source: getSavedGameOverviewSource(nextResumeState),
                viewedUsername: getSavedGameOverviewViewedUsername(nextResumeState),
                viewedUserRef: getSavedGameOverviewViewedUserRef(nextResumeState),
                subView: getSavedGameOverviewSubView(nextResumeState)
            }
            : null;
        nextResumeState = {
            ...(nextResumeState ?? ({} as ResumeState)),
            view: "cheevoCheck",
            focusKey: "cheevocheck:back"
        };
    }
    const taken = takePanelEntry();
    const entry = taken?.entry ?? null;
    if (entry) {
        nextResumeState = {
            ...(nextResumeState ?? ({} as ResumeState)),
            ...panelEntryOverlay(entry),
            navStack: null
        };
    }

    return { resumeState: nextResumeState, entry, land: taken?.land ?? routeLand, routeOverride, pushOpener, route: entry ? null : route };
}

function panelEntryOverlay(entry: PanelEntry): Partial<ResumeState> & Pick<ResumeState, "view"> {
    switch (entry.kind) {
        case "guides":
            return { view: "guides", guidesSubView: "list", guidesFaqId: null, focusKey: "guides:back" };
        case "memories":
            return { view: "memories", focusKey: "memories:back" };
        case "dolphinMapper":
            return { view: "dolphinMapper", focusKey: "dolphinMapper:back" };
        case "stormbreaker":
            openStormbreakerOnStatus();
            return { view: "qamGuard", focusKey: "qamGuard:back" };
        case "socialTab":
            if (entry.newsSub) {
                return { view: "social", newsEventsSubView: entry.newsSub, focusKey: "social:back" };
            }
            return { view: "social", focusKey: "social:back" };
        case "aotw":
            return {
                view: "eventViewer",
                eventViewerTarget: "aotw",
                eventViewerSource: "main",
                eventViewerTab: "achievements",
                focusKey: "eventviewer:back"
            };
        case "trackedSets":
            return { view: "trackedSets", trackedSetOpenId: null, trackedSetsBackSource: "main", focusKey: "trackedsets:back" };
        case "milestones":
            return { view: "milestones", milestonesTab: entry.tab, focusKey: "milestones:back" };
        case "trackedSet":
            return { view: "trackedSetOpen", trackedSetOpenId: entry.setId, trackedSetsBackSource: "main", focusKey: "trackedsetopen:back" };
        case "gameNotes":
            return { view: "gameNotes", gameNotesGameId: entry.gameId, focusKey: "gn:back" };
        case "achievement":
            return {
                view: "achievementOverview",
                aoSource: "notification",
                gameOverviewSource: "main",
                aoGameId: entry.gameId,
                aoAchievementId: entry.achievementId,
                aoAchievementSnapshot: notificationAoSnapshot(entry.achievementId),
                aoViewedUsername: entry.viewedUsername,
                aoViewedUserRef: entry.viewedUserRef,
                focusKey: "ao:back"
            };
        case "game":
            return {
                view: "gameOverview",
                gameOverviewSource: "main",
                gameOverviewGameId: entry.gameId,
                gameOverviewViewedUsername: entry.viewedUsername,
                gameOverviewViewedUserRef: entry.viewedUserRef,
                gameOverviewSubView: "achievements",
                focusKey: "gameoverview:back"
            };
        case "profile":
            return {
                view: "friendGame",
                selectedFriendUsername: entry.username,
                selectedFriendUlid: entry.ulid,
                friendProfileBackSource: "main",
                friendGameSelectionMode: "auto",
                friendGameId: null,
                friendGameSource: "recentGames",
                friendProfileSubView: "game",
                focusKey: "friendgame:back"
            };
        case "about":
            return { view: "about", focusKey: "about:back" };
        case "cheevoCheck":
            return { view: "cheevoCheck", focusKey: "cheevocheck:back" };
        case "fileWatcher":
            return { view: "fileWatcher", focusKey: "fileWatcher:back" };
        case "memoriesTransfer":
            return { view: "memoriesTransfer", focusKey: "memoriesTransfer:back" };
        case "dataTransfer":
            return { view: "dataTransfer", focusKey: "dataTransfer:back" };
        case "offlineHotspot":
            return { view: "offlineHotspot", focusKey: "offlineHotspot:back" };
        case "emulators":
            return { view: "emulators", focusKey: "emulators:back" };
        case "multiplayer":
            return { view: "multiplayer", focusKey: "multiplayer:back", multiplayerSource: "achievements" };
    }
}

function AchievementsRoot() {
    // Routing state
    const [settingsLoaded, setSettingsLoaded] = useState(false);
    const [showBootSpinner, setShowBootSpinner] = useState(false);
    const [bootCatLine, setBootCatLine] = useState(BOOT_CAT_LINES[0]);
    const [bootCatPreview, setBootCatPreview] = useState(false);
    const [showBootSlowNote, setShowBootSlowNote] = useState(false);
    const [settingsMode, setSettingsMode] = useState(false);
    const [view, setViewState] = useState<ViewKey>("achievements");
    const [nav, setNav] = useState(() => initialNav("achievements"));
    const [rootMount] = useState(beginRootMount);
    const setView = useCallback((next: ViewKey, intent: NavIntent = "push", options?: { land?: string }) => {
        const settled = settleTrail(rootMount.generation, next, intent, options?.land);
        if (settled) {
            setNav(settled);
        }
        setViewState(next);
    }, []);
    const restoreNav = useCallback((saved: ViewKey[] | null, landed: ViewKey, forward: { panelEntry: boolean; routeOverride: boolean; pushOpener: boolean; land?: string | null }) => {
        const verdict = saved && saved.length > 0
            ? (saved[saved.length - 1] === landed ? "hit" : "miss")
            : "none";
        logNavDebug(`restore-${verdict}`, landed, `saved=${saved ? saved.join(" > ") : "(null)"}`);
        setNav(restoreTrail(rootMount.generation, saved, landed, forward));
        if (forward.panelEntry || forward.routeOverride || rootMountReason() === "panelEntry") {
            dropCloseCommentsSnapshot("panel entry");
        }
        setViewState(landed);
    }, []);
    useEffect(() => {
        const { stack, step } = nav;
        const revisit = step.intent === "push"
            && stack.slice(0, -1).some((route) => route.view === step.view);
        const stage = step.agreed
            ? (revisit ? "push-REVISIT" : step.intent)
            : `${step.intent}-DISAGREED`;
        logNavDebug(stage, step.view, `depth=${stack.length} ${describeStack(stack)}`);
    }, [nav]);
    const [socialView, setSocialView] = useState<SocialView>("friends");
    const [achievementsResumeToken, setAchievementsResumeToken] = useState(0);
    const [notesRefreshToken, setNotesRefreshToken] = useState(0);
    const [socialEntryToken, setSocialEntryToken] = useState(0);
    const [socialEntryViewOverride, setSocialEntryViewOverride] = useState<SocialView | null>(null);
    const [unlockHistorySource, setUnlockHistorySource] = useState<UnlockHistorySource>("main");
    const [quickMenuShortcutRefused, setQuickMenuShortcutRefused] = useState<QuickMenuShortcut | null>(null);
    const [badgeFilter, setBadgeFilter] = useState<BadgeFilter>("all");
    const [allGamesLetterRange, setAllGamesLetterRange] = useState<AllGamesLetterRangeKey>("a-f");
    const [allGamesStatusFilter, setAllGamesStatusFilter] = useState<AllGamesStatusFilter>("all");
    const [followedRankingMetric, setFollowedRankingMetric] = useState<FollowedRankingMetric>("hardcorePoints");
    const [gameOverviewSubView, setGameOverviewSubView] = useState<GameOverviewSubView>("achievements");
    const [friendProfileSubView, setFriendProfileSubView] = useState<FriendProfileSubView>("game");
    const [guidesResumeTarget, setGuidesResumeTarget] = useState<GuidesResumeTarget | null>(null);
    const guidesSubViewRef = useRef<GuidesSubView>("list");
    const guidesOpenFaqIdRef = useRef<string | null>(null);
    const [mainTab, setMainTab] = useState<MainAchievementsTab>("achievements");
    const [gameOverviewSource, setGameOverviewSource] = useState<GameOverviewSource>("main");
    const [gameOverviewGameId, setGameOverviewGameId] = useState<number | null>(null);
    const [eventViewerTarget, setEventViewerTarget] = useState<EventViewerTarget | null>(null);
    const [eventViewerTab, setEventViewerTab] = useState<EventViewerTab>("achievements");
    const [milestonesTab, setMilestonesTab] = useState<MilestonesTab>("milestones");
    const [activitySubject, setActivitySubject] = useState<Omit<ActivitySubject, "own"> | null>(null);
    const [activityMonth, setActivityMonth] = useState<string | null>(null);
    const [activityDay, setActivityDay] = useState<string | null>(null);
    const [eventViewerSource, setEventViewerSource] = useState<EventViewerSource>("events");
    const [gameNotesGameId, setGameNotesGameId] = useState<number | null>(null);
    const [gameOverviewViewedUsername, setGameOverviewViewedUsername] = useState<string | null>(null);
    const [gameOverviewViewedUserRef, setGameOverviewViewedUserRef] = useState<string | null>(null);
    const [aoSource, setAoSource] = useState<AOSource>("main");
    const [aoAchievementId, setAoAchievementId] = useState<number | null>(null);
    const [aoGameId, setAoGameId] = useState<number | null>(null);
    const [aoViewedUsername, setAoViewedUsername] = useState<string | null>(null);
    const [aoViewedUserRef, setAoViewedUserRef] = useState<string | null>(null);
    const [aoSnapshot, setAoSnapshot] = useState<AchievementOverviewSnapshot | null>(null);
    const [goResumeProvisional, setGoResumeProvisional] = useState<FriendGamePayload | null>(null);
    const [aoResumeProvisional, setAoResumeProvisional] = useState<FriendGamePayload | null>(null);
    const unlockHistoryReturnFriendRef = useRef<{
        username: string | null;
        gameId: number | null;
        source: FriendGameSource;
    }>({
        username: null,
        gameId: null,
        source: "recentGames"
    });
    const friendCompareReturnFriendRef = useRef<{
        username: string | null;
        gameId: number | null;
        source: FriendGameSource;
    }>({
        username: null,
        gameId: null,
        source: "recentGames"
    });
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [checkingGame, setCheckingGame] = useState(false);
    const [refreshingFriends, setRefreshingFriends] = useState(false);
    const [deepRefreshingFriends, setDeepRefreshingFriends] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        setError(null);
    }, [view]);
    const [payload, setPayload] = useState<Payload | null>(null);
    const [gameIconDataUri, setGameIconDataUri] = useState<string | null>(null);
    const [notesGameIconDataUri, setNotesGameIconDataUri] = useState<string | null>(null);
    const [gameIngameDataUri, setGameIngameDataUri] = useState<string | null>(null);
    const gameIconColdRef = useRef(false);
    const notesGameIconColdRef = useRef(false);
    const gameIngameColdRef = useRef(false);
    const [imageRefreshKey, setImageRefreshKey] = useState(0);
    const mountedRef = useRef(true);
    const favoriteSaveRunIdRef = useRef(0);

    useEffect(() => guardFooterPrompts(), []);

    // Settings
    const settingsController = useSettingsController({ mountedRef, setError });
    const { state: settingsState, actions: settingsActions } = settingsController;
    const {
        username,
        activeUlid,
        hasApiKey,
        users,
        autoRefresh,
        showIcons,
        legacyCommentsLoading,
        showAllAchievements,
        unlockHistoryDays,
        uiSize,
        topPadding,
        blockPadding,
        buttonSpacing,
        mouseKeyboardMode,
        controllerGlyphStyle,
        showAButtonMode,
        showAButtonModeTracked,
        gameNotesAButtonMode,
        showSocialHubButton,
        showTrackedSetsButton,
        showOptionsButton,
        showEventsButton,
        hiddenGameButtons,
        showMilestonesButton,
        showMilestones,
        quickMenuShortcuts,
        shortcutBindings,
        showAllToggleMain,
        showAllToggleFriend,
        showTrackedNotesMain,
        showRichPresence,
        showPlayButtonMain,
        showPlayButtonGameOverview,
        showPlayButtonSearchGames,
        showPlayTogether,
        showRetroPoints,
        achievementStyle,
        trackedHeaderStyle,
        notesHeaderStyle,
        trackedColor,
        mainAchievementFilter,
        mainAchievementSort,
        mainAchievementAction,
        trackedAchievementAction,
        dolphinMapperMode,
        dolphinSystemFilter,
        trackedSetAButtonMode,
        trackedAchievementSort,
        friendAchievementFilter,
        friendAchievementSort,
        gameOverviewAchievementFilter,
        gameOverviewAchievementSort,
        friendShowAllAchievements,
        trackedSetsAutoCheck,
        trackedSetsSelectorSort,
        trackedSetsSelectorFilter,
        milestonesSort,
        milestonesHeaderStyle,
        language,
        friendRefreshDelayMs,
        socialGameTicker,
        socialHubTicker,
        friendAutoRefresh,
        showReminderTicker,
        showNotesDot,
        showBellDot,
        doNotDisturb,
        doNotDisturbDisablesDot,
        nightMode,
        nightModeBrightness,
        batterySaver,
        memoriesAutoCapture,
        memoriesPerPage,
        legacyAchievementLinks,
        legacyGameLinks,
        pinLatestGuides,
        keepGuidesOffline,
        injectEmulatorLogin,
        playersNearYouEnabled,
        playersNearYouTapMode,
        playersNearYouCollapsed,
        richPresenceExpanded,
        dolphinAdvancedCollapsed,
        bigListThreshold,
        alwaysStaggerMounting,
        returnStaggerFrames,
        dynamicLoading,
        dynamicInitialRows,
        dynamicRowStep,
        dynamicPrefetchDistance,
        dynamicSentinelRootMargin,
        dynamicTrackedListLoading,
        dynamicTrackedListInitialRows,
        dynamicTrackedListRowStep,
        dynamicTrackedListPrefetchDistance,
        dynamicTrackedListSentinelRootMargin,
        dynamicTrackedSetsListLoading,
        dynamicTrackedSetsListInitialRows,
        dynamicTrackedSetsListRowStep,
        dynamicTrackedSetsListPrefetchDistance,
        dynamicTrackedSetsListSentinelRootMargin,
        dynamicGameNotesLoading,
        dynamicGameNotesInitialRows,
        dynamicGameNotesRowStep,
        dynamicGameNotesPrefetchDistance,
        dynamicGameNotesSentinelRootMargin,
        dynamicComments,
        dynamicCommentsInitialRows,
        dynamicCommentsRowStep,
        dynamicCommentsSentinelRootMargin,
        dynamicFriendLoading,
        dynamicLeaderboardLoading,
        dynamicLeaderboardResults,
        dynamicActivityFeed,
        dynamicCompare,
        dynamicFriendPicker,
        dynamicAllGames,
        dynamicTrackedGames,
        dynamicBadges,
        dynamicFollowedRanking,
        favoriteFriends,
        lastSocialView,
        badgesSortOrder,
        socialEntryDefault,
        activityCardAction,
        friendFeedCardAction,
        socialHubCardAction,
        defaultNoteColor,
        lastOptionsTab,
        lastTrackedTab,
        viewedIntro
    } = settingsState;
    const {
        setHasApiKey,
        setUsers,
        setInjectEmulatorLogin,
        setShowAllAchievements,
        setMainAchievementFilter,
        setMainAchievementSort,
        setMainAchievementAction,
        setTrackedAchievementAction,
        setDolphinMapperMode,
        setTrackedSetAButtonMode,
        setFriendAchievementFilter,
        setFriendAchievementSort,
        setGameOverviewAchievementFilter,
        setGameOverviewAchievementSort,
        setFriendShowAllAchievements,
        setTrackedSetsSelectorSort,
        setTrackedSetsSelectorFilter,
        setMilestonesSort,
        toggleDoNotDisturb,
        toggleBatterySaver,
        toggleMouseKeyboardMode,
        toggleNightMode,
        setPinLatestGuides,
        setKeepGuidesOffline,
        setPlayersNearYouTapMode,
        setPlayersNearYouCollapsed,
        setRichPresenceExpanded,
        setDolphinAdvancedCollapsed,
        setDolphinSystemFilter,
        setFavoriteFriends,
        setLastSocialView,
        setBadgesSortOrder,
        setDefaultNoteColor,
        setLastOptionsTab,
        setLastTrackedTab,
        setViewedIntro,
        applySettings,
        saveSettingWithRollback
    } = settingsActions;

    useEffect(() => {
        if (settingsLoaded) {
            setFooterBack(t(language, view === "achievements" ? "Exit" : "Back"));
            rememberPageBack(t(language, "Back"));
        }
    }, [view, language, settingsLoaded]);

    const [loadingText, setLoadingText] = useState(t(language, "Refreshing Achievements..."));

    const [trackedSelectedGameId, setTrackedSelectedGameId] = useState<number | null>(null);

    const [pendingFocusKey, setPendingFocusKey] = useState<string | null>(null);
    // Long-lived refs
    const rootRef = useRef<HTMLDivElement | null>(null);
    const pendingResumeFocusKeyRef = useRef<string | null>(null);
    const viewRef = useLatestRef(view);
    const payloadRef = useRef<Payload | null>(null);
    const friendGameReturnGameIdRef = useRef<number | null>(null);
    const friendEntrySourceRef = useRef<"profile" | "compareGame">("profile");
    const friendProfileBackSourceRef = useRef<FriendProfileBackSource>("social");
    const trackedSetsBackSourceRef = useRef<"profile" | "main">("profile");
    const goToAchievementOverviewRef = useRef<typeof goToAchievementOverview | null>(null);
    const metrics = achievementUiMetrics(uiSize);

    // Friends
    const friendsController = useFriendsController({
        username,
        hasApiKey,
        language,
        friendRefreshDelayMs,
        friendAutoRefresh,
        view,
        socialView,
        settingsLoaded,
        settingsMode,
        mountedRef,
        viewRef,
        pendingResumeFocusKeyRef,
        rootRef,
        setSettingsMode,
        setView,
        setPendingFocusKey,
        unlockHistorySource
    });

    const {
        state: {
            friendsPayload,
            friendsLoaded,
            friendsRefreshing,
            friendsError,
            liveRefreshingFriendUsernames,
            selectedFriend,
            friendGamePayload,
            friendSet,
            friendGameLoading,
            friendProfileOverlayText,
            friendGameError,
            friendAllGamesPayload,
            friendAllGamesLoading,
            friendAllGamesError,
            userAwardsPayload,
            userAwardsLoading,
            userAwardsError,
            wantToPlayPayload,
            wantToPlayLoading,
            wantToPlayError,
            recentGamesExpanded,
            friendGameSource,
            friendGameSelectionMode,
            friendsRows
        },
        actions: {
            setFriendsPayload,
            setFriendsLoaded,
            setFriendsError,
            setFriendsRefreshing,
            setSelectedFriend,
            setFriendGamePayload,
            setFriendGameError,
            setRecentGamesExpanded,
            setFriendGameSource,
            setFriendGameSelectionMode,
            scheduleFriendPauseRefresh,
            cancelPendingFriendPauseRefresh,
            noteFriendRowHover,
            clearFriendRowHover,
            resolveFriendAvatarNow,
            loadFriendGame,
            loadFriendAllGames,
            loadUserAwards,
            loadUserWantToPlay,
            goToFriends: goToFriendsBase,
            resetFriendEntryRefreshTracking,
            suppressFriendFocusDetectionForTabSwitch
        },
        refs: {
            selectedFriendRef,
            friendGamePayloadRef,
            friendAllGamesPayloadRef,
            friendGameSourceRef,
            friendGameSelectionModeRef,
            friendsRefreshedThisSessionRef,
            friendGameSessionRefreshKeysRef,
            friendRowRefreshRunIdRef,
            friendsRefreshBusyRef
        }
    } = friendsController;

    const friendProfileViewActiveRef = useRef(false);
    const skipFriendTabResetRef = useRef(false);

    const resumeViewFlipRef = useRef(false);
    useEffect(() => {
        const active = view === "friendGame";
        const wasActive = friendProfileViewActiveRef.current;
        friendProfileViewActiveRef.current = active;
        if (active && !wasActive) {
            if (skipFriendTabResetRef.current) {
                skipFriendTabResetRef.current = false;
            } else if (!landingOwnsTop()) {
                setFriendProfileSubView("game");
            }
        }
    }, [view]);


    // Saved comments
    const savedCommentsPrefs = settingsController.state.savedCommentsPrefs;
    const communitySubTab = savedCommentsPrefs.subTab;
    const savedCommentsSort = savedCommentsPrefs.sort;
    const savedCommentsListActive = view === "social" && communitySubTab === "savedComments";
    const savedCommentsController = useSavedCommentsController({
        activeUlid: settingsLoaded ? activeUlid : null,
        listActive: savedCommentsListActive
    });
    const rawSavedFilter = savedCommentsPrefs.filter;
    const parsedSavedFilter: SavedCommentsFilter =
        rawSavedFilter === "all" || rawSavedFilter === "achievement" || rawSavedFilter === "wall" || rawSavedFilter === "events"
            ? rawSavedFilter
            : Number(rawSavedFilter);
    const savedCommentsFilter: SavedCommentsFilter =
        typeof parsedSavedFilter === "number"
            ? (savedCommentsController.savedGames.some((game) => game.gameId === parsedSavedFilter) ? parsedSavedFilter : "all")
            : parsedSavedFilter;
    const updateSavedCommentsPrefs = (partial: Partial<SavedCommentsPrefs>) => {
        settingsController.actions.setSavedCommentsPrefs({ ...savedCommentsPrefs, ...partial });
        void saveSavedCommentsPrefs(partial);
    };

    const wallThreadId = selectedFriend
        ? userRefFor(selectedFriend)
        : (friendGamePayload?.friendUsername ?? null);
    const wallOnScreen = view === "friendGame" && friendProfileSubView === "wall";

    // Wall comments
    const wallCommentsController = useGameCommentsController({
        isActive: wallOnScreen && !friendGameLoading,
        id: wallThreadId,
        ipc: getUserComments,
        dynamicComments,
        dynamicCommentsInitialRows,
        dynamicCommentsRowStep,
        surfaceKey: "comments:wall",
        legacyLoading: legacyCommentsLoading,
        loadErrorMessage: "Couldn't load this wall's comments.",
        loadMoreErrorMessage: "Couldn't load more comments."
    });
    const {
        state: {
            comments: wallComments,
            commentsLoading: wallCommentsLoading,
            commentsLoadingMore: wallCommentsLoadingMore,
            commentsHasMore: wallCommentsHasMore,
            commentsSort: wallCommentsSort,
            commentsLoaded: wallCommentsLoaded,
            commentsRestricted: wallRestricted
        },
        actions: {
            setCommentsSort: setWallCommentsSort,
            loadMoreComments: loadMoreWallComments
        }
    } = wallCommentsController;

    const wallRestoreArmedRef = useRef(false);
    const wallSnapshotArmedRef = useRef(false);
    const profileWasOpenRef = useRef(false);
    if (wallThreadId != null && hasCommentsSnapshotFor("comments:wall", wallThreadId)) {
        wallRestoreArmedRef.current = true;
        wallSnapshotArmedRef.current = true;
    }
    if (wallThreadId != null && hasCommentsPostReturnFor("comments:wall", wallThreadId)) {
        wallRestoreArmedRef.current = true;
    }
    if (hasCommentsRestoreForSurface("comments:wall")) {
        wallRestoreArmedRef.current = true;
    }
    if (profileWasOpenRef.current && view !== "friendGame") {
        wallRestoreArmedRef.current = false;
        wallSnapshotArmedRef.current = false;
    }
    profileWasOpenRef.current = view === "friendGame";
    const wallRestorePending = wallRestoreArmedRef.current;

    const wallRestoreLandedRef = useRef(false);
    if (wallCommentsLoaded) {
        wallRestoreLandedRef.current = true;
    }
    if (!wallOnScreen) {
        wallRestoreLandedRef.current = false;
    }
    const wallHoldCommentsBody = wallSnapshotArmedRef.current && !wallRestoreLandedRef.current;

    const nowPlayingCommentsOpen = view === "achievements" && mainTab === "comments";

    const { viewedPayload: viewedSetPayload, viewedError: viewedSetError, mainPayload, mainGameId, trackedPayload, trackedPending, trackedError } = useMainSetController(payload, view);

    // Now Playing
    const nowPlayingRestoreArmedRef = useRef(false);
    const nowPlayingSnapshotArmedRef = useRef(false);
    const nowPlayingWasOpenRef = useRef(false);
    if (mainGameId != null && hasCommentsSnapshotFor("comments:nowplaying", mainGameId)) {
        nowPlayingRestoreArmedRef.current = true;
        nowPlayingSnapshotArmedRef.current = true;
    }
    if (mainGameId != null && hasCommentsPostReturnFor("comments:nowplaying", mainGameId)) {
        nowPlayingRestoreArmedRef.current = true;
    }
    if (nowPlayingWasOpenRef.current && !nowPlayingCommentsOpen) {
        nowPlayingRestoreArmedRef.current = false;
        nowPlayingSnapshotArmedRef.current = false;
    }
    nowPlayingWasOpenRef.current = nowPlayingCommentsOpen;

    const nowPlayingController = useNowPlayingController({
        currentGameId: mainGameId,
        friendsRows,
        isActive: view === "achievements" && mainTab !== "achievements",
        commentsActive: nowPlayingCommentsOpen,
        dynamicComments,
        dynamicCommentsInitialRows,
        dynamicCommentsRowStep,
        legacyCommentsLoading
    });

    const nowPlayingRestoreLandedRef = useRef(false);
    if (nowPlayingController.state.commentsLoaded) {
        nowPlayingRestoreLandedRef.current = true;
    }
    if (!nowPlayingCommentsOpen) {
        nowPlayingRestoreLandedRef.current = false;
    }
    const nowPlayingHoldCommentsBody = nowPlayingSnapshotArmedRef.current && !nowPlayingRestoreLandedRef.current;

    const nowPlayingCommentsClaimedRef = useRef(false);
    if ((nowPlayingController.state.commentsCardClaim?.token ?? 0) > 0
        || (nowPlayingController.state.commentsPostClaim?.token ?? 0) > 0) {
        nowPlayingCommentsClaimedRef.current = true;
    }
    if (mainGameId != null
        && (hasCommentsSnapshotFor("comments:nowplaying", mainGameId)
            || hasCommentsPostReturnFor("comments:nowplaying", mainGameId))) {
        nowPlayingCommentsClaimedRef.current = true;
    }

    const {
        state: {
            compareFriendUsername,
            compareFriendRow,
            compareFilter,
            compareLoading,
            compareError,
            comparePayload,
            subView: nowPlayingSubView,
            comments: nowPlayingComments,
            commentsLoading: nowPlayingCommentsLoading,
            commentsLoadingMore: nowPlayingCommentsLoadingMore,
            commentsError: nowPlayingCommentsError,
            commentsHasMore: nowPlayingCommentsHasMore,
            commentsSort: nowPlayingCommentsSort,
            commentsNeedsSettings: nowPlayingCommentsNeedsSettings,
            commentsLoaded: nowPlayingCommentsLoaded
        },
        actions: {
            selectFriend: selectCompareFriend,
            setCompareFilter,
            setSubView: setNowPlayingSubView,
            refreshCompareData,
            setCommentsSort: setNowPlayingCommentsSort,
            loadMoreComments: loadMoreNowPlayingComments
        },
        refs: {
            compareFriendUsernameRef,
            compareFilterRef
        }
    } = nowPlayingController;

    useEffect(() => {
        if (view !== "achievements") {
            return;
        }
        if (mainTab !== "achievements") {
            setNowPlayingSubView(mainTab);
        }
    }, [view, mainTab, setNowPlayingSubView]);

    const [nowPlayingActivityFeed, setNowPlayingActivityFeed] = useState<SocialActivityEvent[]>([]);
    const nowPlayingActivityRunIdRef = useRef(0);
    useEffect(() => {
        if (view !== "achievements" || mainTab !== "activity") {
            return;
        }
        const { isCurrentRun, cleanup } = beginGuardedRun(nowPlayingActivityRunIdRef);
        void (async () => {
            try {
                const result = await getSocialActivity();
                if (!isCurrentRun()) {
                    return;
                }
                if (!result.needsSettings) {
                    setNowPlayingActivityFeed(result.events || []);
                }
            }
            catch (e) {
                logError("AchievementsRoot getSocialActivity", e);
            }
        })();
        return cleanup;
    }, [view, mainTab]);

    // Players Near You
    const [playersNearYouFeed, setPlayersNearYouFeed] = useState<PlayersNearYouItem[]>([]);
    const [playersNearYouMode, setPlayersNearYouMode] = useState<PlayersNearYouMode>("enhanced");
    const [playersNearYouCheckedGameId, setPlayersNearYouCheckedGameId] = useState<number | null>(null);
    const playersNearYouRunIdRef = useRef(0);
    const playersNearYouGameId = payload?.gameId ?? null;
    useEffect(() => {
        if (view !== "achievements" || mainTab !== "activity" || !playersNearYouEnabled) {
            return;
        }
        const { isCurrentRun, cleanup } = beginGuardedRun(playersNearYouRunIdRef);
        void (async () => {
            try {
                const result = await getPlayersNearYou(playersNearYouGameId);
                if (!isCurrentRun()) {
                    return;
                }
                setPlayersNearYouFeed(result.items || []);
                setPlayersNearYouMode(result.mode || "enhanced");
                setPlayersNearYouCheckedGameId(playersNearYouGameId);
            }
            catch (e) {
                logError("AchievementsRoot getPlayersNearYou", e);
                if (isCurrentRun()) {
                    setPlayersNearYouFeed([]);
                    setPlayersNearYouMode("enhanced");
                    setPlayersNearYouCheckedGameId(playersNearYouGameId);
                }
            }
        })();
        return cleanup;
    }, [view, mainTab, playersNearYouEnabled, playersNearYouGameId]);

    // News and AotW
    const newsEventsController = useNewsEventsController({
        isActive: view === "social" && socialView === "newsEvents",
        aotwActive: view === "eventViewer" && eventViewerTarget === "aotw"
    });
    const { state: newsEventsState, actions: newsEventsActions } = newsEventsController;
    const {
        state: {
            subView: newsEventsSubView,
            aotwResponse,
            aotwSubView,
            newSetsFilter
        },
        actions: {
            setSubView: setNewsEventsSubView,
            setAotwSubView,
            setNewSetsFilter
        },
        refs: {
            subViewRef: newsEventsSubViewRef,
            aotwSubViewRef,
            newSetsFilterRef
        }
    } = newsEventsController;

    const aotwThreadId = aotwResponse?.payload?.achievement?.id ?? null;
    const aotwViewerOpen = view === "eventViewer" && eventViewerTarget === "aotw";
    const aotwCommentsOpen = aotwViewerOpen && aotwSubView === "comments";

    const aotwCommentsController = useGameCommentsController({
        isActive: aotwCommentsOpen,
        id: aotwThreadId,
        ipc: getAchievementComments,
        dynamicComments,
        dynamicCommentsInitialRows,
        dynamicCommentsRowStep,
        surfaceKey: "comments:aotw",
        legacyLoading: legacyCommentsLoading,
        loadErrorMessage: "Couldn't load this achievement's comments.",
        loadMoreErrorMessage: "Couldn't load more comments.",
        onClosePut: () => putAotwCarry(aotwResponse, activeUlid)
    });
    const {
        state: {
            comments: aotwComments,
            commentsLoading: aotwCommentsLoading,
            commentsLoadingMore: aotwCommentsLoadingMore,
            commentsError: aotwCommentsError,
            commentsHasMore: aotwCommentsHasMore,
            commentsSort: aotwCommentsSort,
            commentsLoaded: aotwCommentsLoaded
        },
        actions: {
            setCommentsSort: setAotwCommentsSort,
            loadMoreComments: loadMoreAotwComments
        }
    } = aotwCommentsController;

    const aotwRestoreArmedRef = useRef(false);
    const aotwSnapshotArmedRef = useRef(false);
    const aotwWasOpenRef = useRef(false);
    if (aotwThreadId != null && hasCommentsSnapshotFor("comments:aotw", aotwThreadId)) {
        aotwRestoreArmedRef.current = true;
        aotwSnapshotArmedRef.current = true;
    }
    if (aotwThreadId != null && hasCommentsPostReturnFor("comments:aotw", aotwThreadId)) {
        aotwRestoreArmedRef.current = true;
    }
    if (aotwWasOpenRef.current && !aotwViewerOpen) {
        aotwRestoreArmedRef.current = false;
        aotwSnapshotArmedRef.current = false;
    }
    aotwWasOpenRef.current = aotwViewerOpen;
    const aotwRestorePending = aotwRestoreArmedRef.current;

    const aotwRestoreLandedRef = useRef(false);
    if (aotwCommentsLoaded) {
        aotwRestoreLandedRef.current = true;
    }
    if (!aotwViewerOpen) {
        aotwRestoreLandedRef.current = false;
    }
    const aotwHoldCommentsBody = aotwSnapshotArmedRef.current && !aotwRestoreLandedRef.current;

    // Tracked sets
    const trackedSetsController = useTrackedSetsController({
        isActive: view === "trackedSets" || view === "trackedSetOpen",
        autoCheckEnabled: trackedSetsAutoCheck
    });
    const { state: trackedSetsState, actions: trackedSetsActions } = trackedSetsController;
    const {
        state: {
            openSetId: trackedSetOpenId
        },
        actions: {
            setOpenSetId: setTrackedSetOpenId,
            closeSet: closeTrackedSet,
            removeSet: removeTrackedSetAction,
            armFullCheck: armTrackedSetsFullCheck,
            clearAll: clearAllTrackedSetsAction
        },
        refs: {
            openSetIdRef: trackedSetOpenIdRef
        }
    } = trackedSetsController;

    function friendPayloadMatches(
        wrapper: FriendGamePayload | null,
        targetGameId: number | null,
        targetViewedUserRef: string | null
    ): Payload | null {
        const inner = wrapper?.payload ?? null;
        if (inner == null || targetGameId == null || inner.gameId !== targetGameId) {
            return null;
        }
        const seedRef = (wrapper?.ulid || wrapper?.friendUsername || "").trim().toLowerCase();
        const wantRef = (targetViewedUserRef || "").trim().toLowerCase();
        if (!seedRef || seedRef !== wantRef) {
            return null;
        }
        return inner;
    }

    function friendSeedPayloadFor(targetGameId: number | null, targetViewedUserRef: string | null): Payload | null {
        return friendPayloadMatches(friendGamePayload, targetGameId, targetViewedUserRef);
    }

    function viewingBannerUsernameFor(viewedUsername: string | null, viewedUserRef: string | null): string | null {
        const name = String(viewedUsername || "").trim();
        if (!name) {
            return null;
        }
        return isOwnUser(viewedUserRef, name) ? null : name;
    }

    let goSeedPayload: Payload | null = null;
    let goSeedFromDisk = false;
    if (gameOverviewViewedUsername == null) {
        if (gameOverviewGameId != null && payload?.gameId === gameOverviewGameId) {
            goSeedPayload = payload;
        }
        else {
            goSeedPayload = friendPayloadMatches(goResumeProvisional, gameOverviewGameId, activeUlid);
            goSeedFromDisk = goSeedPayload != null;
        }
    }
    else {
        goSeedPayload = friendSeedPayloadFor(gameOverviewGameId, gameOverviewViewedUserRef);
        if (goSeedPayload == null) {
            goSeedPayload = friendPayloadMatches(goResumeProvisional, gameOverviewGameId, gameOverviewViewedUserRef);
            goSeedFromDisk = goSeedPayload != null;
        }
    }

    // Game overview
    const gameOverviewRestoreArmedRef = useRef(false);
    const gameOverviewSnapshotArmedRef = useRef(false);
    const gameOverviewWasOpenRef = useRef(false);
    if (gameOverviewGameId != null && hasCommentsSnapshotFor("comments:overview", gameOverviewGameId)) {
        gameOverviewRestoreArmedRef.current = true;
        gameOverviewSnapshotArmedRef.current = true;
    }
    if (gameOverviewGameId != null && hasCommentsPostReturnFor("comments:overview", gameOverviewGameId)) {
        gameOverviewRestoreArmedRef.current = true;
    }
    if (gameOverviewWasOpenRef.current && view !== "gameOverview") {
        gameOverviewRestoreArmedRef.current = false;
        gameOverviewSnapshotArmedRef.current = false;
    }
    gameOverviewWasOpenRef.current = view === "gameOverview";
    const gameOverviewRestorePending = gameOverviewRestoreArmedRef.current;

    const gameOverviewController = useGameOverviewController({
        isActive: view === "gameOverview",
        subView: gameOverviewSubView,
        gameId: gameOverviewGameId,
        viewedUsername: gameOverviewViewedUsername,
        viewedUserRef: gameOverviewViewedUserRef,
        seedPayload: goSeedPayload,
        seedIsProvisional: goSeedFromDisk,
        language,
        dynamicComments,
        dynamicCommentsInitialRows,
        dynamicCommentsRowStep,
        legacyCommentsLoading
    });

    const gameOverviewRestoreLandedRef = useRef(false);
    if (gameOverviewController.state.commentsLoaded) {
        gameOverviewRestoreLandedRef.current = true;
    }
    if (view !== "gameOverview") {
        gameOverviewRestoreLandedRef.current = false;
    }
    const gameOverviewHoldCommentsBody = gameOverviewSnapshotArmedRef.current && !gameOverviewRestoreLandedRef.current;

    const { state: goState, actions: goActions } = gameOverviewController;

    let aoSeedPayload: Payload | null = null;
    let aoSeedFromDisk = false;
    if (aoViewedUsername == null) {
        if (aoGameId != null) {
            if (payload?.gameId === aoGameId) {
                aoSeedPayload = payload;
            }
            else if (goState.loadedPayload?.gameId === aoGameId) {
                aoSeedPayload = goState.loadedPayload;
            }
            else {
                aoSeedPayload = friendPayloadMatches(aoResumeProvisional, aoGameId, activeUlid);
                aoSeedFromDisk = aoSeedPayload != null;
            }
        }
    }
    else {
        aoSeedPayload = friendSeedPayloadFor(aoGameId, aoViewedUserRef);
        if (aoSeedPayload == null) {
            aoSeedPayload = friendPayloadMatches(aoResumeProvisional, aoGameId, aoViewedUserRef);
            aoSeedFromDisk = aoSeedPayload != null;
        }
    }

    // Achievement overview
    const aoRestoreArmedRef = useRef(false);
    const aoSnapshotArmedRef = useRef(false);
    const aoWasOpenRef = useRef(false);
    if (aoAchievementId != null && hasCommentsSnapshotFor("comments:ao", aoAchievementId)) {
        aoRestoreArmedRef.current = true;
        aoSnapshotArmedRef.current = true;
    }
    if (aoAchievementId != null && hasCommentsPostReturnFor("comments:ao", aoAchievementId)) {
        aoRestoreArmedRef.current = true;
    }
    if (aoWasOpenRef.current && view !== "achievementOverview") {
        aoRestoreArmedRef.current = false;
        aoSnapshotArmedRef.current = false;
    }
    aoWasOpenRef.current = view === "achievementOverview";
    const aoRestorePending = aoRestoreArmedRef.current;

    const aoController = useAchievementOverviewController({
        isActive: view === "achievementOverview",
        achievementId: aoAchievementId,
        gameId: aoGameId,
        viewedUsername: aoViewedUsername,
        viewedUserRef: aoViewedUserRef,
        seedPayload: aoSeedPayload,
        seedIsProvisional: aoSeedFromDisk,
        dynamicComments,
        dynamicCommentsInitialRows,
        dynamicCommentsRowStep,
        legacyCommentsLoading
    });

    const aoRestoreLandedRef = useRef(false);
    if (aoController.state.commentsLoaded) {
        aoRestoreLandedRef.current = true;
    }
    if (view !== "achievementOverview") {
        aoRestoreLandedRef.current = false;
    }
    const aoHoldCommentsBody = aoSnapshotArmedRef.current && !aoRestoreLandedRef.current;

    const { state: aoState, actions: aoActions } = aoController;

    useEffect(() => {
        if (
            goResumeProvisional != null
            && friendSeedPayloadFor(gameOverviewGameId, gameOverviewViewedUserRef) != null
        ) {
            setGoResumeProvisional(null);
        }
    }, [friendGamePayload, gameOverviewGameId, gameOverviewViewedUserRef, goResumeProvisional]);
    useEffect(() => {
        if (
            aoResumeProvisional != null
            && friendSeedPayloadFor(aoGameId, aoViewedUserRef) != null
        ) {
            setAoResumeProvisional(null);
        }
    }, [friendGamePayload, aoGameId, aoViewedUserRef, aoResumeProvisional]);

    // Optimistic saves
    const friendsByUsername = useMemo(() => {
        const friends = new Map<string, FriendRow>();
        for (const friend of friendsRows) {
            const key = friend.username.trim().toLowerCase();
            if (key) {
                friends.set(key, friend);
            }
        }
        return friends;
    }, [friendsRows]);

    function isOwnUser(viewedUlid?: string | null, viewedName?: string | null): boolean {
        const ownUlid = activeUlid.trim();
        const theirUlid = String(viewedUlid || "").trim();
        if (ownUlid.length > 0 && theirUlid.length > 0) {
            return theirUlid.toLowerCase() === ownUlid.toLowerCase();
        }
        const ownName = username.trim();
        const theirName = String(viewedName || "").trim();
        return theirName.length > 0
            && ownName.length > 0
            && theirName.toLowerCase() === ownName.toLowerCase();
    }

    function resolveViewedUser(viewedName?: string | null, viewedUlid?: string | null): {
        isOwn: boolean;
        viewedUsername: string | null;
        viewedUserRef: string | null;
    } {
        const name = String(viewedName || "").trim();
        const isOwn = isOwnUser(viewedUlid, name);
        const viewedUsername = isOwn || !name ? null : name;
        const viewedUserRef =
            viewedUsername == null
                ? null
                : (viewedUlid
                    || friendsByUsername.get(viewedUsername.toLowerCase())?.ulid
                    || viewedUsername);
        return { isOwn, viewedUsername, viewedUserRef };
    }

    const saveTrackedAchievementActionWithRollback = useCallback(
        (nextValue: TrackedAchievementAction) =>
            saveSettingWithRollback<TrackedAchievementAction>({
                nextValue,
                previousValue: trackedAchievementAction,
                applyValue: setTrackedAchievementAction,
                saveCall: saveTrackedAchievementAction,
                getSavedValue: (result, fallbackValue) => result.trackedAchievementAction ?? fallbackValue,
            }),
        [saveSettingWithRollback, trackedAchievementAction]
    );

    const saveDolphinMapperModeWithRollback = (nextValue: DolphinMapperMode) =>
        saveSettingWithRollback<DolphinMapperMode>({
            nextValue,
            previousValue: dolphinMapperMode,
            applyValue: setDolphinMapperMode,
            saveCall: saveDolphinMapperMode,
            getSavedValue: (result, fallbackValue) => result.dolphinMapperMode ?? fallbackValue,
        });

    const saveTrackedSetAButtonModeWithRollback = (nextValue: TrackedSetAButtonMode) =>
        saveSettingWithRollback<TrackedSetAButtonMode>({
            nextValue,
            previousValue: trackedSetAButtonMode,
            applyValue: setTrackedSetAButtonMode,
            saveCall: saveTrackedSetAButtonMode,
            getSavedValue: (result, fallbackValue) => result.trackedSetAButtonMode ?? fallbackValue,
        });

    const onToggleKeepGuidesOffline = (nextValue: boolean) =>
        saveSettingWithRollback<boolean>({
            nextValue,
            previousValue: keepGuidesOffline,
            applyValue: setKeepGuidesOffline,
            saveCall: saveKeepGuidesOffline,
            getSavedValue: (result, fallbackValue) => Boolean(result.keepGuidesOffline ?? fallbackValue),
        });

    const onTogglePinLatestGuides = (nextValue: boolean) =>
        saveSettingWithRollback<boolean>({
            nextValue,
            previousValue: pinLatestGuides,
            applyValue: setPinLatestGuides,
            saveCall: savePinLatestGuides,
            getSavedValue: (result, fallbackValue) => Boolean(result.pinLatestGuides ?? fallbackValue),
        });

    const pressingQuickGuideRef = useRef(false);
    const mouseKeyboardModeRef = useRef(mouseKeyboardMode);
    mouseKeyboardModeRef.current = mouseKeyboardMode;

    const pressQuickGuide = useCallback(async (navIntent?: NavIntent) => {
        const gid = payload?.gameId ?? null;
        if (gid == null) {
            return;
        }
        if (pressingQuickGuideRef.current) {
            return;
        }
        pressingQuickGuideRef.current = true;

        function fallBackToGuidesPage() {
            goToGuides(navIntent);
        }

        try {
            await flushOpenReader();
            let record: GameGuidesRecord;
            try {
                record = await loadGameGuides(gid);
            }
            catch (error) {
                logError("pressQuickGuide", error);
                if (mountedRef.current) {
                    fallBackToGuidesPage();
                }
                return;
            }

            if (!mountedRef.current) {
                return;
            }

            const last = lastOpenedGuide(record);
            if (last === null) {
                fallBackToGuidesPage();
                return;
            }

            const { faqId, guide, gameUrl } = last;
            showManagedModal((close) => (
                <GuidesReaderModal
                    language={language}
                    title={guide.title || payload?.title || t(language, "Guide")}
                    gameId={gid}
                    imageIcon={payload?.imageIcon ?? null}
                    showIcons={showIcons}
                    faqId={faqId}
                    gameUrl={gameUrl}
                    initialContent={null}
                    initialSection={guide.lastAnchor || null}
                    mouseKeyboardMode={mouseKeyboardModeRef.current}
                    close={close}
                />
            ));
        }
        finally {
            pressingQuickGuideRef.current = false;
        }
    }, [payload, language, showIcons]);

    useEffect(() => {
        setQuickGuide({
            visible: settingsLoaded
                ? (pinLatestGuides && (payload?.gameId ?? null) !== null && view !== "guides")
                : currentQuickGuideVisible(),
            onPress: () => { void pressQuickGuide(); }
        });
    }, [settingsLoaded, pinLatestGuides, payload?.gameId, view, pressQuickGuide]);

    // Row and modal handlers
    const onGameOverviewAchievementFilterChange = (nextValue: MainAchievementFilter) =>
        saveSettingWithRollback<MainAchievementFilter>({
            nextValue,
            previousValue: gameOverviewAchievementFilter,
            applyValue: setGameOverviewAchievementFilter,
            saveCall: saveGameOverviewAchievementFilter,
            getSavedValue: (result, fallbackValue) => result.gameOverviewAchievementFilter ?? fallbackValue,
        });

    const onGameOverviewAchievementSortChange = (nextValue: AchievementSort) =>
        saveSettingWithRollback<AchievementSort>({
            nextValue,
            previousValue: gameOverviewAchievementSort,
            applyValue: setGameOverviewAchievementSort,
            saveCall: saveGameOverviewAchievementSort,
            getSavedValue: (result, fallbackValue) => result.gameOverviewAchievementSort ?? fallbackValue,
        });

    const onFriendAchievementFilterChange = (nextValue: FriendAchievementFilter) =>
        saveSettingWithRollback<FriendAchievementFilter>({
            nextValue,
            previousValue: friendAchievementFilter,
            applyValue: setFriendAchievementFilter,
            saveCall: saveFriendAchievementFilter,
            getSavedValue: (result, fallbackValue) => result.friendAchievementFilter ?? fallbackValue,
        });

    const onFriendAchievementSortChange = (nextValue: AchievementSort) =>
        saveSettingWithRollback<AchievementSort>({
            nextValue,
            previousValue: friendAchievementSort,
            applyValue: setFriendAchievementSort,
            saveCall: saveFriendAchievementSort,
            getSavedValue: (result, fallbackValue) => result.friendAchievementSort ?? fallbackValue,
        });

    const onFriendShowAllAchievementsChange = (nextValue: boolean) =>
        saveSettingWithRollback<boolean>({
            nextValue,
            previousValue: friendShowAllAchievements,
            applyValue: setFriendShowAllAchievements,
            saveCall: saveFriendShowAllAchievements,
            getSavedValue: (result, fallbackValue) => Boolean(result.friendShowAllAchievements ?? fallbackValue),
        });

    const toggleFriendFavorite = async (friendUlid: string, favorite: boolean) => {
        const runId = favoriteSaveRunIdRef.current + 1;
        favoriteSaveRunIdRef.current = runId;

        const previousFavorites = favoriteFriends;
        const targetUlid = String(friendUlid || "").trim();
        if (!targetUlid) {
            return;
        }

        const optimisticFavorites = favorite
            ? [...previousFavorites.filter((saved) => saved !== targetUlid), targetUlid]
            : previousFavorites.filter((saved) => saved !== targetUlid);

        setFavoriteFriends(optimisticFavorites);
        setError(null);

        try {
            const result = await setFriendFavorite(targetUlid, favorite);
            if (!mountedRef.current || favoriteSaveRunIdRef.current !== runId) {
                return;
            }

            if (favorite) {
                recordMilestoneEvent("friend_favorite");
            }
            setFavoriteFriends(result.favoriteFriends ?? optimisticFavorites);
        } catch (e: any) {
            logError("toggleFriendFavorite", e);
            if (!mountedRef.current || favoriteSaveRunIdRef.current !== runId) {
                return;
            }

            setFavoriteFriends(previousFavorites);
            setError(String(e?.message || e || "Failed to save favorite friend."));
        }
    };

    const openNoteModal = useCallback(
        (
            gameId: number | null,
            achievement: AchievementRow,
            currentNote: string,
            currentColor: NoteColor | null,
            saveNote: SaveTrackedNoteFn
        ) => {
            const entryId = topEntryId();
            showManagedModal((close) => (
                <NoteEditModal
                    gameId={gameId}
                    achievement={achievement}
                    currentNote={currentNote}
                    currentColor={currentColor}
                    saveNote={(achievementId, note, color) => saveNote(achievementId, note, color, entryId)}
                    close={close}
                    language={language}
                    defaultNoteColor={defaultNoteColor}
                    setDefaultNoteColor={setDefaultNoteColor}
                />
            ));
        },
        [language, defaultNoteColor, setDefaultNoteColor]
    );

    const trackedController = useTrackedController({
        payload: trackedPayload,
        runningGameId: payload?.gameId ?? null,
        language,
        mountedRef,
        isActive: view === "tracked",
        showAButtonModeTracked,
        mouseKeyboardMode,
        trackedAchievementAction,
        trackedAchievementSort,
        setView,
        setRecentGamesExpanded,
        setPendingFocusKey,
        setError,
        setLastTrackedTab,
        setTrackedSelectedGameId,
        saveTrackedAchievementActionWithRollback,
        openNoteModal,
        backToAchievements,
        legacyAchievementLinks,
        goToAchievementOverviewRef
    });

    const openCheevoCheckBrowseModal = (kind: CheevoCheckListKind, rows: CheevoCheckBrowseRow[]) => {
        showManagedModal((close) => (
            <CheevoCheckGamesModal
                language={language}
                showIcons={showIcons}
                kind={kind}
                rows={rows}
                onPick={(gameId) => {
                    pendingCheevoCheckGameId = gameId;
                    close();
                    goToGameOverview(gameId, "cheevoCheck", null, null);
                }}
                onWebSearch={(title) => {
                    close();
                    void openExternalUrl(raLookupSearchUrl(title));
                }}
                close={close}
            />
        ));
    };

    const {
        state: { trackedValidating, trackedIds, trackedIdsLoadedForGameId, trackedAchievements, notesByAchievementId, notesColorByAchievementId, sort: perGameTrackedSort, collapsedTags: trackedCollapsedTags, reorderTargetId, reorderViaSwap, backClaimToken: trackedBackClaimToken, rowClaim: trackedRowClaim, tagMarkedIds: trackedTagMarkedIds, tagMarkCount: trackedTagMarkCount, lastTag: trackedLastTag, canApplyTag: trackedCanApplyTag },
        actions: {
            applyBootTracked,
            onToggleTagMark: onTrackedToggleTagMark,
            onApplyMarkedTag: onTrackedApplyMarkedTag,
            setTrackedValidating,
            applyTrackedToggle,
            goToTracked,
            backFromTracked,
            onTrackedViewAchievementClick,
            onTrackedUntrack,
            onTrackedEditNote,
            onReorderSwap: onTrackedReorderPick,
            onToggleCollapsedTag: onTrackedToggleCollapsedTag,
            claimBackButton: claimTrackedBackButton,
            onTrackedSortChange,
            onClearTracked,
            onClearTrackedForGame,
            onClearAllTracked,
            onAddAllMissable,
            refreshTotalTrackedCount,
            onReorderMove,
            onReorderToward
        }
    } = trackedController;

    // Tracked and leaderboards
    const trackedForGameController = useTrackedForGameController({
        selectedGameId: trackedSelectedGameId,
        mountedRef,
        isActive: view === "tracked",
        language,
        setPendingFocusKey,
        claimBackButton: claimTrackedBackButton,
        showAButtonModeTracked,
        mouseKeyboardMode,
        trackedAchievementAction,
        trackedAchievementSort,
        setError,
        openNoteModal,
        saveTrackedAchievementActionWithRollback,
        activeTrackedTab: lastTrackedTab,
        currentGameId: trackedPayload?.gameId ?? null,
        currentTrackedLoadedForGameId: trackedIdsLoadedForGameId,
        currentTrackedSort: perGameTrackedSort,
        currentTrackedCount: trackedIds.length,
        legacyAchievementLinks,
        goToAchievementOverviewRef
    });

    const { state: drillInState, actions: drillInActions } = trackedForGameController;

    const leaderboardsController = useLeaderboardsController({
        mountedRef,
        payloadRef,
        selectedFriend,
        selectedFriendRef,
        friendGamePayloadRef,
        friendGameSourceRef,
        friendGameReturnGameIdRef,
        setFriendGameSource,
        setRecentGamesExpanded,
        setSettingsMode,
        setView,
        setPendingFocusKey,
        loadFriendGame,
        goToFriends,
        backToAchievements,
        returnToGameOverview: () => {
            setView("gameOverview", "back");
            setPendingFocusKey("gameoverview:leaderboards");
        },
        onBeforeEnterLeaderboards: () => {
            friendGameSessionRefreshKeysRef.current = new Set();
        }
    });

    const {
        state: {
            leaderboardsPayload,
            leaderboardsLoading,
            leaderboardsError,
            selectedLeaderboard,
            leaderboardsSourceView,
            leaderboardEntriesPayload,
            leaderboardEntriesLoading,
            leaderboardEntriesError,
            leaderboardUserEntryPayload,
            leaderboardUserEntryLoading,
            leaderboardUserEntryError,
            leaderboardAudience,
            restoringLeaderboardDetail
        },
        actions: {
            setRestoringLeaderboardDetail,
            goToLeaderboards,
            openLeaderboardDetail,
            backToLeaderboardsSource,
            backToLeaderboardsList,
            setLeaderboardAudience,
            onOpenLeaderboardUserProfile
        },
        refs: {
            leaderboardsPayloadRef,
            leaderboardReturnFriendRef,
            leaderboardsSourceViewRef,
            selectedLeaderboardRef
        }
    } = leaderboardsController;

    // Focus and resume
    const defaultPersistedFocusKeyForView = useCallback((currentView: ViewKey): string => {
        return ROUTES[currentView].focusKey;
    }, []);

    const {
        state: {
            achievementsInitialAutoFocusDone,
            mainEntryToken,
            mainEntryFromView
        }
    } = useFocusController({
        view,
        loading,
        friendProfileOverlayText,
        rootRef,
        pendingFocusKey,
        setPendingFocusKey,
        resumeViewFlipRef
    });

    const {
        buildResumeState,
        unlockHistorySourceRef,
        gameOverviewSourceRef,
        gameOverviewGameIdRef,
        gameOverviewViewedUsernameRef,
        gameOverviewViewedUserRefRef,
        aoSourceRef,
        aoAchievementIdRef,
        aoGameIdRef
    } = useResumeSnapshot({
        settingsLoaded,
        settingsMode,
        rememberLastPage: true,
        view,
        payload,
        selectedFriend,
        friendGamePayload,
        friendAllGamesPayload,
        friendGameSource,
        friendGameSelectionMode,
        compareFriendUsername,
        compareFilter,
        leaderboardAudience,
        selectedLeaderboardId: selectedLeaderboard?.id ?? null,
        newsEventsSubView,
        aotwSubView,
        newSetsFilter,
        trackedSetOpenId,
        eventViewerTarget,
        eventViewerTab,
        milestonesTab,
        activitySubject,
        activityMonth,
        activityDay,
        eventViewerSource,
        navStack: nav.stack,
        unlockHistorySource,
        badgeFilter,
        allGamesLetterRange,
        allGamesStatusFilter,
        followedRankingMetric,
        gameOverviewSubView,
        friendProfileSubView,
        mainTab,
        gameOverviewSource,
        gameOverviewGameId,
        gameNotesGameId,
        gameOverviewViewedUsername,
        gameOverviewViewedUserRef,
        aoSource,
        aoAchievementId,
        aoGameId,
        aoViewedUsername,
        aoViewedUserRef,
        aoSnapshot,
        trackedSelectedGameId,
        viewRef,
        payloadRef,
        defaultPersistedFocusKeyForView,
        selectedFriendRef,
        friendGamePayloadRef,
        friendGameReturnGameIdRef,
        friendAllGamesPayloadRef,
        friendGameSourceRef,
        friendGameSelectionModeRef,
        friendProfileBackSourceRef,
        guidesSubViewRef,
        guidesOpenFaqIdRef,
        leaderboardsSourceViewRef,
        selectedLeaderboardRef,
        compareFriendUsernameRef,
        compareFilterRef,
        newsEventsSubViewRef,
        aotwSubViewRef,
        newSetsFilterRef,
        friendEntrySourceRef,
        trackedSetOpenIdRef,
        trackedSetsBackSourceRef
    });

    const resumeController = useResumeController({
        buildResumeState,
        mountedRef,
        viewRef,
        pendingResumeFocusKeyRef,
        rememberLastPage: true,
        view,
        settingsLoaded,
        settingsMode,
        loading,
        friendProfileOverlayText,
        payload,
        trackedLoaded: trackedIdsLoadedForGameId === (trackedPayload?.gameId ?? null),
        setTrackedSelectedGameId,
        friendsPayload,
        activeUlid,
        friendGameReturnGameIdRef,
        onRestoreGuides: setGuidesResumeTarget,
        friendProfileBackSourceRef,
        trackedSetsBackSourceRef,
        setSelectedFriend,
        setFriendGameSource,
        setFriendGameSelectionMode,
        setFriendProfileSubView,
        setRecentGamesExpanded,
        loadFriendGame,
        loadFriendAllGames,
        loadUserAwards,
        loadUserWantToPlay,
        leaderboardsPayloadRef,
        leaderboardReturnFriendRef,
        goToLeaderboards,
        openLeaderboardDetail,
        setRestoringLeaderboardDetail,
        setView,
        setPendingFocusKey,
        selectCompareFriend,
        setCompareFilter,
        setNowPlayingSubView,
        setMainTab,
        setNewsEventsSubView,
        setAotwSubView,
        setNewSetsFilter,
        setGameOverviewSubView,
        setGameOverviewSource,
        setGameOverviewGameId,
        setGameOverviewViewedUsername,
        setGameOverviewViewedUserRef,
        setGameNotesGameId,
        setAoSource,
        setAoAchievementId,
        setAoGameId,
        setAoSnapshot,
        setAoViewedUsername,
        setAoViewedUserRef,
        friendEntrySourceRef,
        setUnlockHistorySource,
        unlockHistoryReturnFriendRef,
        friendCompareReturnFriendRef,
        setBadgeFilter,
        setAllGamesLetterRange,
        setAllGamesStatusFilter,
        setFollowedRankingMetric,
        setTrackedSetOpenId,
        setEventViewerTarget,
        setEventViewerTab,
        setEventViewerSource,
        setMilestonesTab,
        setActivitySubject,
        setActivityMonth,
        setActivityDay
    });
    const {
        actions: {
            clearPendingResumeState,
            enableRememberLastPagePersistence,
            disableRememberLastPagePersistence,
            initializeResumeFromBoot,
            setPendingPrimaryViewRestoreGameId
        },
        refs: { rememberLastPageRef }
    } = resumeController;

    const achievementsController = useAchievementsController({
        payload,
        showAButtonMode,
        showAllAchievements,
        mainAchievementFilter,
        mainAchievementSort,
        mainAchievementAction,
        mouseKeyboardMode,
        mountedRef,
        saveSettingWithRollback,
        setShowAllAchievements,
        setMainAchievementFilter,
        setMainAchievementSort,
        setMainAchievementAction,
        applyTrackedToggle,
        setError,
        openExternalUrl,
        legacyAchievementLinks,
        goToAchievementOverviewRef,
        goToFriends,
        goToLeaderboards,
        goToOptions,
        goToTracked
    });

    const { state: achievementsState, actions: achievementsActions } = achievementsController;

    const onSelectOptionsTab = (nextTab: OptionsTab) => {
        setLastOptionsTab(nextTab);
        void saveLastOptionsTab(nextTab).catch(() => {
        });
    };

    const onSelectTrackedTab = (nextTab: TrackedTab) => {
        setTrackedSelectedGameId(null);
        setLastTrackedTab(nextTab);
        void saveLastTrackedTab(nextTab).catch(() => {
        });
    };

    // Cache and account
    const onSelectTrackedGame = useCallback((nextGameId: number | null) => {
        const landing = nextGameId === null && subPopWouldLand("tracked", 0);
        setTrackedSelectedGameId(nextGameId);
        if (!landing) {
            setPendingFocusKey("tracked:tab:otherGames");
        }
    }, [setPendingFocusKey]);

    const wipeFrontendMirrors = useFrontendMirrorWipe({
        setPayload,
        setGameIconDataUri,
        setGameIngameDataUri,
        setImageRefreshKey,
        setFriendsPayload,
        setFriendsLoaded,
        setSelectedFriend,
        setFriendGamePayload,
        setRecentGamesExpanded,
        friendRowRefreshRunIdRef,
        friendGameSessionRefreshKeysRef,
        friendsRefreshedThisSessionRef
    });

    const {
        clearingGameDataCache,
        clearingFriendsCache,
        clearingImagesCache,
        clearingOtherIconsCache,
        clearingSocialActivityCache,
        clearingGameActivityCache,
        clearingPlayersNearYouCache,
        clearingGamesListCache,
        clearingAwardsListCache,
        clearingEventsCache,
        clearingWantToPlayCache,
        clearingGameOverviewCache,
        clearingAllCache,
        clearingResolvedAvatars,
        clearingAnyCache,
        onClearGameData,
        onClearFriendsCache,
        onClearImages,
        onClearOtherIcons,
        onClearSocialActivity,
        onClearGameActivity,
        onClearPlayersNearYou,
        onClearGamesListCache,
        onClearAwardsListCache,
        onClearEventsCache,
        onClearWantToPlayCache,
        onClearGameOverviewCache,
        onClearSetsCache,
        onClearCheevoCheckResults,
        onClearPickedGameFiles,
        onClearCheevoCheckHashes,
        onClearCheevoCheckRaData,
        onClearFileWatcherReport,
        onClearFileWatcherMap,
        onClearFileWatcherEverything,
        onClearFileWatcherRunTimes,
        onDeleteLeaderboardsCache,
        onClearResolvedAvatars,
        onClearAllCache
    } = useCacheClearing({
        language,
        mountedRef,
        runClearWithSpinner,
        wipeFrontendMirrors,
        setPayload,
        refreshGameData: (force, preserveFocus, loadingMessage) =>
            refreshGameData(force, preserveFocus, loadingMessage),
        setFriendsPayload,
        setFriendsLoaded,
        setSelectedFriend,
        setFriendGamePayload,
        setRecentGamesExpanded,
        friendRowRefreshRunIdRef,
        friendGameSessionRefreshKeysRef,
        friendsRefreshedThisSessionRef,
        setGameIconDataUri,
        setGameIngameDataUri,
        setImageRefreshKey
    });

    const {
        factoryResetting,
        addingUser,
        switchingUser,
        openCredentialsModal,
        openSetupProfilesModal,
        openPlaystyleModal,
        openSetupCatchUp,
        openAddUserModal,
        openSwitchUserModal,
        openLanguageModal,
        onClearApiKey,
        onFactoryReset
    } = useAccountActions({
        language,
        mountedRef,
        runClearWithSpinner,
        wipeFrontendMirrors,
        refreshGameData: (force, preserveFocus, loadingMessage, creds) =>
            refreshGameData(force, preserveFocus, loadingMessage, creds),
        onApplySetupProfile: (profile, preserveOtherSettings) =>
            optionsFor().actions.onApplySetupProfile(profile, preserveOtherSettings),
        onApplyScalePreset: (preset) => optionsFor().actions.onApplyScalePreset(preset),
        onApplyMainUiPreset: (preset) => optionsFor().actions.onApplyMainUiPreset(preset),
        onApplyMilestonesButton: (show) => optionsFor().actions.onToggleShowMilestonesButton(show),
        onApplyGlobalButtons: (enabled) => optionsFor().actions.onToggleBackButtonsGlobal(enabled),
        onApplyPlaystylePreset: (preset, honorPastAnswer) =>
            optionsFor().actions.onApplyPlaystylePreset(preset, honorPastAnswer),
        playstyle: currentPlaystyle(showPlayButtonMain, showPlayButtonGameOverview, showPlayButtonSearchGames),
        onSelectLanguage: (code) => optionsFor().actions.onSelectLanguage(code),
        username,
        hasApiKey,
        users,
        injectEmulatorLogin,
        viewedIntro,
        applySettings,
        setUsers,
        setInjectEmulatorLogin,
        setHasApiKey,
        setViewedIntro,
        setView,
        setPendingFocusKey,
        setSettingsMode,
        setSaving,
        setError,
        clearPendingResumeState,
        setFriendsError,
        setFriendGameError
    });

    const {
        goToOwnProfile,
        handleActivityCardClick,
        handlePlayersNearYouClick,
        handleOpenUserProfile,
        openNotificationProfile,
        handleOpenSubscription
    } = useSocialIntents({
        username,
        activeUlid,
        activityCardAction,
        friendFeedCardAction,
        socialHubCardAction,
        playersNearYouTapMode,
        legacyAchievementLinks,
        legacyGameLinks,
        friendsRows,
        loadFriendGame,
        cancelPendingFriendPauseRefresh,
        resetFriendEntryRefreshTracking,
        setFriendGameSource,
        setFriendGameSelectionMode,
        mountedRef,
        friendGameReturnGameIdRef,
        friendProfileBackSourceRef,
        setError,
        resolveViewedUser,
        goToAchievementOverview: (achievement, parentGameId, source, viewedUsername, viewedUserRef) =>
            goToAchievementOverview(achievement, parentGameId, source, viewedUsername, viewedUserRef),
        goToGameOverview: (targetGameId, source, viewedUsername, viewedUserRef, subView) =>
            goToGameOverview(targetGameId, source, viewedUsername, viewedUserRef, subView),
        goToEventViewer: (eventGameId, tab) => goToEventViewer(eventGameId, "subscribedDiscussions", tab),
        stashPendingNotificationProfile: (target) => {
            requestPanelEntry({ kind: "profile", username: target.username, ulid: target.ulid });
        }
    });

    const clearingCache = clearingAnyCache || switchingUser;

    const { state: memoriesState, actions: memoriesActions } = useMemoriesController({
        isActive: view === "memories",
        payloadGameId: payload?.gameId ?? null,
        payloadGameTitle: payload?.title ?? "",
        payloadConsoleName: payload?.consoleName ?? "",
        payloadImageIcon: payload?.imageIcon ?? "",
        perPage: memoriesPerPage,
        activeUlid: settingsLoaded ? activeUlid : null
    });

    const memoriesCount = memoriesState.games.reduce((total, row) => total + row.count, 0);

    const optionsFor = () => buildOptionsController({
        ...settingsState,
        ...settingsActions,
        loading,
        saving,
        checkingGame,
        clearingCache,
        clearingGameDataCache,
        clearingFriendsCache,
        clearingImagesCache,
        clearingOtherIconsCache,
        clearingSocialActivityCache,
        clearingGameActivityCache,
        clearingPlayersNearYouCache,
        clearingGamesListCache,
        clearingAwardsListCache,
        clearingEventsCache,
        clearingWantToPlayCache,
        clearingGameOverviewCache,
        clearingAllCache,
        clearingResolvedAvatars,
        factoryResetting,
        refreshingFriends,
        deepRefreshingFriends,
        addingUser,
        switchingUser,
        payload,
        quickMenuShortcutRefused,
        error,
        activeOptionsTab: lastOptionsTab,
        onSelectOptionsTab,
        setActiveOptionsTab: setLastOptionsTab,
        mountedRef,
        setQuickMenuShortcutRefused,
        setPendingPrimaryViewRestoreGameId,
        setError,
        clearPendingResumeState,
        enableRememberLastPagePersistence,
        disableRememberLastPagePersistence,
        onBack: () => {
            if (previousView(nav.stack) === "multiplayer") {
                goToMultiplayer("back");
            } else {
                backToAchievements();
            }
        },
        onGoToAbout: () => goToAbout(),
        onRefreshNow: () => refreshGameData(true, false, t(language, "Refreshing Achievements...")),
        onAfterSelfRename: async () => {
            const fresh = await getSettings();
            if (!mountedRef.current) {
                return;
            }
            applySettings(fresh, { skipButtonToggles: true });
        },
        onEditCredentials: openCredentialsModal,
        onOpenSetupProfiles: openSetupProfilesModal,
        onOpenPlaystylePresets: openPlaystyleModal,
        onAddUser: openAddUserModal,
        onSwitchUser: openSwitchUserModal,
        onOpenLanguage: openLanguageModal,
        onClearGameData,
        onSimulateNoGame,
        onPreviewBootCat,
        onClearFriendsCache,
        onManualRefreshFriends,
        onDeepRosterRefresh,
        onClearImages,
        onClearOtherIcons,
        onClearSocialActivity,
        onClearGameActivity,
        onClearPlayersNearYou,
        onClearGamesListCache,
        onClearAwardsListCache,
        onClearEventsCache,
        onClearWantToPlayCache,
        onClearGameOverviewCache,
        onClearAllCache,
        onClearSetsCache,
        onClearCheevoCheckResults,
        onClearPickedGameFiles,
        onClearCheevoCheckHashes,
        onClearCheevoCheckRaData,
        onClearFileWatcherReport,
        onClearFileWatcherMap,
        onClearFileWatcherEverything,
        onClearFileWatcherRunTimes,
        onDeleteLeaderboardsCache,
        onClearResolvedAvatars,
        onClearTracked,
        onClearAllTracked,
        onClearAllTrackedSets,
        onClearDolphinMappings,
        onResetDolphinMappings,
        onCleanupDirectory,
        onUpdateCheevoCheckReferenceData,
        onFactoryReset,
        onDeleteAllNotes,
        onDeleteAllMemories,
        memoriesCount,
        onToggleKeepGuidesOffline,
        onClearGuideCache,
        onDeleteAllGuideData,
        onDeleteAllNotifications,
        onClearArchivedNotifications,
        onClearSavedComments
    });

    const memoriesVideo = useMemoriesVideoController({
        isActive: view === "options",
        language,
        onPathChanged: settingsActions.setMemoriesVideoPath
    });

    // Unlock history and guides
    const isFriendUnlockHistory = unlockHistorySource === "friendGame";
    const unlockHistoryPayload = isFriendUnlockHistory
        ? friendSet.game?.payload ?? null
        : mainPayload;
    const unlockHistoryFriendUsername = isFriendUnlockHistory
        ? selectedFriend?.username ?? friendGamePayload?.friendUsername ?? null
        : null;
    const unlockHistoryDaysForPage = isFriendUnlockHistory ? -1 : unlockHistoryDays;

    function backFromUnlockHistory() {
        if (unlockHistorySource === "friendGame") {
            void backFromFriendUnlockHistory();
            return;
        }
        backToAchievements();
    }

    function backFromGuides() {
        if (guidesActions.handleBack()) {
            setPendingFocusKey("guides:back");
            return;
        }
        backToAchievements();
    }

    const unlockHistoryController = useUnlockHistoryController({
        language,
        buttonSpacing,
        payload: unlockHistoryPayload,
        unlockHistoryDays: unlockHistoryDaysForPage,
        showIcons,
        achievementStyle,
        uiSize,
        topPadding,
        blockPadding,
        dynamicLoading,
        dynamicInitialRows,
        dynamicRowStep,
        dynamicPrefetchDistance,
        dynamicSentinelRootMargin,
        source: unlockHistorySource,
        friendUsername: unlockHistoryFriendUsername,
        friendLoading: isFriendUnlockHistory && (friendGameLoading || friendSet.loading),
        showRetroPoints,
        onBack: backFromUnlockHistory,
        onAchievementClick: async (achievement) => {
            const friendSource =
                unlockHistorySourceRef.current === "friendGame" &&
                !selectedFriendRef.current?.isSelf;
            const viewedUsername = friendSource ? (selectedFriendRef.current?.username ?? null) : null;
            const viewedUserRef = friendSource && selectedFriendRef.current ? userRefFor(selectedFriendRef.current) : null;
            const gameId = unlockHistoryPayload?.gameId ?? null;
            if (legacyAchievementLinks) {
                await openExternalUrl(raAchievementUrl(achievement.id));
                return;
            }
            goToAchievementOverviewRef.current?.(achievement, gameId, "unlockHistory", viewedUsername, viewedUserRef);
        }
    });

    const guidesController = useGuidesController({
        isActive: view === "guides",
        gameId: payload?.gameId ?? null,
        title: payload?.title ?? null,
        consoleName: payload?.consoleName ?? null,
        language,
        resumeTarget: guidesResumeTarget,
        onResumeConsumed: () => setGuidesResumeTarget(null),
        onRequestFocus: setPendingFocusKey,
    });
    const { state: guidesState, actions: guidesActions } = guidesController;
    guidesSubViewRef.current = guidesState.subView;
    guidesOpenFaqIdRef.current = guidesState.openFaqId;

    const aboutController = useAboutController({
        language,
        buttonSpacing,
        onBack: () => {
            if (previousView(nav.stack) === "options") {
                goToOptions(undefined, "back");
            } else {
                backToAchievements();
            }
        }
    });

    const gameNotesController = useGameNotesController({
        payload,
        gameNotesGameId,
        mountedRef,
        setError,
        aButtonMode: gameNotesAButtonMode,
        refreshToken: achievementsResumeToken + notesRefreshToken,
        language
    });

    const { state: unlockHistoryState, actions: unlockHistoryActions } = unlockHistoryController;
    const { state: aboutState, actions: aboutActions } = aboutController;
    const { state: gameNotesState, actions: gameNotesActions } = gameNotesController;

    const notif = useNotificationsController(doNotDisturb, doNotDisturbDisablesDot, showBellDot);

    // Focus claims
    useEffect(() => {
        const onNotification = (payload: { type?: string }) => {
            if (payload?.type !== "noteReminder") {
                return;
            }
            setNotesRefreshToken((t) => t + 1);
        };
        addEventListener(NOTIFICATION_EVENT, onNotification);
        return () => {
            removeEventListener(NOTIFICATION_EVENT, onNotification);
        };
    }, []);

    useEffect(() => {
        setCommentsSnapshotUser(activeUlid);
    }, [activeUlid]);

    useEffect(() => {
        const cardClaim = gameOverviewController.state.commentsCardClaim;
        if (cardClaim?.armed) {
            setPendingFocusKey(`gameoverview:comment:${cardClaim.slotIndex}`);
            return;
        }
        if (gameOverviewController.state.commentsPostClaim?.armed) {
            setPendingFocusKey("gameoverview:comments:post");
        }
    }, [
        gameOverviewController.state.commentsCardClaim,
        gameOverviewController.state.commentsPostClaim
    ]);

    useEffect(() => {
        const cardClaim = aoController.state.commentsCardClaim;
        if (cardClaim?.armed) {
            setPendingFocusKey(`ao:comment:${cardClaim.slotIndex}`);
            return;
        }
        if (aoController.state.commentsPostClaim?.armed) {
            setPendingFocusKey("ao:comments:post");
        }
    }, [
        aoController.state.commentsCardClaim,
        aoController.state.commentsPostClaim
    ]);

    useEffect(() => {
        const cardClaim = nowPlayingController.state.commentsCardClaim;
        if (cardClaim?.armed) {
            setPendingFocusKey(`nowplaying:comment:${cardClaim.slotIndex}`);
            return;
        }
        if (nowPlayingController.state.commentsPostClaim?.armed) {
            setPendingFocusKey("nowplaying:comments:post");
        }
    }, [
        nowPlayingController.state.commentsCardClaim,
        nowPlayingController.state.commentsPostClaim
    ]);

    useEffect(() => {
        const cardClaim = wallCommentsController.state.commentsCardClaim;
        if (cardClaim?.armed) {
            setPendingFocusKey(`friendwall:comment:${cardClaim.slotIndex}`);
            return;
        }
        if (wallCommentsController.state.commentsPostClaim?.armed) {
            if (wallRestricted) {
                return;
            }
            setPendingFocusKey("friendwall:post");
        }
    }, [
        wallCommentsController.state.commentsCardClaim,
        wallCommentsController.state.commentsPostClaim
    ]);

    useEffect(() => {
        const cardClaim = aotwCommentsController.state.commentsCardClaim;
        if (cardClaim?.armed) {
            setPendingFocusKey(`aotw:comment:${cardClaim.slotIndex}`);
            return;
        }
        if (aotwCommentsController.state.commentsPostClaim?.armed) {
            setPendingFocusKey("aotw:comments:post");
        }
    }, [
        aotwCommentsController.state.commentsCardClaim,
        aotwCommentsController.state.commentsPostClaim
    ]);

    const [modalEchoArmed, setModalEchoArmed] = useState(rootMount.fromModal);
    useEffect(() => {
        if (!modalEchoArmed) {
            return;
        }
        const timer = window.setTimeout(() => {
            setModalEchoArmed(false);
        }, MODAL_ECHO_WINDOW_MS);
        return () => {
            window.clearTimeout(timer);
        };
    }, [modalEchoArmed]);

    useFocusPaintWake(rootRef);
    useFocusRecordWriter(rootRef, rootMount.generation, settingsMode, activeUlid);

    const [mainStripClaim, setMainStripClaim] = useState<{ token: number; armed: boolean } | null>(null);
    const mainStripClaimedRef = useRef(false);
    const spendMainStripClaim = useCallback(() => {
        setMainStripClaim((current) => (current?.armed ? { ...current, armed: false } : current));
    }, []);
    useLayoutEffect(() => {
        if (mainStripClaimedRef.current) {
            return;
        }
        if (!settingsLoaded || settingsMode || bootCatPreview) {
            return;
        }
        if (loading || saving) {
            return;
        }
        mainStripClaimedRef.current = true;
        const landing = landingOwnsTop();
        if (view !== "achievements" || nowPlayingCommentsClaimedRef.current || landing) {
            logFocusDebug(
                "strip-claim",
                "action:quickmenu",
                `stood down view=${view} tab=${mainTab} comments=${nowPlayingCommentsClaimedRef.current} landing=${landing}`
            );
            return;
        }
        logFocusDebug("strip-claim", "action:quickmenu", `claiming tab=${mainTab}`);
        setMainStripClaim({ token: 1, armed: true });
    }, [settingsLoaded, loading, saving]);

    useEffect(() => {
        if (!mainStripClaim?.armed) {
            return;
        }
        setPendingFocusKey("action:quickmenu");
    }, [mainStripClaim]);

    const cardClaimToken = gameOverviewController.state.commentsCardClaim?.token ?? 0;
    const cardClaimSlot = gameOverviewController.state.commentsCardClaim?.slotIndex ?? -1;

    // Comment and note openers
    useEffect(() => {
        if (cardClaimToken <= 0) {
            return;
        }
        const doc = rootRef.current?.ownerDocument;
        if (!doc) {
            return;
        }
        const countRings = () => doc.querySelectorAll('[class*="gpfocus"]').length;
        const before = countRings();
        let settled = -1;
        const settleTimer = window.setTimeout(() => {
            settled = countRings();
        }, 200);
        const lateTimer = window.setTimeout(() => {
            const active = doc.activeElement as HTMLElement | null;
            const landed = active?.closest?.("[data-focus-key]")?.getAttribute("data-focus-key");
            const wanted = `gameoverview:comment:${cardClaimSlot}`;
            const target = rootRef.current?.querySelector(`[data-focus-key="${wanted}"]`) as HTMLElement | null;
            const box = target?.getBoundingClientRect();
            const where = box
                ? `${Math.round(box.top)}..${Math.round(box.bottom)}/${doc.documentElement.clientHeight}`
                : "(gone)";
            const ringOnTarget = Boolean(
                target && (target.matches('[class*="gpfocus"]') || target.querySelector('[class*="gpfocus"]'))
            );
            logFocusDebug(
                "restore-paint",
                landed ?? "(none)",
                `rings ${before}->${settled}->${countRings()} onTarget=${ringOnTarget} box=${where} wanted=${wanted}`
            );
        }, 600);
        return () => {
            window.clearTimeout(settleTimer);
            window.clearTimeout(lateTimer);
        };
    }, [cardClaimToken, cardClaimSlot]);

    useEffect(function probePanelLifecycle() {
        notePanelMount();
        const stopSampling = samplePanelEntryFrames();
        return () => {
            stopSampling();
            notePanelUnmount();
        };
    }, []);

    useEffect(() => {
        const orphans = drainOpenModals();
        if (orphans.length === 0) {
            return;
        }
        logFocusDebug("panel-life", `reap#${orphans.length}`, `delay=${MODAL_REAP_DELAY_MS}ms`);
        let reaped = false;
        const timer = window.setTimeout(() => {
            reaped = true;
            for (const entry of orphans) {
                entry.close();
                if (entry.needsMarkSeen) {
                    void notif.markSeen();
                }
            }
        }, MODAL_REAP_DELAY_MS);
        return () => {
            window.clearTimeout(timer);
            if (!reaped) {
                restoreOpenModals(orphans);
            }
        };
    }, []);

    function openCommentModal(
        comment: AotwComment | GameComment,
        externalUrl: string | null,
        source?: SavedCommentSourceInput
    ) {
        const onOpenExternal = externalUrl
            ? async () => {
                const dropped = clearCommentsSnapshot();
                if (dropped) {
                    putCommentsPostReturn(dropped.surfaceKey, dropped.threadId, dropped.ulid);
                }
                const opened = await openExternalUrl(externalUrl);
                if (!opened) {
                    handleOpenUserProfile(comment.user, comment.ulid);
                }
            }
            : undefined;

        let saveControl: CommentSaveControl | undefined;
        if (source) {
            const matchKey = matchKeyForComment(comment, source);
            if (matchKey) {
                const payload = buildSaveCommentPayload(comment, source);
                saveControl = {
                    saved: savedCommentsController.isSavedByMatchKey(matchKey),
                    onSave: () => savedCommentsController.saveComment(payload),
                    onUnsave: (id?: string) => {
                        const target = id ?? savedCommentsController.savedIdForMatchKey(matchKey);
                        return target ? savedCommentsController.unsaveComment(target) : Promise.resolve(false);
                    }
                };
            }
        }

        showManagedModal((close) => (
            <CommentViewModal
                comment={comment}
                language={language}
                close={close}
                onOpenExternal={onOpenExternal}
                saveControl={saveControl}
                controllerGlyphStyle={controllerGlyphStyle}
                mouseKeyboardMode={mouseKeyboardMode}
            />
        ));
    }

    const handleOpenSavedComment = (record: SavedComment) => {
        const source: SavedCommentSourceInput = {
            kind: record.source.kind,
            gameId: record.source.gameId,
            gameTitle: record.source.gameTitle,
            gameImageIcon: record.source.gameImageIcon,
            gameConsoleName: record.source.gameConsoleName,
            achievementId: record.source.achievementId,
            achievementTitle: record.source.achievementTitle,
            achievementImageIcon: record.source.achievementImageIcon,
            achievementBadgeName: record.source.achievementBadgeName,
            wallUser: record.source.wallUser
        };
        let url: string | null = null;
        if (record.source.kind === "game" && record.source.gameId != null) {
            url = raGameCommentsUrl(record.source.gameId);
        }
        else if (record.source.kind === "achievement" && record.source.achievementId != null) {
            url = raAchievementCommentsUrl(record.source.achievementId);
        }
        else if (record.source.kind === "userWall" && record.source.wallUser) {
            url = raUserCommentsUrl(record.source.wallUser);
        }
        savedCommentsController.markOpened(record.id);
        openCommentModal(record, url, source);
    };

    const openSavedFilterPicker = () => {
        showManagedModal((close) => (
            <SavedCommentsFilterModal
                games={savedCommentsController.savedGames}
                selected={savedCommentsFilter}
                language={language}
                showIcons={showIcons}
                onSelect={(filter) => updateSavedCommentsPrefs({
                    filter: typeof filter === "number" ? String(filter) : filter
                })}
                close={close}
            />
        ));
    };

    const openGameNoteModal = (existing: GameNote | null) => {

        const entryId = topEntryId();

        const saveNote = (input: {
            title: string;
            body: string;
            tag: string | null;
            color: NoteColor;
            reminderMode: "off" | "once" | "every";
            reminderEveryMinutes: number | null;
            reminderEveryValue: number | null;
            reminderEveryUnit: "minutes" | "hours" | "days" | null;
            resetReminderTimer: boolean;
        }) => gameNotesActions.onSaveGameNote(existing?.id ?? null, input, entryId);

        const deleteNote = existing === null
            ? null
            : () => gameNotesActions.onDeleteGameNote(existing.id, entryId);

        const toggleCompleted = existing === null
            ? null
            : (completed: boolean) => gameNotesActions.onToggleCompleted(existing.id, completed, entryId);

        showManagedModal((close) => (
            <GameNoteEditModal
                existing={existing}
                allTags={gameNotesState.allTags}
                saveNote={saveNote}
                deleteNote={deleteNote}
                toggleCompleted={toggleCompleted}
                close={close}
                language={language}
                defaultNoteColor={defaultNoteColor}
                setDefaultNoteColor={setDefaultNoteColor}
            />
        ));
    };

    // Game data
    const { refreshGameData } = useGameDataController({
        mountedRef,
        payloadRef,
        setPayload,
        setLoadingText,
        username,
        hasApiKey,
        autoRefresh,
        language,
        setLoading,
        setError,
        setCheckingGame,
        setSettingsMode,
        setSettingsLoaded,
        setPendingPrimaryViewRestoreGameId,
        setTrackedValidating,
        loading,
        payload,
        viewRef,
        rememberLastPageRef,
        loadSettingsAndCache,
        buildResumeState
    });

    useEffect(() => {
        if (!settingsLoaded) {
            return;
        }
        const panel = quickAccessWindow()?.document;
        if (!panel) {
            return;
        }
        function onVisibilityChange() {
            if (panel?.visibilityState !== "visible") {
                return;
            }
            if (viewRef.current !== "achievements") {
                return;
            }
            setAchievementsResumeToken((current) => current + 1);
        }

        panel.addEventListener("visibilitychange", onVisibilityChange);
        return () => {
            panel.removeEventListener("visibilitychange", onVisibilityChange);
        };
    }, [settingsLoaded]);

    async function loadSettingsAndCache() {
        setError(null);
        setFriendsError(null);
        const [boot, cachedFriends] = await Promise.all([
            getBootState(),
            getCachedFriends()
        ]);
        if (!mountedRef.current) {
            return null;
        }
        const { settings, cached, resume: savedResume } = boot;

        const nextUsername = settings.username;
        const nextHasApiKey = Boolean(settings.hasApiKey);
        const nextAutoRefresh = settings.autoRefresh;
        const nextShowIcons = settings.showIcons;
        const nextShowAllAchievements = settings.showAllAchievements;
        const nextUnlockLookbackMinutes = settings.unlockLookbackMinutes;
        const nextRememberLastPage = settings.rememberLastPage;
        const nextUiSize = settings.uiSize;
        const nextTopPadding = settings.topPadding;
        const nextBlockPadding = settings.blockPadding;
        const nextButtonSpacing = settings.buttonSpacing;
        const nextShowAButtonMode = settings.showAButtonMode;
        const nextMainAchievementAction = settings.mainAchievementAction;
        const nextTrackedAchievementAction = settings.trackedAchievementAction;
        const nextTrackedSetAButtonMode = settings.trackedSetAButtonMode;
        const nextFriendRefreshDelayMs = settings.friendRefreshDelayMs;
        const nextPayload = cached?.payload ?? null;
        const nextFriendsPayload = cachedFriends?.payload ?? null;
        const pending = consumePendingRouteOverrides(savedResume?.resumeState ?? null);
        const nextResumeState = pending.resumeState;
        const entry = pending.entry;
        const bootView = computeBootView(nextResumeState, nextPayload);

        const ownRef = String(settings.activeUlid || "").trim();
        function resumeOverviewRef(viewedUsername: string | null | undefined, viewedUserRef: string | null | undefined) {
            return viewedUsername ? (viewedUserRef || viewedUsername) : ownRef;
        }
        let nextGoResumeProvisional: FriendGamePayload | null = null;
        let nextAoResumeProvisional: FriendGamePayload | null = null;
        if (bootView === "gameOverview") {
            const goRef = resumeOverviewRef(nextResumeState?.gameOverviewViewedUsername, nextResumeState?.gameOverviewViewedUserRef);
            if (goRef) {
                nextGoResumeProvisional = await getCachedFriendGame(goRef, nextResumeState?.gameOverviewGameId ?? null);
                if (!mountedRef.current) {
                    return null;
                }
            }
        }
        else if (bootView === "achievementOverview") {
            const aoRef = resumeOverviewRef(nextResumeState?.aoViewedUsername, nextResumeState?.aoViewedUserRef);
            if (aoRef) {
                nextAoResumeProvisional = await getCachedFriendGame(aoRef, nextResumeState?.aoGameId ?? null);
                if (!mountedRef.current) {
                    return null;
                }
            }
        }

        applySettings(settings, {});
        if (bootView === "friendGame") {
            skipFriendTabResetRef.current = true;
        }
        if (bootView !== "achievements") {
            resumeViewFlipRef.current = true;
        }
        restoreNav(getSavedNavStack(nextResumeState), bootView, { panelEntry: entry !== null, routeOverride: pending.routeOverride, pushOpener: pending.pushOpener, land: pending.land });
        if (
            bootView === "trackedSetOpen"
            || ((bootView === "gameOverview" || bootView === "achievementOverview")
                && nextResumeState?.gameOverviewSource === "trackedSet")
        ) {
            setTrackedSetOpenId(nextResumeState?.trackedSetOpenId ?? null);
        }
        if (
            nextResumeState !== null
            && (bootView === "eventViewer"
                || ((bootView === "gameOverview" || bootView === "achievementOverview")
                    && (nextResumeState.gameOverviewSource === "eventViewer" || nextResumeState.aoSource === "eventViewer")))
        ) {
            setEventViewerTarget(getSavedEventViewerTarget(nextResumeState));
            setEventViewerTab(getSavedEventViewerTab(nextResumeState));
            setEventViewerSource(getSavedEventViewerSource(nextResumeState));
        }
        if (bootView === "gameNotes") {
            setGameNotesGameId(nextResumeState?.gameNotesGameId ?? null);
        }
        if (bootView === "milestones" && nextResumeState) {
            setMilestonesTab(getSavedMilestonesTab(nextResumeState));
        }
        if (
            nextResumeState !== null
            && (bootView === "activity"
                || ((bootView === "gameOverview" || bootView === "achievementOverview")
                    && (nextResumeState.gameOverviewSource === "activity" || nextResumeState.aoSource === "activity")))
        ) {
            setActivitySubject(getSavedActivitySubject(nextResumeState));
            setActivityMonth(getSavedActivityMonth(nextResumeState));
            setActivityDay(getSavedActivityDay(nextResumeState));
        }
        if (bootView === "achievements" && nextRememberLastPage && nextResumeState) {
            setMainTab(getSavedMainAchievementsTab(nextResumeState));
        }
        if (bootView === "guides" && nextResumeState) {
            guidesActions.enterFromResume(
                getSavedGuidesSubView(nextResumeState),
                nextResumeState.guidesFaqId ?? null
            );
        }
        if (entry?.kind === "socialTab") {
            setSocialEntryViewOverride(entry.tab);
            if (entry.newsSub) {
                if (entry.newsSub === "newSets") {
                    recordMilestoneEvent("set_feed");
                }
                setNewsEventsSubView(entry.newsSub);
            }
        }
        if (entry?.kind === "trackedSets") {
            trackedSetsBackSourceRef.current = "main";
            setTrackedSetOpenId(null);
            armTrackedSetsFullCheck();
        }
        if (entry?.kind === "profile") {
            friendProfileBackSourceRef.current = "main";
        }
        else if (pending.route?.kind === "profile") {
            friendProfileBackSourceRef.current = pending.route.backSource;
        }
        setPayload(nextPayload);
        const bootGameId = nextPayload?.gameId ?? null;
        if (bootGameId !== null && boot.tracked && boot.tracked.gameId === bootGameId) {
            applyBootTracked(bootGameId, boot.tracked);
        }
        if (bootGameId !== null && boot.gameNotes && bootView !== "gameNotes") {
            gameNotesActions.applyBootNotes(bootGameId, boot.gameNotes);
        }
        initializeResumeFromBoot(nextResumeState, nextPayload, bootView, entry?.kind === "profile" || pending.route?.kind === "profile");
        setGoResumeProvisional(nextGoResumeProvisional);
        setAoResumeProvisional(nextAoResumeProvisional);
        setFriendsPayload(nextFriendsPayload);
        setFriendsLoaded(true);
        setSettingsMode(!nextUsername.trim() || !nextHasApiKey);
        setSettingsLoaded(true);

        return {
            username: nextUsername,
            hasApiKey: nextHasApiKey,
            autoRefresh: nextAutoRefresh,
            showIcons: nextShowIcons,
            showAllAchievements: nextShowAllAchievements,
            unlockLookbackMinutes: nextUnlockLookbackMinutes,
            rememberLastPage: nextRememberLastPage,
            uiSize: nextUiSize,
            topPadding: nextTopPadding,
            blockPadding: nextBlockPadding,
            buttonSpacing: nextButtonSpacing,
            showAButtonMode: nextShowAButtonMode,
            mainAchievementAction: nextMainAchievementAction,
            trackedAchievementAction: nextTrackedAchievementAction,
            trackedSetAButtonMode: nextTrackedSetAButtonMode,
            payload: nextPayload,
            friendRefreshDelayMs: nextFriendRefreshDelayMs,
            resumeState: nextRememberLastPage ? (savedResume?.resumeState ?? null) : null
        };
    }

    async function runClearWithSpinner(
        focusKey: string,
        setSpinner: (busy: boolean) => void,
        errorLabel: string,
        fallbackMessage: string,
        work: () => Promise<void>
    ) {
        setSpinner(true);
        setError(null);
        setFriendsError(null);
        setFriendGameError(null);

        try {
            await work();
        } catch (e: any) {
            logError(errorLabel, e);
            if (mountedRef.current) {
                setError(String(e?.message || e || fallbackMessage));
            }
        } finally {
            if (mountedRef.current) {
                setSpinner(false);
                window.setTimeout(() => {
                    if (!mountedRef.current) {
                        return;
                    }
                    setPendingFocusKey(focusKey);
                }, 0);
            }
        }
    }

    async function runDestructiveAction(
        focusKey: string,
        errorLabel: string,
        fallbackMessage: string,
        work: () => Promise<void>
    ) {
        setError(null);
        try {
            await work();
        } catch (e: any) {
            logError(errorLabel, e);
            if (mountedRef.current) {
                setError(String(e?.message || e || fallbackMessage));
            }
        } finally {
            if (mountedRef.current) {
                window.setTimeout(() => {
                    if (!mountedRef.current) {
                        return;
                    }
                    setPendingFocusKey(focusKey);
                }, 0);
            }
        }
    }

    async function onSimulateNoGame() {
        setError(null);
        try {
            const result = await clearCurrentGame();
            if (!mountedRef.current) {
                return;
            }
            await clearResumeState();
            if (!mountedRef.current) {
                return;
            }
            setPayload(result.payload ?? null);
        } catch (e: any) {
            logError("onSimulateNoGame", e);
            if (!mountedRef.current) {
                return;
            }
            setError(String(e?.message || e || "Couldn't wipe the loaded game."));
        }
    }

    // Navigation
    function pickBootCatLine() {
        const index = Math.floor(Math.random() * BOOT_CAT_LINES.length);
        setBootCatLine(BOOT_CAT_LINES[index]);
        const kind = BOOT_CAT_LINE_KINDS[index];
        if (kind) {
            recordMilestoneEvent(kind);
        }
    }

    function onPreviewBootCat() {
        recordMilestoneEvent("bootcat_preview");
        pickBootCatLine();
        setBootCatPreview(true);
        setTimeout(() => {
            if (mountedRef.current) {
                setBootCatPreview(false);
            }
        }, 12000);
    }

    async function onManualRefreshFriends() {
        await runClearWithSpinner(
            "options:manual-refresh-friends",
            setRefreshingFriends,
            "onManualRefreshFriends",
            "Couldn't refresh your friends list.",
            async () => {
                const result = await manualRefreshFriends();
                if (mountedRef.current && result?.error) {
                    setError(result.error);
                }
            }
        );
    }

    async function onDeepRosterRefresh() {
        await runClearWithSpinner(
            "options:deep-roster-refresh",
            setDeepRefreshingFriends,
            "onDeepRosterRefresh",
            "Couldn't start the deep roster refresh.",
            async () => {
                const result = await deepRefreshFriends();
                if (!mountedRef.current) {
                    return;
                }
                if (result?.error) {
                    setError(result.error);
                    return;
                }
            }
        );
    }

    async function onClearAllTrackedSets() {
        await runDestructiveAction(
            "options:delete-all-tracked-sets",
            "onClearAllTrackedSets",
            "Couldn't delete tracked sets.",
            async () => {
                await clearAllTrackedSetsAction();
            }
        );
    }

    async function onClearDolphinMappings() {
        await runDestructiveAction(
            "options:clear-dolphin-mappings",
            "onClearDolphinMappings",
            "Couldn't clear the mappings.",
            async () => {
                await clearDolphinMappings();
            }
        );
    }

    async function onResetDolphinMappings() {
        await runDestructiveAction(
            "options:reset-dolphin-mappings",
            "onResetDolphinMappings",
            "Couldn't reset the mappings.",
            async () => {
                await resetDolphinMappings();
            }
        );
    }

    async function onCleanupDirectory() {
        await runDestructiveAction(
            "options:cleanup-directory",
            "onCleanupDirectory",
            "Couldn't clean up the directory.",
            async () => {
                const result = await cleanupUserDirectories();
                if (!result.ok) {
                    toaster.toast({
                        title: t(language, "Cleanup Directory"),
                        body: t(language, "Transfer in Progress")
                    });
                }
            }
        );
    }

    async function onUpdateCheevoCheckReferenceData() {
        await runDestructiveAction(
            "options:update-cheevo-check-reference-data",
            "onUpdateCheevoCheckReferenceData",
            "Couldn't update the dump lists.",
            async () => {
                await updateCheevoCheckReferenceData();
            }
        );
    }

    async function onClearGuideCache() {
        await runDestructiveAction(
            "options:clear-guide-cache",
            "onClearGuideCache",
            "Couldn't clear guide cache.",
            async () => {
                await clearGuideCache();
            }
        );
    }

    async function onDeleteAllGuideData() {
        await runDestructiveAction(
            "options:delete-all-guide-data",
            "onDeleteAllGuideData",
            "Couldn't delete guide data.",
            async () => {
                await clearAllGuideData();
            }
        );
    }

    async function onDeleteAllNotes() {
        await runDestructiveAction(
            "options:delete-all-notes",
            "onDeleteAllNotes",
            "Couldn't delete notes.",
            async () => {
                await deleteAllNotes();
            }
        );
    }

    async function onDeleteAllMemories() {
        await runDestructiveAction(
            "options:delete-all-memories",
            "onDeleteAllMemories",
            "Couldn't delete memories.",
            async () => {
                await deleteAllMemories();
                await memoriesActions.refresh();
            }
        );
    }

    async function onDeleteAllNotifications() {
        await runDestructiveAction(
            "options:delete-all-notifications",
            "onDeleteAllNotifications",
            "Couldn't delete notifications.",
            async () => {
                await clearAllNotifications();
            }
        );
    }

    async function onClearArchivedNotifications() {
        await runDestructiveAction(
            "options:clear-archived-posts",
            "onClearArchivedNotifications",
            "Couldn't clear archived posts.",
            async () => {
                await clearArchivedNotifications();
            }
        );
    }

    async function onClearSavedComments() {
        await runDestructiveAction(
            "options:clear-saved-comments",
            "onClearSavedComments",
            "Couldn't clear saved comments.",
            async () => {
                await clearSavedComments();
                savedCommentsController.resetAfterClear();
            }
        );
    }

    function goToAchievements() {
        arriveOnAchievements("root");
    }

    function backToAchievements() {
        arriveOnAchievements("back");
    }

    function goToMilestones(intent: NavIntent = "push", options: { land?: string; tab?: MilestonesTab } = {}) {
        friendGameSessionRefreshKeysRef.current = new Set();
        if (options.tab || intent !== "back") {
            setMilestonesTab(options.tab ?? "milestones");
        }
        setView("milestones", intent, options.land ? { land: options.land } : undefined);
        setPendingFocusKey("milestones:back");
    }

    function backFromMilestones() {
        arriveOnAchievements("back");
    }

    function arriveOnAchievements(intent: NavIntent) {
        friendRowRefreshRunIdRef.current += 1;
        friendGameSessionRefreshKeysRef.current = new Set();

        if (viewRef.current !== "achievements") {
            setAchievementsResumeToken((current) => current + 1);
        }

        setView("achievements", intent);
        setPendingFocusKey("action:friends");
    }

    function goToFriends(intent: NavIntent = "push") {
        friendGameReturnGameIdRef.current = null;
        friendGameSessionRefreshKeysRef.current = new Set();
        friendsRefreshedThisSessionRef.current = false;
        resetFriendEntryRefreshTracking();
        friendsRefreshBusyRef.current = false;
        setFriendsRefreshing(false);
        if (socialEntryDefault === "lastUsed") {
            setSocialEntryViewOverride(null);
        } else {
            setSocialEntryViewOverride(socialEntryDefault);
        }
        setSocialEntryToken((current) => current + 1);
        goToFriendsBase(intent);
    }

    function goToComparePicker() {
        setView("comparePicker");
        setPendingFocusKey("comparepicker:back");
    }

    function backFromComparePicker() {
        setMainTab("compare");
        setView("achievements", "back");
        setPendingFocusKey("main:tab:compare");
    }

    function goToOptions(land?: string, intent: NavIntent = "push", tab: OptionsTab = "system") {
        if (intent !== "back") {
            recordMilestoneEvent("options_open");
        }
        friendGameSessionRefreshKeysRef.current = new Set();
        setLastOptionsTab(tab);
        void saveLastOptionsTab(tab).catch(() => {
        });
        setQuickMenuShortcutRefused(null);
        setView("options", intent, land ? { land } : undefined);
        setPendingFocusKey("options:back");
    }

    function goToUnlockHistory() {
        recordMilestoneEvent("unlock_history");
        friendGameSessionRefreshKeysRef.current = new Set();
        setUnlockHistorySource("main");
        setView("unlockHistory");
        setPendingFocusKey("unlockhistory:back");
    }

    function goToGuides(intent: NavIntent = "push") {
        setGuidesResumeTarget(null);
        guidesActions.goToList();
        setView("guides", intent);
        setPendingFocusKey("guides:back");
    }

    function friendUsernameFromRefs(): string | null | undefined {
        return (
            selectedFriendRef.current?.username
            || friendGamePayloadRef.current?.friendUsername
            || selectedFriend?.username
        );
    }

    function goToFriendUnlockHistory() {
        unlockHistoryReturnFriendRef.current = {
            username: friendUsernameFromRefs() || null,
            gameId:
                friendGamePayloadRef.current?.selectedSetId ??
                friendGamePayloadRef.current?.selectedGameId ??
                friendGamePayloadRef.current?.payload?.gameId ??
                friendGameReturnGameIdRef.current ??
                null,
            source: friendGameSourceRef.current
        };
        setUnlockHistorySource("friendGame");
        setView("unlockHistory");
        setPendingFocusKey("unlockhistory:back");
    }

    function goToFriendCompare() {
        recordMilestoneEvent("compare");
        friendCompareReturnFriendRef.current = {
            username: friendUsernameFromRefs() || null,
            gameId:
                friendGamePayloadRef.current?.selectedSetId ??
                friendGamePayloadRef.current?.selectedGameId ??
                friendGamePayloadRef.current?.payload?.gameId ??
                friendGameReturnGameIdRef.current ??
                null,
            source: friendGameSourceRef.current
        };
        setView("friendCompare");
        setPendingFocusKey("friendcompare:back");
    }

    async function routeBackToFriendContext(
        friendUsername: string,
        focusKey: string,
        returnTo?: { gameId: number | null; source: FriendGameSource }
    ) {
        const payloadUsername = String(friendGamePayloadRef.current?.friendUsername || "").trim();
        const payloadStillLoaded =
            friendGamePayloadRef.current != null &&
            payloadUsername.toLowerCase() === friendUsername.toLowerCase();
        const loadingThisFriend = friendGameLoading
            && String(selectedFriendRef.current?.username || "").toLowerCase() === friendUsername.toLowerCase();
        if (friendUsername && (payloadStillLoaded || loadingThisFriend)) {
            if (returnTo) {
                setFriendGameSource(returnTo.source);
            }
            setView("friendGame", "back");
            setPendingFocusKey(focusKey);
            return;
        }

        if (friendUsername) {
            const friendGameId =
                returnTo?.gameId ??
                friendGamePayloadRef.current?.selectedSetId ??
                friendGamePayloadRef.current?.selectedGameId ??
                friendGameReturnGameIdRef.current ??
                friendGamePayloadRef.current?.payload?.gameId ??
                null;
            if (returnTo) {
                setFriendGameSource(returnTo.source);
            }
            await loadFriendGame(
                { username: friendUsername } as FriendRow,
                friendGameId,
                true,
                focusKey,
                false,
                "back"
            );
            return;
        }

        backToAchievements();
    }

    async function backFromFriendUnlockHistory() {
        const friendUsername = String(unlockHistoryReturnFriendRef.current.username || friendUsernameFromRefs() || "").trim();
        const returnSource = unlockHistoryReturnFriendRef.current.source || friendGameSourceRef.current;
        const leaving = topEntryId();
        await routeBackToFriendContext(
            friendUsername,
            "friendquick:tab:history",
            { gameId: unlockHistoryReturnFriendRef.current.gameId, source: returnSource }
        );
        if (topEntryId() !== leaving) {
            setUnlockHistorySource("main");
        }
    }

    async function backFromFriendCompare() {
        const friendUsername = String(friendCompareReturnFriendRef.current.username || friendUsernameFromRefs() || "").trim();
        const returnSource = friendCompareReturnFriendRef.current.source || friendGameSourceRef.current;
        await routeBackToFriendContext(
            friendUsername,
            "friendquick:tab:compare",
            { gameId: friendCompareReturnFriendRef.current.gameId, source: returnSource }
        );
    }

    async function backFromBadges() {
        const friendUsername = String(friendUsernameFromRefs() || "").trim();
        await routeBackToFriendContext(friendUsername, "friendprofile:tab:awards");
    }

    async function backFromWantToPlay() {
        const friendUsername = String(friendUsernameFromRefs() || "").trim();
        await routeBackToFriendContext(friendUsername, "friendprofile:tab:wanttoplay");
    }

    function backFromAllGames() {
        if (!selectedFriend) {
            return;
        }
        setFriendGameSource("allGames");
        const returnGameId =
            friendGamePayloadRef.current?.selectedSetId ??
            friendGamePayloadRef.current?.selectedGameId ??
            friendGameReturnGameIdRef.current ??
            null;
        setFriendGameSelectionMode(returnGameId != null ? "explicit" : "auto");
        return loadFriendGame(selectedFriend, returnGameId, true, "friendgame:games", false, "back");
    }

    function backFromFriendProfile() {
        const trailSays = previousView(nav.stack);
        const trailWouldSay = trailSays === "achievements" ? "main"
            : trailSays === "eventViewer" ? "eventViewer"
                : trailSays === "multiplayer" ? "multiplayer" : "social";
        logNavDebug(
            trailWouldSay === friendProfileBackSourceRef.current ? "backsource-agree" : "backsource-DISAGREE",
            "friendGame",
            `ref=${friendProfileBackSourceRef.current} trail=${trailSays ?? "(none)"} would=${trailWouldSay} depth=${nav.stack.length} ${describeStack(nav.stack)}`
        );
        if (friendProfileBackSourceRef.current === "main") {
            friendProfileBackSourceRef.current = "social";
            backToAchievements();
            return;
        }
        if (friendProfileBackSourceRef.current === "eventViewer") {
            friendProfileBackSourceRef.current = "social";
            returnToEventViewer();
            return;
        }
        if (friendProfileBackSourceRef.current === "multiplayer") {
            friendProfileBackSourceRef.current = "social";
            setView("multiplayer", "back");
            setPendingFocusKey("multiplayer:back");
            return;
        }
        routeBackToSocialTab(null, "social:back", "back");
    }

    function goToFollowedRanking() {
        recordMilestoneEvent("ranking_open");
        setView("followedRanking");
        setPendingFocusKey("followedranking:back");
    }

    function goToTrackedSets(intent: NavIntent = "push") {
        setTrackedSetOpenId(null);
        armTrackedSetsFullCheck();
        setView("trackedSets", intent);
        setPendingFocusKey("trackedsets:back");
    }

    async function removeTrackedSetAndRoute(setId: string): Promise<boolean> {
        const wasOpenSet = view === "trackedSetOpen" && trackedSetOpenId === setId;
        const removed = await removeTrackedSetAction(setId);
        if (removed && wasOpenSet) {
            closeTrackedSet();
            setView("trackedSets", "back");
            setPendingFocusKey("trackedsets:back");
        }
        return removed;
    }

    function closeTrackedSetToSelector() {
        closeTrackedSet();
        setView("trackedSets", "back");
        setPendingFocusKey("trackedsets:back");
    }

    async function backFromTrackedSets() {
        if (trackedSetsBackSourceRef.current === "main") {
            trackedSetsBackSourceRef.current = "profile";
            backToAchievements();
            return;
        }

        const friendUsername = String(friendUsernameFromRefs() || username || "").trim();
        await routeBackToFriendContext(friendUsername, "friendprofile:tab:trackedsets");
    }

    async function backFromFollowedRanking() {
        const friendUsername = String(friendUsernameFromRefs() || "").trim();
        await routeBackToFriendContext(friendUsername, "friendprofile:tab:ranking");
    }

    function goToAbout(intent: NavIntent = "push") {
        friendGameSessionRefreshKeysRef.current = new Set();
        setView("about", intent);
        setPendingFocusKey("about:back");
    }

    function goToUtils(intent: NavIntent = "push") {
        friendGameSessionRefreshKeysRef.current = new Set();
        setView("utils", intent);
        setPendingFocusKey("utils:back");
    }

    function backFromUtils() {
        backToAchievements();
    }

    function goToDolphinMapper(intent: NavIntent = "push") {
        friendGameSessionRefreshKeysRef.current = new Set();
        setView("dolphinMapper", intent);
        setPendingFocusKey("dolphinMapper:back");
    }

    function goToSmbShares(intent: NavIntent = "push") {
        friendGameSessionRefreshKeysRef.current = new Set();
        setView("smbShares", intent);
        setPendingFocusKey("smbShares:back");
    }

    function goToCheevoCheck(intent: NavIntent = "push") {
        friendGameSessionRefreshKeysRef.current = new Set();
        setView("cheevoCheck", intent);
        setPendingFocusKey("cheevocheck:back");
    }

    function goToFileWatcher(intent: NavIntent = "push") {
        friendGameSessionRefreshKeysRef.current = new Set();
        setView("fileWatcher", intent);
        setPendingFocusKey("fileWatcher:back");
    }

    function goToMemories(intent: NavIntent = "push") {
        friendGameSessionRefreshKeysRef.current = new Set();
        setView("memories", intent);
        setPendingFocusKey("memories:back");
    }

    function goToMemoriesTransfer(intent: NavIntent = "push") {
        friendGameSessionRefreshKeysRef.current = new Set();
        setView("memoriesTransfer", intent);
        setPendingFocusKey("memoriesTransfer:back");
    }

    function goToDataTransfer(intent: NavIntent = "push") {
        friendGameSessionRefreshKeysRef.current = new Set();
        setView("dataTransfer", intent);
        setPendingFocusKey("dataTransfer:back");
    }

    function goToOfflineHotspot(intent: NavIntent = "push") {
        friendGameSessionRefreshKeysRef.current = new Set();
        setView("offlineHotspot", intent);
        setPendingFocusKey("offlineHotspot:back");
    }

    function goToEmulators(intent: NavIntent = "push") {
        friendGameSessionRefreshKeysRef.current = new Set();
        setView("emulators", intent);
        setPendingFocusKey("emulators:back");
    }

    function goToMultiplayer(intent: NavIntent = "push", land?: string) {
        friendGameSessionRefreshKeysRef.current = new Set();
        if (intent !== "back") {
            const source = intent === "push" && (view === "utils" || view === "gameOverview") ? view : "achievements";
            rememberMultiplayerSource(source);
            rememberMultiplayerOverview(source === "gameOverview" && gameOverviewGameId !== null
                ? {
                    gameId: gameOverviewGameId,
                    source: gameOverviewSource,
                    viewedUsername: gameOverviewViewedUsername,
                    viewedUserRef: gameOverviewViewedUserRef,
                    subView: gameOverviewSubView
                }
                : null);
        }
        if (openNoticesFirst(language)) {
            requestPanelEntry({ kind: "multiplayer" }, land ? { land } : undefined);
            return;
        }
        setView("multiplayer", intent, land ? { land } : undefined);
        setPendingFocusKey("multiplayer:back");
    }

    function goToQamGuard(intent: NavIntent = "push") {
        friendGameSessionRefreshKeysRef.current = new Set();
        openStormbreakerOnStatus();
        setView("qamGuard", intent);
        setPendingFocusKey("qamGuard:back");
    }

    function backFromMemories() {
        const from = previousView(nav.stack);
        if (from === "utils") {
            goToUtils("back");
            return;
        }
        if (from === "achievements") {
            backToAchievements();
            return;
        }
        backToAchievements();
    }

    function returnToGameOverview(overview: GameOverviewIdentity) {
        setGameOverviewGameId(overview.gameId);
        setGameOverviewSource(overview.source);
        setGameOverviewViewedUsername(overview.viewedUsername);
        setGameOverviewViewedUserRef(overview.viewedUserRef);
        setGameOverviewSubView(overview.subView);
        setView("gameOverview", "back");
    }

    function backFromUtilityTool() {
        const from = previousView(nav.stack);
        if (from === "utils") {
            goToUtils("back");
            return;
        }
        if (from === "gameOverview" && overviewUnderCheevoCheck) {
            returnToGameOverview(overviewUnderCheevoCheck);
            return;
        }
        if (from === "gameOverview" && gameOverviewGameId !== null) {
            setView("gameOverview", "back");
            return;
        }
        if (from === "multiplayer") {
            setView("multiplayer", "back");
            return;
        }

        backToAchievements();
    }

    function backToMultiplayerSource() {
        const { source, overview } = multiplayerChoices();
        if (source === "gameOverview" && overview) {
            returnToGameOverview(overview);
            return;
        }
        if (source === "gameOverview" && gameOverviewGameIdRef.current != null) {
            setView("gameOverview", "back");
            return;
        }
        if (source === "utils") {
            goToUtils("back");
            return;
        }
        backToAchievements();
    }

    function goToGameNotes(focusKeyAfter?: string, gameId?: number | null) {
        friendGameSessionRefreshKeysRef.current = new Set();
        setGameNotesGameId(gameId ?? null);
        gameNotesActions.clearReorderSelection();
        setView("gameNotes");
        setPendingFocusKey(focusKeyAfter ?? "gn:back");
    }

    function backFromGameNotes() {
        gameNotesActions.clearReorderSelection();
        backToAchievements();
    }

    // Deep links
    const goToGameOverview = useCallback(
        (targetGameId: number, source: GameOverviewSource, viewedUsername: string | null, viewedUserRef: string | null, subView: GameOverviewSubView = "achievements", intent: NavIntent = "push") => {
            setGameOverviewGameId(targetGameId);
            setGameOverviewSource(source);
            setGameOverviewViewedUsername(viewedUsername);
            setGameOverviewViewedUserRef(viewedUserRef);
            setGameOverviewSubView(subView);
            setView("gameOverview", intent);
            setPendingFocusKey("gameoverview:back");
        },
        []
    );

    function openGameSearch(backSource: GameOverviewSource = "search", navIntent?: NavIntent) {
        let launching = false;
        showManagedModal((close) => (
            <GameSearchModal
                language={language}
                showIcons={showIcons}
                onPick={(game) => {
                    recordMilestoneEvent("search_game_info");
                    pendingSearchGameId = game.gameId;
                    pendingSearchBackSource = backSource;
                    close();
                    goToGameOverview(game.gameId, backSource, null, null, "achievements", navIntent);
                }}
                markLaunching={() => { launching = true; }}
                showPlayButton={showPlayButtonSearchGames}
                showHost={showPlayTogether}
                close={close}
            />
        ), { returnToQam: () => !launching });
    }

    function openFriendGamesSearch() {
        const friend = selectedFriendRef.current || selectedFriend;
        if (!friend) {
            return;
        }
        const rows = friendAllGamesPayloadRef.current?.results ?? [];
        showManagedModal((close) => (
            <FriendGamesSearchModal
                language={language}
                showIcons={showIcons}
                games={rows}
                onPick={(gameId) => {
                    pendingFriendGameSearch = {
                        username: friend.username,
                        ulid: friend.ulid ?? null,
                        gameId
                    };
                    friendGameReturnGameIdRef.current = gameId;
                    setFriendGameSource("allGames");
                    setFriendGameSelectionMode("explicit");
                    close();
                    void loadFriendGame(friend, gameId, false, "friendgame:games");
                }}
                close={close}
            />
        ));
    }
    const notificationNav: NotificationNav = {
        openGameNotes: (gameId, noteId) => {
            requestPanelEntry({ kind: "gameNotes", gameId }, { land: noteId ? `gn:card:${noteId}` : undefined });
            setGameNotesGameId(gameId);
            setView("gameNotes");
            setPendingFocusKey("gn:back");
        },
        openGameOverview: (gameId, viewedUsername, viewedUserRef) => {
            const viewedName = viewedUsername ?? null;
            const viewedRef = viewedUserRef ?? null;
            requestPanelEntry({ kind: "game", gameId, viewedUsername: viewedName, viewedUserRef: viewedRef });
            goToGameOverview(gameId, "main", viewedName, viewedRef);
        },
        openAchievementOverview: (gameId, achievementId, viewedUsername, viewedUserRef) => {
            const friend = viewedUsername ?? null;
            const friendRef = viewedUserRef ?? null;
            requestPanelEntry({ kind: "achievement", gameId, achievementId, viewedUsername: friend, viewedUserRef: friendRef });
            setAoAchievementId(achievementId);
            setAoGameId(gameId);
            setAoSource("notification");
            setAoViewedUsername(friend);
            setAoViewedUserRef(friendRef);
            setAoSnapshot(notificationAoSnapshot(achievementId));
            setView("achievementOverview");
            setPendingFocusKey("ao:back");
        },
        openMilestones: (land, tab) => {
            requestPanelEntry({ kind: "milestones", tab }, { land });
            goToMilestones("push", { land, tab });
        },
        openTrackedSet: (setId) => {
            requestPanelEntry({ kind: "trackedSet", setId });
            trackedSetsBackSourceRef.current = "main";
            setTrackedSetOpenId(setId);
            setView("trackedSetOpen");
            setPendingFocusKey("trackedsetopen:back");
        },
        openCheevoCheck: () => {
            requestPanelEntry({ kind: "cheevoCheck" });
            goToCheevoCheck("hub");
        },
        openFileWatcher: () => {
            requestPanelEntry({ kind: "fileWatcher" });
            goToFileWatcher("hub");
        },
        openMemoriesTransfer: () => {
            requestPanelEntry({ kind: "memoriesTransfer" });
            goToMemoriesTransfer("hub");
        },
        openDataTransfer: () => {
            requestPanelEntry({ kind: "dataTransfer" });
            goToDataTransfer("hub");
        },
        openOfflineHotspot: () => {
            requestPanelEntry({ kind: "offlineHotspot" });
            goToOfflineHotspot("hub");
        },
        openMultiplayer: (land) => {
            requestPanelEntry({ kind: "multiplayer" }, land ? { land } : undefined);
            goToMultiplayer("hub", land);
        },
        openMessage: (body: string) => {
            showManagedModal((close) => (
                <TextViewerModal
                    language={language}
                    mouseKeyboardMode={mouseKeyboardMode}
                    title={t(language, "Message from FAILINATOR5000")}
                    text={body}
                    close={close}
                />
            ));
        },
        openChangelog: (body: string) => {
            showManagedModal((close) => (
                <TextViewerModal
                    language={language}
                    mouseKeyboardMode={mouseKeyboardMode}
                    title={t(language, "What's New in CheevoDeck")}
                    text={body}
                    close={close}
                />
            ));
        },
        openAbout: () => {
            requestPanelEntry({ kind: "about" });
            goToAbout("hub");
        },
        openExternalUrl: (url) => {
            void openExternalUrl(url);
        },
        openMultipath: (ctx) => {
            const options: MultipathOption[] = [];
            if (ctx.kind === "bucketA") {
                if (ctx.achievementId != null) {
                    const achievementId = ctx.achievementId;
                    options.push({
                        label: t(language, "View Achievement Info"),
                        icon: { kind: "badge", gameId: ctx.gameId, badgeName: ctx.badgeName ?? "" },
                        onSelect: () => notificationNav.openAchievementOverview?.(
                            ctx.gameId,
                            achievementId,
                            ctx.username,
                            ctx.ulid
                        )
                    });
                }
                options.push({
                    label: t(language, "View Game Info"),
                    icon: { kind: "game", gameId: ctx.gameId, imageIcon: ctx.gameImageIcon ?? null },
                    onSelect: () => notificationNav.openGameOverview?.(
                        ctx.gameId,
                        ctx.username,
                        ctx.ulid
                    )
                });
                options.push({
                    label: t(language, "View User Profile"),
                    icon: { kind: "avatar", username: ctx.username },
                    onSelect: () => {
                        void openNotificationProfile(ctx.username, ctx.ulid ?? null);
                    }
                });
            }
            else {
                options.push({
                    label: t(language, "View/Post"),
                    icon: { kind: "avatar", username: ctx.username },
                    onSelect: () => {
                        if (ctx.comment) {
                            openCommentModal(ctx.comment, ctx.externalUrl, ctx.commentSource);
                        }
                        else if (ctx.externalUrl) {
                            void openExternalUrl(ctx.externalUrl);
                        }
                    }
                });
                options.push({
                    label: t(language, "View User Profile"),
                    icon: { kind: "avatar", username: ctx.username },
                    onSelect: () => {
                        void openNotificationProfile(ctx.username, ctx.ulid ?? null);
                    }
                });
            }

            showManagedModal((close) => (
                <NotificationsMultipathModal
                    options={options}
                    showIcons={showIcons}
                    language={language}
                    close={close}
                />
            ));
        }
    };

    function openNotificationsModal() {
        showManagedModal(
            (close) => (
                <NotificationsModal
                    initialNotifications={notif.notifications}
                    seenAtSnapshot={notif.lastSeenAt}
                    language={language}
                    showIcons={showIcons}
                    showPlayTogether={showPlayTogether}
                    nav={notificationNav}
                    close={close}
                />
            ),
            { needsMarkSeen: true, onClose: () => { void notif.markSeen(); } }
        );
    }

    function routeBackToSocialTab(entryOverride: SocialView | null, focusKey: string, intent: NavIntent = "push") {
        setSocialEntryViewOverride(entryOverride);
        setSocialEntryToken((current) => current + 1);
        setView("social", intent);
        setPendingFocusKey(focusKey);
    }

    function goToSocialNews(intent: NavIntent = "push") {
        setNewsEventsSubView("news");
        routeBackToSocialTab("newsEvents", "social:back", intent);
    }
    function goToSocialAotw(intent: NavIntent = "push") {
        goToEventViewer("aotw", "main", "achievements", intent);
    }
    function goToSocialNewSets(intent: NavIntent = "push") {
        recordMilestoneEvent("set_feed");
        setNewsEventsSubView("newSets");
        routeBackToSocialTab("newsEvents", "social:back", intent);
    }
    function goToSocialEvents(intent: NavIntent = "push") {
        setNewsEventsSubView("events");
        routeBackToSocialTab("newsEvents", "social:back", intent);
    }
    function goToEventViewer(target: EventViewerTarget, source: EventViewerSource, tab: EventViewerTab = "achievements", intent: NavIntent = "push") {
        setEventViewerTarget(target);
        setEventViewerTab(tab);
        setEventViewerSource(source);
        setView("eventViewer", intent);
        setPendingFocusKey("eventviewer:back");
    }
    function goToActivity(subject: Omit<ActivitySubject, "own">) {
        if (subject.ulid === activeUlid) {
            recordMilestoneEvent("activity_open");
        }
        dropCurrentActivityMonth(subject.ulid);
        setActivitySubject(subject);
        setActivityMonth(null);
        setActivityDay(null);
        setView("activity");
        setPendingFocusKey("activity:back");
    }

    async function backFromActivity() {
        if (activityDay !== null) {
            setActivityDay(null);
            return;
        }
        const name = String(activitySubject?.username || "").trim();
        await routeBackToFriendContext(name, "friendprofile:tab:activity");
    }

    function returnToActivity() {
        if (activitySubject === null) {
            backToAchievements();
            return;
        }
        setView("activity", "back");
        setPendingFocusKey("activity:back");
    }

    function returnToEventViewer() {
        if (eventViewerTarget === null) {
            setNewsEventsSubView("events");
            routeBackToSocialTab("newsEvents", "social:back", "back");
            return;
        }
        setView("eventViewer", "back");
        setPendingFocusKey("eventviewer:back");
    }
    function backFromEventViewer() {
        if (eventViewerSource === "main") {
            backToAchievements();
            return;
        }
        if (eventViewerSource === "subscribedDiscussions") {
            routeBackToSocialTab("subscribedDiscussions", "social:tab:subscribeddiscussions", "back");
            return;
        }
        setNewsEventsSubView("events");
        routeBackToSocialTab("newsEvents", "social:back", "back");
    }
    function goToSocialSubscribed(intent: NavIntent = "push") {
        updateSavedCommentsPrefs({ subTab: "subscribed" });
        routeBackToSocialTab("subscribedDiscussions", "social:back", intent);
    }
    function goToSocialSavedComments(intent: NavIntent = "push") {
        updateSavedCommentsPrefs({ subTab: "savedComments" });
        routeBackToSocialTab("subscribedDiscussions", "social:back", intent);
    }
    function goToSocialActivity(intent: NavIntent = "push") {
        routeBackToSocialTab("activity", "social:back", intent);
    }

    function backFromGameOverview() {
        const source = gameOverviewSourceRef.current ?? "main";
        if (source === "main" || source === "search") {
            backToAchievements();
            return;
        }
        if (source === "trackedSet") {
            logFocusDebug("go-back-trackedset", "trackedsetopen:back");
            setView("trackedSetOpen", "back");
            setPendingFocusKey("trackedsetopen:back");
            return;
        }
        if (source === "cheevoCheck") {
            setView("cheevoCheck", "back");
            setPendingFocusKey("cheevocheck:back");
            return;
        }
        if (source === "badges") {
            const friendRow = selectedFriendRef.current || selectedFriend || null;
            const friendRef =
                (friendRow ? userRefFor(friendRow) : "") ||
                String(friendGamePayloadRef.current?.friendUsername || "").trim();
            const needsReload = friendRef && (!userAwardsPayload || userAwardsError);
            if (needsReload) {
                void loadUserAwards(friendRef, friendRow?.ulid ?? "", false, "back");
                return;
            }
            setView("badges", "back");
            setPendingFocusKey("badges:back");
            return;
        }
        if (source === "wantToPlay") {
            const friendRow = selectedFriendRef.current || selectedFriend || null;
            const friendRef =
                (friendRow ? userRefFor(friendRow) : "") ||
                String(friendGamePayloadRef.current?.friendUsername || "").trim();
            const needsReload = friendRef && (!wantToPlayPayload || wantToPlayError);
            if (needsReload) {
                pendingResumeFocusKeyRef.current = "wanttoplay:back";
                void loadUserWantToPlay(friendRef, friendRow?.ulid ?? "", "back");
                return;
            }
            setView("wantToPlay", "back");
            setPendingFocusKey("wanttoplay:back");
            return;
        }
        if (source === "mainNowPlaying") {
            setView("achievements", "back");
            setPendingFocusKey("main:tab:activity");
            return;
        }
        if (source === "socialActivity") {
            routeBackToSocialTab(null, "social:back", "back");
            return;
        }
        if (source === "subscribedDiscussions") {
            routeBackToSocialTab("subscribedDiscussions", "social:tab:subscribeddiscussions", "back");
            return;
        }
        if (source === "friend") {
            if (friendEntrySourceRef.current === "compareGame") {
                setView("friendCompare", "back");
                setPendingFocusKey("friendcompare:back");
                return;
            }
            setView("friendGame", "back");
            setPendingFocusKey("friendgame:back");
            return;
        }
        if (source === "eventViewer") {
            returnToEventViewer();
            return;
        }
        if (source === "activity") {
            returnToActivity();
            return;
        }
        if (source === "newsEvents") {
            routeBackToSocialTab("newsEvents", "social:tab:newsEvents", "back");
            return;
        }
        backToAchievements();
    }

    const goToAchievementOverview = useCallback(
        (achievement: AchievementRow, parentGameId: number | null, source: AOSource, viewedUsername: string | null, viewedUserRef: string | null) => {
            const snapshot: AchievementOverviewSnapshot = {
                id: achievement.id,
                title: achievement.title,
                description: achievement.description,
                points: achievement.points,
                badgeName: String(achievement.badgeName || "").trim(),
                imageIcon: achievement.badgeUrl ?? null,
                isLocked: !achievement.dateEarned,
                dateEarned: achievement.dateEarned ?? null,
                dateEarnedHardcore: achievement.dateEarnedHardcore ?? null
            };
            setAoAchievementId(achievement.id);
            setAoGameId(parentGameId);
            setAoSource(source);
            setAoViewedUsername(viewedUsername);
            setAoViewedUserRef(viewedUserRef);
            setAoSnapshot(snapshot);
            recordMilestoneEvent("achievement_info");
            setView("achievementOverview");
            setPendingFocusKey("ao:back");
        },
        []
    );

    // Game artwork
    useEffect(() => {
        goToAchievementOverviewRef.current = goToAchievementOverview;
    }, [goToAchievementOverview]);

    function backFromAchievementOverview() {
        const source = aoSourceRef.current ?? "main";
        if (source === "gameOverview") {
            setView("gameOverview", "back");
            setPendingFocusKey("gameoverview:back");
            return;
        }
        if (source === "tracked") {
            setView("tracked", "back");
            setPendingFocusKey("tracked:tab:thisGame");
            return;
        }
        if (source === "unlockHistory") {
            setView("unlockHistory", "back");
            setPendingFocusKey("unlockhistory:back");
            return;
        }
        if (source === "mainNowPlaying") {
            setView("achievements", "back");
            setPendingFocusKey("main:tab:activity");
            return;
        }
        if (source === "socialActivity") {
            routeBackToSocialTab(null, "social:back", "back");
            return;
        }
        if (source === "eventViewer") {
            returnToEventViewer();
            return;
        }
        if (source === "activity") {
            returnToActivity();
            return;
        }
        if (source === "newsEvents") {
            routeBackToSocialTab("newsEvents", "social:tab:newsEvents", "back");
            return;
        }
        if (source === "subscribedDiscussions") {
            routeBackToSocialTab("subscribedDiscussions", "social:tab:subscribeddiscussions", "back");
            return;
        }
        if (source === "friend") {
            if (friendEntrySourceRef.current === "compareGame") {
                setView("friendCompare", "back");
                setPendingFocusKey("friendcompare:back");
                return;
            }
            setView("friendGame", "back");
            setPendingFocusKey("friendgame:back");
            return;
        }
        backToAchievements();
    }

    const gameIconGameId = payload?.gameId ?? null;
    const gameIconImageIcon = payload?.imageIcon ?? null;

    useEffect(() => {
        if (!showIcons || !gameIconGameId) {
            setGameIconDataUri(null);
            return;
        }
        return loadCachedImage(
            () => getCachedGameIconDataUri(gameIconGameId),
            () => getGameIconCached(gameIconGameId, gameIconImageIcon),
            (dataUri, fromFetch) => {
                if (!fromFetch) {
                    gameIconColdRef.current = dataUri === null;
                }
                setGameIconDataUri(dataUri);
            },
            "getGameIconCached"
        );
    }, [gameIconGameId, gameIconImageIcon, showIcons, imageRefreshKey]);

    useEffect(() => {
        if (!showIcons || gameNotesGameId == null) {
            setNotesGameIconDataUri(null);
            return;
        }
        return loadCachedImage(
            () => getCachedGameIconDataUri(gameNotesGameId),
            () => getGameIconCached(gameNotesGameId, null),
            (dataUri, fromFetch) => {
                if (!fromFetch) {
                    notesGameIconColdRef.current = dataUri === null;
                }
                setNotesGameIconDataUri(dataUri);
            },
            "getGameIconCached (notes route)"
        );
    }, [gameNotesGameId, showIcons, imageRefreshKey]);

    const gameIngameImageUrl = payload?.imageIngame ?? null;

    useEffect(() => {
        if (!showIcons || !gameIconGameId) {
            setGameIngameDataUri(null);
            return;
        }
        return loadCachedImage(
            () => getCachedGameImageDataUri(gameIconGameId, "ingame"),
            () => getGameImageCached(gameIconGameId, "ingame", gameIngameImageUrl),
            (dataUri, fromFetch) => {
                if (!fromFetch) {
                    gameIngameColdRef.current = dataUri === null;
                }
                setGameIngameDataUri(dataUri);
            },
            "getGameImageCached (ingame)"
        );
    }, [gameIconGameId, gameIngameImageUrl, showIcons, imageRefreshKey]);

    useEffect(() => {
        if (gameIconDataUri) {
            gameIconColdRef.current = false;
        }
        if (notesGameIconDataUri) {
            notesGameIconColdRef.current = false;
        }
        if (gameIngameDataUri) {
            gameIngameColdRef.current = false;
        }
    }, [gameIconDataUri, notesGameIconDataUri, gameIngameDataUri]);

    useEffect(() => {
        if (settingsLoaded) {
            setShowBootSpinner(false);
            return;
        }
        const timer = setTimeout(() => {
            pickBootCatLine();
            setShowBootSpinner(true);
        }, 1500);
        return () => {
            clearTimeout(timer);
        };
    }, [settingsLoaded]);

    useEffect(() => {
        if (settingsLoaded && !bootCatPreview) {
            setShowBootSlowNote(false);
            return;
        }
        const timer = setTimeout(() => {
            setShowBootSlowNote(true);
        }, 5000);
        return () => {
            clearTimeout(timer);
        };
    }, [settingsLoaded, bootCatPreview]);

    // Derived state
    const panelOverlayVisible = loading || clearingAllCache || Boolean(friendProfileOverlayText);
    useInsertionEffect(() => {
        setCover("root", panelOverlayVisible);
    }, [panelOverlayVisible]);

    let loadingOrSetup: ReactNode = null;
    const bootCatPanel = (
        <PanelSection key="achievements:menu">
            <PanelSectionRow>
                <div
                    style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: "10px",
                        paddingTop: "4px"
                    }}
                >
                    <img
                        src={BOOT_CAT_IMAGE}
                        alt="Meemee"
                        style={{
                            width: "auto",
                            height: "190px",
                            maxWidth: "100%",
                            borderRadius: "10px",
                            display: "block"
                        }}
                    />
                    <InlineSpinner label={t(language, bootCatLine)} bold />
                    {showBootSlowNote && (
                        <div
                            style={{
                                ...bodyTextStyle(),
                                textAlign: "center",
                                maxWidth: "92%"
                            }}
                        >
                            {t(language, "Hold tight... still connecting! Trying to reach RA servers... could be your connection or their servers are slow.")}
                        </div>
                    )}
                </div>
            </PanelSectionRow>
        </PanelSection>
    );
    if (bootCatPreview) {
        loadingOrSetup = bootCatPanel;
    }
    else if (!settingsLoaded) {
        loadingOrSetup = showBootSpinner ? bootCatPanel : (
            <PanelSection key="achievements:menu" />
        );
    }
    else if (settingsMode) {
        loadingOrSetup = (
            <SetupPage
                language={language}
                buttonSpacing={buttonSpacing}
                hasApiKey={hasApiKey}
                saving={saving}
                error={error}
                onEditCredentials={openCredentialsModal}
                onOpenLanguage={openLanguageModal}
                onClearApiKey={onClearApiKey}
                putUpdaterOnDesktop={settingsState.putUpdaterOnDesktop}
                onTogglePutUpdaterOnDesktop={(nextValue) => optionsFor().actions.onTogglePutUpdaterOnDesktop(nextValue)}
                libraryBadge={settingsState.libraryBadge}
                onToggleLibraryBadge={(nextValue) => optionsFor().actions.onToggleLibraryBadge(nextValue)}
            />
        );
    }

    const nowPlayingSlice: NowPlayingProps = {
        currentPayload: mainPayload,
        runningGameId: payload?.gameId ?? null,
        showIcons,
        blockPadding,
        compareFriendUsername,
        compareFriendRow,
        compareFilter,
        compareLoading,
        compareError,
        comparePayload,
        subView: nowPlayingSubView,
        onOpenComparePicker: goToComparePicker,
        onChangeCompareFilter: setCompareFilter,
        onAchievementClick: async (achievement: AchievementRow) => {
            setError(null);
            if (legacyAchievementLinks) {
                await openExternalUrl(raAchievementUrl(achievement.id));
                return;
            }
            goToAchievementOverview(
                achievement,
                mainGameId,
                "mainNowPlaying",
                null,
                null
            );
        },
        onActivityClick: (event: SocialActivityEvent) =>
            handleActivityCardClick(event, "mainNowPlaying", mouseKeyboardMode ? undefined : "achievement"),
        onRetryCompareData: () => {
            void refreshCompareData();
        },
        comments: nowPlayingComments,
        commentsLoading: nowPlayingCommentsLoading,
        commentsLoadingMore: nowPlayingCommentsLoadingMore,
        commentsError: nowPlayingCommentsError,
        commentsHasMore: nowPlayingCommentsHasMore,
        commentsSort: nowPlayingCommentsSort,
        commentsNeedsSettings: nowPlayingCommentsNeedsSettings,
        commentsLoaded: nowPlayingCommentsLoaded,
        onChangeCommentsSort: setNowPlayingCommentsSort,
        onLoadMoreComments: loadMoreNowPlayingComments,
        onCommentClick: (comment) => {
            const gid = mainGameId;
            const url = gid != null
                ? raGameCommentsUrl(gid)
                : null;
            const captured = gid == null
                ? null
                : nowPlayingController.actions.captureComments(comment);
            if (gid != null && captured) {
                const geometry = measureCommentWindow(
                    rootRef.current,
                    "nowplaying:comment",
                    captured.focusIndex
                );
                putCommentsSnapshot({
                    surfaceKey: "comments:nowplaying",
                    threadId: gid,
                    ulid: activeUlid,
                    ...captured,
                    windowStart: geometry?.windowStart ?? 0,
                    spacerPx: geometry?.spacerPx ?? 0
                });
            }
            else {
                logCommentsDebug(
                    "press-nocapture",
                    gid ?? "null",
                    `surface=comments:nowplaying gid=${gid ?? "null"}`
                );
                clearCommentsSnapshot();
            }
            openCommentModal(comment, url, gameCommentSource(gid, mainPayload?.title, mainPayload?.imageIcon, mainPayload?.consoleName));
        },
        onPostComment: async () => {
            const gid = mainGameId;
            if (gid == null) {
                return;
            }
            setError(null);
            clearCommentsSnapshot();
            putCommentsPostReturn("comments:nowplaying", gid, activeUlid);
            await openExternalUrl(raGameCommentsUrl(gid));
        },
        showRetroPoints
    };

    const handlePlayersNearYouTapModeChange = (next: PlayersNearYouTapMode) => {
        setPlayersNearYouTapMode(next);
        void savePlayersNearYouTapMode(next);
    };

    const handlePlayersNearYouCollapsedChange = (next: boolean) => {
        setPlayersNearYouCollapsed(next);
        void savePlayersNearYouCollapsed(next);
    };

    const handleRichPresenceExpandedChange = (next: boolean) => {
        setRichPresenceExpanded(next);
        void saveRichPresenceExpanded(next);
    };

    const handlePlayersNearYouModeChange = (next: PlayersNearYouMode) => {
        recordMilestoneEvent("pny_mode");
        setPlayersNearYouMode(next);
        void savePlayersNearYouMode(playersNearYouGameId, next);
    };

    const handleDolphinAdvancedCollapsedChange = (next: boolean) => {
        setDolphinAdvancedCollapsed(next);
        void saveDolphinAdvancedCollapsed(next);
    };

    const handleDolphinSystemFilterChange = (next: DolphinSystemFilter) => {
        setDolphinSystemFilter(next);
        void saveDolphinSystemFilter(next);
    };

    const nowPlayingBodyProps: NowPlayingTabBodyProps = {
        language,
        uiSize,
        achievementStyle,
        activityEvents: nowPlayingActivityFeed,
        friendsByUsername,
        dynamicActivityFeed,
        dynamicCompare,
        dynamicInitialRows,
        dynamicRowStep,
        dynamicPrefetchDistance,
        dynamicSentinelRootMargin: Math.max(0, dynamicSentinelRootMargin ?? 600),
        dynamicComments,
        dynamicCommentsSentinelRootMargin,
        playersNearYouItems: playersNearYouFeed,
        playersNearYouCheckedGameId,
        playersNearYouEnabled,
        playersNearYouTapMode,
        onPlayersNearYouClick: (item: PlayersNearYouItem) =>
            handlePlayersNearYouClick(item, mouseKeyboardMode ? undefined : "achievement"),
        onChangePlayersNearYouTapMode: handlePlayersNearYouTapModeChange,
        playersNearYouCollapsed,
        onChangePlayersNearYouCollapsed: handlePlayersNearYouCollapsedChange,
        playersNearYouMode,
        onChangePlayersNearYouMode: handlePlayersNearYouModeChange,
        friendFeedCardAction,
        onCycleFriendFeedCardAction: () => optionsFor().actions.onCycleFriendFeedCardAction(),
        mouseKeyboardMode,
        controllerGlyphStyle,
        onPlayersNearYouSecondary: (item: PlayersNearYouItem) => handlePlayersNearYouClick(item, "game"),
        onPlayersNearYouTertiary: (item: PlayersNearYouItem) => handlePlayersNearYouClick(item, "profile"),
        onFriendFeedCardSecondary: (event: SocialActivityEvent) => {
            void handleActivityCardClick(event, "mainNowPlaying", "game");
        },
        onFriendFeedCardTertiary: (event: SocialActivityEvent) => {
            void handleActivityCardClick(event, "mainNowPlaying", "profile");
        },
        ...nowPlayingSlice,
        commentsCardClaim: nowPlayingController.state.commentsCardClaim ?? undefined,
        onSpendCommentsCardClaim: nowPlayingController.actions.spendCommentsCardClaim,
        commentsPostClaim: nowPlayingController.state.commentsPostClaim ?? undefined,
        onSpendCommentsPostClaim: nowPlayingController.actions.spendCommentsPostClaim,
        holdCommentsBody: nowPlayingHoldCommentsBody,
        restorePending: nowPlayingRestoreArmedRef.current,
        commentsWindow: nowPlayingController.state.commentsWindow
    };

    function cancelHandlerForView(current: ViewKey): (() => void) | undefined {
        const back = backHandlerForView(current);
        if (!back) {
            return modalEchoArmed ? () => { } : undefined;
        }
        return () => {
            if (modalEchoPending()) {
                return;
            }
            recordMilestoneEvent("back_b");
            back();
        };
    }

    function backHandlerForView(current: ViewKey): (() => void) | undefined {
        const back = ROUTES[current].back;
        if (!back) {
            return undefined;
        }
        const nav: RouteBackActions = {
            backToAchievements,
            backFromTracked,
            backFromFriendProfile,
            backFromAllGames,
            backFromFriendCompare,
            backToLeaderboardsSource,
            backToLeaderboardsList,
            backFromUnlockHistory,
            backFromBadges,
            backFromAbout: aboutActions.onBack,
            backFromOptions: () => optionsFor().actions.onBack(),
            backFromComparePicker,
            backFromGameNotes,
            backFromGameOverview,
            backFromAchievementOverview,
            backFromWantToPlay,
            backFromFollowedRanking,
            backFromTrackedSets,
            closeTrackedSetToSelector,
            backFromUtils,
            backFromUtilityTool,
            backToMultiplayerSource,
            backFromMemories,
            backFromEventViewer,
            backFromMilestones,
            backFromActivity
        };
        return () => {
            playOkSound();
            void back(nav);
        };
    }

    function jumpToTopOfPage(): boolean {
        if (view === "guides" && guidesSubViewRef.current !== "list") {
            return false;
        }
        playOkSound();
        if (view === "achievements") {
            setMainStripClaim((current) => ({
                token: (current?.token ?? 0) + 1,
                armed: true
            }));
            requestJumpToTop();
            return true;
        }
        setPendingFocusKey(defaultPersistedFocusKeyForView(view));
        requestJumpToTop();
        return true;
    }

    useMenuCombos(rootRef, shortcutBindings, runShortcutAction);
    const { backButtonShortPressMs, backButtonLongPressMs } = settingsState;
    usePaddleHold(rootRef, shortcutBindings, backButtonShortPressMs, backButtonLongPressMs, loadingOrSetup === null, runShortcutAction);

    function runShortcutAction(action: ShortcutAction) {
        if (action === "pushToTalk" || action === "voiceMute") {
            return;
        }
        if (action === "pageUp") {
            if (jumpToTopOfPage()) {
                recordMilestoneEvent("shortcut_pageUp");
            }
            return;
        }
        if (action === "home") {
            if (view === "achievements") {
                jumpToTopOfPage();
                return;
            }
            recordMilestoneEvent("home");
            playOkSound();
            goToAchievements();
            return;
        }
        if (action === "snapshot") {
            void captureSnapshot(language);
            return;
        }
        if (action === "darkenScreen") {
            showToggleToast(language, "Darken Screen", toggleScreenDarken(), PRESS_TOAST_DELAY_MS);
            return;
        }
        if (action === "doNotDisturb") {
            playToggleSound(!doNotDisturb);
            toggleDoNotDisturb(!doNotDisturb);
            showToggleToast(language, "Do Not Disturb", !doNotDisturb, PRESS_TOAST_DELAY_MS);
            return;
        }
        if (action === "batterySaver") {
            playToggleSound(!batterySaver);
            toggleBatterySaver(!batterySaver);
            showToggleToast(language, "Standby", !batterySaver, PRESS_TOAST_DELAY_MS);
            return;
        }

        playOkSound();

        if (action === "refresh") {
            void refreshGameData(true, false, t(language, "Refreshing Achievements..."));
            return;
        }
        if (action === "nightMode") {
            toggleNightMode(!nightMode);
            return;
        }
        if (action === "mouseKeyboardMode") {
            toggleMouseKeyboardMode(!mouseKeyboardMode);
            return;
        }
        if (action === "cycleUiScale") {
            void optionsFor().actions.onCycleScalePreset();
            return;
        }
        if (action === "currentGuide") {
            void pressQuickGuide("hub");
            return;
        }
        if (action === "search") {
            recordMilestoneEvent("shortcut_search");
            openGameSearch("search", "hub");
            return;
        }
        if (action === "visitRa") {
            void openExternalUrl(raHomeUrl());
            return;
        }
        if (action === "calculator") {
            openCalculatorModal(language);
            return;
        }
        if (action === "browser") {
            openBrowserModal(language);
            return;
        }
        if (action === "lastMemory") {
            void openLastMemory(language);
            return;
        }

        if (action === "notifications") {
            recordMilestoneEvent("shortcut_notifications");
            openNotificationsModal();
            return;
        }
        if (action === "profile") {
            goToOwnProfile("hub");
            return;
        }
        if (action === "socialhub") {
            goToFriends("hub");
            return;
        }
        if (action === "news") {
            goToSocialNews("hub");
            return;
        }
        if (action === "aotw") {
            goToSocialAotw("hub");
            return;
        }
        if (action === "events") {
            goToSocialEvents("hub");
            return;
        }
        if (action === "newsets") {
            goToSocialNewSets("hub");
            return;
        }
        if (action === "subscribeddiscussions") {
            goToSocialSubscribed("hub");
            return;
        }
        if (action === "savedcomments") {
            goToSocialSavedComments("hub");
            return;
        }
        if (action === "trackedsets") {
            trackedSetsBackSourceRef.current = "main";
            goToTrackedSets("hub");
            return;
        }
        if (action === "milestones") {
            goToMilestones("hub");
            return;
        }
        if (action === "utilities") {
            goToUtils("hub");
            return;
        }
        if (action === "useraccounts") {
            openSwitchUserModal();
            return;
        }
        if (action === "options") {
            goToOptions(undefined, "hub");
            return;
        }
        if (action === "mapShortcuts") {
            goToOptions(MAP_SHORTCUTS_FOCUS_KEY, "hub");
            return;
        }
        if (action === "about") {
            goToAbout("hub");
            return;
        }
        if (action === "dolphinMapper") {
            void goToDolphinMapper("hub");
            return;
        }
        if (action === "cheevoCheck") {
            void goToCheevoCheck("hub");
            return;
        }
        if (action === "smbShares") {
            void goToSmbShares("hub");
            return;
        }
        if (action === "fileWatcher") {
            void goToFileWatcher("hub");
            return;
        }
        if (action === "stormbreaker") {
            goToQamGuard("hub");
            return;
        }
        if (action === "memories") {
            void goToMemories("hub");
            return;
        }
        if (action === "socialActivity") {
            goToSocialActivity("hub");
            return;
        }
        if (action === "playTogether") {
            rememberMultiplayerPage("play");
            goToMultiplayer("hub");
            return;
        }
    }

    const optionsOnScreen = view === "options" ? optionsFor() : null;

    // Render
    return (
        <NotificationsProvider
            value={{
                hasUnread: notif.hasUnread,
                doNotDisturb,
                openNotifications: openNotificationsModal
            }}
        >
            <PanelProviders view={view} language={language} settings={settingsController}>
                <div
                    ref={rootRef}
                    data-cheevodeck-root="true"
                >
                    <style>{FADE_IN_KEYFRAMES}</style>
                    <BootFocusAnchor active={bootCatPreview || !settingsLoaded} />
                    <CornerProbe key={`corner:${view}`} surface={`panel:${view}`} />
                    <LoadingOverlay
                        loading={loading || clearingAllCache}
                        overlayText={friendProfileOverlayText}
                        loadingText={!loading && clearingAllCache
                            ? t(language, "Clearing Cache...")
                            : loadingText}
                    />

                    <div
                        data-cheevodeck-dim="true"
                        style={{
                            filter: nightMode
                                ? `brightness(${nightModeBrightness}) saturate(0.95)`
                                : "brightness(1) saturate(1)",
                            transition: "filter 220ms ease"
                        }}
                    >
                    {loadingOrSetup ?? (
                        <Focusable
                            key={view}
                            onButtonDown={(evt: { detail?: { button?: number }; stopPropagation?: () => void }) => {
                                const code = evt?.detail?.button;
                                if (code === undefined) {
                                    return;
                                }
                                if ((code === BUTTON_OK || code === BUTTON_SECONDARY || code === BUTTON_OPTIONS) && modalEchoPending()) {
                                    evt.stopPropagation?.();
                                    return;
                                }
                                const button = SHORTCUT_BUTTON_BY_CODE[code];
                                if (!button) {
                                    return;
                                }
                                const action = shortcutBindings[button];
                                if (!action || action === "none") {
                                    return;
                                }
                                evt.stopPropagation?.();
                                if (modalEchoPending()) {
                                    return;
                                }
                                runShortcutAction(action);
                            }}
                            onCancelButton={cancelHandlerForView(view)}
                            scrollIntoViewType={SCROLL_WITH_STEAM_ANIMATION}
                        >
                            <LandingCurtain>
                                <MainAchievementsPage
                                    state={{
                                        ...achievementsState,
                                        view,
                                        language,
                                        buttonSpacing,
                                        metrics,
                                        pendingFocusKey,
                                        achievementsInitialAutoFocusDone,
                                        mainEntryToken,
                                        mainStripClaim: mainStripClaim ?? undefined,
                                        mainEntryFromView,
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
                                        showPlayButton: showPlayButtonMain,
                                        showHost: showPlayTogether,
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
                                        socialGameTicker,
                                        socialHubTicker,
                                        showReminderTicker,
                                        ownUsername: username,
                                        showIcons,
                                        gameIconDataUri: gameIconDataUri ?? getCachedGameIconDataUri(gameIconGameId),
                                        gameIngameDataUri: gameIngameDataUri ?? getCachedGameImageDataUri(gameIconGameId, "ingame"),
                                        gameIconCold: gameIconColdRef.current,
                                        gameIngameCold: gameIngameColdRef.current,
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
                                        showNotesDot,
                                        notesPendingReminderBadge: gameNotesState.pendingReminderBadge,
                                        doNotDisturb,
                                        notificationsHasUnread: notif.hasUnread,
                                        updateAvailable: aboutState.updateAvailable,
                                        mainTab,
                                        nightMode,
                                        batterySaver,
                                        mouseKeyboardMode,
                                        backButtonsGlobal: settingsState.backButtonsGlobal,
                                        nowPlayingBody: nowPlayingBodyProps
                                    }}
                                    actions={{
                                        ...achievementsActions,
                                        goToFriends: () => goToFriends(),
                                        onChangeRichPresenceExpanded: handleRichPresenceExpandedChange,
                                        onOpenProfile: () => {
                                            recordMilestoneEvent("profile_from_avatar");
                                            goToOwnProfile();
                                        },
                                        goToLeaderboards,
                                        goToOptions,
                                        goToAbout,
                                        goToUnlockHistory,
                                        goToTracked,
                                        goToTrackedSets: () => {
                                            trackedSetsBackSourceRef.current = "main";
                                            goToTrackedSets();
                                        },
                                        openSetupCatchUp,
                                        openUserAccounts: () => {
                                            openSwitchUserModal();
                                        },
                                        openUtils: goToUtils,
                                        goToSocialNews,
                                        goToSocialEvents,
                                        goToSocialNewSets,
                                        goToSocialSubscribed,
                                        goToSocialSavedComments,
                                        goToSocialActivity,
                                        openDolphinMapper: goToDolphinMapper,
                                        openCheevoCheck: goToCheevoCheck,
                                        openSmbShares: goToSmbShares,
                                        openFileWatcher: goToFileWatcher,
                                        openStormbreaker: goToQamGuard,
                                        openMultiplayer: goToMultiplayer,
                                        openMemories: goToMemories,
                                        openRaSite: () => { void openExternalUrl(raHomeUrl()); },
                                        onApplyMainUiPreset: (preset) => optionsFor().actions.onApplyMainUiPreset(preset),
                                        goToGameNotes,
                                        goToGuides,
                                        onOpenNotifications: openNotificationsModal,
                                        onManualRefresh: () => refreshGameData(true, false, t(language, "Refreshing Achievements...")),
                                        onSocialActivityClick: (event: SocialActivityEvent, action?: ActivityCardAction) =>
                                            handleActivityCardClick(event, "main", action),
                                        onChangeMainTab: setMainTab,
                                        onToggleNightMode: toggleNightMode,
                                        onToggleDoNotDisturb: toggleDoNotDisturb,
                                        onToggleBatterySaver: toggleBatterySaver,
                                        onToggleMouseKeyboardMode: toggleMouseKeyboardMode,
                                        onToggleBackButtonsGlobal: (nextValue) => optionsFor().actions.onToggleBackButtonsGlobal(nextValue),
                                        onOpenGameSearch: openGameSearch,
                                        onOpenMilestones: () => goToMilestones("push"),
                                        onSpendMainStripClaim: spendMainStripClaim,
                                        onViewGameOverview: () => {
                                            const gid = mainGameId;
                                            if (gid != null) {
                                                recordMilestoneEvent("game_info_chevron");
                                                goToGameOverview(gid, "main", null, null);
                                            }
                                        }
                                    }}
                                />

                                <TrackedPage
                                    view={view}
                                    language={language}
                                    buttonSpacing={buttonSpacing}
                                    payload={trackedPayload}
                                    payloadPending={trackedPending}
                                    payloadError={trackedError}
                                    trackedIdsLoadedForGameId={trackedIdsLoadedForGameId}
                                    trackedValidating={trackedValidating && trackedPayload === payload}
                                    trackedAchievements={trackedAchievements}
                                    notesByAchievementId={notesByAchievementId}
                                    notesColorByAchievementId={notesColorByAchievementId}
                                    error={error}
                                    showAButtonModeTracked={showAButtonModeTracked}
                                    mouseKeyboardMode={mouseKeyboardMode}
                                    controllerGlyphStyle={controllerGlyphStyle}
                                    showRetroPoints={showRetroPoints}
                                    trackedAchievementAction={trackedAchievementAction}
                                    trackedAchievementSort={perGameTrackedSort}
                                    collapsedTags={trackedCollapsedTags}
                                    onToggleCollapsedTag={onTrackedToggleCollapsedTag}
                                    showIcons={showIcons}
                                    achievementStyle={achievementStyle}
                                    trackedHeaderStyle={trackedHeaderStyle}
                                    uiSize={uiSize}
                                    topPadding={topPadding}
                                    blockPadding={blockPadding}
                                    dynamicInitialRows={dynamicInitialRows}
                                    dynamicRowStep={dynamicRowStep}
                                    dynamicPrefetchDistance={dynamicPrefetchDistance}
                                    dynamicSentinelRootMargin={dynamicSentinelRootMargin}
                                    dynamicTrackedListLoading={dynamicTrackedListLoading}
                                    dynamicTrackedListInitialRows={dynamicTrackedListInitialRows}
                                    dynamicTrackedListRowStep={dynamicTrackedListRowStep}
                                    dynamicTrackedListPrefetchDistance={dynamicTrackedListPrefetchDistance}
                                    dynamicTrackedListSentinelRootMargin={dynamicTrackedListSentinelRootMargin}
                                    dynamicTrackedGames={dynamicTrackedGames}
                                    trackedIds={trackedIds}
                                    checkingGame={checkingGame && trackedPayload === payload}
                                    activeTrackedTab={lastTrackedTab}
                                    trackedSelectedGameId={trackedSelectedGameId}
                                    drillIn={{
                                        ...drillInState,
                                        ...drillInActions,
                                        onReorderPick: drillInActions.onReorderSwap
                                    }}
                                    currentGameTrackedCount={trackedIds.length}
                                    backFromTracked={backFromTracked}
                                    onHome={goToAchievements}
                                    onSelectTrackedTab={onSelectTrackedTab}
                                    onSelectTrackedGame={onSelectTrackedGame}
                                    onTrackedAchievementActionChange={saveTrackedAchievementActionWithRollback}
                                    onTrackedAchievementSortChange={onTrackedSortChange}
                                    onAchievementClick={onTrackedViewAchievementClick}
                                    onTrackedUntrack={onTrackedUntrack}
                                    onTrackedEditNote={onTrackedEditNote}
                                    onTrackedReorderPick={onTrackedReorderPick}
                                    onClearTrackedForGame={onClearTrackedForGame}
                                    onRefreshTotalTrackedCount={refreshTotalTrackedCount}
                                    onAddAllMissable={onAddAllMissable}
                                    reorderTargetId={reorderTargetId}
                                    tagMarkedIds={trackedTagMarkedIds}
                                    tagMarkCount={trackedTagMarkCount}
                                    lastTag={trackedLastTag}
                                    canApplyTag={trackedCanApplyTag}
                                    onToggleTagMark={onTrackedToggleTagMark}
                                    onApplyMarkedTag={onTrackedApplyMarkedTag}
                                    reorderViaSwap={reorderViaSwap}
                                    onReorderMove={onReorderMove}
                                    onReorderToward={onReorderToward}
                                    backClaimToken={trackedBackClaimToken}
                                    rowClaim={trackedRowClaim}
                                    panelOverlayVisible={panelOverlayVisible}
                                />

                                {optionsOnScreen && (
                                    <OptionsPage
                                        state={{
                                            ...optionsOnScreen.state,
                                            mouseKeyboardMode,
                                            memoriesVideoMove: memoriesVideo.status
                                        }}
                                        actions={{
                                            ...optionsOnScreen.actions,
                                            onHome: goToAchievements,
                                            onPickMemoriesVideoPath: memoriesVideo.pickLocation,
                                            onUseDefaultMemoriesVideoPath: memoriesVideo.useDefaultLocation
                                        }}
                                    />
                                )}

                                <UnlockHistoryPage
                                    state={{
                                        ...unlockHistoryState,
                                        view,
                                    }}
                                    actions={{
                                        ...unlockHistoryActions,
                                        onHome: goToAchievements,
                                    }}
                                />

                                <GuidesPage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing,
                                        showIcons,
                                        gameId: payload?.gameId ?? null,
                                        title: payload?.title ?? null,
                                        imageIcon: payload?.imageIcon ?? null,
                                        consoleName: payload?.consoleName ?? null,
                                        mouseKeyboardMode,
                                        controllerGlyphStyle,
                                        dynamicLoading,
                                        dynamicInitialRows,
                                        dynamicRowStep,
                                        dynamicPrefetchDistance,
                                        dynamicSentinelRootMargin,
                                        pinLatestGuides,
                                        keepGuidesOffline,
                                        guides: guidesState
                                    }}
                                    actions={{
                                        onBack: backFromGuides,
                                        onHome: goToAchievements,
                                        onTogglePinLatestGuides,
                                        onToggleKeepGuidesOffline,
                                        guides: guidesActions
                                    }}
                                />

                                <AboutPage
                                    state={{
                                        ...aboutState,
                                        view,
                                        backTarget: previousView(nav.stack) === "options" ? "options" : "main"
                                    }}
                                    actions={{
                                        ...aboutActions,
                                        onHome: goToAchievements,
                                    }}
                                />

                                <UtilsPage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing,
                                        showPlayTogether
                                    }}
                                    actions={{
                                        onBack: backFromUtils,
                                        onHome: goToAchievements,
                                        onOpenDolphinMapper: () => goToDolphinMapper(),
                                        onOpenSmbShares: () => goToSmbShares(),
                                        onOpenCheevoCheck: () => goToCheevoCheck(),
                                        onOpenFileWatcher: () => goToFileWatcher(),
                                        onOpenMemoriesTransfer: () => goToMemoriesTransfer(),
                                        onOpenDataTransfer: () => goToDataTransfer(),
                                        onOpenOfflineHotspot: () => goToOfflineHotspot(),
                                        onOpenEmulators: () => goToEmulators(),
                                        onOpenQamGuard: () => goToQamGuard()
                                    }}
                                />

                                <QamGuardPage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing,
                                        loading,
                                        saving,
                                        automaticRecovery: settingsState.automaticRecovery,
                                        recoveryButtonCombo: settingsState.recoveryButtonCombo,
                                        recoveryLogs: settingsState.recoveryLogs,
                                        stormbreaker: settingsState.stormbreaker,
                                        catchClosedStorms: settingsState.catchClosedStorms,
                                        dynamicInitialRows,
                                        dynamicRowStep,
                                        dynamicPrefetchDistance,
                                        dynamicSentinelRootMargin
                                    }}
                                    actions={{
                                        onBack: backFromUtilityTool,
                                        onHome: goToAchievements,
                                        onToggleAutomaticRecovery: (nextValue) => optionsFor().actions.onToggleAutomaticRecovery(nextValue),
                                        onToggleRecoveryButtonCombo: (nextValue) => optionsFor().actions.onToggleRecoveryButtonCombo(nextValue),
                                        onToggleRecoveryLogs: (nextValue) => optionsFor().actions.onToggleRecoveryLogs(nextValue),
                                        onToggleStormbreaker: (nextValue) => optionsFor().actions.onToggleStormbreaker(nextValue),
                                        onToggleCatchClosedStorms: (nextValue) => optionsFor().actions.onToggleCatchClosedStorms(nextValue),
                                        onClearRecoveryLogs: () => optionsFor().actions.onClearRecoveryLogs()
                                    }}
                                />

                                <DolphinMapperPage
                                    view={view}
                                    language={language}
                                    buttonSpacing={buttonSpacing}
                                    mouseKeyboardMode={mouseKeyboardMode}
                                    controllerGlyphStyle={controllerGlyphStyle}
                                    dolphinMapperMode={dolphinMapperMode}
                                    onModeChange={saveDolphinMapperModeWithRollback}
                                    advancedCollapsed={dolphinAdvancedCollapsed}
                                    onAdvancedCollapsedChange={handleDolphinAdvancedCollapsedChange}
                                    dolphinSystemFilter={dolphinSystemFilter}
                                    onSystemFilterChange={handleDolphinSystemFilterChange}
                                    onBack={backFromUtilityTool}
                                    onHome={goToAchievements}
                                />

                                <SmbSharesPage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing
                                    }}
                                    actions={{
                                        onBack: backFromUtilityTool,
                                        onHome: goToAchievements
                                    }}
                                />

                                <CheevoCheckPage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing,
                                        batterySaver,
                                        mouseKeyboardMode
                                    }}
                                    actions={{
                                        onBack: backFromUtilityTool,
                                        onHome: goToAchievements,
                                        onToggleBatterySaver: toggleBatterySaver,
                                        onBrowse: openCheevoCheckBrowseModal
                                    }}
                                />

                                <MemoriesPage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing,
                                        glyphStyle: controllerGlyphStyle,
                                        mouseKeyboardMode,
                                        showIcons,
                                        showRetroPoints,
                                        autoCapture: memoriesAutoCapture,
                                        activeUlid,
                                        memories: memoriesState
                                    }}
                                    actions={{
                                        onBack: backFromMemories,
                                        onHome: goToAchievements,
                                        onRequestFocus: setPendingFocusKey,
                                        onEnableCapture: (nextValue) => optionsFor().actions.onToggleMemoriesAutoCapture(nextValue),
                                        memories: memoriesActions
                                    }}
                                />

                                <FileWatcherPage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing,
                                        dynamicAllGames,
                                        dynamicInitialRows,
                                        dynamicRowStep,
                                        dynamicPrefetchDistance,
                                        dynamicSentinelRootMargin
                                    }}
                                    actions={{
                                        onBack: backFromUtilityTool,
                                        onHome: goToAchievements
                                    }}
                                />

                                <MemoriesTransferPage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing,
                                        activeUlid,
                                        memoriesCount
                                    }}
                                    actions={{
                                        onBack: backFromUtilityTool,
                                        onHome: goToAchievements,
                                        onDeleteAllMemories
                                    }}
                                />

                                <DataTransferPage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing,
                                        gameId: payload?.gameId ?? null,
                                        gameTitle: payload?.title ?? null
                                    }}
                                    actions={{
                                        onBack: backFromUtilityTool,
                                        onHome: goToAchievements
                                    }}
                                />

                                <OfflineHotspotPage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing
                                    }}
                                    actions={{
                                        onBack: backFromUtilityTool,
                                        onHome: goToAchievements
                                    }}
                                />

                                <EmulatorsPage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing,
                                        controllerGlyphStyle
                                    }}
                                    actions={{
                                        onBack: backFromUtilityTool,
                                        onHome: goToAchievements
                                    }}
                                />

                                <MultiplayerPage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing,
                                        showIcons,
                                        mouseKeyboardMode,
                                        payload,
                                        dynamicAllGames,
                                        dynamicInitialRows,
                                        dynamicRowStep,
                                        dynamicPrefetchDistance,
                                        dynamicSentinelRootMargin,
                                        showDeveloperOptions: settingsState.showDeveloperOptions
                                    }}
                                    actions={{
                                        onBack: backToMultiplayerSource,
                                        onHome: goToAchievements,
                                        onSetUpVoiceShortcuts: () => goToOptions(voiceShortcutFocusKey(shortcutBindings)),
                                        onOpenDolphinMapper: () => goToDolphinMapper()
                                    }}
                                />

                                <GameNotesPage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing,
                                        uiSize,
                                        notesHeaderStyle,
                                        payload,
                                        gameNotesGameId,
                                        notes: gameNotesState.notes,
                                        sortMode: gameNotesState.sortMode,
                                        aButtonMode: gameNotesAButtonMode,
                                        reorderTargetId: gameNotesState.reorderTargetId,
                                        reorderViaSwap: gameNotesState.reorderViaSwap,
                                        validating: gameNotesState.validating,
                                        loadedForGameId: gameNotesState.loadedForGameId,
                                        dynamicLoading: dynamicGameNotesLoading,
                                        dynamicInitialRows: dynamicGameNotesInitialRows,
                                        dynamicRowStep: dynamicGameNotesRowStep,
                                        dynamicPrefetchDistance: dynamicGameNotesPrefetchDistance,
                                        dynamicSentinelRootMargin: dynamicGameNotesSentinelRootMargin,
                                        gameIconDataUri: gameNotesGameId != null
                                            ? (notesGameIconDataUri ?? getCachedGameIconDataUri(gameNotesGameId))
                                            : (gameIconDataUri ?? getCachedGameIconDataUri(gameIconGameId)),
                                        gameIconCold: gameNotesGameId != null
                                            ? notesGameIconColdRef.current
                                            : gameIconColdRef.current,
                                        showIcons,
                                        mouseKeyboardMode,
                                        controllerGlyphStyle,
                                        panelOverlayVisible,
                                        collapsedTags: gameNotesState.collapsedTags
                                    }}
                                    actions={{
                                        onBack: backFromGameNotes,
                                        onHome: goToAchievements,
                                        onAddNote: () => {
                                            gameNotesActions.clearReorderSelection();
                                            openGameNoteModal(null);
                                        },
                                        onEditNote: (note) => {
                                            gameNotesActions.clearReorderSelection();
                                            openGameNoteModal(note);
                                        },
                                        onSortModeChange: async (next) => {
                                            if (next !== "manual" && gameNotesAButtonMode === "moveNote") {
                                                void optionsFor().actions.onSaveGameNotesAButtonMode("editNote");
                                            }
                                            return gameNotesActions.onSortModeChange(next);
                                        },
                                        onAButtonModeChange: (next) =>
                                            optionsFor().actions.onSaveGameNotesAButtonMode(next),
                                        onReorderSwap: (pressedId, sectionIds, allowSwap) =>
                                            gameNotesActions.onReorderSwap(pressedId, sectionIds, allowSwap),
                                        onReorderToward: (landedNoteId, sectionIds) =>
                                            gameNotesActions.onReorderToward(landedNoteId, sectionIds),
                                        onReorderMove: (direction, sectionIds) =>
                                            gameNotesActions.onReorderMove(direction, sectionIds ?? null),
                                        onCardFocused: gameNotesActions.onCardFocused,
                                        onToggleCollapsedTag: gameNotesActions.onToggleCollapsedTag
                                    }}
                                />

                                <SocialHubPage
                                    view={view}
                                    language={language}
                                    socialEntryToken={socialEntryToken}
                                    socialEntryView={socialEntryViewOverride ?? lastSocialView}
                                    savedComments={{
                                        subTab: communitySubTab,
                                        onChangeSubTab: (tab) => updateSavedCommentsPrefs({ subTab: tab }),
                                        comments: savedCommentsController.savedComments,
                                        loaded: savedCommentsController.savedCommentsLoaded,
                                        error: savedCommentsController.savedCommentsError,
                                        onOpen: handleOpenSavedComment,
                                        onTrash: async (record) => {
                                            await savedCommentsController.unsaveComment(record.id);
                                        },
                                        sort: savedCommentsSort,
                                        filter: savedCommentsFilter,
                                        games: savedCommentsController.savedGames,
                                        onCycleSort: () => updateSavedCommentsPrefs({ sort: nextSavedSort(savedCommentsSort) }),
                                        onOpenFilterPicker: openSavedFilterPicker
                                    }}
                                    friendsPayload={friendsPayload}
                                    friendsError={friendsError}
                                    friendsLoaded={friendsLoaded}
                                    friendAutoRefresh={friendAutoRefresh}
                                    friendsRows={friendsRows}
                                    buttonSpacing={buttonSpacing}
                                    uiSize={uiSize}
                                    showIcons={showIcons}
                                    liveRefreshingFriendUsernames={liveRefreshingFriendUsernames}
                                    dynamicFriendLoading={dynamicFriendLoading}
                                    dynamicActivityFeed={dynamicActivityFeed}
                                    dynamicInitialRows={dynamicInitialRows}
                                    dynamicRowStep={dynamicRowStep}
                                    dynamicPrefetchDistance={dynamicPrefetchDistance}
                                    dynamicSentinelRootMargin={dynamicSentinelRootMargin}
                                    dynamicComments={dynamicComments}
                                    dynamicCommentsInitialRows={dynamicCommentsInitialRows}
                                    dynamicCommentsRowStep={dynamicCommentsRowStep}
                                    dynamicCommentsSentinelRootMargin={dynamicCommentsSentinelRootMargin}
                                    favoriteFriends={favoriteFriends}
                                    newsEvents={{
                                        ...newsEventsState,
                                        onChangeSubView: newsEventsActions.setSubView,
                                        onOpenNewsLink: async (url: string, story = true) => {
                                            if (story) {
                                                recordMilestoneEvent("news_open");
                                            }
                                            setError(null);
                                            await openExternalUrl(url);
                                        },
                                        onChangeNewSetsFilter: newsEventsActions.changeNewSetsFilter,
                                        onOpenEvent: (eventGameId: number) => goToEventViewer(eventGameId, "events"),
                                        onOpenAotw: () => goToEventViewer("aotw", "events"),
                                        onOpenNewSetGame: async (gameId: number) => {
                                            if (legacyGameLinks) {
                                                await openRaGamePage(gameId);
                                                return;
                                            }
                                            goToGameOverview(gameId, "newsEvents", null, null);
                                        }
                                    }}
                                    onRequestFocus={setPendingFocusKey}
                                    onBack={() => backToAchievements()}
                                    onHome={goToAchievements}
                                    onFriendFocus={scheduleFriendPauseRefresh}
                                    onFriendHover={noteFriendRowHover}
                                    onFriendUnhover={clearFriendRowHover}
                                    onFriendClick={(friend) => {
                                        cancelPendingFriendPauseRefresh();
                                        clearFriendRowHover(friend);
                                        friendGameReturnGameIdRef.current = null;
                                        setFriendGameSource("recentGames");
                                        setFriendGameSelectionMode("auto");
                                        friendProfileBackSourceRef.current = "social";
                                        return loadFriendGame(friend, undefined, false, "friendgame:back");
                                    }}
                                    onActivityCardClick={(event) => handleActivityCardClick(
                                        event,
                                        "socialActivity",
                                        mouseKeyboardMode ? undefined : "achievement"
                                    )}
                                    onActivityCardSecondary={(event: SocialActivityEvent) => {
                                        void handleActivityCardClick(event, "socialActivity", "game");
                                    }}
                                    onActivityCardTertiary={(event: SocialActivityEvent) => {
                                        void handleActivityCardClick(event, "socialActivity", "profile");
                                    }}
                                    socialHubCardAction={socialHubCardAction}
                                    onCycleSocialHubCardAction={() => optionsFor().actions.onCycleSocialHubCardAction()}
                                    mouseKeyboardMode={mouseKeyboardMode}
                                    controllerGlyphStyle={controllerGlyphStyle}
                                    onOpenSubscription={(subscription) => handleOpenSubscription(subscription)}
                                    onFriendFavoriteToggle={(friend, favorite) => {
                                        if (friend.isSelf) {
                                            return;
                                        }

                                        return toggleFriendFavorite(friend.ulid ?? "", favorite);
                                    }}
                                    onFriendResolveAvatar={resolveFriendAvatarNow}
                                    onSocialViewChange={(nextView) => {
                                        setSocialView(nextView);
                                        setLastSocialView(nextView);
                                        void saveLastSocialView(nextView).catch(() => {
                                        });
                                    }}
                                    onSocialTabClick={suppressFriendFocusDetectionForTabSwitch}
                                />

                                <ComparePickerPage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing,
                                        friendsRows,
                                        favoriteFriends,
                                        friendsLoaded,
                                        friendsRefreshing,
                                        friendsError,
                                        selectedFriendUsername: compareFriendUsername,
                                        dynamicFriendPicker,
                                        dynamicInitialRows,
                                        dynamicRowStep,
                                        dynamicPrefetchDistance,
                                        dynamicSentinelRootMargin,
                                    }}
                                    actions={{
                                        onBack: backFromComparePicker,
                                        onHome: goToAchievements,
                                        onPickFriend: (friend) => {
                                            recordMilestoneEvent("compare");
                                            selectCompareFriend(friend.username);
                                            backFromComparePicker();
                                        }
                                    }}
                                />

                                <LeaderboardsPage
                                    state={{
                                        view,
                                        restoringLeaderboardDetail,
                                        language,
                                        buttonSpacing,
                                        leaderboardsSourceView,
                                        leaderboardsLoading,
                                        saving,
                                        checkingGame,
                                        leaderboardsPayload,
                                        leaderboardsError,
                                        showIcons,
                                        uiSize,
                                        topPadding,
                                        blockPadding,
                                        dynamicLeaderboardLoading,
                                        dynamicInitialRows,
                                        dynamicRowStep,
                                        dynamicPrefetchDistance,
                                        dynamicSentinelRootMargin,
                                    }}
                                    actions={{
                                        onBack: async () => {
                                            await backToLeaderboardsSource();
                                        },
                                        onHome: goToAchievements,
                                        onLeaderboardClick: (row) => {
                                            recordMilestoneEvent("leaderboard_open");
                                            return openLeaderboardDetail(row);
                                        }
                                    }}
                                />

                                <LeaderboardDetailPage
                                    state={{
                                        view,
                                        language,
                                        selectedLeaderboard,
                                        buttonSpacing,
                                        leaderboardEntriesPayload,
                                        leaderboardEntriesLoading,
                                        leaderboardEntriesError,
                                        leaderboardUserEntryPayload,
                                        leaderboardUserEntryLoading,
                                        leaderboardUserEntryError,
                                        leaderboardAudience,
                                        dynamicLeaderboardResults,
                                        dynamicInitialRows,
                                        dynamicRowStep,
                                        dynamicPrefetchDistance,
                                        dynamicSentinelRootMargin,
                                        showIcons,
                                        uiSize,
                                        friendsByUsername,
                                        selfUsername: username,
                                    }}
                                    actions={{
                                        onBack: backToLeaderboardsList,
                                        onHome: goToAchievements,
                                        onAudienceChange: setLeaderboardAudience,
                                        onOpenUserProfile: onOpenLeaderboardUserProfile
                                    }}
                                />

                                <AllGamesPage
                                    view={view}
                                    language={language}
                                    selectedFriend={selectedFriend}
                                    buttonSpacing={buttonSpacing}
                                    showIcons={showIcons}
                                    uiSize={uiSize}
                                    friendAllGamesError={friendAllGamesError}
                                    friendAllGamesLoading={friendAllGamesLoading}
                                    friendAllGamesPayload={friendAllGamesPayload}
                                    dynamicAllGames={dynamicAllGames}
                                    dynamicInitialRows={dynamicInitialRows}
                                    dynamicRowStep={dynamicRowStep}
                                    dynamicPrefetchDistance={dynamicPrefetchDistance}
                                    dynamicSentinelRootMargin={dynamicSentinelRootMargin}
                                    initialRangeKey={allGamesLetterRange}
                                    initialStatusFilter={allGamesStatusFilter}
                                    onRangeChange={setAllGamesLetterRange}
                                    onStatusFilterChange={setAllGamesStatusFilter}
                                    onBack={backFromAllGames}
                                    onHome={goToAchievements}
                                    onGameClick={(gameId) => {
                                        if (!selectedFriend) {
                                            return;
                                        }
                                        friendGameReturnGameIdRef.current = gameId;
                                        setFriendGameSource("allGames");
                                        setFriendGameSelectionMode("explicit");
                                        landOnArrival("friendGame", "friendgame:selected");
                                        return loadFriendGame(selectedFriend, gameId, false, "friendgame:games", false, "back");
                                    }}
                                    onOpenGameSearch={openFriendGamesSearch}
                                />

                                <WantToPlayPage
                                    view={view}
                                    language={language}
                                    selectedFriend={selectedFriend}
                                    buttonSpacing={buttonSpacing}
                                    showIcons={showIcons}
                                    uiSize={uiSize}
                                    wantToPlayError={wantToPlayError}
                                    wantToPlayLoading={wantToPlayLoading}
                                    wantToPlayPayload={wantToPlayPayload}
                                    dynamicAllGames={dynamicAllGames}
                                    dynamicInitialRows={dynamicInitialRows}
                                    dynamicRowStep={dynamicRowStep}
                                    dynamicPrefetchDistance={dynamicPrefetchDistance}
                                    dynamicSentinelRootMargin={dynamicSentinelRootMargin}
                                    onBack={backFromWantToPlay}
                                    onHome={goToAchievements}
                                    onGameClick={(gameId) => {
                                        goToGameOverview(gameId, "wantToPlay", null, null);
                                    }}
                                />

                                <FollowedRankingPage
                                    view={view}
                                    language={language}
                                    buttonSpacing={buttonSpacing}
                                    showIcons={showIcons}
                                    uiSize={uiSize}
                                    friendsPayload={friendsPayload}
                                    metric={followedRankingMetric}
                                    setMetric={setFollowedRankingMetric}
                                    dynamicFollowedRanking={dynamicFollowedRanking}
                                    dynamicInitialRows={dynamicInitialRows}
                                    dynamicRowStep={dynamicRowStep}
                                    dynamicPrefetchDistance={dynamicPrefetchDistance}
                                    dynamicSentinelRootMargin={dynamicSentinelRootMargin}
                                    onBack={backFromFollowedRanking}
                                    onHome={goToAchievements}
                                />

                                <TrackedSetsPage
                                    {...trackedSetsState}
                                    view={view}
                                    language={language}
                                    buttonSpacing={buttonSpacing}
                                    showIcons={showIcons}
                                    uiSize={uiSize}
                                    dynamicTrackedSetsListLoading={dynamicTrackedSetsListLoading}
                                    dynamicTrackedSetsListInitialRows={dynamicTrackedSetsListInitialRows}
                                    dynamicTrackedSetsListRowStep={dynamicTrackedSetsListRowStep}
                                    dynamicTrackedSetsListPrefetchDistance={dynamicTrackedSetsListPrefetchDistance}
                                    dynamicTrackedSetsListSentinelRootMargin={dynamicTrackedSetsListSentinelRootMargin}
                                    selectorSort={trackedSetsSelectorSort}
                                    setSelectorSort={setTrackedSetsSelectorSort}
                                    selectorFilter={trackedSetsSelectorFilter}
                                    setSelectorFilter={setTrackedSetsSelectorFilter}
                                    aButtonMode={trackedSetAButtonMode}
                                    onChangeAButtonMode={saveTrackedSetAButtonModeWithRollback}
                                    mouseKeyboardMode={mouseKeyboardMode}
                                    controllerGlyphStyle={controllerGlyphStyle}
                                    onRequestFocus={setPendingFocusKey}
                                    onOpenSet={(setId) => {
                                        void trackedSetsActions.openSet(setId);
                                        setView("trackedSetOpen");
                                        setPendingFocusKey("trackedsetopen:back");
                                    }}
                                    onCloseSet={closeTrackedSetToSelector}
                                    onChangeGameFilter={trackedSetsActions.changeGameFilter}
                                    onCreateSet={trackedSetsActions.createSet}
                                    onRenameSet={trackedSetsActions.renameSet}
                                    onRemoveSet={removeTrackedSetAndRoute}
                                    onAddGame={trackedSetsActions.addGame}
                                    onRemoveGame={trackedSetsActions.removeGame}
                                    onSaveGameNote={trackedSetsActions.saveGameNote}
                                    onReorderGames={trackedSetsActions.reorderGames}
                                    onChangeGameSort={trackedSetsActions.changeGameSort}
                                    onChangeViewMode={trackedSetsActions.changeViewMode}
                                    onRunCheck={trackedSetsActions.runCompletionCheck}
                                    onOpenGameOverview={(gameId) => goToGameOverview(gameId, "trackedSet", null, null)}
                                    onBack={backFromTrackedSets}
                                    onHome={goToAchievements}
                                    backToMain={trackedSetsBackSourceRef.current === "main"}
                                />

                                <BadgesPage
                                    view={view}
                                    selectedFriend={selectedFriend}
                                    language={language}
                                    buttonSpacing={buttonSpacing}
                                    showIcons={showIcons}
                                    uiSize={uiSize}
                                    awardsError={userAwardsError}
                                    awardsLoading={userAwardsLoading}
                                    awardsPayload={userAwardsPayload}
                                    dynamicList={dynamicBadges}
                                    dynamicInitialRows={dynamicInitialRows}
                                    dynamicRowStep={dynamicRowStep}
                                    dynamicPrefetchDistance={dynamicPrefetchDistance}
                                    dynamicSentinelRootMargin={dynamicSentinelRootMargin}
                                    initialFilter={badgeFilter}
                                    onFilterChange={(filter) => {
                                        setBadgeFilter(filter);
                                    }}
                                    sortOrder={badgesSortOrder}
                                    onSortOrderChange={(order) => {
                                        setBadgesSortOrder(order);
                                        void saveBadgesSortOrder(order).catch(() => {
                                        });
                                    }}
                                    onBadgeClick={async (gameId) => {
                                        const viewedSelf = Boolean(selectedFriend?.isSelf);
                                        const friendUsername = viewedSelf ? null : (selectedFriend?.username ?? null);
                                        if (legacyGameLinks) {
                                            await openRaGamePage(gameId);
                                            return;
                                        }
                                        goToGameOverview(gameId, "badges", friendUsername, viewedSelf ? null : (selectedFriend ? userRefFor(selectedFriend) : null));
                                    }}
                                    onBack={backFromBadges}
                                    onHome={goToAchievements}
                                />

                                <FriendProfilePage
                                    state={{
                                        view,
                                        language,
                                        friendGamePayload,
                                        friendSet,
                                        selectedFriend,
                                        buttonSpacing,
                                        recentGamesExpanded,
                                        friendGameError,
                                        friendGameLoading,
                                        friendAllGamesLoading,
                                        wantToPlayLoading,
                                        wantToPlayError,
                                        showIcons,
                                        achievementStyle,
                                        uiSize,
                                        topPadding,
                                        blockPadding,
                                        dynamicLoading,
                                        dynamicInitialRows,
                                        dynamicRowStep,
                                        dynamicPrefetchDistance,
                                        dynamicSentinelRootMargin,
                                        friendAchievementFilter,
                                        friendAchievementSort,
                                        friendShowAllAchievements,
                                        showAllToggleFriend,
                                        showRetroPoints,
                                        backToMain: friendProfileBackSourceRef.current === "main",
                                        backPlain: friendProfileBackSourceRef.current === "eventViewer"
                                            || friendProfileBackSourceRef.current === "multiplayer",
                                        friendProfileSubView,
                                        wallComments,
                                        wallCommentsLoading,
                                        wallCommentsLoadingMore,
                                        wallCommentsHasMore,
                                        wallCommentsSort,
                                        wallCommentsLoaded,
                                        wallCommentsError: wallCommentsController.state.commentsError,
                                        wallRestricted,
                                        wallCommentsCardClaim: wallCommentsController.state.commentsCardClaim ?? undefined,
                                        wallCommentsPostClaim: wallCommentsController.state.commentsPostClaim ?? undefined,
                                        wallRestorePending,
                                        wallHoldCommentsBody,
                                        wallCommentsWindow: wallCommentsController.state.commentsWindow,
                                        dynamicComments,
                                        dynamicCommentsSentinelRootMargin,
                                    }}
                                    actions={{
                                        onFriendAchievementFilterChange,
                                        onFriendAchievementSortChange,
                                        onFriendShowAllAchievementsChange,
                                        onBack: backFromFriendProfile,
                                        onHome: goToAchievements,
                                        onOpenLeaderboards: () => goToLeaderboards(friendSet.game?.selectedGameId ?? null, "friendGame"),
                                        onOpenUnlockHistory: () => goToFriendUnlockHistory(),
                                        onOpenCompare: () => goToFriendCompare(),
                                        onOpenExternalProfile: async () => {
                                            if (!selectedFriend) {
                                                return;
                                            }
                                            const profileName = (friendGamePayload?.friendUsername || selectedFriend.username || "").trim();
                                            const profileUrl = raUserUrl(profileName);
                                            await openExternalUrl(profileUrl);
                                        },
                                        onOpenAllGames: () => {
                                            if (!selectedFriend) {
                                                return;
                                            }
                                            friendGameReturnGameIdRef.current =
                                                friendGamePayloadRef.current?.selectedSetId ??
                                                friendGamePayloadRef.current?.selectedGameId ??
                                                friendGameReturnGameIdRef.current ??
                                                null;
                                            setAllGamesLetterRange("a-f");
                                            void loadFriendAllGames(selectedFriend, 0, 500);
                                        },
                                        onOpenBadges: () => {
                                            if (!selectedFriend) {
                                                return;
                                            }
                                            if (selectedFriend.isSelf) {
                                                recordMilestoneEvent("awards_open");
                                            }
                                            setBadgeFilter("all");
                                            void loadUserAwards(userRefFor(selectedFriend), selectedFriend.ulid ?? "");
                                        },
                                        onOpenWantToPlay: () => {
                                            if (!selectedFriend) {
                                                return;
                                            }
                                            void loadUserWantToPlay(userRefFor(selectedFriend), selectedFriend.ulid ?? "");
                                        },
                                        onOpenFollowedRanking: () => {
                                            if (!selectedFriend?.isSelf) {
                                                return;
                                            }
                                            goToFollowedRanking();
                                        },
                                        onOpenActivity: () => {
                                            const ulid = String(selectedFriend?.ulid || friendGamePayload?.ulid || "").trim();
                                            if (!selectedFriend || !ulid) {
                                                return;
                                            }
                                            goToActivity({ ulid, username: selectedFriend.username });
                                        },
                                        onToggleRecentGames: () => {
                                            setFriendGameSource("recentGames");
                                            setRecentGamesExpanded((value) => !value);
                                        },
                                        onPickRecentGame: (gameId) => {
                                            if (!selectedFriend) {
                                                return;
                                            }
                                            friendGameReturnGameIdRef.current = gameId;
                                            setFriendGameSource("recentGames");
                                            setFriendGameSelectionMode("explicit");
                                            landOnTop("friendGame", "friendgame:selected");
                                            return loadFriendGame(selectedFriend, gameId, false, "friendgame:selected");
                                        },
                                        onOpenAchievement: async (achievement) => {
                                            setFriendGameError(null);
                                            if (legacyAchievementLinks) {
                                                await openExternalUrl(raAchievementUrl(achievement.id));
                                                return;
                                            }
                                            friendEntrySourceRef.current = "profile";
                                            const parentGameId = friendSet.game?.payload?.gameId ?? null;
                                            const viewedSelf = Boolean(selectedFriend?.isSelf);
                                            goToAchievementOverview(
                                                achievement,
                                                parentGameId,
                                                "friend",
                                                viewedSelf ? null : (selectedFriend?.username ?? friendGamePayload?.friendUsername ?? null),
                                                viewedSelf ? null : (selectedFriend ? userRefFor(selectedFriend) : (friendGamePayload?.friendUsername ?? null))
                                            );
                                        },
                                        onOpenGameOnRetroAchievements: async () => {
                                            const gameId = friendSet.game?.payload?.gameId ?? friendSet.game?.selectedGameId ?? null;
                                            if (!gameId) {
                                                return;
                                            }
                                            setFriendGameError(null);
                                            if (legacyGameLinks) {
                                                await openRaGamePage(gameId);
                                                return;
                                            }
                                            friendEntrySourceRef.current = "profile";
                                            const viewedSelf = Boolean(selectedFriend?.isSelf);
                                            goToGameOverview(
                                                gameId,
                                                "friend",
                                                viewedSelf ? null : (selectedFriend?.username ?? friendGamePayload?.friendUsername ?? null),
                                                viewedSelf ? null : (selectedFriend ? userRefFor(selectedFriend) : (friendGamePayload?.friendUsername ?? null))
                                            );
                                        },
                                        onChangeSubView: setFriendProfileSubView,
                                        onChangeWallCommentsSort: setWallCommentsSort,
                                        onLoadMoreWallComments: loadMoreWallComments,
                                        onSpendWallCommentsCardClaim: wallCommentsController.actions.spendCommentsCardClaim,
                                        onSpendWallCommentsPostClaim: wallCommentsController.actions.spendCommentsPostClaim,
                                        onWallCommentClick: (comment) => {
                                            const wallUser =
                                                friendGamePayload?.friendUsername ??
                                                selectedFriend?.username ??
                                                null;
                                            const url = wallUser
                                                ? raUserCommentsUrl(wallUser)
                                                : null;
                                            const captured = wallThreadId == null
                                                ? null
                                                : wallCommentsController.actions.captureComments(comment);
                                            if (wallThreadId != null && captured) {
                                                const geometry = measureCommentWindow(
                                                    rootRef.current,
                                                    "friendwall:comment",
                                                    captured.focusIndex
                                                );
                                                putCommentsSnapshot({
                                                    surfaceKey: "comments:wall",
                                                    threadId: wallThreadId,
                                                    ulid: activeUlid,
                                                    ...captured,
                                                    windowStart: geometry?.windowStart ?? 0,
                                                    spacerPx: geometry?.spacerPx ?? 0
                                                });
                                            }
                                            else {
                                                logCommentsDebug(
                                                    "press-nocapture",
                                                    wallThreadId ?? "null",
                                                    `surface=comments:wall ref=${wallThreadId ?? "null"}`
                                                );
                                                clearCommentsSnapshot();
                                            }
                                            openCommentModal(comment, url, wallCommentSource(wallUser));
                                        },
                                        onPostComment: async () => {
                                            const wallUser =
                                                friendGamePayload?.friendUsername ??
                                                selectedFriend?.username ??
                                                null;
                                            if (!wallUser) {
                                                return;
                                            }
                                            recordMilestoneEvent("post");
                                            setFriendGameError(null);
                                            clearCommentsSnapshot();
                                            if (wallThreadId != null) {
                                                putCommentsPostReturn("comments:wall", wallThreadId, activeUlid);
                                            }
                                            await openExternalUrl(raUserCommentsUrl(wallUser));
                                        }
                                    }}
                                />

                                <FriendCompareGamePage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing,
                                        selectedFriend,
                                        friendGamePayload: friendSet.game,
                                        friendGameLoading: friendGameLoading || friendSet.loading,
                                        showIcons,
                                        achievementStyle,
                                        uiSize,
                                        blockPadding,
                                        dynamicCompare,
                                        dynamicInitialRows,
                                        dynamicRowStep,
                                        dynamicPrefetchDistance,
                                        dynamicSentinelRootMargin,
                                        showRetroPoints,
                                    }}
                                    actions={{
                                        onBack: backFromFriendCompare,
                                        onHome: goToAchievements,
                                        onAchievementClick: async (achievement) => {
                                            setFriendGameError(null);
                                            if (legacyAchievementLinks) {
                                                await openExternalUrl(raAchievementUrl(achievement.id));
                                                return;
                                            }
                                            friendEntrySourceRef.current = "compareGame";
                                            const parentGameId = friendSet.game?.payload?.gameId ?? null;
                                            goToAchievementOverview(
                                                achievement,
                                                parentGameId,
                                                "friend",
                                                selectedFriend?.username ?? friendGamePayload?.friendUsername ?? null,
                                                selectedFriend ? userRefFor(selectedFriend) : (friendGamePayload?.friendUsername ?? null)
                                            );
                                        }
                                    }}
                                />

                                {view === "gameOverview" && (
                                    <GameOverviewPage
                                        {...goState}
                                        view={view}
                                        language={language}
                                        uiSize={uiSize}
                                        blockPadding={blockPadding}
                                        buttonSpacing={buttonSpacing}
                                        mouseKeyboardMode={mouseKeyboardMode}
                                        showIcons={showIcons}
                                        showRetroPoints={showRetroPoints}
                                        showPlayButton={showPlayButtonGameOverview}
                                        showHost={showPlayTogether}
                                        achievementStyle={achievementStyle}
                                        viewedUsername={viewingBannerUsernameFor(gameOverviewViewedUsername, gameOverviewViewedUserRef)}
                                        gameId={gameOverviewGameId}
                                        subView={gameOverviewSubView}
                                        onChangeSubView={setGameOverviewSubView}
                                        onBack={backFromGameOverview}
                                        onHome={goToAchievements}
                                        commentsCardClaim={goState.commentsCardClaim ?? undefined}
                                        onSpendCommentsCardClaim={goActions.spendCommentsCardClaim}
                                        commentsPostClaim={goState.commentsPostClaim ?? undefined}
                                        onSpendCommentsPostClaim={goActions.spendCommentsPostClaim}
                                        restorePending={gameOverviewRestorePending}
                                        holdCommentsBody={gameOverviewHoldCommentsBody}
                                        achievementFilter={gameOverviewAchievementFilter}
                                        achievementSort={gameOverviewAchievementSort}
                                        onChangeAchievementFilter={onGameOverviewAchievementFilterChange}
                                        onChangeAchievementSort={onGameOverviewAchievementSortChange}
                                        onChangeCommentsSort={goActions.setCommentsSort}
                                        onLoadMoreComments={goActions.loadMoreComments}
                                        onDownloadHashPatch={goActions.downloadHashPatch}
                                        onViewSet={setGameOverviewGameId}
                                        onCommentClick={(comment) => {
                                            const gid = gameOverviewGameIdRef.current ?? gameOverviewGameId;
                                            const url = gid != null
                                                ? raGameCommentsUrl(gid)
                                                : null;
                                            const captured = gid == null
                                                ? null
                                                : goActions.captureComments(comment);
                                            if (gid != null && captured) {
                                                const geometry = measureCommentWindow(
                                                    rootRef.current,
                                                    "gameoverview:comment",
                                                    captured.focusIndex
                                                );
                                                putCommentsSnapshot({
                                                    surfaceKey: "comments:overview",
                                                    threadId: gid,
                                                    ulid: activeUlid,
                                                    ...captured,
                                                    windowStart: geometry?.windowStart ?? 0,
                                                    spacerPx: geometry?.spacerPx ?? 0
                                                });
                                            }
                                            else {
                                                logCommentsDebug(
                                                    "press-nocapture",
                                                    gid ?? "null",
                                                    `surface=comments:overview gid=${gid ?? "null"}`
                                                );
                                                clearCommentsSnapshot();
                                            }
                                            openCommentModal(comment, url, gameCommentSource(gid, goState.loadedPayload?.title, goState.loadedPayload?.imageIcon, goState.loadedPayload?.consoleName));
                                        }}
                                        onPostComment={async () => {
                                            const gid = gameOverviewGameIdRef.current ?? gameOverviewGameId;
                                            if (gid == null) {
                                                return;
                                            }
                                            setError(null);
                                            clearCommentsSnapshot();
                                            putCommentsPostReturn("comments:overview", gid, activeUlid);
                                            await openExternalUrl(raGameCommentsUrl(gid));
                                        }}
                                        onAchievementClick={async (achievement) => {
                                            const gid = gameOverviewGameIdRef.current ?? gameOverviewGameId;
                                            if (legacyAchievementLinks) {
                                                await openExternalUrl(raAchievementUrl(achievement.id));
                                                return;
                                            }
                                            goToAchievementOverview(achievement, gid, "gameOverview", gameOverviewViewedUsernameRef.current, gameOverviewViewedUserRefRef.current);
                                        }}
                                        onGameClick={async (coreGameId) => {
                                            const gid = gameOverviewGameIdRef.current ?? gameOverviewGameId;
                                            if (gid == null) {
                                                return;
                                            }
                                            await openRaGamePage(gid, coreGameId);
                                        }}
                                        onOpenGameSearch={() => openGameSearch(gameOverviewSourceRef.current ?? "main")}
                                        onOpenLeaderboards={() => goToLeaderboards(gameOverviewGameIdRef.current ?? gameOverviewGameId, "gameOverview")}
                                        onOpenMultiplayer={() => goToMultiplayer()}
                                        dynamicComments={dynamicComments}
                                        dynamicCommentsSentinelRootMargin={dynamicCommentsSentinelRootMargin}
                                    />
                                )}

                                <MilestonesPage
                                    state={{
                                        view,
                                        language,
                                        buttonSpacing,
                                        uiSize,
                                        tab: milestonesTab,
                                        sort: milestonesSort,
                                        headerStyle: milestonesHeaderStyle,
                                        shortcutBindings,
                                        globalButtonsOn: settingsState.backButtonsGlobal,
                                        dynamicLoading: dynamicTrackedListLoading,
                                        dynamicInitialRows: dynamicTrackedListInitialRows,
                                        dynamicRowStep: dynamicTrackedListRowStep,
                                        dynamicPrefetchDistance: dynamicTrackedListPrefetchDistance,
                                        dynamicSentinelRootMargin: dynamicTrackedListSentinelRootMargin,
                                        notifyEnabled: settingsState.notifyMilestoneEnabled,
                                        notifyToast: settingsState.notifyMilestoneToast
                                    }}
                                    actions={{
                                        onBack: backFromMilestones,
                                        onHome: goToAchievements,
                                        onChangeTab: setMilestonesTab,
                                        onChangeSort: (next) => {
                                            setMilestonesSort(next);
                                            void saveMilestonesSort(next).catch((e) => logError("milestones: saving the sort", e));
                                        },
                                        onToggleNotify: (nextValue) => optionsFor().actions.onToggleNotifyMilestoneEnabled(nextValue),
                                        onToggleToast: (nextValue) => optionsFor().actions.onToggleNotifyMilestoneToast(nextValue)
                                    }}
                                />
                                {view === "activity" && activitySubject !== null && (
                                    <ActivityPage
                                        key={activitySubject.ulid}
                                        state={{
                                            view,
                                            language,
                                            buttonSpacing,
                                            uiSize,
                                            showIcons,
                                            showRetroPoints,
                                            controllerGlyphStyle,
                                            mouseKeyboardMode,
                                            subject: { ...activitySubject, own: activitySubject.ulid === activeUlid },
                                            month: activityMonth,
                                            day: activityDay
                                        }}
                                        actions={{
                                            onBack: backFromActivity,
                                            onHome: goToAchievements,
                                            onChangeMonth: (next) => {
                                                setActivityDay(null);
                                                setActivityMonth(next);
                                            },
                                            onOpenDay: (picked) => {
                                                if (picked) {
                                                    setActivityMonth(picked.slice(0, 7));
                                                }
                                                setActivityDay(picked);
                                            },
                                            onOpenAchievement: (achievement, row) => {
                                                const friend = activitySubject.ulid === activeUlid ? null : activitySubject;
                                                goToAchievementOverview(achievement, row.gameId, "activity", friend?.username ?? null, friend?.ulid ?? null);
                                            },
                                            onOpenGame: (row) => {
                                                if (legacyGameLinks) {
                                                    void openRaGamePage(row.gameId);
                                                    return;
                                                }
                                                const friend = activitySubject.ulid === activeUlid ? null : activitySubject;
                                                goToGameOverview(row.gameId, "activity", friend?.username ?? null, friend?.ulid ?? null);
                                            }
                                        }}
                                    />
                                )}
                                {view === "eventViewer" && eventViewerTarget !== null && (
                                    <EventViewerPage
                                        key={String(eventViewerTarget)}
                                        state={{
                                            view,
                                            language,
                                            target: eventViewerTarget,
                                            tab: eventViewerTab
                                        }}
                                        aotw={{
                                            ...newsEventsState,
                                            onChangeAotwSubView: newsEventsActions.setAotwSubView,
                                            onOpenUserProfile: (username: string, ulid?: string | null) =>
                                                handleOpenUserProfile(username, ulid, "eventViewer"),
                                            onOpenAotwComment: (comment, achievementId) => {
                                                const url = achievementId != null
                                                    ? raAchievementCommentsUrl(achievementId)
                                                    : null;
                                                const captured = achievementId == null
                                                    ? null
                                                    : aotwCommentsController.actions.captureComments(comment);
                                                if (achievementId != null && captured) {
                                                    const geometry = measureCommentWindow(
                                                        rootRef.current,
                                                        "aotw:comment",
                                                        captured.focusIndex
                                                    );
                                                    putCommentsSnapshot({
                                                        surfaceKey: "comments:aotw",
                                                        threadId: achievementId,
                                                        ulid: activeUlid,
                                                        ...captured,
                                                        windowStart: geometry?.windowStart ?? 0,
                                                        spacerPx: geometry?.spacerPx ?? 0
                                                    });
                                                    putAotwCarry(aotwResponse, activeUlid);
                                                }
                                                else {
                                                    logCommentsDebug(
                                                        "press-nocapture",
                                                        achievementId ?? "null",
                                                        `surface=comments:aotw aid=${achievementId ?? "null"}`
                                                    );
                                                    clearCommentsSnapshot();
                                                    clearAotwCarry();
                                                }
                                                openCommentModal(comment, url);
                                            },
                                            aotwComments,
                                            aotwCommentsLoading,
                                            aotwCommentsLoadingMore,
                                            aotwCommentsError,
                                            aotwCommentsHasMore,
                                            aotwCommentsSort,
                                            aotwCommentsLoaded,
                                            aotwCommentsCardClaim: aotwCommentsController.state.commentsCardClaim ?? undefined,
                                            onSpendAotwCommentsCardClaim: aotwCommentsController.actions.spendCommentsCardClaim,
                                            aotwCommentsPostClaim: aotwCommentsController.state.commentsPostClaim ?? undefined,
                                            onSpendAotwCommentsPostClaim: aotwCommentsController.actions.spendCommentsPostClaim,
                                            aotwRestorePending,
                                            aotwHoldCommentsBody,
                                            aotwCommentsWindow: aotwCommentsController.state.commentsWindow,
                                            onChangeAotwCommentsSort: setAotwCommentsSort,
                                            onLoadMoreAotwComments: loadMoreAotwComments,
                                            onPostAotwComment: async () => {
                                                const aid = aotwResponse?.payload?.achievement?.id ?? null;
                                                if (aid == null) {
                                                    return;
                                                }
                                                setError(null);
                                                clearCommentsSnapshot();
                                                putCommentsPostReturn("comments:aotw", aid, activeUlid);
                                                putAotwCarry(aotwResponse, activeUlid);
                                                await openExternalUrl(raAchievementCommentsUrl(aid));
                                            },
                                            onOpenGameOverview: async (gameId: number) => {
                                                if (legacyGameLinks) {
                                                    await openRaGamePage(gameId);
                                                    return;
                                                }
                                                goToGameOverview(gameId, "eventViewer", null, null);
                                            },
                                        }}
                                        actions={{
                                            onBack: backFromEventViewer,
                                            onHome: goToAchievements,
                                            onChangeTab: setEventViewerTab,
                                            onOpenAchievement: (achievement, parentGameId) =>
                                                goToAchievementOverview(achievement, parentGameId, "eventViewer", null, null),
                                            onOpenGame: (gameId) => {
                                                if (legacyGameLinks) {
                                                    void openRaGamePage(gameId);
                                                    return;
                                                }
                                                goToGameOverview(gameId, "eventViewer", null, null);
                                            },
                                            onOpenCommentModal: openCommentModal,
                                            onRequestFocus: setPendingFocusKey
                                        }}
                                    />
                                )}

                                {view === "achievementOverview" && (
                                    <AchievementOverviewPage
                                        {...aoState}
                                        view={view}
                                        language={language}
                                        uiSize={uiSize}
                                        blockPadding={blockPadding}
                                        buttonSpacing={buttonSpacing}
                                        showIcons={showIcons}
                                        showRetroPoints={showRetroPoints}
                                        achievementStyle={achievementStyle}
                                        viewedUsername={viewingBannerUsernameFor(aoViewedUsername, aoViewedUserRef)}
                                        achievementId={aoAchievementId}
                                        achievementSnapshot={aoSnapshot}
                                        gameId={aoGameId}
                                        onBack={backFromAchievementOverview}
                                        onHome={goToAchievements}
                                        commentsCardClaim={aoState.commentsCardClaim ?? undefined}
                                        onSpendCommentsCardClaim={aoActions.spendCommentsCardClaim}
                                        commentsPostClaim={aoState.commentsPostClaim ?? undefined}
                                        onSpendCommentsPostClaim={aoActions.spendCommentsPostClaim}
                                        restorePending={aoRestorePending}
                                        holdCommentsBody={aoHoldCommentsBody}
                                        commentsWindow={aoState.commentsWindow}
                                        onChangeCommentsSort={aoActions.setCommentsSort}
                                        onLoadMoreComments={aoActions.loadMoreComments}
                                        onCommentClick={(comment) => {
                                            const aid = aoAchievementIdRef.current ?? aoAchievementId;
                                            const url = aid != null
                                                ? raAchievementCommentsUrl(aid)
                                                : null;
                                            const captured = aid == null
                                                ? null
                                                : aoActions.captureComments(comment);
                                            if (aid != null && captured) {
                                                const geometry = measureCommentWindow(
                                                    rootRef.current,
                                                    "ao:comment",
                                                    captured.focusIndex
                                                );
                                                putCommentsSnapshot({
                                                    surfaceKey: "comments:ao",
                                                    threadId: aid,
                                                    ulid: activeUlid,
                                                    ...captured,
                                                    windowStart: geometry?.windowStart ?? 0,
                                                    spacerPx: geometry?.spacerPx ?? 0
                                                });
                                            }
                                            else {
                                                logCommentsDebug(
                                                    "press-nocapture",
                                                    aid ?? "null",
                                                    `surface=comments:ao aid=${aid ?? "null"}`
                                                );
                                                clearCommentsSnapshot();
                                            }
                                            openCommentModal(comment, url, achievementCommentSource(
                                                aid,
                                                aoSnapshot?.title,
                                                aoSnapshot?.imageIcon,
                                                aoSnapshot?.badgeName,
                                                aoGameIdRef.current ?? aoGameId,
                                                aoState.loadedPayload?.title,
                                                aoState.loadedPayload?.imageIcon,
                                                aoState.loadedPayload?.consoleName
                                            ));
                                        }}
                                        onPostComment={async () => {
                                            const aid = aoAchievementIdRef.current ?? aoAchievementId;
                                            if (aid == null) {
                                                return;
                                            }
                                            setError(null);
                                            clearCommentsSnapshot();
                                            putCommentsPostReturn("comments:ao", aid, activeUlid);
                                            await openExternalUrl(raAchievementCommentsUrl(aid));
                                        }}
                                        onAchievementClick={async () => {
                                            const aid = aoAchievementIdRef.current ?? aoAchievementId;
                                            if (aid == null) {
                                                return;
                                            }
                                            await openExternalUrl(raAchievementUrl(aid));
                                        }}
                                        dynamicComments={dynamicComments}
                                        dynamicCommentsSentinelRootMargin={dynamicCommentsSentinelRootMargin}
                                    />
                                )}
                            </LandingCurtain>
                        </Focusable>
                    )}
                    </div>
                </div>
            </PanelProviders>
        </NotificationsProvider>
    );
}

export default AchievementsRoot;
