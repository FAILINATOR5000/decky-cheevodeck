import type { FocusClaimController } from "./hooks/useFocusClaim";
import type { LanguageCode } from "./locales";
import type { VideoFilterDoc } from "./components/browser/videoFilter";
import type { GlyphButton } from "./utils/controllerGlyphs";
import type { PlayInstallRow } from "./api";

type RaPayloadResponse<T> = {
    needsSettings?: boolean;
    error?: string;
    payload?: T | null;
    changed: boolean;
};

// Shared primitives
export type OkResult = {
    ok: boolean;
    error?: string;
};

export type ScaleStep = "normal" | "large" | "xlarge" | "xxlarge" | "xxxlarge";
export type UiSize = ScaleStep;
export type ButtonSpacing = "verysmall" | "small" | "medium" | "large" | "xlarge";

export type MainAchievementAction = "track" | "info";
export type TrackedAchievementAction = "untrack" | "info" | "editNote" | "reorder";

// Dolphin mapper
export type DolphinSystem = "gamecube" | "wii";
export type DolphinSystemFilter = "all" | "wii" | "gamecube";
export type WiiStyle = "wiimote_sideways" | "wiimote_nunchuk" | "classic";
export type ControllerType = "steamdeck" | "rogally" | "steamcontroller" | "xbox" | "xboxone" | "xbox360" | "powera" | "dualsense" | "ps4" | "switchpro" | "realwiimote";
export type FaceLayout = "standard" | "literal" | "swap_ab" | "swap_xy";
export type RumbleMotor = "both" | "left" | "right";

export type SidewaysDirections = "both" | "dpad" | "stick";

export type DolphinMapperMode = "map" | "edit" | "delete" | "reorder";

export type MappingPlayer = {
    controllerType: ControllerType;
    wireless: boolean;
    invertCamX?: boolean;
    invertCamY?: boolean;
    faceLayout?: FaceLayout;
    triggerSwap?: boolean;
    rumbleStrength?: number;
    rumbleMotor?: RumbleMotor;
    leftStickDeadzone?: number;
    rightStickDeadzone?: number;
    sidewaysDirections?: SidewaysDirections;
    irDeadzone?: number;
    irTotalYaw?: number;
    irTotalPitch?: number;
    irVerticalOffset?: number;
    irRelativeInput?: boolean;
    irAutoHide?: boolean;
};

export type DolphinMapping = {
    id: string;
    name: string;
    body: string;
    system: DolphinSystem;
    wiiStyle?: WiiStyle;
    balanceBoard?: boolean;
    players: MappingPlayer[];
    createdAt: number;
    updatedAt: number;
};

// SMB shares
export type SmbVersion = "auto" | "3.1.1" | "3.0" | "2.1" | "2.0" | "1.0";

export type SmbShareStatus = "mounted" | "idle" | "disabled" | "unreachable" | "error";

export type SmbShare = {
    id: string;
    slug: string;
    name: string;
    server: string;
    share: string;
    username: string;
    hasPassword: boolean;
    domain: string;
    vers: SmbVersion;
    softMount: boolean;
    createdAt: number;
    mountPath: string;
    status: SmbShareStatus;
    statusError?: string | null;
};

export type SmbSharePayload = {
    name?: string;
    server: string;
    share: string;
    username?: string;
    password?: string;
    clearPassword?: boolean;
    domain?: string;
    vers?: SmbVersion;
    softMount?: boolean;
};

type CheevoCheckFailReason = "unreadable" | "ambiguous" | "no_space" | "archive" | "encrypted" | "no_title_id" | "compressed" | "not_xbox";

// Cheevo Check
export type CheevoCheckRow = {
    system: string;
    systemId: number;
    file: string;
    path: string;
    gameId?: number;
    title?: string;
    imageIcon?: string;
    reason?: CheevoCheckFailReason;
    raHash?: string;
    innerName?: string;
};

export type CheevoCheckGame = {
    system: string;
    systemId: number;
    gameId: number;
    title: string;
    achievements: number;
    imageIcon?: string;
    files?: CheevoCheckRow[];
};

export type CheevoCheckListKind =
    | "supported"
    | "noAchievements"
    | "unsupported"
    | "failed"
    | "archiveMismatch"
    | CheevoCheckVerifyBucket;

export type CheevoCheckVerifyBucket =
    | "verified"
    | "raFull"
    | "raPartial"
    | "mismatch"
    | "unrecognised"
    | "unverifiable";

type CheevoCheckVerifyReason =
    | "read_failed"
    | "chd_extract_failed"
    | "chd_no_match"
    | "trimmed"
    | "no_reference"
    | "no_single_rom"
    | "no_space"
    | "no_tool"
    | "signature"
    | "discs_off"
    | "carts_off"
    | "rebuilt"
    | "cut_short";

export type CheevoCheckVerifySpeed = "full" | "balanced" | "gentle";

export type CheevoCheckVerifyRow = {
    system: string;
    systemId: number;
    file: string;
    path: string;
    size: number;
    bucket: CheevoCheckVerifyBucket;
    crc?: string;
    datCrc?: string;
    matchedName?: string;
    trackOnly?: boolean;
    reason?: CheevoCheckVerifyReason;
    trimmed?: boolean;
    headerDiff?: boolean;
    raRecognised?: boolean;
    problems?: string[];
    selfCheck?: "passed" | "failed";
    selfCheckCount?: number;
};

export type CheevoCheckVerifyResults = {
    verifiedAt: number;
    scanned: number;
    verified: CheevoCheckVerifyRow[];
    raFull: CheevoCheckVerifyRow[];
    raPartial: CheevoCheckVerifyRow[];
    mismatch: CheevoCheckVerifyRow[];
    unrecognised: CheevoCheckVerifyRow[];
    unverifiable: CheevoCheckVerifyRow[];
};

export type CheevoCheckBrowseRow = {
    key: string;
    system: string;
    systemId: number;
    title: string;
    detail: string;
    note: string;
    gameId: number;
    imageIcon: string;
    searchTitle: string;
    extra?: string[];
    tags?: string[];
};

export type CheevoCheckResults = {
    root: string;
    offline: boolean;
    completedAt: number;
    dataBuiltAt: number;
    missingConsoles: string[];
    scanned: number;
    supported: number;
    supportedGames: CheevoCheckGame[];
    skippedDolphin: number;
    unsupported: CheevoCheckRow[];
    noAchievements: CheevoCheckRow[];
    failed: CheevoCheckRow[];
};

export type CheevoCheckScanProgress = {
    phase: "walk" | "fetch" | "hash" | "verify" | "download";
    done: number;
    total: number;
};

export type CheevoCheckState = {
    running: boolean;
    scheduled: boolean;
    error: string | null;
    progress: CheevoCheckScanProgress | null;
    hasherProblem: "no_hasher" | "hasher_broken" | null;
    results: CheevoCheckResults | null;
    verifyResults: CheevoCheckVerifyResults | null;
    dataAvailable: boolean;
    dataBuiltAt: number;
    dataConsoles: number;
    hasLocalHashCache: boolean;
    startDir: string;
    startDirKnown: boolean;
    dolphinInstalled: boolean;
    esDe: EsDeLink;
};

export type EsDeInfo = {
    summary: string;
    developer: string;
    publisher: string;
    genre: string;
    players: string;
    released: string;
    releasedAtGranularity: string;
};

export type OwnInfoField = "title" | "summary" | "developer" | "publisher" | "genre" | "released" | "players";

export type PictureSlot = "icon" | "ingame" | "boxart";

export type PictureSource = "file" | "steamgriddb" | "google";

export type OwnGameInfo = {
    ok: boolean;
    error?: string;
    title: string;
    typed: Partial<Record<OwnInfoField, string>>;
    pictures: Record<PictureSlot, string | null>;
    discs: boolean;
    regrouping: boolean;
};

export type EsDeLink = {
    linked: boolean;
    folder: string;
    frontEnd: boolean;
};

type CheevoCheckFolderSource = "folder" | "override" | "guess" | "types" | "unsure" | "unsupported" | "skip";

export type CheevoCheckFolderAnswer = {
    source: CheevoCheckFolderSource;
    consoleId: number;
    name: string;
    noData: boolean;
};

export type CheevoCheckFolderRow = CheevoCheckFolderAnswer & {
    path: string;
    label: string;
    auto: CheevoCheckFolderAnswer | null;
    guess: { consoleId: number; name: string }[];
    files: number;
    extensions: string[];
};

export type CheevoCheckSystem = {
    consoleId: number;
    name: string;
    folders: string[];
};

export type CheevoCheckPreviewProgress = {
    done: number;
    total: number;
    files: number;
    folders: number;
    running: boolean;
};

export type CheevoCheckFolderChoice = { consoleId: number } | { skip: true } | null;

// Path picker
export type DirectorySort = "name_asc" | "name_desc" | "modified_desc" | "modified_asc";

export type DirectoryEntry = {
    name: string;
    realpath: string;
    isDir: boolean;
    isHidden: boolean;
    size: number;
    modified: number;
};

export type DirectoryListing = {
    ok: boolean;
    error?: string;
    path: string;
    realpath: string;
    parent: string | null;
    entries: DirectoryEntry[];
    total: number;
};

export type MountEntry = {
    name: string;
    path: string;
    kind: "sd" | "drive" | "share";
    ready: boolean;
};

// File Watcher
export type FileWatcherSpeed = "full" | "balanced" | "gentle";

export type FileWatcherRoot = {
    id: number;
    path: string;
    label: string;
    excludes: string[];
    addedAt: number;
};

export type FileWatcherSchedule = {
    enabled: boolean;
    everyWeeks: number;
    weekday: number;
    hour: number;
    minute: number;
    anchorAt: number;
};

export type FileWatcherWindow = {
    enabled: boolean;
    blockFrom: [number, number];
    blockTo: [number, number];
};

export type FileWatcherFindingBucket =
    | "corrupted"
    | "unreadable"
    | "replaced"
    | "missing"
    | "added"
    | "verified"
    | "skipped";

export type FileWatcherBucket = FileWatcherFindingBucket | "excluded";

export type FileWatcherFinding = {
    rootId: number;
    relPath: string;
    bucket: FileWatcherBucket;
    oldSha: string | null;
    newSha: string | null;
    oldSize: number | null;
    newSize: number | null;
    oldMtimeNs: number | null;
    newMtimeNs: number | null;
};

export type FileWatcherExcludedRow = {
    rootId: number;
    relPath: string;
    isDir: boolean;
    rule: string;
};

export type FileWatcherListRow = FileWatcherFinding | FileWatcherExcludedRow;

export type FileWatcherSkippedRoot = {
    rootId: number;
    reason: string;
    fileCount: number;
    lastOkAt: number;
};

type FileWatcherWaitReason = "window" | "game" | "batterySaver" | "startup";

export type FileWatcherPass = {
    active: boolean;
    waitingFor: FileWatcherWaitReason | null;
    origin: "manual" | "schedule";
    phase: "enumerate" | "hash";
    doneFiles: number;
    totalFiles: number;
    doneBytes: number;
    totalBytes: number;
    currentRoot: string;
    etaSeconds: number | null;
};

type FileWatcherRootStats = Record<string, { files: number; lastVerified: number }>;

export type FileWatcherState = {
    roots: FileWatcherRoot[];
    schedule: FileWatcherSchedule;
    window: FileWatcherWindow;
    lastCompletedAt: number;
    nextDueAt: number;
    counts: Record<FileWatcherFindingBucket, number>;
    hasReport: boolean;
    skipped: FileWatcherSkippedRoot[];
    rootStats: FileWatcherRootStats;
    excludedTotal: number;
    startDir: string;
    pass: FileWatcherPass | null;
};

// Dolphin responses
export type DolphinMappingInput = {
    id?: string;
    name: string;
    body: string;
    system: DolphinSystem;
    wiiStyle?: WiiStyle;
    balanceBoard?: boolean;
    players: MappingPlayer[];
};

export type LoadDolphinMappingsResponse = {
    schemaVersion: number;
    mappings: DolphinMapping[];
    collapsedTags: string[];
    dolphinBluetoothPassthrough: boolean;
    passthroughSupported: boolean;
};
export type DolphinMappingResponse = {
    ok: boolean;
    error?: string;
    mapping?: DolphinMapping;
};
export type ReorderDolphinMappingsResponse = {
    ok: boolean;
    error?: string;
    mappings?: DolphinMapping[];
};
export type ApplyDolphinMappingResponse = {
    ok: boolean;
    error?: string;
    dolphinBluetoothPassthrough?: boolean;
    file?: string;
    targets?: { name: string; dir: string; file: string }[];
};

export type DeckControllerStatus = {
    present: boolean;
    disabled: boolean;
};
export type SteamControllerSlot = {
    slot: number;
    name: string;
    vid: string;
    pid: string;
    handle: string;
    type: string;
    mapperType: ControllerType | null;
};
export type SetDeckControllerResponse = {
    ok: boolean;
    error?: string;
    detail?: string;
    status: DeckControllerStatus;
};

// Filters and sorts
export type PlayersNearYouTapMode = "profile" | "achievement" | "game";

export type PlayersNearYouMode = "classic" | "enhanced" | "recent" | "off";

export type TrackedSetAButtonMode = "info" | "editNote" | "reorder";

export type ReorderDirection = "up" | "down" | "top" | "bottom";
export type MainAchievementFilter = "all" | "locked" | "unlocked-hardcore" | "unlocked-softcore" | "missable";
export type AchievementSort =
    | "upNext"
    | "absolute"
    | "mostPoints"
    | "fewestPoints"
    | "rarest"
    | "mostCommon";

export type TrackedAchievementSort =
    | "upNext"
    | "manual"
    | "mostPoints"
    | "fewestPoints"
    | "rarest"
    | "mostCommon";

export type FollowedRankingMetric = "hardcorePoints" | "softcorePoints" | "retroPoints" | "retroRatio";

// Routing
export type ViewKey =
    | "achievements"
    | "tracked"
    | "social"
    | "friendGame"
    | "friendAllGames"
    | "friendCompare"
    | "leaderboards"
    | "leaderboardDetail"
    | "unlockHistory"
    | "badges"
    | "about"
    | "options"
    | "comparePicker"
    | "gameNotes"
    | "gameOverview"
    | "achievementOverview"
    | "wantToPlay"
    | "followedRanking"
    | "trackedSets"
    | "trackedSetOpen"
    | "utils"
    | "dolphinMapper"
    | "smbShares"
    | "cheevoCheck"
    | "fileWatcher"
    | "memories"
    | "memoriesTransfer"
    | "dataTransfer"
    | "offlineHotspot"
    | "emulators"
    | "multiplayer"
    | "qamGuard"
    | "guides"
    | "eventViewer"
    | "milestones"
    | "activity";

// Guides
export type GuidesSubView = "list" | "reader" | "search";
export type GuideKind = "formatted" | "plaintext";

export type GuidesMapping = {
    platformSlug: string;
    gameUrl: string;
    productName: string;
};

export type GuideBookmark = {
    id: string;
    name: string;
    page: number;
    anchor: string;
    scroll: number;
    createdAt: number;
};

export type GuideUserData = {
    title: string;
    author: string;
    type: string;
    version: string;
    gameUrl: string;
    lastOpenedAt: number;
    lastPage: number;
    lastAnchor: string;
    lastScroll: number;
    pageCount: number;
    kind: GuideKind;
    updatedAt: number;
    bookmarks: GuideBookmark[];
};

export type GameGuidesRecord = {
    gameId: number;
    schemaVersion: number;
    gamefaqs: GuidesMapping | null;
    guides: Record<string, GuideUserData>;
    typeFilter: string;
};

// Page sub-views
export type AchievementListMode = "main" | "friend" | "tracked" | "overview";
export type FriendAchievementFilter = "all" | "locked" | "unlocked-hardcore" | "unlocked-softcore" | "missable";
export type FriendGameSource = "recentGames" | "allGames";
export type FriendGameSelectionMode = "auto" | "explicit";
export type NowPlayingCompareFilter = "all" | "onlyYou" | "onlyThem" | "shared";
export type NowPlayingSubView = "activity" | "comments" | "compare";

export type NowPlayingProps = {
    currentPayload: Payload | null;
    runningGameId?: number | null;
    showIcons: boolean;
    blockPadding: number;
    compareFriendUsername: string | null;
    compareFriendRow: FriendRow | null;
    compareFilter: NowPlayingCompareFilter;
    compareLoading: boolean;
    compareError: string | null;
    comparePayload: FriendGamePayload | null;
    subView: NowPlayingSubView;
    onOpenComparePicker: () => void;
    onChangeCompareFilter: (filter: NowPlayingCompareFilter) => void;
    onAchievementClick?: (achievement: AchievementRow) => void | Promise<void>;
    onActivityClick?: (event: SocialActivityEvent) => void | Promise<void>;
    onRetryCompareData: () => void;
    comments: GameComment[];
    commentsLoading: boolean;
    commentsLoadingMore: boolean;
    commentsError: string | null;
    commentsHasMore: boolean;
    commentsSort: "newest" | "oldest";
    commentsNeedsSettings: boolean;
    commentsLoaded: boolean;
    onChangeCommentsSort: (sort: "newest" | "oldest") => void;
    onLoadMoreComments: () => void | Promise<void>;
    onCommentClick: (comment: AotwComment | GameComment) => void | Promise<void>;
    onPostComment: () => void | Promise<void>;
    showRetroPoints: boolean;
};

export type NewsEventsSubView = "news" | "events" | "newSets";
export type NewSetsFilter = "new" | "revision";
export type AotwSubView = "unlocks" | "comments";
export type GameOverviewSubView = "achievements" | "comments" | "hashes";
export type FriendProfileSubView = "game" | "wall";
export type MainAchievementsTab = "achievements" | "activity" | "comments" | "compare";
export type GameOverviewSource = "newsEvents" | "main" | "socialActivity" | "mainNowPlaying" | "friend" | "badges" | "wantToPlay" | "trackedSet" | "subscribedDiscussions" | "search" | "cheevoCheck" | "eventViewer" | "activity";

export type GameOverviewIdentity = {
    gameId: number;
    source: GameOverviewSource;
    viewedUsername: string | null;
    viewedUserRef: string | null;
    subView: GameOverviewSubView;
};

export type AOSource =
    | "main"
    | "tracked"
    | "gameOverview"
    | "newsEvents"
    | "socialActivity"
    | "mainNowPlaying"
    | "friend"
    | "unlockHistory"
    | "notification"
    | "subscribedDiscussions"
    | "external"
    | "eventViewer"
    | "activity";

export type AchievementOverviewSnapshot = {
    id: number;
    title: string;
    description: string;
    points: number;
    badgeName: string;
    imageIcon: string | null;
    isLocked: boolean;
    dateEarned: string | null;
    dateEarnedHardcore?: string | null;
};

// Display enums
export type AchievementStyle = "centered" | "left";

export type HeaderStyle = "typed" | "capitalized";

export type ControllerGlyphStyle = "auto" | "deck" | "steamcontroller" | "xbox" | "playstation" | "nintendo" | "universal";

export type BadgeFilter = "all" | "mastered" | "beaten" | "event" | "other";

export type AllGamesLetterRangeKey = "numbers" | "a-f" | "g-l" | "m-r" | "s-u" | "v-z";

export type AllGamesStatusFilter =
    | "all"
    | "mastered"
    | "completed"
    | "beaten-hardcore"
    | "beaten-softcore"
    | "unfinished";

export type TrackedSetFilter = "all" | "completed" | "incomplete";

export type LeaderboardAudience = "all" | "friends";

export type TrackedColor =
    | "default"
    | "red"
    | "orange"
    | "amber"
    | "green"
    | "teal"
    | "cyan"
    | "purple"
    | "pink"
    | "white";

export type SocialView = "friends" | "favorites" | "activity" | "subscribedDiscussions" | "newsEvents";

export type BadgesSortOrder = "oldest" | "newest";

export type SocialEntryDefault = SocialView | "lastUsed";

export type ActivityCardAction = "profile" | "achievement" | "game";

// Options and shortcuts
export type OptionsTab = "system" | "gui" | "social" | "cache" | "advanced";

export type ScalePreset = "portable" | "bigScreen" | "bigText";

export type QuickMenuShortcut =
    | "dolphinMapper"
    | "cheevoCheck"
    | "smbShares"
    | "fileWatcher"
    | "stormbreaker"
    | "memories"
    | "calculator"
    | "browser"
    | "socialActivity"
    | "playTogether"
    | "mapShortcuts"
    | "visitRa"
    | "uiDefault"
    | "uiCompact";

export type BrowserHistoryRetention = "off" | "7" | "30" | "forever";

export type BrowserSearchEngine = "google" | "brave" | "duckduckgo" | "youtube" | "retroachievements" | "custom";

export type BrowserNewTabPage = "google" | "brave" | "duckduckgo" | "retroachievements" | "custom";

export type ShortcutButton =
    | "menu" | "view" | "l3" | "r3" | "l4" | "l5" | "r4" | "r5"
    | "menuUp" | "menuDown" | "menuLeft" | "menuRight" | "menuL1" | "menuR1" | "menuL3" | "menuR3"
    | "l4Long" | "l5Long" | "r4Long" | "r5Long";

export type ShortcutAction =
    | "none"
    | "notifications"
    | "pageUp"
    | "home"
    | "currentGuide"
    | "search"
    | "profile"
    | "socialhub"
    | "news"
    | "aotw"
    | "events"
    | "newsets"
    | "subscribeddiscussions"
    | "savedcomments"
    | "trackedsets"
    | "milestones"
    | "utilities"
    | "useraccounts"
    | "options"
    | "mapShortcuts"
    | "about"
    | "refresh"
    | "dolphinMapper"
    | "cheevoCheck"
    | "smbShares"
    | "fileWatcher"
    | "stormbreaker"
    | "memories"
    | "lastMemory"
    | "calculator"
    | "browser"
    | "socialActivity"
    | "playTogether"
    | "visitRa"
    | "snapshot"
    | "nightMode"
    | "doNotDisturb"
    | "batterySaver"
    | "darkenScreen"
    | "mouseKeyboardMode"
    | "cycleUiScale"
    | "pushToTalk"
    | "voiceMute";

export type TrackedTab = "thisGame" | "otherGames" | "addAllMissable" | "applyTag" | "clear";

export type CacheClearGroup = "gameData" | "friendGamePayloads" | "friends" | "images" | "awardIcons" | "socialActivity" | "gameActivity" | "playersNearYou" | "gamesList" | "awardsList" | "wantToPlayList" | "setsList" | "leaderboards" | "cheevoCheckResults" | "pickedGameFiles" | "cheevoCheckHashes" | "cheevoCheckRaData" | "events";

// Notifications
export type NotificationType =
    | "noteReminder"
    | "trackedSet"
    | "commentTracker"
    | "wall"
    | "system"
    | "tracked"
    | "social"
    | "nearYou"
    | "milestones"
    | "debug";

export type NotificationKind = "info" | "actionable";

export type NotificationIconSource = "game" | "achievement" | "avatar" | "setMosaic" | "system" | "none";

type NotificationSource = "notifications";

type NotificationNavTarget = {
    view: "gameNotes" | "trackedSetOpen" | "gameOverview" | "achievementOverview" | "cheevoCheck" | "fileWatcher" | "memoriesTransfer" | "dataTransfer" | "offlineHotspot" | "multiplayer" | "changelog" | "message" | "external" | "milestones" | "patch" | "promotion" | "demotion";
    gameId?: number | null;
    achievementId?: number | null;
    noteId?: string | null;
    setId?: string | null;
    url?: string | null;
    tab?: string | null;
    land?: string | null;
    milestoneId?: string | null;
    quest?: QuestPeriod | null;
    rank?: number | null;
};

export type CheevoNotification = {
    id: string;
    type: NotificationType;
    kind: NotificationKind;
    createdAt: number;
    title: string;
    body: string;
    iconSource: NotificationIconSource;
    iconGameId: number | null;
    iconImageIcon: string | null;
    target: NotificationNavTarget | null;
    source: NotificationSource | null;
    meta: Record<string, unknown> | null;
};

export type FreezeIncident =
    | {
        id: string;
        kind: "prevented";
        at: number;
        changes: number;
        spanMs: number;
        afterHiding: number;
        lastChangeMs: number;
        endedBy: "quiet" | "cap";
        viewShown: boolean;
        hiddenMs: number;
        game: string;
    }
    | {
        id: string;
        kind: "recovered";
        at: number;
        silenceS: number;
        score: number;
        confirmations: Array<"fresh" | "cpu" | "memory" | "focus">;
        busiestCores: number;
        rssGrowthMb: number;
        killed: number;
        verdict: string | null;
        capture: string | null;
        pausedAfter: boolean;
        backAfterS: number | null;
    }
    | {
        id: string;
        kind: "manual";
        at: number;
        controller: string;
        killed: number;
        capture: string | null;
    };

export type StormBrokenRecord = {
    changes: number;
    spanMs: number;
    afterHiding: number;
    lastChangeMs: number;
    endedBy: "quiet" | "cap";
    viewShown: boolean;
    hiddenMs: number;
    game: string;
};

export type FreezeIncidentTotals = {
    prevented: number;
    recovered: number;
    manual: number;
};

export type NotificationsPayload = {
    notifications: CheevoNotification[];
    lastSeenAt: number;
};

export type ArchivedNotification = CheevoNotification & {
    archivedAt: number;
};

export type ArchiveBucket =
    | "all"
    | "unlocks"
    | "commentPosts"
    | "system"
    | "reminders"
    | "masteryGoals"
    | "milestones";

export type ArchiveSort =
    | "archivedDesc"
    | "archivedAsc"
    | "createdDesc"
    | "createdAsc";

// Updates and accounts
export type UpdateStatusResponse = {
    ok: boolean;
    installedVersion: string;
    latestVersion: string;
    updateAvailable: boolean;
    patchNotesUrl: string;
    installUrl: string;
    publishedAt: string;
    lastCheckedAt: number;
    error: string | null;
};

export type SavedUser = {
    username: string;
    hasApiKey: boolean;
    lastSignedInAt: number;
    hasConnectToken: boolean;
    hardcore: boolean;
};

// Settings response
export type SettingsResponse = {
    username: string;
    activeUlid: string;
    hasApiKey: boolean;
    autoRefresh: boolean;
    showIcons: boolean;
    deferModalCleanup: boolean;
    backButtonsGlobal: boolean;
    browserSnapshot: boolean;
    backButtonShortPressMs: number;
    backButtonLongPressMs: number;
    mpFriendsEnabled: boolean;
    mpShowOnline: boolean;
    mpSuggestFriends: boolean;
    mpSubscribeRooms: MpSubscribeRooms;
    mpShortcutFallback: boolean;
    mpInputProfile: boolean;
    mpVoicePushToTalk: boolean;
    mpStreamSlowConnection: boolean;
    mpStreamFull4k: boolean;
    mpStreamOverlay: boolean;
    mpStreamVsync: boolean;
    mpStreamFramePacing: boolean;
    mpChatToastsInGame: boolean;
    mpSteadyWifi: boolean;
    steadyWifiScans: boolean;
    steadyWifiPower: boolean;
    steadyWifiPcie: boolean;
    steadyWifiDriver: boolean;
    steadyWifiBuffers: boolean;
    steadyWifiLock: boolean;
    steadyWifiBand: boolean;
    steadyWifiWatchdog: boolean;
    steadyWifiWake: boolean;
    steadyWifiStreamTimeout: boolean;
    mpStreamScreenWarningOff: boolean;
    mpUnreadyStartWarningOff: boolean;
    hotspotIntroOff: boolean;
    hotspotDedicated: boolean;
    mpVoicePttToggle: boolean;
    mpVoiceSensitivity: number;
    playShortcutFallback: boolean;
    playBackups: boolean;
    playTogetherBackups: boolean;
    lobbyServer: string;
    automaticRecovery: boolean;
    recoveryButtonCombo: boolean;
    recoveryLogs: boolean;
    stormbreaker: boolean;
    catchClosedStorms: boolean;
    legacyCommentsLoading: boolean;
    showAllAchievements: boolean;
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
    doNotDisturb: boolean;
    doNotDisturbDisablesDot: boolean;
    doNotDisturbDisablesToast: boolean;
    nightMode: boolean;
    nightModeBrightness: number;
    batterySaver: boolean;
    batterySaverDisablesSocialActivity: boolean;
    batterySaverDisablesComments: boolean;
    batterySaverDisablesFriendAvatars: boolean;
    batterySaverDisablesPlayersNearYou: boolean;
    batterySaverDisablesTrackedSets: boolean;
    batterySaverDisablesFileWatcher: boolean;
    batterySaverDisablesMemories: boolean;
    batterySaverDisablesMilestones: boolean;
    batterySaverDisablesEzFriends: boolean;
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
    notifyDebugEnabled: boolean;
    notifyDebugToast: boolean;
    legacyAchievementLinks: boolean;
    legacyGameLinks: boolean;
    autoPurgeService: boolean;
    debugLogging: boolean;
    injectEmulatorLogin: boolean;
    showDeveloperOptions: boolean;
    ipcSlowThresholdMs: number;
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
    playersNearYouTapMode: PlayersNearYouTapMode;
    playersNearYouCollapsed: boolean;
    richPresenceExpanded: boolean;
    dolphinAdvancedCollapsed: boolean;
    dolphinPadOrderCollapsed: boolean;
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
    favoriteFriends: string[];
    lastSocialView: SocialView;
    badgesSortOrder: BadgesSortOrder;
    lastConsoleId: number;
    socialEntryDefault: SocialEntryDefault;
    savedCommentsPrefs: SavedCommentsPrefs;
    activityCardAction: ActivityCardAction;
    friendFeedCardAction: ActivityCardAction;
    socialHubCardAction: ActivityCardAction;
    defaultNoteColor: NoteColor;
    lastOptionsTab: OptionsTab;
    lastTrackedTab: TrackedTab;
    rememberLastPage: boolean;
    uiSize: ScaleStep;
    achievementTextScale: ScaleStep;
    commentsTextScale: ScaleStep;
    textScale: ScaleStep;
    titleScale: ScaleStep;
    headerScale: ScaleStep;
    bannerScale: ScaleStep;
    modalScale: ScaleStep;
    isSteamMachine?: boolean;
    wifiDriver?: string;
    gameMode?: boolean;
    largeViewportBonusEnabled: boolean;
    largeViewportBonus: number;
    qamReturnDelayMs: number;
    guideZoom: number;
    guideModalZoom: number;
    textViewerZoom: number;
    pinLatestGuides: boolean;
    keepGuidesOffline: boolean;
    topPadding: number;
    blockPadding: number;
    buttonSpacing: ButtonSpacing;
    mouseKeyboardMode: boolean;
    controllerGlyphStyle: ControllerGlyphStyle;
    coloredGlyphs: boolean;
    showAButtonMode: boolean;
    showAButtonModeTracked: boolean;
    showAButtonModeEvents: boolean;
    gameNotesAButtonMode: GameNoteAButtonMode;
    showSocialHubButton: boolean;
    showTrackedSetsButton: boolean;
    putUpdaterOnDesktop: boolean;
    showOptionsButton: boolean;
    showEventsButton: boolean;
    hiddenGameButtons: HideableGameButton[];
    optionsCollapsedSections: string[];
    showMilestonesButton: boolean;
    showMilestones: boolean;
    quickMenuShortcuts: QuickMenuShortcut[];
    shortcutBindings: Record<ShortcutButton, ShortcutAction>;
    lastScalePreset: ScalePreset;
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
    trackedColor: TrackedColor;
    trackedHeaderStyle: HeaderStyle;
    notesHeaderStyle: HeaderStyle;
    generalHeaderStyle: HeaderStyle;
    trackedEventsHeaderStyle: HeaderStyle;
    milestonesHeaderStyle: HeaderStyle;
    optionsHeaderStyle: HeaderStyle;
    mainAchievementFilter: MainAchievementFilter;
    mainAchievementSort: AchievementSort;
    gameOverviewAchievementFilter: MainAchievementFilter;
    gameOverviewAchievementSort: AchievementSort;
    mainAchievementAction: MainAchievementAction;
    trackedAchievementAction: TrackedAchievementAction;
    eventsClickAction: EventsClickAction;
    trackedEventsClickAction: TrackedEventsClickAction;
    dolphinMapperMode: DolphinMapperMode;
    dolphinSystemFilter: DolphinSystemFilter;
    dolphinBluetoothPassthrough: boolean;
    dolphinContinuousScanning: boolean;
    dolphinBalanceBoard: boolean;
    cheevoCheckCacheHashes: boolean;
    cheevoCheckExtractToRam: boolean;
    cheevoCheckVerifyHashes: boolean;
    cheevoCheckVerifySpeed: CheevoCheckVerifySpeed;
    cheevoCheckScanCollapsed: boolean;
    cheevoCheckResultsCollapsed: boolean;
    cheevoCheckVerifyCollapsed: boolean;
    cheevoCheckOptionsCollapsed: boolean;
    cheevoCheckSkipDiscVerify: boolean;
    cheevoCheckSkipCartVerify: boolean;
    libraryBadge: boolean;
    memoriesAutoCapture: boolean;
    memoriesDeleteSource: boolean;
    memoriesPerPage: number;
    memoriesVideo: boolean;
    memoriesVideoPath: string;
    memoriesRemux: boolean;
    memoriesMuted: boolean;
    memoriesShareQuality: MemoriesShareQuality;
    memoriesEncodePriority: MemoriesEncodePriority;
    memoriesShareCredit: boolean;
    memoriesShareStampName: boolean;
    memoriesShareStampBadge: boolean;
    memoriesDeleteSteamClip: boolean;
    linksOpenInWebBrowser: boolean;
    fileWatcherSpeed: FileWatcherSpeed;
    fileWatcherRunDuringGames: boolean;
    trackedSetAButtonMode: TrackedSetAButtonMode;
    trackedAchievementSort: TrackedAchievementSort;
    friendAchievementFilter: FriendAchievementFilter;
    friendAchievementSort: AchievementSort;
    friendShowAllAchievements: boolean;
    trackedSetsAutoCheck: boolean;
    trackedSetsServiceEnabled: boolean;
    trackedSetsKeepGamesFresh: boolean;
    trackedSetsRefreshMinutes: number;
    milestonesServiceEnabled: boolean;
    milestonesTickMinutes: number;
    activityCacheMonths: number;
    trackedSetsSelectorSort: TrackedSetSelectorSort;
    milestonesSort: MilestonesSort;
    trackedSetsSelectorFilter: TrackedSetFilter;
    language: LanguageCode;
    viewedIntro: boolean;
    users: SavedUser[];
};

export type InjectResult = {
    ok: boolean;
    results: {
        emulator: "RetroArch" | "Dolphin" | "PCSX2";
        outcome: "written" | "skipped-not-found" | "error";
        detail?: string;
    }[];
};

export type SwitchUserResult =
    | {
          ok: false;
          error?: string;
          emulators?: string[];
      }
    | ({
          ok: true;
          credentialsRejected?: boolean;
          inject?: InjectResult | null;
      } & SettingsResponse);

// Achievements and payload
export type AchievementRow = {
    badgeUrl?: string | null;
    id: number;
    title: string;
    description: string;
    points: number;
    trueRatio: number;
    badgeName: string;
    displayOrder: number;
    type?: string | null;
    dateEarned?: string | null;
    dateEarnedHardcore?: string | null;
    measured: boolean;
    measuredProgress?: string | null;
    measuredPercent?: number | null;
    numAwarded: number;
    numAwardedHardcore: number;
};

export type GameSetRow = {
    gameId: number;
    title: string;
    label: string | null;
    imageIcon: string;
    achievements: number;
    isCore: boolean;
};

export type Payload = {
    gameId: number | null;
    title: string | null;
    consoleName: string | null;
    developer?: string | null;
    publisher?: string | null;
    genre?: string | null;
    released?: string | null;
    releasedAtGranularity?: string | null;
    players?: string | null;
    summary?: string | null;
    imageIcon?: string | null;
    imageIngame?: string | null;
    imageBoxArt?: string | null;
    status?: string | null;
    numAchievements: number;
    numAwardedToUser: number;
    numAwardedToUserHardcore?: number;
    highestAwardKind?: string | null;
    userCompletion?: string | null;
    userCompletionHardcore?: string | null;
    numDistinctPlayers?: number | null;
    numDistinctPlayersCasual?: number | null;
    numDistinctPlayersHardcore?: number | null;
    achievements: AchievementRow[];
    tags?: string[];
};

// Friends and games
export type FriendRecentGame = {
    gameId: number;
    title: string;
    consoleName?: string | null;
    imageIcon?: string | null;
    lastPlayed?: string | null;
};

export type FriendRow = {
    username: string;
    ulid?: string | null;
    avatarUrl?: string | null;
    avatarDataUri?: string | null;
    avatarCachedAt?: number | null;
    richPresence?: string | null;
    lastGameId?: number | null;
    lastGameTitle?: string | null;
    points?: number;
    pointsSoftcore?: number;
    totalTruePoints?: number;
    isFollowingMe?: boolean;
    isSelf?: boolean;
    statusText?: string | null;
    recentGames?: FriendRecentGame[];
};

export type FriendAllGameRow = {
    gameId: number;
    title: string;
    consoleId?: number | null;
    consoleName?: string | null;
    imageIcon?: string | null;
    maxPossible?: number;
    numAwarded?: number;
    numAwardedHardcore?: number;
    highestAwardKind?: string | null;
    highestAwardDate?: string | null;
};

export type FriendAllGamesPayload = {
    friendUsername: string;
    offset: number;
    count: number;
    total: number;
    results: FriendAllGameRow[];
    refreshedAt?: number | null;
};

export type WantToPlayRow = {
    gameId: number;
    title: string;
    consoleName?: string | null;
    imageIcon?: string | null;
    pointsTotal?: number;
    achievementsPublished?: number;
    numAwarded?: number;
    maxPossible?: number;
};

export type WantToPlayPayload = {
    username: string;
    offset: number;
    count: number;
    total: number;
    results: WantToPlayRow[];
    refreshedAt?: number | null;
};

type AwardType =
    | "Mastery/Completion"
    | "Game Beaten"
    | "Achievement Unlocks Yield"
    | "Achievement Points Yield"
    | "Patreon Supporter"
    | "Certified Legend";

export type UserAwardRow = {
    awardType: AwardType | string;
    awardData: number;
    awardDataExtra: number;
    title: string;
    consoleName?: string | null;
    imageIcon?: string | null;
    awardedAt?: string | null;
    displayOrder: number;
};

export type UserAwardsPayload = {
    username: string;
    results: UserAwardRow[];
    totalAwardsCount: number;
    hiddenAwardsCount: number;
    masteryAwardsCount: number;
    completionAwardsCount: number;
    beatenHardcoreAwardsCount: number;
    beatenSoftcoreAwardsCount: number;
    eventAwardsCount: number;
    siteAwardsCount: number;
    refreshedAt?: number | null;
};

export type UserAwardsResponse = RaPayloadResponse<UserAwardsPayload>;

export type FriendsPayload = {
    friends: FriendRow[];
    count: number;
    refreshedAt?: number | null;
};

export type FriendGamePayload = {
    friendUsername: string;
    ulid?: string | null;
    selectedGameId: number | null;
    selectedGameTitle?: string | null;
    recentGames: FriendRecentGame[];
    richPresence?: string | null;
    statusText?: string | null;
    points?: number | null;
    pointsSoftcore?: number | null;
    totalTruePoints?: number | null;
    memberSince?: string | null;
    motto?: string | null;
    isOnline?: boolean | null;
    presenceAt?: number | null;
    lastUnlockAt?: number | null;
    payload: Payload | null;
    refreshedAt?: number | null;
    selectedSetId?: number | null;
};

type UnlockHistoryRow = {
    achievementId: number;
    dateEarned?: string | null;
    hardcore?: boolean;
};

export type UnlockHistoryPayload = {
    gameId: number | null;
    minutes: number;
    count: number;
    refreshedAt?: number | null;
    results: UnlockHistoryRow[];
};

export type UnlockHistoryResponse = RaPayloadResponse<UnlockHistoryPayload>;


type SocialActivityKind = "achievementUnlocked" | "gameBeaten" | "gameMastered";

// Social activity
export type SocialActivityEvent = {
    id: string;
    username: string;
    ulid?: string | null;
    kind: SocialActivityKind;
    softWording?: boolean;
    gameId?: number | null;
    gameTitle?: string | null;
    achievementId?: number | null;
    achievementTitle?: string | null;
    achievementDescription?: string | null;
    achievementIcon?: string | null;
    points?: number | null;
    trueRatio?: number | null;
    hardcore?: boolean;
    timestamp?: string | null;
    discoveredAt: string;
    isFavorite: boolean;
};

export type SocialActivityResponse = {
    ok?: boolean;
    needsSettings?: boolean;
    error?: string;
    events: SocialActivityEvent[];
    refreshed: boolean;
    refreshSkipped?: boolean;
    skipReason?: string | null;
    refreshedFriends: number;
    checkedFriends?: number;
    newEvents?: number;
    cacheAgeSeconds?: number | null;
    cacheThresholdMinutes?: number;
    candidateNames?: string[];
};

export type PlayersNearYouItem = {
    id: string;
    ulid?: string | null;
    user: string;
    achievementId: number;
    achievementTitle: string;
    badgeName?: string | null;
    gameId?: number | null;
    gameTitle?: string | null;
    hardcoreMode?: boolean;
    dateAwarded?: string | null;
    discoveredAt?: string | null;
};

export type PlayersNearYouResponse = {
    error?: string;
    items: PlayersNearYouItem[];
    lastRefreshAt?: string | null;
    mode?: PlayersNearYouMode;
};

export type NowPlayingActivityResponse = {
    ok: boolean;
    error?: string;
    events: SocialActivityEvent[];
};

export type GameTickerEvent = {
    username: string;
    achievementTitle: string;
    achievementId?: number | null;
    gameId?: number | null;
    coreGameId?: number | null;
    occurredAt?: string | null;
    discoveredAt?: string | null;
};

export type GameTickerResponse = {
    ok: boolean;
    error?: string;
    event: GameTickerEvent | null;
};

export type SocialHubTickerEvent = {
    username: string;
    achievementTitle: string;
    achievementId?: number | null;
    achievementIcon?: string | null;
    achievementDescription?: string | null;
    points?: number | null;
    trueRatio?: number | null;
    hardcore?: boolean;
    gameId?: number | null;
    gameTitle?: string | null;
    occurredAt?: string | null;
    discoveredAt?: string | null;
};

export type SocialHubTickerResponse = {
    ok: boolean;
    error?: string;
    event: SocialHubTickerEvent | null;
};

// Response wrappers
export type CachedResponse = { payload: Payload | null };
export type CachedFriendsResponse = { payload: FriendsPayload | null; hasCache?: boolean };

export type RefreshResponse =
    | {
          needsSettings: true;
          error?: string;
          payload?: Payload | null;
          changed?: boolean;
      }
    | {
          needsSettings?: false;
          payload: Payload;
          error?: string;
          changed: boolean;
          richPresence?: string | null;
          setsLearned?: boolean;
          staleSets?: number[];
      };

export type FriendsRefreshResponse = RaPayloadResponse<FriendsPayload>;

export type FriendGameResponse = RaPayloadResponse<FriendGamePayload>;

export type FriendAllGamesResponse = RaPayloadResponse<FriendAllGamesPayload>;

export type GamesListCacheResult = {
    hit: boolean;
    payload?: FriendAllGamesPayload;
};

export type AwardsListCacheResult = {
    hit: boolean;
    payload?: UserAwardsPayload;
};

export type WantToPlayCacheResult = {
    hit: boolean;
    payload?: WantToPlayPayload;
};

export type WantToPlayResponse = RaPayloadResponse<WantToPlayPayload>;

export type FriendRowRefreshResponse = {
    needsSettings?: boolean;
    error?: string;
    row?: FriendRow | null;
    payload?: FriendsPayload | null;
};

type LeaderboardUserEntry = {
    user?: string | null;
    ulid?: string | null;
    score?: number | string | null;
    formattedScore?: string | null;
    rank?: number | null;
    dateUpdated?: string | null;
};

// Leaderboards
export type LeaderboardRow = {
    id: number;
    rankAsc: boolean;
    title: string;
    description: string;
    format?: string | null;
    state?: string | null;
};

export type GameLeaderboardsPayload = {
    gameId: number | null;
    count: number;
    total: number;
    refreshedAt?: number | null;
    results: LeaderboardRow[];
};

export type LeaderboardEntryRow = {
    rank: number;
    user: string;
    ulid?: string | null;
    score?: number | string | null;
    formattedScore?: string | null;
    dateSubmitted?: string | null;
};

export type LeaderboardEntriesPayload = {
    leaderboardId: number | null;
    count: number;
    total: number;
    refreshedAt?: number | null;
    results: LeaderboardEntryRow[];
};

export type GameLeaderboardsResponse = RaPayloadResponse<GameLeaderboardsPayload>;

type LeaderboardEntriesResponse = RaPayloadResponse<LeaderboardEntriesPayload>;

export type LeaderboardUserEntryPayload = {
    leaderboardId: number | null;
    userEntry?: LeaderboardUserEntry | null;
    refreshedAt?: number | null;
};

type LeaderboardUserEntryResponse = RaPayloadResponse<LeaderboardUserEntryPayload>;

export type LeaderboardDetailResponse = {
    needsSettings?: boolean;
    error?: string;
    entries?: LeaderboardEntriesResponse | null;
    userEntry?: LeaderboardUserEntryResponse | null;
};

// Tracked notes and sets
export type TrackedNotes = Record<string, string>;

export type NoteColor =
    | "default"
    | "green"
    | "amber"
    | "orange"
    | "red"
    | "pink"
    | "purple"
    | "blue"
    | "sky"
    | "cyan"
    | "teal"
    | "lime"
    | "gray"
    | "indigo"
    | "rose"
    | "fuchsia"
    | "violet"
    | "emerald"
    | "yellow"
    | "brown"
    | "slate"
    | "crimson"
    | "mint"
    | "coral"
    | "gold"
    | "steel";

type MemoryContextState = "pending" | "resolved";

type MemoryProgress = {
    unlocked: number;
    total: number;
    points: number;
};

type MemoryAchievementCard = {
    id: number;
    title: string;
    description: string;
    hardcore: boolean;
    trueRatio: number;
    badgeName: string;
    points: number;
    numAwarded: number;
    type: string;
    unlockedAt: number | null;
};

type MemoriesTransferState =
    | "idle"
    | "scanning"
    | "writing"
    | "validating"
    | "importing"
    | "finishing"
    | "connecting"
    | "preparing"
    | "receiving"
    | "sending"
    | "done"
    | "canceled"
    | "failed";

type MemoriesTransferDirection = "" | "export" | "import" | "send" | "receive";

export type NearbyPeer = {
    model: string;
    host: string;
    address: string;
};

export type NearbyDeviceRow = NearbyPeer & {
    id: string;
    memories: number;
    memoriesNoVideos: number;
    bytes: number;
    bytesNoVideos: number;
    includesVideo: boolean;
};

export type MemoriesTransferMode = "merge" | "replace";

export type DataKind = "all" | "tracked" | "notes" | "guides" | "events" | "milestones";

export type DataTransferMode = "merge" | "replace";

export type DataMilestonesSummary = {
    xp: number;
    claims: number;
    tier: string;
    step: number;
};

export type DataDeviceRow = NearbyPeer & {
    id: string;
    gameId: number | null;
    title: string | null;
    tracked: number | null;
    notes: number | null;
    guides: number | null;
    events: number | null;
    milestones: DataMilestonesSummary | null;
    sameVersion: boolean;
};

export type DataTransferSummary = {
    ok: boolean;
    gameId: number | null;
    title: string | null;
    tracked: number | null;
    notes: number | null;
    guides: number | null;
    events: number | null;
    milestones: DataMilestonesSummary | null;
};

type DataTransferState = "idle" | "connecting" | "receiving" | "saving" | "committing" | "done" | "canceled" | "failed";

export type DataTransferResult = {
    parts?: Partial<Record<DataKind, DataTransferResult>>;
    added?: number;
    updated?: number;
    skippedUnlocked?: number;
    skippedExisting?: number;
    replaced?: number;
    xp?: number;
    sourceCleared?: boolean;
};

export type DataTransferStatus = {
    ok: boolean;
    state: DataTransferState;
    direction: "" | "receive";
    kind: DataKind | "";
    mode: DataTransferMode | "";
    peer: NearbyPeer | null;
    error: string;
    result: DataTransferResult | null;
};

export type MemoriesExportCounts = {
    ok: boolean;
    games: number;
    memories: number;
};

export type MemoriesExportWeight = {
    ok: boolean;
    games: number;
    memories: number;
    memoriesNoVideos: number;
    clipMemories: number;
    missingPictures: number;
    clips: number;
    missingClips: number;
    missingOwnedClips: number;
    offlineClips: number;
    rootAvailable: boolean;
    bytes: number;
    bytesNoVideos: number;
};

export type MemoriesTransferStatus = {
    ok: boolean;
    state: MemoriesTransferState;
    direction: MemoriesTransferDirection;
    mode: string;
    error: string;
    copied: number;
    records: number;
    totalRecords: number;
    bytes: number;
    totalBytes: number;
    target: string;
    peer: NearbyPeer | null;
    stashed: boolean;
    captureTurnedOn: boolean;
};

export type MemoryBundleRow = {
    path: string;
    name: string;
    sizeBytes: number;
    createdAt: number;
    appVersion: string;
    ulid: string;
    total: number;
    videos: number;
    games: number;
    includesVideo: boolean;
};

type MemoriesVideoMoveState =
    | "idle"
    | "checking"
    | "copying"
    | "verifying"
    | "finishing"
    | "done"
    | "canceled"
    | "failed";

export type MemoriesVideoMoveStatus = {
    ok: boolean;
    state: MemoriesVideoMoveState;
    error: string;
    copied: number;
    files: number;
    bytes: number;
    totalBytes: number;
    target: string;
    picked: string;
    root: string;
    rootAvailable: boolean;
};

type MemoryVideo = {
    clipId: string;
    sessionId: string;
    path: string;
    startMs: number;
    durationMs: number;
    sizeBytes: number;
    kind: "mp4" | "dash";
};

export type MemoriesShareQuality = "medium" | "high" | "best";
export type MemoriesEncodePriority = "low" | "normal";

export type MemoryBookmark = {
    id: string;
    mediaTime: number;
    name: string;
    createdAt: number;
};

export type MemoryRecord = {
    id: string;
    gameId: number;
    path: string;
    video: MemoryVideo | null;
    capturedAt: number;
    updatedAt: number;
    taggedAt?: number;
    appid: number;
    gameTitle: string;
    source: string;
    caption: string;
    tag: string | null;
    color: NoteColor;
    contextState: MemoryContextState;
    progress: MemoryProgress | null;
    achievements: MemoryAchievementCard[];
    achievementCount: number;
    bookmarks: MemoryBookmark[];
};

export type MemoryGameRow = {
    gameId: number;
    gameTitle: string;
    consoleName: string;
    imageIcon: string;
    count: number;
};

export type MemoryTagRow = {
    tag: string;
    count: number;
    lastUsed: number;
};

export type MemoryDateOrder = "desc" | "asc";

export type MemoryTagSort = "recent" | "alpha";

export type MemoryViewPrefs = {
    gridColumns: number;
    dateOrder: MemoryDateOrder;
    lastGameId: number | null;
    seededForGameId: number | null;
    lastTagFilter: string;
    lastColorFilter: string;
    lastMediaFilter: string;
    tagSort: MemoryTagSort;
    lastPageIndex: number;
};

export type LatestMemoryResponse = {
    ok: boolean;
    memory: MemoryRecord | null;
    tags: Array<{ tag: string; at: number }>;
};

export type MemoriesResponse = {
    ok: boolean;
    gameId?: number;
    gameTitle?: string;
    memories: MemoryRecord[];
    tagVocabulary: string[];
    truncated?: number;
};

export type TrackedNotesColor = Record<string, NoteColor>;

export type TrackedSetGameSort = "manual" | "recent" | "oldest";

export type TrackedSetViewMode = "all" | "system" | "systemYear" | "retroHistory" | "retroHistoryAlpha";

export type TrackedSetSelectorSort = "alphabetical" | "recent" | "oldest" | "completionDesc" | "completionAsc" | "gameCountDesc" | "gameCountAsc";

export type TrackedSetAward = "mastered" | "completed" | "beaten-hardcore" | "beaten-softcore";

export type TrackedSetGame = {
    gameId: number;
    title: string;
    imageIcon: string;
    consoleName: string;
    note: string;
    color: NoteColor;
    manualOrder: number;
    systemOrder: number;
    systemYearOrder: number;
    retroOrder: number;
    retroAlphaOrder: number;
    numAwarded: number | null;
    maxPossible: number | null;
    highestAward: TrackedSetAward | null;
    lastCheckedAt: number | null;
};

export type TrackedSet = {
    id: string;
    name: string;
    color: NoteColor;
    manualOrder: number;
    gameSort: TrackedSetGameSort;
    gameFilter: TrackedSetFilter;
    viewMode: TrackedSetViewMode;
    lastOpenedAt: number | null;
    games: TrackedSetGame[];
};

export type AddTrackedSetGamePayload = {
    gameId: number;
    title: string;
    imageIcon: string;
    consoleName: string;
    maxPossible: number;
};

export type TrackedSetConsole = {
    id: number;
    name: string;
    iconUrl: string;
    active: boolean;
};

export type MyGame = {
    gameId: number;
    title: string;
    systemId: number;
    system: string;
    imageIcon: string;
    onDevice: boolean;
    achievements?: number;
    versions?: number;
    tags?: string[];
    progress: {
        numAwarded: number;
        maxPossible: number;
        highestAwardKind: string | null;
    } | null;
};

export type GameKindFilter = "ra" | "nonRa" | "all";

export type MyGamesList = {
    ok: boolean;
    scanned: boolean;
    cached: boolean;
    stale: boolean;
    games: MyGame[];
    recentSystemId: number;
    recentGameIds: number[];
    searchTab: "mine" | "collections" | "all";
    kindFilter: GameKindFilter | null;
    needsSettings?: boolean;
    error?: string;
};

export type TrackedSetPickerGame = {
    gameId: number;
    title: string;
    imageIcon: string;
    consoleName: string;
    maxPossible: number;
};

export type CollectionGame = TrackedSetPickerGame & { addedAt: number };

export type GameCollection = {
    id: string;
    name: string;
    createdAt: number;
    games: CollectionGame[];
};

export type GameCollectionsResponse = {
    ok: boolean;
    error?: string;
    id?: string;
    collections?: GameCollection[];
};

export type LoadTrackedSetsResponse = {
    schemaVersion: number;
    sets: TrackedSet[];
};

export type TrackedSetResponse = {
    ok: boolean;
    set?: TrackedSet;
    error?: string;
};

export type CheckAllSetsResponse = {
    ok: boolean;
    sets?: TrackedSet[];
    needsSettings?: boolean;
    error?: string;
};

export type AddTrackedSetGameResponse = {
    ok: boolean;
    set?: TrackedSet;
    alreadyPresent?: boolean;
    error?: string;
};


export type ClearAllTrackedSetsResponse = {
    ok: boolean;
    deletedSets: number;
    deletedGames: number;
};

export type TrackedSetConsoleListResponse = {
    ok: boolean;
    consoles: TrackedSetConsole[];
    cached: boolean;
};

export type TrackedSetGameListResponse = {
    ok: boolean;
    games: TrackedSetPickerGame[];
    cached: boolean;
};

export type SaveTrackedSetsSelectorSortResponse = {
    ok: boolean;
    trackedSetsSelectorSort: TrackedSetSelectorSort;
};

export type SaveTrackedSetsSelectorFilterResponse = {
    ok: boolean;
    trackedSetsSelectorFilter: TrackedSetFilter;
};


// Subscriptions
export type SubscriptionKind = "game" | "achievement";

export type Subscription = {
    key: string;
    kind: SubscriptionKind;
    id: number;
    gameId: number;
    title: string;
    gameTitle: string;
    console: string;
    iconUrl: string;
    badgeName: string;
    addedAt: number;
};

export type SubscriptionsResponse = {
    schemaVersion: number;
    subscriptions: Subscription[];
};

export type AddSubscriptionPayload = {
    kind: SubscriptionKind;
    id: number;
    gameId: number;
    title: string;
    gameTitle: string;
    console: string;
    iconUrl: string;
    badgeName: string;
    seedComments?: GameComment[];
    seedSort?: "newest" | "oldest";
    seedLoaded?: boolean;
};

export type AddSubscriptionResponse = {
    ok: boolean;
    subscription?: Subscription;
    alreadySubscribed?: boolean;
    error?: string;
};

export type RemoveSubscriptionResponse = {
    ok: boolean;
    key?: string;
    error?: string;
};


// Saved comments
export type SavedCommentSourceKind = "game" | "achievement" | "userWall";

export type SavedCommentSource = {
    kind: SavedCommentSourceKind;
    sourceId: string;
    gameId: number | null;
    gameTitle: string;
    gameImageIcon: string;
    gameConsoleName: string;
    achievementId: number | null;
    achievementTitle: string;
    achievementImageIcon: string;
    achievementBadgeName: string;
    wallUser: string;
};

export type SavedComment = {
    id: string;
    user: string;
    ulid: string;
    submitted: string;
    commentText: string;
    source: SavedCommentSource;
    savedAt: number;
    openedAt: number;
};

export type SaveCommentPayload = {
    user: string;
    ulid: string;
    submitted: string;
    commentText: string;
    source: Omit<SavedCommentSource, "sourceId">;
};

type SavedCommentKey = {
    id: string;
    matchKey: string;
};

export type SavedCommentKeysResponse = {
    keys: SavedCommentKey[];
};

export type CalculatorHistoryEntry = {
    id: string;
    expression: string;
    result: string;
    createdAt: number;
};

export type CalculatorHistoryResponse = {
    ok: boolean;
    entries: CalculatorHistoryEntry[];
};

export type BrowserTab = {
    id: string;
    url: string;
    title: string;
    history: string[];
    historyScroll: number[];
    historyAnchor: string[];
    historyAt: number[];
    historyIndex: number;
    scroll: number;
    anchor: string;
    usedAt: number;
};

export type BrowserPanelTab = "bookmarks" | "history" | "options" | "adblock" | "downloads" | "legacysites";

type BrowserDownloadState = "downloading" | "done" | "failed" | "canceled" | "interrupted" | "paused" | "queued";

type BrowserDownloadAction = "pause" | "pausing" | "resume" | "continue" | "restart" | "";

export type BrowserDownload = {
    id: string;
    name: string;
    state: BrowserDownloadState;
    error: string;
    received: number;
    total: number;
    startedAt: number;
    finishedAt: number;
    canDelete: boolean;
    fileGone: boolean;
    url: string;
    origin: string;
    note: string;
    canResume: boolean;
    action: BrowserDownloadAction;
    location: string;
};

export type BrowserDownloadsResponse = {
    ok: boolean;
    error?: string;
    downloads: BrowserDownload[];
};

export type BrowserTabsResponse = {
    ok: boolean;
    reason: string;
    tabs: BrowserTab[];
    activeTabId: string;
    panelTab: BrowserPanelTab;
    maxTabs: number;
};

export type BrowserSettingsResponse = {
    ok: boolean;
    pageZoom: number;
    historyRetention: BrowserHistoryRetention;
    searchEngine: BrowserSearchEngine;
    newTabPage: BrowserNewTabPage;
    customNewTabUrl: string;
    customSearchUrl: string;
    openLinksInNewTab: boolean;
    blockAds: boolean;
    blockYouTubeAds: boolean;
    fastForwardYouTubeAds: boolean;
    fastForwardPrerollAds: boolean;
    activeTabs: number;
    pauseMediaOnTabSwitch: boolean;
    maxDownloads: number;
    downloadFolder: string;
    rememberDownloadFolder: boolean;
    expanded: boolean;
};

export type BrowserHistoryEntry = {
    id: string;
    url: string;
    title: string;
    visitedAt: number;
};

export type BrowserHistoryResponse = {
    ok: boolean;
    entries: BrowserHistoryEntry[];
    tabs?: BrowserTabsResponse;
};

export type BrowserBookmark = {
    id: string;
    url: string;
    title: string;
    createdAt: number;
    categoryId: string;
};

export type BrowserBookmarkCategory = {
    id: string;
    name: string;
    createdAt: number;
};

export type BrowserBookmarksResponse = {
    ok: boolean;
    reason: string;
    bookmarks: BrowserBookmark[];
    categories: BrowserBookmarkCategory[];
    defaultCategoryId: string;
    collapsedCategoryIds: string[];
    maxBookmarks: number;
    maxCategories: number;
};

export type BrowserAdExemptionsResponse = {
    ok: boolean;
    reason: string;
    hosts: string[];
    maxHosts: number;
};

export type BrowserLegacySitesResponse = {
    ok: boolean;
    reason: string;
    hosts: string[];
    maxHosts: number;
};

export type VideoFilterResponse = {
    ok: boolean;
    doc: VideoFilterDoc | null;
    revision: number;
    dead: string[];
};

export type SavedCommentsResponse = {
    schemaVersion: number;
    comments: SavedComment[];
};

export type SaveCommentResponse = {
    ok: boolean;
    record?: SavedComment;
    alreadySaved?: boolean;
    error?: string;
};

export type UnsaveCommentResponse = {
    ok: boolean;
    id?: string;
    error?: string;
};

export type ClearSavedCommentsResponse = {
    ok: boolean;
};

export type CommentSurfaceKey =
    | "comments:ao"
    | "comments:overview"
    | "comments:nowplaying"
    | "comments:wall"
    | "comments:aotw"
    | "comments:event";

export type CommunitySubTab = "subscribed" | "savedComments";
export type SavedCommentsSort = "recent" | "oldest" | "opened";
export type SavedCommentsFilter = "all" | "achievement" | "wall" | "events" | number;

export type SavedCommentGame = {
    gameId: number;
    title: string;
    imageIcon: string;
    consoleName: string;
    count: number;
};

export type SavedCommentsPrefs = {
    subTab: CommunitySubTab;
    sort: SavedCommentsSort;
    filter: string;
};


// Tracked responses
export type TrackedAchievementsResponse = {
    gameId: number | null;
    viewOpen: boolean;
    achievementIds: number[];
    notes: TrackedNotes;
    notesColor: TrackedNotesColor;
    sort: TrackedAchievementSort;
    collapsedTags: string[];
};

export type ToggleTrackedResponse = {
    ok: boolean;
    tracked: boolean;
    achievementIds: number[];
    notes: TrackedNotes;
    notesColor: TrackedNotesColor;
    sort: TrackedAchievementSort;
    collapsedTags: string[];
};

export type BulkToggleTrackedAction = "track" | "untrack" | "reorder";

export type BulkToggleTrackedResponse = {
    ok: boolean;
    achievementIds: number[];
    notes: TrackedNotes;
    notesColor: TrackedNotesColor;
    sort: TrackedAchievementSort;
    collapsedTags: string[];
    changed: number;
};

export type SaveTrackedNoteResponse = {
    ok: boolean;
    error?: string;
    notes: TrackedNotes;
    notesColor: TrackedNotesColor;
    collapsedTags: string[];
};

export type SaveDefaultNoteColorResponse = {
    ok: boolean;
    defaultNoteColor: NoteColor;
};

export type SaveTrackedSortForGameResponse = {
    ok: boolean;
    gameId: number | null;
    sort: TrackedAchievementSort;
    achievementIds: number[];
    notes: TrackedNotes;
    notesColor: TrackedNotesColor;
};

export type SaveTrackedCollapsedTagsResponse = {
    ok: boolean;
    gameId: number | null;
    collapsedTags: string[];
};

export type SaveGameNotesCollapsedTagsResponse = {
    ok: boolean;
    error?: string;
    collapsedTags?: string[];
};

export type ClearTrackedResponse = {
    ok: boolean;
    gameId: number | null;
    cleared: number;
    totalTrackedCount: number;
};

export type RecentTagsResponse = {
    ok: boolean;
    recentTags: string[];
    tagVocabulary?: string[];
};

// Game notes
export type GameNoteSortMode = "newest" | "oldest" | "manual";

export type GameNoteReminderMode = "off" | "once" | "every";

export type GameNoteReminderUnit = "minutes" | "hours" | "days";

export type GameNoteAButtonMode = "editNote" | "moveNote";

export type GameNote = {
    id: string;
    title: string;
    body: string;
    tag: string | null;
    color: NoteColor;
    createdAt: number;
    updatedAt: number;
    manualOrder: number;
    reminderMode: GameNoteReminderMode;
    reminderEveryMinutes: number | null;
    reminderEveryValue: number | null;
    reminderEveryUnit: GameNoteReminderUnit | null;
    reminderLastFiredAt: number | null;
    completedAt: number | null;
    showFiredDot: boolean;
};

export type GameNotesPayload = {
    gameId: number;
    schemaVersion: number;
    sortMode: GameNoteSortMode;
    tagVocabulary: string[];
    collapsedTags: string[];
    notes: GameNote[];
    pendingReminderBadge: boolean;
};

export type GameNoteSingleResponse = {
    ok: boolean;
    note?: GameNote;
    error?: string;
    collapsedTags?: string[];
};

export type GameNoteDeleteResponse = {
    ok: boolean;
    deletedId?: string;
    error?: string;
    collapsedTags?: string[];
};


export type GameNoteSortResponse = {
    ok: boolean;
    sortMode?: GameNoteSortMode;
    error?: string;
};

export type GameNoteReminderFiring = {
    noteId: string;
    gameId: number;
    title: string;
    body: string;
    color: NoteColor;
    firedAt: number;
};

export type PendingGameNoteRemindersResponse = {
    ok: boolean;
    reminders: GameNoteReminderFiring[];
    error?: string;
};

export type AckGameNoteRemindersResponse = {
    ok: boolean;
    removed?: number;
    error?: string;
};

export type ClearNoteFiredDotResponse = {
    ok: boolean;
    note?: GameNote;
    error?: string;
};

export type ClearAllTrackedResponse = {
    ok: boolean;
    cleared: number;
    totalTrackedCount: number;
};

export type TotalTrackedCountResponse = {
    ok: boolean;
    totalTrackedCount: number;
};

export type TrackedGameSummary = {
    gameId: number;
    count: number;
    title: string | null;
    consoleName: string | null;
    imageIcon: string | null;
};

export type AllTrackedGamesResponse = {
    ok: boolean;
    games: TrackedGameSummary[];
};

export type CheckCurrentGameResponse = {
    needsSettings?: boolean;
    error?: string;
    payload?: Payload | null;
    sameGame: boolean;
    changed: boolean;
    currentGameId?: number | null;
    cachedGameId?: number | null;
    richPresence?: string | null;
    updatedSets?: number[];
    setsLearned?: boolean;
};

export type GamePayloadResponse = {
    needsSettings?: boolean;
    error?: string;
    payload?: Payload | null;
    miss?: boolean;
};

export type TrackedDrillInState = {
    payload: Payload | null;
    payloadLoading: boolean;
    payloadError: string | null;
    trackedReady: boolean;
    trackedAchievements: AchievementRow[];
    trackedIds: number[];
    notesByAchievementId: TrackedNotes;
    notesColorByAchievementId: TrackedNotesColor;
    sort: TrackedAchievementSort;
    collapsedTags: string[];
    reorderTargetId: number | null;
    tagMarkedIds: ReadonlySet<number>;
    tagMarkCount: number;
    lastTag: string | null;
    canApplyTag: boolean;
    onToggleTagMark: (achievement: AchievementRow) => void;
    onApplyMarkedTag: () => void | Promise<void>;
    rowClaim: FocusClaimController;
    reorderViaSwap?: boolean;
    onAchievementClick: (
        achievement: AchievementRow,
        trackedAchievements: AchievementRow[]
    ) => void | Promise<void>;
    onUntrack: (achievement: AchievementRow) => void | Promise<void>;
    onEditNote: (achievement: AchievementRow) => void;
    onToggleCollapsedTag: (key: string) => void;
    onReorderPick: (achievementId: number, allowSwap: boolean) => void | Promise<void>;
    onSortChange: (nextSort: TrackedAchievementSort) => void | Promise<void>;
    onReorderMove: (direction: ReorderDirection, groupIds?: number[] | null) => void | Promise<void>;
    onReorderToward: (landedAchievementId: number, groupIds?: number[] | null) => void;
};

// News and AotW
export type NewsEntry = {
    id: number | null;
    title: string;
    link: string;
    summary: string;
    publishedAt: string | null;
};

export type AotwUnlock = {
    user: string;
    ulid: string;
    raPoints: number;
    raSoftcorePoints: number;
    hardcoreMode: boolean;
    dateAwarded: string;
};

export type AotwComment = {
    user: string;
    ulid: string;
    submitted: string;
    commentText: string;
};

export type AchievementOfTheWeekPayload = {
    achievement: {
        id: number | null;
        title: string;
        description: string;
        points: number;
        trueRatio: number;
        type: string | null;
        author: string;
        badgeName: string;
        badgeUrl: string;
        dateCreated: string;
        dateModified: string;
    };
    console: { id: number | null; title: string };
    game: {
        id: number | null;
        title: string;
        imageIcon: string | null;
    };
    forumTopicId: number | null;
    startAt: string;
    totalPlayers: number;
    unlocksCount: number;
    unlocksHardcoreCount: number;
    unlocks: AotwUnlock[];
};

export type NewSetEntry = {
    id: number | null;
    user: string;
    userUlid: string;
    userIsJrDev: boolean;
    gameId: number | null;
    gameTitle: string;
    subsetName: string | null;
    gameIcon: string;
    consoleId: number | null;
    consoleName: string;
    setType: number;
    doneTime: string;
    doneTimeUnix: number;
};

export type NewsFeedResponse = {
    payload: NewsEntry[];
    fromCache: boolean;
    error?: string;
};

export type AchievementOfTheWeekResponse = {
    payload: AchievementOfTheWeekPayload | null;
    comments: AotwComment[];
    currentUserHasUnlocked: boolean;
    fromCache: boolean;
    needsSettings?: boolean;
    error?: string;
};

export type NewSetsAndRevisionsResponse = {
    payload: NewSetEntry[];
    fromCache: boolean;
    filter: NewSetsFilter;
    needsSettings?: boolean;
    error?: string;
};

// Game comments
export type GameComment = {
    user: string;
    ulid: string;
    submitted: string;
    commentText: string;
};

export type GameCommentsResponse = {
    comments: GameComment[];
    total: number | null;
    nextOffset?: number | null;
    hasMore?: boolean | null;
    needsSettings?: boolean;
    error?: string;
    restricted?: boolean;
};

// Resume state
export type ResumeState = {
    view: ViewKey;
    navStack?: ViewKey[] | null;
    friendProfileBackSource?: FriendProfileBackSource | null;
    focusKey?: string | null;
    primaryGameId?: number | null;
    selectedFriendUsername?: string | null;
    selectedFriendUlid?: string | null;
    friendGameId?: number | null;
    friendAllGamesCount?: number | null;
    friendGameSource?: FriendGameSource | null;
    friendGameSelectionMode?: FriendGameSelectionMode | null;
    friendProfileSubView?: FriendProfileSubView | null;
    guidesSubView?: GuidesSubView | null;
    guidesFaqId?: string | null;
    milestonesTab?: MilestonesTab | null;
    activitySubjectUlid?: string | null;
    activitySubjectName?: string | null;
    activityMonth?: string | null;
    activityDay?: string | null;
    leaderboardsSourceView?: "achievements" | "friendGame" | "gameOverview" | null;
    multiplayerSource?: MultiplayerSource | null;
    selectedLeaderboardId?: number | null;
    leaderboardAudience?: LeaderboardAudience | null;
    nowPlayingCompareFriend?: string | null;
    nowPlayingCompareFilter?: NowPlayingCompareFilter | null;
    mainAchievementsTab?: MainAchievementsTab | null;
    newsEventsSubView?: NewsEventsSubView | null;
    newSetsFilter?: NewSetsFilter | null;
    aotwSubView?: AotwSubView | null;
    gameOverviewGameId?: number | null;
    gameOverviewSubView?: GameOverviewSubView | null;
    gameOverviewSource?: GameOverviewSource | null;
    gameOverviewViewedUsername?: string | null;
    gameOverviewViewedUserRef?: string | null;
    gameNotesGameId?: number | null;
    aoSource?: AOSource | null;
    aoAchievementId?: number | null;
    aoGameId?: number | null;
    aoAchievementSnapshot?: AchievementOverviewSnapshot | null;
    aoViewedUsername?: string | null;
    aoViewedUserRef?: string | null;
    friendEntrySource?: "profile" | "compareGame" | null;
    trackedSelectedGameId?: number | null;
    unlockHistorySource?: "main" | "friendGame" | null;
    badgeFilter?: BadgeFilter | null;
    allGamesLetterRange?: AllGamesLetterRangeKey | null;
    allGamesStatusFilter?: AllGamesStatusFilter | null;
    followedRankingMetric?: FollowedRankingMetric | null;
    trackedSetOpenId?: string | null;
    trackedSetsBackSource?: "profile" | "main" | null;
    eventViewerTarget?: string | null;
    eventViewerTab?: EventViewerTab | null;
    eventViewerSource?: EventViewerSource | null;
    savedAt?: number | null;
};

export type ResumeStateResponse = {
    ok: boolean;
    resumeState: ResumeState | null;
};

type EventKind = "automated" | "checklist" | "spreadsheet" | "paused";
type EventState = "active" | "evergreen" | "concluded";

export type EventListRow = {
    gameId: number;
    title: string;
    imageIcon: string;
    numAchievements: number | null;
    hasSiteData: boolean;
    eventId: number | null;
    kind: EventKind | null;
    state: EventState | null;
    evergreen: boolean;
    activeFrom: string | null;
    activeThrough: string | null;
    activeUntil: string | null;
    createdAt: string | null;
    forumTopicId: number | null;
    checklistTarget: number | null;
    earnedAt: string | null;
};

export type EventsShow = "all" | "active" | "evergreen" | "ended" | "completed";
export type EventsType = "all" | "automated" | "checklist" | "spreadsheet" | "other" | "unscanned";
export type EventsSort = "manual" | "latest" | "activity" | "name" | "progress";
export type EventsListView = "all" | "tracked";
export type EventsViewPrefs = { show: EventsShow; type: EventsType; sort: EventsSort };
export type EventsPrefs = { all: EventsViewPrefs; tracked: EventsViewPrefs; listView: EventsListView };

export type EventsClickAction = "open" | "track";
export type EventViewerTab = "achievements" | "comments";
export type EventViewerSource = "events" | "main" | "subscribedDiscussions";
export type EventViewerTarget = number | "aotw";
export type FriendProfileBackSource = "social" | "main" | "eventViewer" | "multiplayer";
export type TrackedEventsClickAction = "untrack" | "open" | "note" | "reorder";

type TrackedEventItem = {
    trackedAt: number;
    note: string;
    noteColor: NoteColor | "";
    noteEditedAt: number;
};

export type TrackedEventsState = {
    order: string[];
    collapsedTags: string[];
    items: Record<string, TrackedEventItem>;
};

export type EventProgress = {
    earned: number;
    total: number;
    points: number | null;
    checkedAt: number;
};

export type EventActivity = {
    lastOpenedAt: number;
    lastEarnedSeenAt: number;
    lastProgress: EventProgress | null;
};

export type EventsUserState = {
    tracked: TrackedEventsState;
    prefs: EventsPrefs;
    completed: Record<string, { at: number }>;
    checklistTicks: Record<string, Record<string, ChecklistTick>>;
    checklistViews: Record<string, ChecklistViewPrefs>;
    activity: Record<string, EventActivity>;
};

export type ChecklistTick = boolean | "beaten" | "mastered";
export type ChecklistView = "sections" | "system" | "systemYear";
export type ChecklistFilter = "all" | "todo" | "ticked";
export type ChecklistViewPrefs = { view: ChecklistView; filter: ChecklistFilter };

export type EventsTabResponse = {
    ok: boolean;
    events: EventListRow[];
    newestSiteGameId: number;
    user: EventsUserState;
    owner: string;
    error: string | null;
    needsSettings: boolean;
};

export type EventSource = {
    achievementId: number;
    points: number | null;
    gameId: number;
    gameTitle: string;
    consoleId: number;
    consoleName: string;
    obfuscated: boolean;
};

export type EventChecklistRule = {
    text: string;
    kind: "points" | "masterAll" | null;
    target: number | null;
    masteryBonus: number | null;
};

export type EventChecklist = {
    sections: { label: string; gameIds: number[] }[];
    rule: EventChecklistRule;
};

export type EventDetail = {
    gameId: number;
    eventId: number | null;
    title: string;
    imageIcon: string;
    badgeUrl: string | null;
    kind: EventKind | null;
    evergreen: boolean;
    state: EventState | null;
    activeFrom: string | null;
    activeThrough: string | null;
    activeUntil: string | null;
    createdAt: string | null;
    forumTopicId: number | null;
    infoUrl: string | null;
    links: { label: string; url: string }[];
    sources: Record<string, EventSource>;
    checklist: EventChecklist | null;
};

export type EventChecklistGame = {
    title: string;
    consoleId: number;
    consoleName: string;
    imageIcon: string;
};

export type ChecklistGameProgress = {
    numAwarded: number;
    numAwardedHardcore: number;
    maxPossible: number;
    highestAwardKind: string | null;
    highestAwardDate: string | null;
};

export type EventCompletion = { kind: "earned" | "marked"; at: number } | null;

type MilestoneRuleType =
    | "counter"
    | "tabs"
    | "state"
    | "unlocks"
    | "award"
    | "combo"
    | "active_days"
    | "daily_done"
    | "weekly_done"
    | "finish_category"
    | "completionist"
    | "unlock_hour"
    | "weekend"
    | "all_kinds"
    | "games_one_day"
    | "unlock_points"
    | "perfect_month"
    | "month_points";

export type MilestoneCategoryIcon = "flag" | "dpad" | "padlock" | "pushpin" | "people" | "megaphone" | "camera" | "compass" | "globe" | "flame" | "egg" | "controller_plus";

export type MilestoneCategory = { id: string; icon: MilestoneCategoryIcon };

type MilestoneBinding = "notifications" | "pageUp" | "home" | "currentGuide" | "search" | "memories" | "lastMemory" | "browser";

export type MilestoneDef = {
    id: string;
    category: string;
    xp: number;
    ruleType: MilestoneRuleType;
    binding: MilestoneBinding | null;
    buttons: GlyphButton[][] | null;
    needsGlobalButtons: boolean;
};

export type RankTier = "tracker" | "hunter" | "expert" | "master" | "legend";

export type MilestoneRank = { xp: number; tier: RankTier; step: number };

export type MilestoneRankBadge = { tier: RankTier; step: number };

export type QuestPeriod = "daily" | "bonus" | "weekly";

export type QuestState = {
    key: string;
    quest: string;
    progress: number;
    target: number;
    xp: number;
    done: boolean;
    rerolled: boolean;
    canReroll: boolean;
    ruleType: string;
};

type ComboState = { length: number; activeToday: boolean; alive: boolean; bonusToday: number };

export type MilestonesState = {
    ok: true;
    today: string;
    startedAt: number;
    categories: MilestoneCategory[];
    milestones: MilestoneDef[];
    claims: Record<string, { at: number; xp: number }>;
    progress: Record<string, number>;
    targets: Record<string, number>;
    available: string[];
    xp: number;
    rank: number;
    ranks: MilestoneRank[];
    rankXp: number;
    nextRankXp: number | null;
    combo: ComboState;
    daily: QuestState | null;
    bonus: QuestState | null;
    weekly: QuestState | null;
    newIds: string[];
    collapsed: string[];
    supported: boolean;
    neededKinds: string[];
    paddles: string[];
    countsLoaded: boolean;
};

export type MilestonesStateResponse = MilestonesState | { ok: false; error: "definitions" | "account" | "unreadable" };

export type MilestonesSort = "list" | "upNext";

export type MilestonesTab = "milestones" | "quests";

export type ActivityRow = {
    achievementId: number;
    gameId: number;
    gameTitle: string;
    consoleName: string;
    title: string;
    description: string;
    points: number;
    badgeName: string;
    hardcore: boolean;
    ts: number;
    day: string;
};

export type ActivityMonth = {
    ok: true;
    ulid: string;
    month: string;
    today: string;
    currentMonth: string;
    rows: ActivityRow[];
    dayCounts: Record<string, number>;
    quartiles: [number, number, number];
    fromCache: boolean;
};

export type ActivityMonthResponse = ActivityMonth | { ok: false; error?: string; needsSettings?: boolean; notSaved?: boolean };

export type ActivitySubject = { ulid: string; username: string; own: boolean };

export type MultiplayerMode = "link" | "couch" | "stream";
export type MultiplayerAdapter = "auto" | "team" | "4way" | "port1" | "port2" | "off";
export type MultiplayerGameOptions = {
    checkFrames: number;
    share: boolean;
    watch: boolean;
    bitrate: number;
};

export type MultiplayerTab = "play" | "friends";

export type MultiplayerRoomTab = "room" | "vote" | "lounge" | "audio" | "stream";

export type MultiplayerLoungeGame = "ttt" | "c4" | "rev" | "chk";

export type MultiplayerVote = {
    id: number;
    kind: "vote" | "pick";
    open: boolean;
    ended: "" | "won" | "canceled" | "started";
    winner: number;
    games: { gameId: number; systemId: number; title: string; icon: string }[];
    counts: number[];
    mine: number;
};

type MultiplayerLoungePlayer = { seat: number; name: string; pic: string; gone: boolean };

export type MultiplayerLoungeBoard = {
    match: number;
    board: string;
    players: MultiplayerLoungePlayer[];
    turn: number;
    end: "" | "win" | "draw";
    winner: number;
    line: number[];
    started?: boolean;
    passed?: number;
    chain?: number;
};

export type MultiplayerLounge = {
    ttt: MultiplayerLoungeBoard;
    c4: MultiplayerLoungeBoard & { started: boolean };
    rev: MultiplayerLoungeBoard & { started: boolean; passed: number };
    chk: MultiplayerLoungeBoard & { started: boolean; chain: number };
};

export type MultiplayerWhere = "local" | "online";

export type MultiplayerAccess = "public" | "friends" | "private";

export type MultiplayerRoomFilter = {
    game: "" | "mine";
    mode: "" | MultiplayerMode;
    kind: "" | "play" | "watch";
    access: "" | MultiplayerAccess;
    where: "" | MultiplayerWhere;
    seats: "" | "open";
};

export type MultiplayerRoomRow = {
    room: string;
    user: string;
    pv?: string;
    name: string;
    status: string;
    where: MultiplayerWhere;
    title: string;
    gameId: number;
    systemId: number;
    mode: MultiplayerMode;
    emulator: string;
    core: string;
    coreName: string;
    emuVersion: string;
    hash: string;
    crc: string;
    hostState: MultiplayerSeatState;
    hardcore: boolean;
    private: boolean;
    friends: boolean;
    owner: string;
    share: boolean;
    watch: boolean;
    voice: boolean;
    steadyWifi?: boolean;
    locked: boolean;
    seats: string[];
    max: number;
    state: "lobby" | "playing";
    address: string;
    door: "lan" | "server";
    away: boolean;
    mine?: boolean;
    verdict?: {
        can: boolean;
        reason: string;
        detail: Record<string, string>;
        state?: MultiplayerModeState["state"];
        fix?: FixStep[] | null;
    };
};

export type MultiplayerRoomsReply = {
    ok: boolean;
    error?: string;
    rooms?: MultiplayerRoomRow[];
    total?: number | null;
    next?: string | null;
    checkHere?: boolean;
    size?: number;
    onlineError?: string;
};

export type MultiplayerRoomsPage = {
    q: string;
    statuses: string[];
    mode: string;
    kind: string;
    access: string;
    seats: string;
    where: string;
    mine: boolean;
    after: string | null;
};

export type MultiplayerSeatState = "" | "setup" | "never";

type DeviceModel = "l" | "o" | "m" | "u";

type MultiplayerSeat = {
    name: string;
    launched: boolean;
    ready: boolean;
    can: boolean;
    seatState: MultiplayerSeatState;
    reason?: string;
    title: string;
    ulid: string;
    pic: string;
    rank?: MilestoneRankBadge | null;
    model: DeviceModel;
    pads: number;
    st?: string;
} | null;

type MultiplayerLastStart = { round: number; ok: boolean; error: string } | null;

export type MultiplayerChatLine = { seq: number; name: string; text: string };

export type MultiplayerHostedRoom = {
    id: string;
    name: string;
    status: string;
    where: MultiplayerWhere;
    lobby: "" | "up" | "down";
    mode: MultiplayerMode;
    title: string;
    gameId: number;
    systemId: number;
    emulator: string;
    core: string;
    coreName: string;
    hardcore: boolean;
    private: boolean;
    friends: boolean;
    share: boolean;
    watch: boolean;
    voice: boolean;
    locked: boolean;
    swap: boolean;
    broadcast: boolean;
    sosPending: boolean;
    sosUntil: number;
    swapLive: boolean;
    give: number | null;
    hostState: MultiplayerSeatState;
    hostGate: string;
    hostDetail: Record<string, string>;
    adapter: MultiplayerAdapter;
    adapterAuto: "" | "team" | "4way" | "port1" | "port2" | "on";
    adapters: MultiplayerAdapter[];
    adapterShown: boolean;
    checkFrames: number;
    bitrate: number;
    uhd: boolean;
    max: number;
    seats: MultiplayerSeat[];
    state: "lobby" | "starting" | "playing";
    rev: number;
    round: number;
    roster: number[];
    canStart: boolean;
    lastStart: MultiplayerLastStart;
    notice: { code: string; detail: Record<string, string> } | null;
    chat: MultiplayerChatLine[];
    vote: MultiplayerVote | null;
    lounge: MultiplayerLounge;
};

export type MultiplayerGuestStatus = {
    state: "lobby" | "starting" | "playing";
    hardcore: boolean;
    ip: string;
    members: string[];
    models: string;
    pads: number[];
    rev: number;
    round: number;
    start: boolean;
    port: number;
    players: number;
    seats: { ready: boolean; can: boolean; launched: boolean; playing: boolean; title: string; seatState: MultiplayerSeatState;
        st?: string }[];
    lastStart: MultiplayerLastStart;
    ids: { ulid: string; pic: string; rank?: MilestoneRankBadge | null }[];
    vote: MultiplayerVote | null;
    lounge: MultiplayerLounge;
    uhd?: boolean;
    adapter?: string;
};

export type MultiplayerRoomStatus =
    | { ok: true; seq: number; role: "host"; room: MultiplayerHostedRoom; voice?: unknown }
    | {
        ok: true;
        seq: number;
        role: "guest";
        room: MultiplayerRoomRow;
        system: string;
        seat: number;
        ip: string;
        status: MultiplayerGuestStatus | null;
        launched: boolean;
        error: string;
        ready: boolean;
        consented: boolean;
        rejoin: boolean;
        streamBusy?: boolean;
        notice: string;
        hardcore: boolean;
        acceptUhd?: boolean;
        bigScreen?: boolean;
        local: MultiplayerLocal | null;
        can: boolean;
        reason: string;
        detail: Record<string, string>;
        chat: MultiplayerChatLine[];
        autostart: { room: string; round: number; appid: number; steps: string; game: string } | null;
        hostVersion?: "" | "older" | "newer";
        voice?: unknown;
    }
    | { ok: true; seq: number; role: null; closedReason: string; lobby: boolean };

export type MultiplayerCoreChoice = { core: string; name: string };

export type MultiplayerFriend = {
    ulid: string;
    name: string;
    pic: string;
    raFriend: boolean;
    online: boolean;
    known: boolean;
    game: string;
    room: { id: string; name: string; where: MultiplayerWhere; playing: boolean } | null;
    rank: MilestoneRankBadge | null;
    seen: number;
    unread: number;
    newest: number;
    added: number;
};

export type MultiplayerFriendRequest = { ulid: string; name: string; pic: string; way: "in" | "out"; at: number; accepted: boolean };

export type MultiplayerSuggestion = { ulid: string; name: string; pic: string };

export type MpSubscribeRooms = "off" | "friends" | "everyone";

export type MultiplayerFriendsState = {
    ok: boolean;
    on: boolean;
    standby: boolean;
    shown: boolean;
    subscribe: MpSubscribeRooms;
    subscribeAsked: boolean;
    me: string;
    selfPic: string;
    server: boolean;
    up: boolean;
    refused: string;
    friends: MultiplayerFriend[];
    requests: MultiplayerFriendRequest[];
    suggestions: MultiplayerSuggestion[];
};

export type MultiplayerMessage = { id: string; mine: boolean; text: string; at: number; got?: number };

type MultiplayerLocal = {
    gameId: number;
    title: string;
    systemId: number;
    appid: number;
    emulator: string;
    core: string;
    coreName: string;
    shortcutCore: string;
    shortcutCoreName: string;
    choices: MultiplayerCoreChoice[];
    fallback?: boolean;
    picked?: boolean;
    recommended?: boolean;
    vehicles?: number;
    dolphinMappings?: boolean;
    builtInLastShown?: boolean;
};

type MultiplayerWarning = { code: string; detail: Record<string, string> };

export type MultiplayerCheck = {
    ok: boolean;
    gate: string | null;
    detail: Record<string, string>;
    warnings: MultiplayerWarning[];
    local: MultiplayerLocal | null;
    lanOnly?: boolean;
    fix?: FixStep[] | null;
    state?: MultiplayerModeState["state"];
    plan?: FixPlan;
};

export type PlayPick = { appid: number; kind: string; core: string };

type PlayChoiceEntry = PlayPick & { label: string; noAchievements?: boolean; gone?: boolean };

type PlayShortcutEntry = PlayPick & { name: string; detail: string; default: boolean };

type MissingCore = { core: string; name: string; size: number };

export type PlayChoices = {
    ok: boolean;
    error?: string;
    shortcuts: PlayShortcutEntry[];
    recommended: string;
    cores: PlayChoiceEntry[];
    missing: MissingCore[];
    recommendedCore: string;
    standalones: PlayChoiceEntry[];
    retroArch: PlayInstallRow | null;
    saved: PlayPick | null;
    savedMissing: boolean;
    clockSwitchSafe: boolean;
};

export type CouchChoices = {
    ok: boolean;
    error?: string;
    shortcuts: PlayShortcutEntry[];
    emulators: PlayChoiceEntry[];
    defaultCore: string;
    cores: MultiplayerCoreChoice[];
    missing: MissingCore[];
    recommendedCore: string;
    overrides: boolean;
    saved: PlayPick | null;
    clockSwitchSafe: boolean;
};

export type FixChoice = {
    via?: "flatpak" | "appimage";
    core?: string;
    name?: string;
    size: number;
    recommended: boolean;
    latest?: string;
    id?: string;
    scope?: string;
    path?: string;
};

export type FixStep = {
    do: "install_core" | "update_core" | "install_emulator" | "update_emulator" | "switch_build" | "add_to_steam" | "enable_shortcut_fallback"
        | "enable_play_shortcut_fallback" | "setup_streaming" | "pick_game_file" | "install_drive";
    where: "backend" | "client";
    core?: string;
    name?: string;
    size?: number;
    kind?: string;
    via?: "flatpak" | "appimage";
    id?: string;
    scope?: string;
    path?: string;
    folder?: string;
    install?: string;
    choices?: FixChoice[];
    reason?: "" | "host_version" | "game_shortcut" | "single" | "missing" | "dolphin_tool";
};

type FixStage = { gate: string; detail: Record<string, string>; steps: FixStep[] };

export type FixPlan = {
    outcome: "ready" | "after_pick" | "blocked";
    stages: FixStage[];
    steps: FixStep[];
    blocker: { gate: string; detail: Record<string, string> } | null;
};

export type MultiplayerModeState = {
    state: "ready" | "setup" | "never";
    gate: string | null;
    detail: Record<string, string>;
    fix?: FixStep[] | null;
    plan?: FixPlan;
};

export type MultiplayerModes = {
    ok: boolean;
    modes: Partial<Record<MultiplayerMode, MultiplayerModeState>>;
    shortcutFallback: boolean;
    tools: { emudeck?: boolean; srm?: boolean };
};

export type MultiplayerGame = {
    gameId: number;
    title: string;
    systemId: number;
    system: string;
    imageIcon: string;
    appid: number;
    launchable: boolean;
    canLink: boolean;
    canCouch: boolean;
    tags?: string[];
};

export type MultiplayerRestoreRecord = {
    appid: number;
    original: string;
    session: string;
    play?: boolean;
    gameId?: number;
    name?: string;
    renamed?: string;
    steamInput?: number | null;
    profiles?: InputProfileNote | null;
};

export type InputProfileNote = {
    account: string;
    pads: { serial: string; type: number; index: number }[];
};

export type MultiplayerSource = "achievements" | "utils" | "gameOverview";

export type PlayInfo = {
    ok: boolean;
    appid: number;
    launchable: boolean;
    fallback: boolean;
    gate: string | null;
    detail: Record<string, string>;
    tools: { emudeck?: boolean; srm?: boolean };
    kind?: string;
    state?: MultiplayerModeState["state"];
    plan?: FixPlan;
    backups?: boolean;
    dolphinMappings?: boolean;
    taps?: MultiplayerAdapter[];
    tapAuto?: string;
    playAdapter?: MultiplayerAdapter;
    stickShown?: boolean;
    swapShown?: boolean;
    swapEmulator?: string;
    quitShown?: boolean;
    stickDpad?: StickDpad;
    faceSwap?: FaceSwap;
    streamStickDpad?: StickDpad;
    streamFaceSwap?: FaceSwap;
    builtInLastShown?: boolean;
    builtInLast?: FakeHdr;
    motionShown?: boolean;
    motionControls?: FakeHdr;
    edenProfile?: string;
    edenProfileAll?: string;
    edenProfiles?: { id: string; name: string }[];
    xboxWide?: string;
    xboxWideAll?: string;
    xboxStretch?: FakeHdr;
    fakeHdr?: { current: FakeHdr; stream: FakeHdr; own: boolean };
    skipBootLogo?: FakeHdr;
    bootLogoUsable?: boolean;
    bootLogoCores?: string[];
    shaders?: ShadersInfo;
    labelsNeeded?: boolean;
    versions?: GameVersions;
    launchGameId?: number;
    coreGameId?: number;
    sessionAppids?: number[];
};

export type GameVersions = {
    count: number;
    active: string;
    how: "only" | "chosen" | "ask";
    labelsKnown: boolean;
    anyLaunchable: boolean;
    optical?: boolean;
    disc?: string;
    rows: {
        hash: string; name: string; file: string; patched: boolean; appids: number[]; launchable: boolean;
        discs?: { label: string; have: boolean }[]; starts?: string[]; playlist?: boolean; m3uCapable?: boolean;
    }[];
};

export type PlayChoice = (PlayPick & { version?: string; disc?: string }) | { version: string; disc?: string }
    | Record<string, never> | null;

export type StickDpad = "" | "on" | "off";
export type FakeHdr = "" | "on";
export type ShaderChoice = "" | "on" | "off";

export type ShadersInfo = {
    current: ShaderChoice;
    group: "lcd" | "crt";
    smoothing: boolean;
    bilinear: ShaderChoice;
    running: boolean;
    blocked: "" | "overrides" | "presets";
    missing: boolean;
    shared: boolean;
    video: "ok" | "switch" | "game";
    widescreen: boolean;
    recorded: boolean;
};
export type DolphinOption = "dolphinFakeHdr" | "streamDolphinFakeHdr";
export type FaceSwap = "" | "ab" | "xy" | "abxy";
export type ControlsOption = "stickDpad" | "faceSwap" | "streamStickDpad" | "streamFaceSwap" | "builtInLast" | "motionControls" | "edenProfile" | "edenProfileAll"
    | "xboxWide" | "xboxWideAll" | "xboxStretch";

export type DolphinGameMappingSlot = "play" | "stream";

export type DolphinGameMappings = {
    ok: boolean;
    system?: DolphinSystem | "";
    play?: string;
    stream?: string;
    passthrough?: boolean;
    passthroughSupported?: boolean;
    sync?: DolphinSyncHotkey | null;
    automap?: boolean;
    mappings?: DolphinMapping[];
};

export type DolphinSyncHotkey = {
    state: "key" | "session" | "clash" | "nokey" | "nofile";
    label: string;
    clash: string[];
};

export type SaveBackupReason = "launch" | "couch" | "link" | "stream" | "end" | "mid" | "wii-copy-back" | "restore" | "rtc"
    | "folder" | "folder-copy";

export type SaveBackupsInfo = {
    ok: boolean;
    player?: string;
    groups?: { group: string; label: string; core: string; who: string;
        backups: { id: string; at: number; reason: SaveBackupReason; clock: string }[] }[];
    interval?: number;
    off?: boolean;
    systemId?: number;
    system?: string;
    consoleOff?: boolean;
    undoable?: boolean;
    running?: boolean;
    restoring?: boolean;
    drive?: { needed: number; free: number } | null;
    folder?: SaveFolderInfo | null;
};

export type SaveFolderInfo = { path: string; there: boolean; on: boolean };

export type SaveFolderAnswer = "folder" | "mine" | "skip";

export type SaveFolderQuestion = {
    ask: "both" | "mixed" | "planted" | "coming" | "unusable" | "newer" | "failed";
    answers: SaveFolderAnswer[];
    game: string;
    why?: string;
    path?: string;
    folderAt?: number;
    mineAt?: number;
    kept?: boolean;
};

export type MultiplayerGuestGame = { gameId: number; title: string; systemId: number; system: string; imageIcon: string; tags?: string[] };

export type HideableGameButton = "tracked" | "notes" | "guides" | "history" | "leaderboards";
