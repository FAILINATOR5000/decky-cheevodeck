import { callable } from "@decky/api";
import type { LanguageCode } from "./locales";
import type { GuideListEntry } from "./utils/guidesFetch";
import type { EmulatorInstall } from "./utils/emulatorShortcuts";
import type { GlyphButton } from "./utils/controllerGlyphs";
import { logError } from "./utils/errors";
import { isGameId, isNonRaGame } from "./utils/raGame";

import type {
    AchievementSort,
    AchievementStyle,
    ChecklistFilter,
    ChecklistGameProgress,
    ChecklistTick,
    ChecklistView,
    ChecklistViewPrefs,
    EventActivity,
    EventChecklistGame,
    EventDetail,
    EventsClickAction,
    EventsPrefs,
    EventsTabResponse,
    HideableGameButton,
    TrackedEventsClickAction,
    TrackedEventsState,
    HeaderStyle,
    ActivityCardAction,
    AllTrackedGamesResponse,
    ControllerGlyphStyle,
    ControlsOption,
    DolphinOption,
    FakeHdr,
    ShaderChoice,
    ShadersInfo,
    BulkToggleTrackedAction,
    GameGuidesRecord,
    GuidesMapping,
    GuideUserData,
    GuideBookmark,
    BulkToggleTrackedResponse,
    ButtonSpacing,
    CachedFriendsResponse,
    CachedResponse,
    CacheClearGroup,
    CheckCurrentGameResponse,
    CheevoNotification,
    MemoriesExportCounts,
    MemoriesExportWeight,
    LatestMemoryResponse,
    MemoriesResponse,
    MemoriesTransferMode,
    DataDeviceRow,
    DataKind,
    DataTransferMode,
    DataTransferStatus,
    DataTransferSummary,
    MultiplayerCheck,
    MultiplayerModes,
    CouchChoices,
    PlayChoice,
    PlayChoices,
    PlayPick,
    DolphinGameMappings,
    DolphinSyncHotkey,
    DolphinGameMappingSlot,
    MultiplayerFriendsState,
    MpSubscribeRooms,
    MultiplayerGame,
    MultiplayerGuestGame,
    MultiplayerLoungeGame,
    MultiplayerHostedRoom,
    MultiplayerMessage,
    MultiplayerAdapter,
    MultiplayerGameOptions,
    MultiplayerMode,
    MultiplayerRestoreRecord,
    MultiplayerRoomRow,
    MultiplayerRoomsPage,
    MultiplayerRoomsReply,
    MultiplayerRoomStatus,
    MultiplayerWhere,
    MemoriesTransferStatus,
    MemoriesVideoMoveStatus,
    MemoryBookmark,
    MemoryBundleRow,
    NearbyDeviceRow,
    MemoryDateOrder,
    MemoryGameRow,
    MemoryRecord,
    MemoryTagSort,
    MemoryViewPrefs,
    ArchivedNotification,
    ClearAllTrackedResponse,
    ClearTrackedResponse,
    FriendAchievementFilter,
    FriendAllGamesResponse,
    FriendGamePayload,
    FriendGameResponse,
    FriendRow,
    FriendRowRefreshResponse,
    FriendsRefreshResponse,
    FriendsPayload,
    FreezeIncident,
    FreezeIncidentTotals,
    StormBrokenRecord,
    GameNoteDeleteResponse,
    GameNoteSingleResponse,
    GameNoteSortMode,
    GameNoteSortResponse,
    GameNoteAButtonMode,
    GameNotesPayload,
    PendingGameNoteRemindersResponse,
    AckGameNoteRemindersResponse,
    ClearNoteFiredDotResponse,
    GamePayloadResponse,
    GameSetRow,
    GamesListCacheResult,
    AwardsListCacheResult,
    WantToPlayCacheResult,
    LeaderboardDetailResponse,
    MainAchievementAction,
    MainAchievementFilter,
    PlayInfo,
    PlayersNearYouMode,
    PlayersNearYouTapMode,
    PlayersNearYouResponse,
    NotificationsPayload,
    NoteColor,
    OptionsTab,
    RefreshResponse,
    RecentTagsResponse,
    ResumeState,
    ResumeStateResponse,
    SaveBackupsInfo,
    SaveFolderQuestion,
    SaveDefaultNoteColorResponse,
    SaveTrackedNoteResponse,
    SaveTrackedCollapsedTagsResponse,
    SaveGameNotesCollapsedTagsResponse,
    SaveTrackedSortForGameResponse,
    InjectResult,
    SavedUser,
    SettingsResponse,
    SwitchUserResult,
    SocialEntryDefault,
    ToggleTrackedResponse,
    TotalTrackedCountResponse,
    TrackedAchievementAction,
    TrackedSetAButtonMode,
    DolphinMapperMode,
    DolphinSystemFilter,
    DolphinMappingInput,
    SteamControllerSlot,
    LoadDolphinMappingsResponse,
    DolphinMappingResponse,
    ReorderDolphinMappingsResponse,
    ApplyDolphinMappingResponse,
    SmbShare,
    SmbSharePayload,
    SmbShareStatus,
    CheevoCheckFolderChoice,
    CheevoCheckFolderRow,
    CheevoCheckPreviewProgress,
    CheevoCheckScanProgress,
    CheevoCheckState,
    EsDeInfo,
    EsDeLink,
    OwnGameInfo,
    OwnInfoField,
    PictureSlot,
    PictureSource,
    CheevoCheckSystem,
    DirectoryListing,
    DirectorySort,
    MountEntry,
    FileWatcherBucket,
    FileWatcherExcludedRow,
    FileWatcherFinding,
    FileWatcherPass,
    FileWatcherRoot,
    FileWatcherSchedule,
    FileWatcherSpeed,
    FileWatcherState,
    FileWatcherWindow,
    MemoriesEncodePriority,
    MemoriesShareQuality,
    DeckControllerStatus,
    SetDeckControllerResponse,
    TrackedAchievementsResponse,
    TrackedAchievementSort,
    TrackedColor,
    TrackedNotes,
    TrackedNotesColor,
    TrackedTab,
    ScaleStep,
    UiSize,
    UpdateStatusResponse,
    UserAwardsResponse,
    WantToPlayResponse,
    GameLeaderboardsResponse,
    UnlockHistoryResponse,
    SocialActivityResponse,
    NowPlayingActivityResponse,
    GameTickerResponse,
    SocialHubTickerResponse,
    NewsFeedResponse,
    AchievementOfTheWeekResponse,
    NewSetsAndRevisionsResponse,
    NewSetsFilter,
    GameCommentsResponse,
    LoadTrackedSetsResponse,
    TrackedSetResponse,
    CheckAllSetsResponse,
    AddTrackedSetGamePayload,
    AddTrackedSetGameResponse,
    ClearAllTrackedSetsResponse,
    TrackedSetConsoleListResponse,
    TrackedSetGameListResponse,
    GameKindFilter,
    MyGamesList,
    GameCollectionsResponse,
    TrackedSetPickerGame,
    TrackedSetGameSort,
    TrackedSetFilter,
    TrackedSetViewMode,
    TrackedSetSelectorSort,
    SaveTrackedSetsSelectorSortResponse,
    SaveTrackedSetsSelectorFilterResponse,
    SubscriptionKind,
    SubscriptionsResponse,
    AddSubscriptionPayload,
    AddSubscriptionResponse,
    RemoveSubscriptionResponse,
    SaveCommentPayload,
    SavedCommentsPrefs,
    SavedCommentKeysResponse,
    SavedCommentsResponse,
    SaveCommentResponse,
    UnsaveCommentResponse,
    ClearSavedCommentsResponse,
    CalculatorHistoryResponse,
    BrowserHistoryRetention,
    BrowserNewTabPage,
    BrowserSearchEngine,
    BrowserPanelTab,
    BrowserSettingsResponse,
    BrowserTabsResponse,
    BrowserHistoryResponse,
    BrowserBookmarksResponse,
    BrowserAdExemptionsResponse,
    BrowserLegacySitesResponse,
    VideoFilterResponse,
    BrowserDownloadsResponse,
    OkResult,
    SocialView,
    BadgesSortOrder,
    QuickMenuShortcut,
    ScalePreset,
    ShortcutAction,
    ShortcutButton,
    ActivityMonthResponse,
    MilestonesSort,
    MilestonesStateResponse,
    QuestPeriod,
    FixStep
} from "./types";

// Settings and accounts
export const getSettings = callable<[], SettingsResponse>("get_settings");
export const getBootState = callable<[], {
    settings: SettingsResponse;
    cached: CachedResponse;
    resume: ResumeStateResponse;
    tracked: TrackedAchievementsResponse | null;
    gameNotes: GameNotesPayload | null;
}>("get_boot_state");
export const saveSettings = callable<[string, string], OkResult & SettingsResponse>(
    "save_settings"
);
export const addUser = callable<[string, string], { ok: boolean; users: SavedUser[] }>("add_user");
export const switchUser = callable<[string], SwitchUserResult>("switch_user");
export const removeUser = callable<[string], { ok: boolean; users: SavedUser[] }>("remove_user");

export const generateConnectToken = callable<
    [string, string, boolean],
    { ok: boolean; users?: SavedUser[]; error?: string; message?: string }
>("generate_connect_token");

export const clearConnectLogin = callable<[string], { ok: boolean; users: SavedUser[] }>(
    "clear_connect_login"
);

export const saveInjectEmulatorLogin = callable<
    [boolean],
    { ok: boolean; injectEmulatorLogin: boolean }
>("save_inject_emulator_login");

export const reinjectActiveLogin = callable<
    [],
    { ok: boolean; outcome?: "injected" | "disabled" | "no-token"; error?: string; emulators?: string[]; inject?: InjectResult }
>("reinject_active_login");
export const saveAutoRefresh = callable<[boolean], { ok: boolean; autoRefresh: boolean }>("save_auto_refresh");
export const saveShowIcons = callable<[boolean], { ok: boolean; showIcons: boolean }>("save_show_icons");
export const saveDeferModalCleanup = callable<[boolean], { ok: boolean; deferModalCleanup: boolean }>(
    "save_defer_modal_cleanup"
);
export const saveBackButtonsGlobal = callable<[boolean], { ok: boolean; backButtonsGlobal: boolean }>(
    "save_back_buttons_global"
);
export const saveBackButtonShortPressMs = callable<[number], { ok: boolean; backButtonShortPressMs: number }>(
    "save_back_button_short_press_ms"
);
export const saveBackButtonLongPressMs = callable<[number], { ok: boolean; backButtonLongPressMs: number }>(
    "save_back_button_long_press_ms"
);
export const saveLobbyServer = callable<[string, boolean], { ok: boolean; error?: string; lobbyServer: string }>("save_lobby_server");
export const saveBrowserSnapshot = callable<[boolean], { ok: boolean; browserSnapshot: boolean }>(
    "save_browser_snapshot"
);
export const saveMpFriendsEnabled = callable<[boolean], { ok: boolean; mpFriendsEnabled: boolean }>(
    "save_mp_friends_enabled"
);
export const saveMpShowOnline = callable<[boolean], { ok: boolean; mpShowOnline: boolean }>(
    "save_mp_show_online"
);
export const saveMpSubscribeRooms = callable<[MpSubscribeRooms], { ok: boolean; mpSubscribeRooms: MpSubscribeRooms; mpFriendsEnabled: boolean }>(
    "save_mp_subscribe_rooms"
);
export const saveMpSubscribeAsked = callable<[], { ok: boolean }>("save_mp_subscribe_asked");
export const saveMpSuggestFriends = callable<[boolean], { ok: boolean; mpSuggestFriends: boolean }>(
    "save_mp_suggest_friends"
);
export const saveMpShortcutFallback = callable<[boolean], { ok: boolean; mpShortcutFallback: boolean }>(
    "save_mp_shortcut_fallback"
);
export const saveMpInputProfile = callable<[boolean], { ok: boolean; mpInputProfile: boolean }>("save_mp_input_profile");
export const saveMpVoicePushToTalk = callable<[boolean], { ok: boolean; mpVoicePushToTalk: boolean }>(
    "save_mp_voice_push_to_talk"
);
export const saveMpVoicePttToggle = callable<[boolean], { ok: boolean; mpVoicePttToggle: boolean }>(
    "save_mp_voice_ptt_toggle"
);
export const saveMpVoiceSensitivity = callable<[number], { ok: boolean; mpVoiceSensitivity: number }>(
    "save_mp_voice_sensitivity"
);
export const savePlayShortcutFallback = callable<[boolean], { ok: boolean; playShortcutFallback: boolean }>(
    "save_play_shortcut_fallback"
);
export const savePlayBackups = callable<[boolean], { ok: boolean; playBackups: boolean }>("save_play_backups");
export const savePlayTogetherBackups = callable<[boolean], { ok: boolean; playTogetherBackups: boolean }>(
    "save_play_together_backups"
);
export const clearAllSaveBackups = callable<[], { ok: boolean }>("clear_all_save_backups");
export const saveAutomaticRecovery = callable<[boolean], { ok: boolean; automaticRecovery: boolean }>(
    "save_automatic_recovery"
);
export const saveRecoveryButtonCombo = callable<[boolean], { ok: boolean; recoveryButtonCombo: boolean }>(
    "save_recovery_button_combo"
);
export const saveRecoveryLogs = callable<[boolean], { ok: boolean; recoveryLogs: boolean }>(
    "save_recovery_logs"
);
export const clearRecoveryLogs = callable<[], { ok: boolean; removed: number }>(
    "clear_recovery_logs"
);
export const saveStormbreaker = callable<[boolean], { ok: boolean; stormbreaker: boolean }>(
    "save_stormbreaker"
);
export const saveCatchClosedStorms = callable<[boolean], { ok: boolean; catchClosedStorms: boolean }>(
    "save_catch_closed_storms"
);
export const logStormbreakerEvent = callable<[string, string], { ok: boolean }>(
    "log_stormbreaker_event"
);
export const FREEZE_INCIDENT_EVENT = "cheevodeck_freeze_incident";
export const recordStormBroken = callable<[record: StormBrokenRecord], { ok: boolean }>(
    "record_storm_broken"
);
export const getFreezeIncidents = callable<
    [],
    { ok: boolean; totals: FreezeIncidentTotals; entries: FreezeIncident[]; standingDown: boolean }
>("get_freeze_incidents");
export const logStartupEvent = callable<[string, string], { ok: boolean }>(
    "log_startup_event"
);
export const logSteamEvent = callable<[string, string], { ok: boolean }>(
    "log_steam_event"
);
export const logRenderCrash = callable<[string, string], { ok: boolean }>(
    "log_render_crash"
);
export const saveLegacyCommentsLoading = callable<[boolean], { ok: boolean; legacyCommentsLoading: boolean }>(
    "save_legacy_comments_loading"
);
export const saveShowAllAchievements = callable<[boolean], { ok: boolean; showAllAchievements: boolean }>(
    "save_show_all_achievements"
);
export const saveUnlockLookbackMinutes = callable<[number], { ok: boolean; unlockLookbackMinutes: number }>(
    "save_unlock_lookback_minutes"
);
export const saveUnlockHistoryDays = callable<[number], { ok: boolean; unlockHistoryDays: number }>(
    "save_unlock_history_days"
);
export const saveRememberLastPage = callable<[boolean], { ok: boolean; rememberLastPage: boolean }>(
    "save_remember_last_page"
);
export const saveLastSocialView = callable<[SocialView], { ok: boolean; lastSocialView: SocialView }>(
    "save_last_social_view"
);
export const saveBadgesSortOrder = callable<[BadgesSortOrder], { ok: boolean; badgesSortOrder: BadgesSortOrder }>(
    "save_badges_sort_order"
);
export const saveLastConsoleId = callable<[number], { ok: boolean; lastConsoleId: number }>(
    "save_last_console_id"
);
export const getLastConsoleId = callable<[], { ok: boolean; lastConsoleId: number }>(
    "get_last_console_id"
);
export const saveSavedCommentsPrefs = callable<
    [Partial<SavedCommentsPrefs>],
    { ok: boolean; savedCommentsPrefs: SavedCommentsPrefs }
>("save_saved_comments_prefs");
export const saveSocialEntryDefault = callable<
    [SocialEntryDefault],
    { ok: boolean; socialEntryDefault: SocialEntryDefault }
>("save_social_entry_default");
export const saveGameNotesAButtonMode = callable<
    [GameNoteAButtonMode],
    { ok: boolean; gameNotesAButtonMode: GameNoteAButtonMode }
>("save_game_notes_a_button_mode");
export const saveActivityCardAction = callable<
    [ActivityCardAction],
    { ok: boolean; activityCardAction: ActivityCardAction }
>("save_activity_card_action");
export const saveFriendFeedCardAction = callable<
    [ActivityCardAction],
    { ok: boolean; friendFeedCardAction: ActivityCardAction }
>("save_friend_feed_card_action");
export const saveSocialHubCardAction = callable<
    [ActivityCardAction],
    { ok: boolean; socialHubCardAction: ActivityCardAction }
>("save_social_hub_card_action");
export const saveLastOptionsTab = callable<[OptionsTab], { ok: boolean; lastOptionsTab: OptionsTab }>(
    "save_last_options_tab"
);
export const saveLastTrackedTab = callable<[TrackedTab], { ok: boolean; lastTrackedTab: TrackedTab }>(
    "save_last_tracked_tab"
);

// Display and scale
export const saveUiSize = callable<[UiSize], { ok: boolean; uiSize: UiSize }>("save_ui_size");
export const saveAchievementTextScale = callable<[ScaleStep], { ok: boolean; achievementTextScale: ScaleStep }>("save_achievement_text_scale");
export const touchSavedCommentOpened = callable<[string], { ok: boolean; id?: string; error?: string }>(
    "touch_saved_comment_opened"
);
export const saveCommentsTextScale = callable<[ScaleStep], { ok: boolean; commentsTextScale: ScaleStep }>("save_comments_text_scale");
export const saveTextScale = callable<[ScaleStep], { ok: boolean; textScale: ScaleStep }>("save_text_scale");
export const saveTitleScale = callable<[ScaleStep], { ok: boolean; titleScale: ScaleStep }>("save_title_scale");
export const saveHeaderScale = callable<[ScaleStep], { ok: boolean; headerScale: ScaleStep }>("save_header_scale");
export const saveBannerScale = callable<[ScaleStep], { ok: boolean; bannerScale: ScaleStep }>("save_banner_scale");
export const saveModalScale = callable<[ScaleStep], { ok: boolean; modalScale: ScaleStep }>("save_modal_scale");
export const saveGuideZoom = callable<[number], { ok: boolean; guideZoom: number }>("save_guide_zoom");
export const saveGuideModalZoom = callable<[number], { ok: boolean; guideModalZoom: number }>("save_guide_modal_zoom");
export const saveTextViewerZoom = callable<[number], { ok: boolean; textViewerZoom: number }>("save_text_viewer_zoom");
export const saveKeepGuidesOffline = callable<[boolean], { ok: boolean; keepGuidesOffline: boolean }>(
    "save_keep_guides_offline"
);
export const savePinLatestGuides = callable<[boolean], { ok: boolean; pinLatestGuides: boolean }>(
    "save_pin_latest_guides"
);
export const saveDisplayScales = callable<
    [ScaleStep, ScaleStep, ScaleStep, ScaleStep, ScaleStep, ScaleStep, ScaleStep, ScaleStep],
    { ok: boolean; uiSize: ScaleStep; achievementTextScale: ScaleStep; commentsTextScale: ScaleStep; textScale: ScaleStep; titleScale: ScaleStep; headerScale: ScaleStep; bannerScale: ScaleStep; modalScale: ScaleStep }
>("save_display_scales");
export const saveMainUiPreset = callable<
    [boolean, boolean, boolean, boolean],
    { ok: boolean; showSocialHubButton: boolean; showTrackedSetsButton: boolean; showOptionsButton: boolean; showAButtonMode: boolean }
>("save_main_ui_preset");
export const applyPlaystylePreset = callable<
    [string, boolean],
    {
        ok: boolean;
        showPlayButtonMain: boolean;
        showPlayButtonGameOverview: boolean;
        showPlayButtonSearchGames: boolean;
        showPlayTogether: boolean;
        mpFriendsEnabled: boolean;
    }
>("apply_playstyle_preset");
export const saveBlockPadding = callable<[number], { ok: boolean; blockPadding: number }>("save_block_padding");
export const saveButtonSpacing = callable<[ButtonSpacing], { ok: boolean; buttonSpacing: ButtonSpacing }>(
    "save_button_spacing"
);
export const saveMouseKeyboardMode = callable<[boolean], { ok: boolean; mouseKeyboardMode: boolean }>(
    "save_mouse_keyboard_mode"
);
export const saveControllerGlyphStyle = callable<
    [ControllerGlyphStyle],
    { ok: boolean; controllerGlyphStyle: ControllerGlyphStyle }
>("save_controller_glyph_style");
export const saveColoredGlyphs = callable<[boolean], { ok: boolean; coloredGlyphs: boolean }>(
    "save_colored_glyphs"
);
export const saveShowAButtonMode = callable<[boolean], { ok: boolean; showAButtonMode: boolean }>(
    "save_show_a_button_mode"
);
export const saveShowAButtonModeTracked = callable<[boolean], { ok: boolean; showAButtonModeTracked: boolean }>(
    "save_show_a_button_mode_tracked"
);
export const saveShowAButtonModeEvents = callable<[boolean], { ok: boolean; showAButtonModeEvents: boolean }>(
    "save_show_a_button_mode_events"
);
export const saveEventsClickAction = callable<[EventsClickAction], { ok: boolean; eventsClickAction: EventsClickAction }>(
    "save_events_click_action"
);
export const saveTrackedEventsClickAction = callable<
    [TrackedEventsClickAction],
    { ok: boolean; trackedEventsClickAction: TrackedEventsClickAction }
>("save_tracked_events_click_action");
export const saveAchievementStyle = callable<
    [AchievementStyle],
    { ok: boolean; achievementStyle: AchievementStyle }
>("save_achievement_style");
export const saveTrackedHeaderStyle = callable<
    [HeaderStyle],
    { ok: boolean; trackedHeaderStyle: HeaderStyle }
>("save_tracked_header_style");
export const saveNotesHeaderStyle = callable<
    [HeaderStyle],
    { ok: boolean; notesHeaderStyle: HeaderStyle }
>("save_notes_header_style");
export const saveGeneralHeaderStyle = callable<
    [HeaderStyle],
    { ok: boolean; generalHeaderStyle: HeaderStyle }
>("save_general_header_style");
export const saveTrackedEventsHeaderStyle = callable<
    [HeaderStyle],
    { ok: boolean; trackedEventsHeaderStyle: HeaderStyle }
>("save_tracked_events_header_style");
export const saveOptionsHeaderStyle = callable<
    [HeaderStyle],
    { ok: boolean; optionsHeaderStyle: HeaderStyle }
>("save_options_header_style");
export const saveMilestonesHeaderStyle = callable<
    [HeaderStyle],
    { ok: boolean; milestonesHeaderStyle: HeaderStyle }
>("save_milestones_header_style");
export const saveTrackedColor = callable<
    [TrackedColor],
    { ok: boolean; trackedColor: TrackedColor }
>("save_tracked_color");
export const saveMainAchievementFilter = callable<
    [MainAchievementFilter],
    { ok: boolean; mainAchievementFilter: MainAchievementFilter }
>("save_main_achievement_filter");
export const saveMainAchievementSort = callable<
    [AchievementSort],
    { ok: boolean; mainAchievementSort: AchievementSort }
>("save_main_achievement_sort");
export const saveGameOverviewAchievementFilter = callable<
    [MainAchievementFilter],
    { ok: boolean; gameOverviewAchievementFilter: MainAchievementFilter }
>("save_game_overview_achievement_filter");
export const saveGameOverviewAchievementSort = callable<
    [AchievementSort],
    { ok: boolean; gameOverviewAchievementSort: AchievementSort }
>("save_game_overview_achievement_sort");
export const saveFriendAchievementFilter = callable<
    [FriendAchievementFilter],
    { ok: boolean; friendAchievementFilter: FriendAchievementFilter }
>("save_friend_achievement_filter");
export const saveFriendAchievementSort = callable<
    [AchievementSort],
    { ok: boolean; friendAchievementSort: AchievementSort }
>("save_friend_achievement_sort");
export const saveFriendShowAllAchievements = callable<
    [boolean],
    { ok: boolean; friendShowAllAchievements: boolean }
>("save_friend_show_all_achievements");
export const saveMainAchievementAction = callable<
    [MainAchievementAction],
    { ok: boolean; mainAchievementAction: MainAchievementAction }
>("save_main_achievement_action");
export const saveTrackedAchievementAction = callable<
    [TrackedAchievementAction],
    { ok: boolean; trackedAchievementAction: TrackedAchievementAction }
>("save_tracked_achievement_action");
export const saveTrackedSetAButtonMode = callable<
    [TrackedSetAButtonMode],
    { ok: boolean; trackedSetAButtonMode: TrackedSetAButtonMode }
>("save_tracked_set_a_button_mode");

// Dolphin mapper
export const saveDolphinMapperMode = callable<
    [DolphinMapperMode],
    { ok: boolean; dolphinMapperMode: DolphinMapperMode }
>("save_dolphin_mapper_mode");
export const saveDolphinSystemFilter = callable<
    [DolphinSystemFilter],
    { ok: boolean; dolphinSystemFilter: DolphinSystemFilter }
>("save_dolphin_system_filter");
export const saveDolphinBluetoothPassthrough = callable<
    [boolean],
    { ok: boolean; dolphinBluetoothPassthrough: boolean; error?: string }
>("set_dolphin_bluetooth_passthrough");

export const loadDolphinMappings = callable<[], LoadDolphinMappingsResponse>("list_dolphin_mappings");
export const saveDolphinMapping = callable<[DolphinMappingInput], DolphinMappingResponse>("save_dolphin_mapping");
export const deleteDolphinMapping = callable<[string], OkResult>("delete_dolphin_mapping");
export const resetDolphinMappings = callable<[], OkResult>("reset_dolphin_mappings");
export const clearDolphinMappings = callable<[], OkResult>("clear_dolphin_mappings");
export const reorderDolphinMappings = callable<[string[]], ReorderDolphinMappingsResponse>("reorder_dolphin_mappings");
export const applyDolphinMapping = callable<[string], ApplyDolphinMappingResponse>("apply_dolphin_mapping");
export const dolphinGameMappings = callable<[number], DolphinGameMappings>("dolphin_game_mappings");
export const setDolphinGamePassthrough = callable<[number, boolean], { ok: boolean; passthrough?: boolean; sync?: DolphinSyncHotkey | null }>(
    "set_dolphin_game_passthrough"
);
export const pressDolphinSync = callable<[number], { ok: boolean; error?: string }>("press_dolphin_sync");
export const setDolphinGameMapping = callable<[number, DolphinGameMappingSlot, string], { ok: boolean; play?: string; stream?: string }>(
    "set_dolphin_game_mapping"
);

// SMB shares
export const listSmbShares = callable<[boolean, boolean], { shares: SmbShare[] }>("list_smb_shares");
export const addSmbShare = callable<
    [SmbSharePayload],
    { ok: boolean; share?: SmbShare; error?: string; field?: string; shares?: string[] }
>("add_smb_share");
export const updateSmbShare = callable<
    [string, SmbSharePayload],
    { ok: boolean; share?: SmbShare; error?: string; field?: string; shares?: string[] }
>("update_smb_share");
export const deleteSmbShare = callable<
    [string, boolean],
    { ok: boolean; error?: string; blockedBy?: string[] }
>("delete_smb_share");
export const setSmbShareEnabled = callable<
    [string, boolean],
    { ok: boolean; status?: SmbShareStatus; error?: string }
>("set_smb_share_enabled");
export const testSmbShare = callable<
    [SmbSharePayload, string | null],
    { ok: boolean; error?: string; field?: string; shares?: string[] }
>("test_smb_share");
export const linkSmbMountsToDesktop = callable<[], { ok: boolean; linked?: number; error?: string }>(
    "link_smb_mounts_to_desktop"
);

// Cheevo Check
export const getCheevoCheckState = callable<[], CheevoCheckState>("get_cheevo_check_state");
export const getEsDeInfo = callable<[number], { ok: boolean; info?: EsDeInfo | null }>("get_es_de_info");
export const getOwnGameInfo = callable<[number], OwnGameInfo>("get_own_game_info");
export const saveOwnGameInfo = callable<[number, OwnInfoField, string], OwnGameInfo>("save_own_game_info");
export const regroupDiscs = callable<[number], OwnGameInfo>("regroup_discs");
export const nonRaPicturesHeld = callable<[], { ok: boolean; held: boolean }>("non_ra_pictures_held");
export const saveEsDeLink = callable<[boolean, string?], { ok: boolean; esDe?: EsDeLink }>("save_es_de_link");
export const cancelCheevoCheckScan = callable<[], { ok: boolean; running: boolean }>(
    "cancel_cheevo_check_scan"
);
export const getCheevoCheckScanStatus = callable<
    [],
    {
        running: boolean;
        scheduled: boolean;
        scheduledAt: number;
        scheduledFrom: number;
        error: string | null;
        progress: CheevoCheckScanProgress | null;
    }
>("get_cheevo_check_scan_status");
export const startCheevoCheckScan = callable<
    [string, boolean],
    { ok: boolean; error?: string }
>("start_cheevo_check_scan");
export const startCheevoCheckDownload = callable<[], { ok: boolean; error?: string }>(
    "start_cheevo_check_download"
);
export const scheduleCheevoCheckScan = callable<[string, number], { ok: boolean }>(
    "schedule_cheevo_check_scan"
);
export const getCheevoCheckSystems = callable<[], { ok: boolean; systems: CheevoCheckSystem[] }>(
    "get_cheevo_check_systems"
);
export const previewCheevoCheckFolders = callable<
    [string, boolean],
    { ok: boolean; error?: string; cancelled?: boolean; root?: string; rows?: CheevoCheckFolderRow[]; dataConsoles?: number[] }
>("preview_cheevo_check_folders");
export const getCheevoCheckPreviewProgress = callable<[], { ok: boolean; progress: CheevoCheckPreviewProgress | null }>(
    "get_cheevo_check_preview_progress"
);
export const cancelCheevoCheckPreview = callable<[], { ok: boolean; running: boolean }>(
    "cancel_cheevo_check_preview"
);
export const saveCheevoCheckFolderSystems = callable<
    [string, Record<string, CheevoCheckFolderChoice>],
    { ok: boolean }
>("save_cheevo_check_folder_systems");
export const saveCheevoCheckCacheHashes = callable<
    [boolean],
    { ok: boolean; cheevoCheckCacheHashes: boolean }
>("save_cheevo_check_cache_hashes");
export const saveCheevoCheckExtractToRam = callable<
    [boolean],
    { ok: boolean; cheevoCheckExtractToRam: boolean }
>("save_cheevo_check_extract_to_ram");
export const saveCheevoCheckVerifyHashes = callable<
    [boolean],
    { ok: boolean; cheevoCheckVerifyHashes: boolean }
>("save_cheevo_check_verify_hashes");
export const saveCheevoCheckSkipDiscVerify = callable<
    [boolean],
    { ok: boolean; cheevoCheckSkipDiscVerify: boolean }
>("save_cheevo_check_skip_disc_verify");
export const saveCheevoCheckSkipCartVerify = callable<
    [boolean],
    { ok: boolean; cheevoCheckSkipCartVerify: boolean }
>("save_cheevo_check_skip_cart_verify");
export const getLibraryBadgeIdentity = callable<
    [number],
    {
        gameId?: number;
        title?: string;
        systemId?: number;
        achievements?: number;
        matchedBy?: "path" | "name";
        activeUlid?: string;
    }
>("get_library_badge_identity");
export const getLibraryBadgeProgress = callable<
    [number],
    { gameId?: number; earned?: number; total?: number; highestAwardKind?: string | null }
>("get_library_badge_progress");
export const saveLibraryBadge = callable<
    [boolean],
    { ok: boolean; libraryBadge: boolean }
>("save_library_badge");
export const saveMemoriesAutoCapture = callable<
    [boolean],
    { ok: boolean; memoriesAutoCapture: boolean }
>("save_memories_auto_capture");
export const saveMemoriesDeleteSource = callable<
    [boolean],
    { ok: boolean; memoriesDeleteSource: boolean }
>("save_memories_delete_source");
export const saveMemoriesPerPage = callable<
    [number],
    { ok: boolean; memoriesPerPage: number }
>("save_memories_per_page");
export const saveMemoriesVideo = callable<
    [boolean],
    { ok: boolean; memoriesVideo: boolean }
>("save_memories_video");
export const saveMemoriesRemux = callable<
    [boolean],
    { ok: boolean; memoriesRemux: boolean }
>("save_memories_remux");
export const saveMemoriesMuted = callable<
    [boolean],
    { ok: boolean; memoriesMuted: boolean }
>("save_memories_muted");
export const saveLinksOpenInWebBrowser = callable<
    [boolean],
    { ok: boolean; linksOpenInWebBrowser: boolean }
>("save_links_open_in_web_browser");
export const saveMemoriesDeleteSteamClip = callable<
    [boolean],
    { ok: boolean; memoriesDeleteSteamClip: boolean }
>("save_memories_delete_steam_clip");
export const saveMemoriesShareQuality = callable<
    [MemoriesShareQuality],
    { ok: boolean; memoriesShareQuality: MemoriesShareQuality }
>("save_memories_share_quality");
export const saveMemoriesEncodePriority = callable<
    [MemoriesEncodePriority],
    { ok: boolean; memoriesEncodePriority: MemoriesEncodePriority }
>("save_memories_encode_priority");
export const saveMemoriesShareCredit = callable<[boolean], { ok: boolean; memoriesShareCredit: boolean }>(
    "save_memories_share_credit"
);
export const saveMemoriesShareStampName = callable<[boolean], { ok: boolean; memoriesShareStampName: boolean }>(
    "save_memories_share_stamp_name"
);
export const saveMemoriesShareStampBadge = callable<[boolean], { ok: boolean; memoriesShareStampBadge: boolean }>(
    "save_memories_share_stamp_badge"
);
export const probeMemoryShare = callable<
    [number, string],
    {
        ok: boolean;
        username?: string;
        consoleName?: string;
        originalUpTo?: number;
        credit?: boolean;
        stampName?: boolean;
        stampBadge?: boolean;
        error?: string;
    }
>("probe_memory_share");
export const prepareMemoryShare = callable<
    [number, string, number, number, string],
    { ok: boolean; path?: string; kind?: "screenshot" | "clip"; sizeBytes?: number; encoded?: boolean; error?: string }
>("prepare_memory_share");
export const cancelMemoryShare = callable<[], { ok: boolean }>("cancel_memory_share");
export const discardMemoryShare = callable<[string], { ok: boolean }>("discard_memory_share");
export const startMemoriesVideoMove = callable<
    [string],
    { ok: boolean; error?: string }
>("start_memories_video_move");
export const cancelMemoriesVideoMove = callable<
    [],
    { ok: boolean; error?: string }
>("cancel_memories_video_move");
export const getMemoriesVideoMoveStatus = callable<
    [],
    MemoriesVideoMoveStatus
>("memories_video_move_status");
export const readMemoryClipPart = callable<
    [number, string, string, number, number],
    { ok: boolean; error?: string; rootAvailable?: boolean; data?: string; size?: number }
>("read_memory_clip_part");
export const adoptScreenshot = callable<
    [string, number, number, string],
    { ok: boolean; error?: string; gameId?: number; memory?: MemoryRecord; deleteSource?: boolean }
>("adopt_screenshot");
export const adoptClip = callable<
    [string, string, number, number, number],
    { ok: boolean; error?: string; gameId?: number; memory?: MemoryRecord; deleteClip?: boolean }
>("adopt_clip");
export const loadMemories = callable<[number, MemoryDateOrder], MemoriesResponse>("load_memories");
export const loadLatestMemory = callable<[], LatestMemoryResponse>("load_latest_memory");
export const loadMemoryGames = callable<
    [],
    { ok: boolean; games: MemoryGameRow[] }
>("load_memory_games");
export const loadMemoryThumbs = callable<
    [{ gameId: number; path: string }[]],
    { ok: boolean; thumbs: Record<string, string | null> }
>("load_memory_thumbs");
export const loadMemoryFull = callable<
    [number, string],
    { ok: boolean; downscaled?: boolean; dataUri: string | null }
>("load_memory_full");
export const updateMemory = callable<
    [number, string, string | null, string | null, string | null],
    { ok: boolean; error?: string; memory?: MemoryRecord; tagVocabulary?: string[] }
>("update_memory");
export const deleteMemory = callable<
    [number, string],
    { ok: boolean; error?: string; deletedId?: string; remaining?: number }
>("delete_memory");
export const deleteAllMemories = callable<
    [],
    { ok: boolean; removed: number }
>("delete_all_memories");
export const moveMemory = callable<
    [number, string, number, string, string, string],
    { ok: boolean; error?: string; gameId?: number }
>("move_memory");
export const saveMemoryMedia = callable<
    [number, string, string],
    { ok: boolean; error?: string; name?: string }
>("save_memory_media");
export const addMemoryBookmark = callable<
    [number, string, number],
    { ok: boolean; error?: string; bookmark?: MemoryBookmark }
>("add_memory_bookmark");
export const renameMemoryBookmark = callable<
    [number, string, string, string],
    { ok: boolean; error?: string; bookmark?: MemoryBookmark }
>("rename_memory_bookmark");
export const removeMemoryBookmark = callable<
    [number, string, string],
    { ok: boolean; error?: string; deletedId?: string }
>("remove_memory_bookmark");
export const saveMemoryBookmarkClip = callable<
    [number, string, string, string],
    { ok: boolean; error?: string; name?: string }
>("save_memory_bookmark_clip");
export const memoriesExportCounts = callable<
    [],
    MemoriesExportCounts
>("memories_export_counts");
export const memoriesExportWeight = callable<
    [],
    MemoriesExportWeight
>("memories_export_weight");
export const startMemoriesExport = callable<
    [string, boolean],
    { ok: boolean; error?: string; needed?: number; estimate?: MemoriesExportWeight }
>("start_memories_export");
export const listMemoryBundles = callable<
    [string],
    { ok: boolean; error?: string; bundles: MemoryBundleRow[]; scanned: number }
>("list_memory_bundles");
export const startMemoriesImport = callable<
    [string, MemoriesTransferMode],
    { ok: boolean; error?: string; needed?: number }
>("start_memories_import");
export const memoriesTransferStatus = callable<
    [],
    MemoriesTransferStatus
>("memories_transfer_status");
export const cancelMemoriesTransfer = callable<
    [],
    { ok: boolean; error?: string; running: boolean }
>("cancel_memories_transfer");
export const recoverMemoriesRestore = callable<
    [],
    { ok: boolean; error?: string; restored?: number }
>("recover_memories_restore");
export const discardMemoriesRestore = callable<
    [],
    { ok: boolean; error?: string; removed?: number }
>("discard_memories_restore");
export const setNearbyVisible = callable<
    [boolean, boolean, ("memories" | "data")?],
    { ok: boolean; error?: string; visible?: boolean }
>("set_nearby_visible");
export const discoverNearbyDevices = callable<
    [],
    { ok: boolean; error?: string; devices?: NearbyDeviceRow[] }
>("discover_nearby_devices");
export const startNearbyImport = callable<
    [string, boolean, MemoriesTransferMode],
    { ok: boolean; error?: string }
>("start_nearby_import");

export const discoverDataDevices = callable<
    [],
    { ok: boolean; error?: string; devices?: DataDeviceRow[] }
>("discover_data_devices");
export const startDataImport = callable<
    [string, DataKind, DataTransferMode],
    { ok: boolean; error?: string }
>("start_data_import");
export const dataTransferStatus = callable<[], DataTransferStatus>("data_transfer_status");
export const cancelDataTransfer = callable<[], { ok: boolean; error?: string }>("cancel_data_transfer");
export const getDataTransferLocalSummary = callable<[], DataTransferSummary>("get_data_transfer_local_summary");

type MultiplayerReply = { ok: boolean; error?: string; gate?: string; detail?: Record<string, string> };

export const multiplayerSetVisible = callable<[boolean, boolean], { ok: boolean; error?: string; visible?: boolean }>("multiplayer_set_visible");
export const multiplayerDiscover = callable<[], MultiplayerRoomsReply>("multiplayer_discover");
export const multiplayerRoomsPage = callable<[MultiplayerRoomsPage, boolean], MultiplayerRoomsReply>("multiplayer_rooms_page");
export const multiplayerLookup = callable<[string], { ok: boolean; error?: string; room?: MultiplayerRoomRow }>("multiplayer_lookup");
export const multiplayerGames = callable<[], { ok: boolean; scanned: boolean; games: MultiplayerGame[]; installedCores?: string[] }>("multiplayer_games");
export const multiplayerInstalledCores = callable<[], { ok: boolean; cores: string[] }>("multiplayer_installed_cores");
export const multiplayerCheck = callable<[MultiplayerMode, number, string, string], MultiplayerCheck>("multiplayer_check");
export const multiplayerModes = callable<[number, string], MultiplayerModes>("multiplayer_modes");
export type GameFilePickResult = { ok: boolean; error?: string; title?: string; label?: string };
export const multiplayerPickGameFile = callable<[gameId: number, path: string], GameFilePickResult>("multiplayer_pick_game_file");
export const multiplayerForgetPickedGame = callable<[gameId: number], { ok: boolean }>("multiplayer_forget_picked_game");
export const multiplayerPickStartFolder = callable<[], { ok: boolean; folder: string }>("multiplayer_pick_start_folder");
export const multiplayerHost = callable<
    [MultiplayerMode, number, boolean, string, boolean, string, number, string, string, MultiplayerWhere, boolean, boolean, boolean, string, number, boolean, boolean, boolean],
    MultiplayerReply & { room?: MultiplayerHostedRoom }
>("multiplayer_host");
export const multiplayerRoomOptions = callable<
    [boolean | null, string | null, boolean | null, boolean | null, boolean | null, (MultiplayerAdapter | null)?, (number | null)?, (boolean | null)?, (number | null)?, (boolean | null)?, (boolean | null)?, (boolean | null)?, (boolean | null)?],
    MultiplayerReply & { room?: MultiplayerHostedRoom }
>("multiplayer_room_options");
export const multiplayerSetPads = callable<[number], { ok: boolean }>("multiplayer_set_pads");
export const multiplayerGameOptions = callable<[number], { ok: boolean; options: MultiplayerGameOptions }>("multiplayer_game_options");
export const multiplayerSetGameOptions = callable<[number, Partial<MultiplayerGameOptions>], { ok: boolean; error?: string }>(
    "multiplayer_set_game_options"
);
export const multiplayerCloseRoom = callable<[], { ok: boolean; error?: string }>("multiplayer_close_room");
export const multiplayerDropSeat = callable<[number, string], { ok: boolean; error?: string }>("multiplayer_drop_seat");
export const multiplayerGiveControls = callable<[number], { ok: boolean; landed?: boolean; error?: string }>(
    "multiplayer_give_controls"
);
export const multiplayerJoin = callable<[string, string, boolean], MultiplayerReply>("multiplayer_join");
export const multiplayerSetReady = callable<[boolean, string], MultiplayerReply>("multiplayer_set_ready");
export const multiplayerStart = callable<[string], MultiplayerReply & { appid?: number; title?: string; round?: number }>("multiplayer_start");
export const multiplayerStartCancel = callable<[string], MultiplayerReply>("multiplayer_start_cancel");
export const multiplayerSay = callable<[string], MultiplayerReply>("multiplayer_say");
export const multiplayerFriends = callable<[], MultiplayerFriendsState>("multiplayer_friends");
export const multiplayerFriendAdd = callable<[string], MultiplayerReply & { name?: string; ulid?: string; friend?: boolean }>(
    "multiplayer_friend_add"
);
export const multiplayerFriendAddSeat = callable<[number, string], MultiplayerReply>("multiplayer_friend_add_seat");
export const multiplayerFriendAnswer = callable<[string, boolean], MultiplayerReply>("multiplayer_friend_answer");
export const multiplayerFriendRemove = callable<[string], MultiplayerReply>("multiplayer_friend_remove");
export const multiplayerFriendDismiss = callable<[string], MultiplayerReply>("multiplayer_friend_dismiss");
export const multiplayerRunningApp = callable<[string], MultiplayerReply>("multiplayer_running_app");
export const multiplayerFriendMessages = callable<[string], MultiplayerReply & { messages?: MultiplayerMessage[]; unreadBefore?: number }>(
    "multiplayer_friend_messages"
);
export const multiplayerFriendSend = callable<[string, string], MultiplayerReply>("multiplayer_friend_send");
export const multiplayerFriendInvite = callable<[string], MultiplayerReply & { name?: string }>("multiplayer_friend_invite");
export const multiplayerFriendJoin = callable<[string, string, boolean], MultiplayerReply & { room?: MultiplayerRoomRow }>("multiplayer_friend_join");
export const multiplayerAcceptInvite = callable<[string, boolean], MultiplayerReply>("multiplayer_accept_invite");
export const multiplayerJoinBroadcast = callable<[string, boolean], MultiplayerReply>("multiplayer_join_broadcast");
export const multiplayerSendSos = callable<[], MultiplayerReply & { room?: MultiplayerHostedRoom }>("multiplayer_send_sos");
export const multiplayerFriendAvatars = callable<[pics: string[], fetch?: boolean], { avatars: Record<string, string> }>(
    "multiplayer_friend_avatars"
);
export const multiplayerLoadCollage = callable<[], { ok: boolean; collage: { key?: unknown; image?: unknown; tile?: unknown } | null }>(
    "multiplayer_load_collage"
);
export const multiplayerSaveCollage = callable<[{ key: string; image: string; tile: string[] }], { ok: boolean }>("multiplayer_save_collage");
export const multiplayerChangeGame = callable<[MultiplayerMode, number, string], MultiplayerReply & { room?: MultiplayerHostedRoom }>("multiplayer_change_game");
export const multiplayerGuestGames = callable<[], { ok: boolean; error?: string; games?: MultiplayerGuestGame[] }>("multiplayer_guest_games");
export const multiplayerGuestGame = callable<[number], MultiplayerReply>("multiplayer_guest_game");
export const multiplayerLeave = callable<[], { ok: boolean; error?: string }>("multiplayer_leave");
export const multiplayerVoteStart = callable<["vote" | "pick", number[]], MultiplayerReply>("multiplayer_vote_start");
export const multiplayerVoteCancel = callable<[], MultiplayerReply>("multiplayer_vote_cancel");
export const multiplayerVote = callable<[vote: number, pick: number], MultiplayerReply>("multiplayer_vote");
export const multiplayerTakeRefreshNote = callable<[], { ok: boolean; show: boolean }>("multiplayer_take_refresh_note");
export const multiplayerRefreshNoteDue = callable<[], { ok: boolean; show: boolean }>("multiplayer_refresh_note_due");
export const runningGameClosable = callable<[appid: number], { ok: boolean; error?: string; emulator?: string }>("running_game_closable");
export const closeRunningGame = callable<[appid: number], { ok: boolean; error?: string; emulator?: string }>("close_running_game");

type RetroArchQuitNote = { kind: "binds"; buttons: GlyphButton[] } | { kind: "keyboard"; key: string };
export type RetroArchCombo = { value: string; buttons: GlyphButton[]; hold: boolean };
export type RetroArchQuitStatus = {
    found: boolean;
    value: string;
    combo: { buttons: GlyphButton[]; hold: boolean } | null;
    confirm: boolean;
    confirmCombo?: boolean;
    menu: string;
    others: RetroArchQuitNote[];
    choices: RetroArchCombo[];
};
export type RetroArchMenuStatus = {
    found: boolean;
    value: string;
    quit: string;
    others: RetroArchQuitNote[];
    choices: RetroArchCombo[];
};
type RetroArchQuitChange = ({ ok: true } & RetroArchQuitStatus) | { ok: false; error: string };
export const retroarchQuitHotkey = callable<[], RetroArchQuitStatus>("retroarch_quit_hotkey");
export const setRetroarchQuitCombo = callable<[value: string], RetroArchQuitChange>("set_retroarch_quit_combo");
export const setRetroarchQuitConfirm = callable<[on: boolean], RetroArchQuitChange>("set_retroarch_quit_confirm");
export const retroarchMenuHotkey = callable<[], RetroArchMenuStatus>("retroarch_menu_hotkey");
export const setRetroarchMenuCombo = callable<[value: string], ({ ok: true } & RetroArchMenuStatus) | { ok: false; error: string }>(
    "set_retroarch_menu_combo"
);

export const multiplayerLounge = callable<[game: MultiplayerLoungeGame, act: "move" | "start" | "clear" | "join", cell: number, to: number], MultiplayerReply>(
    "multiplayer_lounge"
);
export const multiplayerRoomStatus = callable<[], MultiplayerRoomStatus>("multiplayer_room_status");
export const multiplayerVoiceJoin = callable<[boolean], { ok: boolean; error?: string; on?: boolean }>("multiplayer_voice_join");
export const multiplayerVoiceSend = callable<[number, string, string, number], { ok: boolean; error?: string }>(
    "multiplayer_voice_send"
);
export const multiplayerVoiceCanceller = callable<[boolean], {
    ok: boolean;
    error?: string;
    active?: boolean;
    duck?: boolean;
    kind?: string;
}>("multiplayer_voice_canceller");
export const multiplayerVoiceDuck = callable<[boolean, number], { ok: boolean }>("multiplayer_voice_duck");
export const multiplayerVoiceConfig = callable<[], {
    ok: boolean;
    error?: string;
    servers?: RTCIceServer[];
    policy?: string;
    available?: boolean;
}>("multiplayer_voice_config");
export const multiplayerVoiceLog = callable<[string, boolean], { ok: boolean }>("multiplayer_voice_log");
export const multiplayerLog = callable<[string], { ok: boolean }>("multiplayer_log");
export const multiplayerGameStreams = callable<[], { ok: boolean; streams?: { id: number; app: string }[] }>(
    "multiplayer_game_streams"
);
export const multiplayerGameVolumeRecords = callable<
    [],
    { ok: boolean; records?: Record<string, { original: number; set: number }> }
>("multiplayer_game_volume_records");
export const multiplayerGameVolumeRecord = callable<[string, number | null, number | null], { ok: boolean; original?: number }>(
    "multiplayer_game_volume_record"
);
export const multiplayerGameVolumePutBack = callable<[string, number[]], { ok: boolean }>("multiplayer_game_volume_put_back");
export const multiplayerRoomVolumesGet = callable<[number], {
    ok: boolean;
    game?: number;
    incoming?: number;
    duck?: boolean;
    duckStrength?: number;
    output?: string;
}>(
    "multiplayer_room_volumes_get"
);
export type StreamStatus = {
    ok: boolean;
    ready: boolean;
    sunshine: boolean;
    moonlight: boolean;
    appid: number;
    version: string;
    busy: string;
    stage: string;
    error: string;
    progress: number;
};
export const streamStatus = callable<[], StreamStatus>("stream_status");
export const streamSize = callable<[], { ok: boolean; size: string }>("stream_size");
export const streamSetUp = callable<[], StreamStatus>("stream_set_up");
export const streamFinishSetup = callable<[appid: number], StreamStatus>("stream_finish_setup");
export const streamUpdate = callable<[], StreamStatus>("stream_update");
export const saveMpChatToastsInGame = callable<[boolean], { ok: boolean; mpChatToastsInGame: boolean }>(
    "save_mp_chat_toasts_in_game"
);
export const saveMpSteadyWifi = callable<[boolean], { ok: boolean; mpSteadyWifi: boolean }>("save_mp_steady_wifi");
export const saveSteadyWifiOption = callable<[string, boolean], { ok: boolean } & Partial<Record<string, boolean>>>("save_steady_wifi_option");
export const saveMpStreamSlowConnection = callable<[boolean], { ok: boolean; mpStreamSlowConnection: boolean }>(
    "save_mp_stream_slow_connection"
);
export const saveMpStreamFull4k = callable<[boolean], { ok: boolean; mpStreamFull4k: boolean }>(
    "save_mp_stream_full_4k"
);
export const saveMpStreamOverlay = callable<[boolean], { ok: boolean; mpStreamOverlay: boolean }>(
    "save_mp_stream_overlay"
);
export const saveMpStreamVsync = callable<[boolean], { ok: boolean; mpStreamVsync: boolean }>(
    "save_mp_stream_vsync"
);
export const saveMpStreamFramePacing = callable<[boolean], { ok: boolean; mpStreamFramePacing: boolean }>(
    "save_mp_stream_frame_pacing"
);
export const saveMpStreamScreenWarningOff = callable<[boolean], { ok: boolean; mpStreamScreenWarningOff: boolean }>(
    "save_mp_stream_screen_warning_off"
);
export const saveMpUnreadyStartWarningOff = callable<[boolean], { ok: boolean; mpUnreadyStartWarningOff: boolean }>(
    "save_mp_unready_start_warning_off"
);
export const streamRemove = callable<[], { ok: boolean; appid?: number; error?: string }>("stream_remove");

export type HotspotDevice = { mac: string; address: string; name: string };
export type HotspotStatus = {
    ok: boolean;
    error?: string;
    seq: number;
    state: "off" | "starting" | "host" | "joining" | "guest" | "stopping";
    role: "host" | "guest" | "";
    ssid: string;
    private: boolean;
    code: string;
    address: string;
    example: string;
    devices: HotspotDevice[];
    host: string;
    paused: string;
    uplink: string;
    canStay: boolean;
    dfs: boolean;
    sharing: boolean;
    internet: boolean;
    startedAt: number;
    endsAt: number;
};
export type HotspotRow = { ssid: string; private: boolean; strength: number };
export const hotspotStatus = callable<[], HotspotStatus>("hotspot_status");
export const hotspotSet = callable<[on: boolean, privateHotspot: boolean], HotspotStatus>("hotspot_set");
export const hotspotScan = callable<[], { ok: boolean; error?: string; hotspots: HotspotRow[] }>("hotspot_scan");
export const hotspotJoin = callable<[ssid: string, code: string], HotspotStatus>("hotspot_join");
export const hotspotLeave = callable<[], HotspotStatus>("hotspot_leave");
export const hotspotSetPrivate = callable<[boolean], HotspotStatus>("hotspot_set_private");
export const saveHotspotIntroOff = callable<[boolean], { ok: boolean; hotspotIntroOff: boolean }>("save_hotspot_intro_off");
export const saveHotspotDedicated = callable<[boolean], { ok: boolean; hotspotDedicated: boolean }>("save_hotspot_dedicated");
export type EmulatorKind = "retroarch" | "dolphin" | "pcsx2" | "duckstation" | "ppsspp" | "rmg" | "melonds" | "azahar" | "eden" | "xemu";
type EmulatorSteam = { appid: number; ours: boolean; key: string };
export type EmulatorBackup = { path: string; version: string; size: number };
type EmulatorFlatpak = {
    id: string;
    installed: boolean;
    version: string;
    scope: "" | "user" | "system";
    latest: string;
    size: number;
    update: boolean;
    newerThanStable: boolean;
    checkFailed: boolean;
    steam: EmulatorSteam | null;
};
export type EmulatorAppImage = {
    path: string;
    key: string;
    fileName: string;
    version: string;
    repo: string;
    howFound: "pointed" | "updInfo" | "launcher" | "name";
    ours: boolean;
    missing: boolean;
    latest: string;
    update: boolean;
    newerThanStable: boolean;
    checkFailed: boolean;
    build: "" | "stable" | "nightly";
    kept: string;
    stableNewEnough: boolean;
    steam: EmulatorSteam | null;
    backups: EmulatorBackup[];
};
export type EmulatorEntry = {
    kind: EmulatorKind;
    name: string;
    achievements: boolean;
    fileName: string;
    flatpak: EmulatorFlatpak;
    appimages: EmulatorAppImage[];
    leftovers: { target: string; backups: EmulatorBackup[] }[];
    found: boolean;
};
export type RetroArchCore = {
    core: string;
    name: string;
    version: string;
    size: number;
    path: string;
    backups: EmulatorBackup[];
    installed: boolean;
    ours: boolean;
    update: boolean;
    checkFailed: boolean;
};
export type RetroArchSystem = {
    id: number;
    name: string;
    hasGames: boolean;
    recommendedCore: string;
    cores: RetroArchCore[];
};
export type EmulatorInventory = {
    ok: boolean;
    appsDir: string;
    flatpakAvailable: boolean;
    retroarch: {
        kind: "retroarch";
        name: string;
        flatpak: EmulatorFlatpak;
        found: boolean;
        configFound: boolean;
        coresDir: string;
        nightlyDate: string;
        updates: number;
        systems: RetroArchSystem[];
    };
    emulators: EmulatorEntry[];
    keepBackups?: boolean;
};
export const saveEmulatorKeepBackups = callable<[keep: boolean], { ok: boolean; keepBackups: boolean }>("save_emulator_keep_backups");
export const emulatorsInventory = callable<[refresh: boolean], EmulatorInventory>("emulators_inventory");
export const emulatorsIdentify = callable<[path: string], { ok: boolean; error?: string; path?: string; kind?: string }>(
    "emulators_identify"
);
export const emulatorsForget = callable<[kind: string, path: string], { ok: boolean; inventory?: EmulatorInventory }>(
    "emulators_forget"
);
export const emulatorsPoint = callable<[kind: string, path: string], { ok: boolean; error?: string; inventory?: EmulatorInventory }>(
    "emulators_point"
);
export type EmulatorJobState = {
    job: string;
    kind: string;
    target: string;
    names: string[];
    stage: "queued" | "step" | "download" | "flatpak" | "done" | "failed";
    progress: number;
    step: number;
    steps: number;
    error: string;
    left: string[];
};
export type EmulatorJobStart = {
    ok: boolean;
    job?: string;
    error?: string;
    name?: string;
    installed?: string;
    stable?: string;
};
export const emulatorsStatus = callable<[], {
    ok: boolean;
    busy: boolean;
    running?: string;
    queued: string[];
    state: EmulatorJobState | null;
}>(
    "emulators_status"
);
export const emulatorsInstallCores = callable<[cores: string[], target: string], EmulatorJobStart>("emulators_install_cores");
export const emulatorsUpdateCores = callable<[cores: string[], target: string], EmulatorJobStart>(
    "emulators_update_cores"
);
export const emulatorsInstallFlatpak = callable<[kind: string, target: string], EmulatorJobStart>("emulators_install_flatpak");
export const emulatorsUpdateFlatpak = callable<[kind: string, force: boolean, target: string], EmulatorJobStart>(
    "emulators_update_flatpak"
);
export const emulatorsPlanBegin = callable<[], { ok: boolean; error?: string; plan?: string }>("emulators_plan_begin");
export const emulatorsPlanStep = callable<[plan: string, step: FixStep, force: boolean], EmulatorJobStart>("emulators_plan_step");
export const emulatorsPlanClient = callable<[plan: string, undo: { do: string; appid?: number; kind?: string; via?: string; path?: string }],
    { ok: boolean }>("emulators_plan_client");
export const emulatorsPlanEnd = callable<[plan: string], { ok: boolean }>("emulators_plan_end");
export const emulatorsPlanAbort = callable<[plan: string], { ok: boolean; client: EmulatorClientUndo[]; left?: string[] }>(
    "emulators_plan_abort"
);
export type EmulatorClientUndo = { undo: "client"; do: string; appid?: number; key?: string };
export const emulatorsPlanAbandon = callable<[], { ok: boolean; client: EmulatorClientUndo[] }>("emulators_plan_abandon");
export const emulatorsPendingClient = callable<[], { ok: boolean; client: EmulatorClientUndo[] }>("emulators_pending_client");
export const emulatorsClearPendingClient = callable<[], { ok: boolean }>("emulators_clear_pending_client");
export const emulatorsRestore = callable<[path: string, backup: string, target: string], EmulatorJobStart>("emulators_restore");
export const emulatorsDeleteBackup = callable<[path: string, target: string], EmulatorJobStart>("emulators_delete_backup");
export const emulatorsSwitchBuild = callable<[path: string, target: string], EmulatorJobStart>("emulators_switch_build");
export const emulatorsUninstall = callable<[kind: string, via: "flatpak" | "appimage" | "core", item: string, target: string],
    EmulatorJobStart>("emulators_uninstall");
export const emulatorsRecordShortcut = callable<[key: string, appid: number], { ok: boolean }>("emulators_record_shortcut");
export const emulatorsForgetShortcut = callable<[key: string], { ok: boolean }>("emulators_forget_shortcut");
export const emulatorsShortcutChanges = callable<[kind: string], { ok: boolean; changes: { system: string; current: string }[] }>(
    "emulators_shortcut_changes"
);
export const emulatorsInstallAppimage = callable<[kind: string, target: string], EmulatorJobStart>("emulators_install_appimage");
export const emulatorsInstallTool = callable<[kind: "srm", target: string], EmulatorJobStart>("emulators_install_tool");
export const emulatorsUpdateAppimage = callable<[path: string, force: boolean, target: string], EmulatorJobStart>(
    "emulators_update_appimage"
);
export const multiplayerOutputVolumeGet = callable<[], { ok: boolean; volume: number | null }>("multiplayer_output_volume_get");
export const multiplayerOutputVolumeSet = callable<[number], { ok: boolean }>("multiplayer_output_volume_set");
export const multiplayerRoomVolumesSet = callable<[number, number, number, string, boolean, number], { ok: boolean }>(
    "multiplayer_room_volumes_set"
);
export const streamPadSwap = callable<[], { ok: boolean; swap: [number, number] | null; done: boolean; builtInLast?: boolean }>("stream_pad_swap");
export const multiplayerPrepareLaunch = callable<
    [string, boolean, string, string, number | null],
    MultiplayerReply & { appid?: number; options?: string; original?: string; session?: string; rename?: string; name?: string; steamInput?: number; inputProfile?: boolean }
>("multiplayer_prepare_launch");
export const multiplayerLaunchStarted = callable<[], { ok: boolean; error?: string; gameId?: number; builtInLast?: boolean }>("multiplayer_launch_started");
export const multiplayerLaunchHeld = callable<[], { ok: boolean }>("multiplayer_launch_held");
export const multiplayerLaunchEnded = callable<[], { ok: boolean }>("multiplayer_launch_ended");
export const multiplayerPlayInfo = callable<[number, PlayChoice, (MultiplayerMode | "")?, (number | null)?], PlayInfo>(
    "multiplayer_play_info"
);
export const multiplayerSearchMarks = callable<[number[]], {
    ok: boolean;
    marks: { gameId: number; launchable: boolean; host: string | null }[];
    tools: { emudeck?: boolean; srm?: boolean };
}>("multiplayer_search_marks");
export const multiplayerPlayChoices = callable<[number], PlayChoices>("multiplayer_play_choices");
export const saveBackupsPlayStarted = callable<[number, PlayChoice], { ok: boolean }>(
    "save_backups_play_started"
);
export const saveBackupsPlayEnded = callable<[], { ok: boolean }>("save_backups_play_ended");
export const dolphinMappingPlayStarted = callable<
    [number, PlayChoice, number],
    { ok: boolean; applied?: boolean; prepare?: boolean; builtInLast?: boolean }
>(
    "dolphin_mapping_play_started"
);
export const saveBackupsInfo = callable<[number], SaveBackupsInfo>("save_backups_info");
export const saveBackupsRestore = callable<[number, string], { ok: boolean; error?: string }>("save_backups_restore");
export const saveBackupsClear = callable<[number], { ok: boolean }>("save_backups_clear");
export const saveBackupsSetGame = callable<
    [number, number | null, boolean | null, boolean | null],
    { ok: boolean; interval?: number; off?: boolean; folder?: boolean }
>("save_backups_set_game");
export const saveFolderChoose = callable<[string], { ok: boolean; error?: string }>("save_folder_choose");
export const saveFolderCheck = callable<
    [number, PlayChoice, boolean, string, string],
    { ok: boolean } & ({ ask?: undefined; key?: undefined } | (SaveFolderQuestion & { key: string }))
>("save_folder_check");
export const saveBackupsSetConsole = callable<[number, boolean], { ok: boolean; consoleOff: boolean }>("save_backups_set_console");
export const multiplayerCouchChoices = callable<[number], CouchChoices>("multiplayer_couch_choices");
export type PlayInstallRow = { kind: EmulatorKind; via: "flatpak" | "appimage"; label: string; name: string; noAchievements: boolean }
    & ({ state: "add"; install: EmulatorInstall; key: string } | { state: "install" });
export const multiplayerInstallRows = callable<["play" | "couch", number], { ok: boolean; installs: PlayInstallRow[] }>(
    "multiplayer_install_rows"
);
export const multiplayerSetVersion = callable<[number, string], { ok: boolean }>("multiplayer_set_version");
export const multiplayerSetDisc = callable<[number, string], { ok: boolean }>("multiplayer_set_disc");
export const multiplayerVersionName = callable<[number, string], { ok: boolean; name: string }>("multiplayer_version_name");
export const multiplayerVersionLabels = callable<[number, number | null], PlayInfo | { ok: false; needsSettings?: boolean }>(
    "multiplayer_version_labels"
);
export const multiplayerSavePlayPick = callable<[number, "play" | "couch", PlayPick | null], { ok: boolean }>("multiplayer_save_play_pick");
export const multiplayerOpenInDesktop = callable<[string], { ok: boolean; error?: string }>("multiplayer_open_in_desktop");
export const multiplayerPreparePlay = callable<
    [number, string, string, PlayChoice, number | null, number, number | null],
    MultiplayerReply & { appid?: number; options?: string; original?: string; session?: string; rename?: string; name?: string; steamInput?: number; inputProfile?: boolean }
>("multiplayer_prepare_play");
export const multiplayerSetPlayAdapter = callable<[number, MultiplayerAdapter], { ok: boolean }>("multiplayer_set_play_adapter");
export const multiplayerSetControlsOption = callable<[number, ControlsOption, string], { ok: boolean }>(
    "multiplayer_set_controls_option"
);
export const multiplayerSetDolphinOption = callable<[number, DolphinOption, FakeHdr], { ok: boolean }>(
    "multiplayer_set_dolphin_option"
);
export const multiplayerSetSkipBootLogo = callable<[number, FakeHdr], { ok: boolean }>(
    "multiplayer_set_skip_boot_logo"
);
export const multiplayerSetRetroarchShaders = callable<
    [number, ShaderChoice],
    { ok: boolean; error?: string; shaders?: ShadersInfo }
>("multiplayer_set_retroarch_shaders");
export const multiplayerSetRetroarchBilinear = callable<[number, ShaderChoice], { ok: boolean; error?: string; shaders?: ShadersInfo }>(
    "multiplayer_set_retroarch_bilinear"
);
export const multiplayerRetroarchUseVulkan = callable<[number], { ok: boolean; error?: string; shaders?: ShadersInfo }>(
    "multiplayer_retroarch_use_vulkan"
);
export const multiplayerRestoreRecord = callable<[], { ok: boolean; record: MultiplayerRestoreRecord | null }>("multiplayer_restore_record");
export const multiplayerClearRestore = callable<[string], { ok: boolean; error?: string }>("multiplayer_clear_restore");
export const multiplayerNoteRename = callable<[string, string], { ok: boolean }>("multiplayer_note_rename");
export const multiplayerNoteProfiles = callable<
    [string, { account: string; pads: { serial: string; type: number; index: number; url: string }[] }],
    { ok: boolean }
>("multiplayer_note_profiles");

export const loadMemoryViewPrefs = callable<[], MemoryViewPrefs>("load_memory_view_prefs");
export const saveMemoryViewPrefs = callable<
    [
        number | null,
        MemoryDateOrder | null,
        number | null,
        number | null,
        string | null,
        string | null,
        string | null,
        MemoryTagSort | null,
        number | null
    ],
    MemoryViewPrefs
>("save_memory_view_prefs");
export const saveCheevoCheckVerifySpeed = callable<
    [string],
    { ok: boolean; cheevoCheckVerifySpeed: string }
>("save_cheevo_check_verify_speed");

export const saveCheevoCheckScanCollapsed = callable<
    [boolean],
    { ok: boolean; cheevoCheckScanCollapsed: boolean }
>("save_cheevo_check_scan_collapsed");

export const saveCheevoCheckResultsCollapsed = callable<
    [boolean],
    { ok: boolean; cheevoCheckResultsCollapsed: boolean }
>("save_cheevo_check_results_collapsed");

export const saveCheevoCheckVerifyCollapsed = callable<
    [boolean],
    { ok: boolean; cheevoCheckVerifyCollapsed: boolean }
>("save_cheevo_check_verify_collapsed");

export const saveCheevoCheckOptionsCollapsed = callable<
    [boolean],
    { ok: boolean; cheevoCheckOptionsCollapsed: boolean }
>("save_cheevo_check_options_collapsed");
export const updateCheevoCheckReferenceData = callable<
    [],
    { ok: boolean; updated: number; failed: number }
>("update_cheevo_check_reference_data");
export const saveCheevoCheckReport = callable<
    [string, string],
    { ok: boolean; error?: string; name?: string; path?: string }
>("save_cheevo_check_report");
export const clearCheevoCheckHashCache = callable<[], { ok: boolean; cleared: number }>(
    "clear_cheevo_check_hash_cache"
);
export const getCheevoCheckLastSystemId = callable<[], { ok: boolean; cheevoCheckLastSystemId: number }>(
    "get_cheevo_check_last_system_id"
);
export const saveCheevoCheckLastSystemId = callable<[number], { ok: boolean; cheevoCheckLastSystemId: number }>(
    "save_cheevo_check_last_system_id"
);

// Path picker
export const listDirectory = callable<
    [
        path: string,
        includeFiles: boolean,
        includeFolders: boolean,
        extensions: string[] | null,
        showHidden: boolean,
        sort: DirectorySort,
        page: number
    ],
    DirectoryListing
>("list_directory");
export const listMounts = callable<[], { mounts: MountEntry[] }>("list_mounts");

// File Watcher
export const getFileWatcherState = callable<[], FileWatcherState>("get_file_watcher_state");
export const getFileWatcherPassStatus = callable<[], { pass: FileWatcherPass | null }>(
    "get_file_watcher_pass_status"
);
export const startFileWatcherPass = callable<[], { ok: boolean; error?: string }>(
    "start_file_watcher_pass"
);
export const cancelFileWatcherPass = callable<[], { ok: boolean; cancelled: boolean }>(
    "cancel_file_watcher_pass"
);
export const saveFileWatcherReport = callable<
    [string, string],
    { ok: boolean; error?: string; name?: string }
>("save_file_watcher_report");
export const addFileWatcherRoot = callable<
    [string],
    { ok: boolean; error?: string; label?: string; root?: FileWatcherRoot }
>("add_file_watcher_root");
export const removeFileWatcherRoot = callable<[number], { ok: boolean; error?: string }>(
    "remove_file_watcher_root"
);
export const updateFileWatcherRoot = callable<
    [number, string | null, string[] | null],
    { ok: boolean; error?: string; root?: FileWatcherRoot }
>("update_file_watcher_root");
export const forgetFileWatcherRootHashes = callable<
    [number],
    { ok: boolean; error?: string; removed?: number }
>("forget_file_watcher_root_hashes");
export const updateFileWatcherSchedule = callable<
    [boolean, number, number, number, number],
    { ok: boolean; schedule: FileWatcherSchedule; lastCompletedAt: number; nextDueAt: number }
>("update_file_watcher_schedule");
export const updateFileWatcherWindow = callable<
    [boolean, [number, number], [number, number]],
    { ok: boolean; window: FileWatcherWindow; lastCompletedAt: number; nextDueAt: number }
>("update_file_watcher_window");
export const saveBatterySaverDisablesFileWatcher = callable<
    [boolean],
    { ok: boolean; batterySaverDisablesFileWatcher: boolean }
>("save_battery_saver_disables_file_watcher");
export const saveBatterySaverDisablesMemories = callable<
    [boolean],
    { ok: boolean; batterySaverDisablesMemories: boolean }
>("save_battery_saver_disables_memories");
export const saveBatterySaverDisablesMilestones = callable<
    [boolean],
    { ok: boolean; batterySaverDisablesMilestones: boolean }
>("save_battery_saver_disables_milestones");
export const saveBatterySaverDisablesEzFriends = callable<
    [boolean],
    { ok: boolean; batterySaverDisablesEzFriends: boolean }
>("save_battery_saver_disables_ez_friends");
export const saveFileWatcherSpeed = callable<
    [FileWatcherSpeed],
    { ok: boolean; fileWatcherSpeed: FileWatcherSpeed }
>("save_file_watcher_speed");
export const saveFileWatcherRunDuringGames = callable<
    [boolean],
    { ok: boolean; fileWatcherRunDuringGames: boolean }
>("save_file_watcher_run_during_games");
export const getFileWatcherFindingRoots = callable<
    [FileWatcherBucket],
    { ok: boolean; roots: Array<{ rootId: number; count: number }> }
>("get_file_watcher_finding_roots");
export const getFileWatcherFindings = callable<
    [FileWatcherBucket, number, number | null, number, string],
    { ok: boolean; rows: FileWatcherFinding[] }
>("get_file_watcher_findings");
export const getFileWatcherExcludedRoots = callable<
    [],
    { ok: boolean; roots: Array<{ rootId: number; count: number; dirs: number; files: number }> }
>("get_file_watcher_excluded_roots");
export const getFileWatcherExcluded = callable<
    [number, number | null, number, string],
    { ok: boolean; rows: FileWatcherExcludedRow[] }
>("get_file_watcher_excluded");
export const dismissFileWatcherFinding = callable<
    [number, string, "accept" | "forget"],
    { ok: boolean; error?: string }
>("dismiss_file_watcher_finding");
export const clearFileWatcherReport = callable<[], { ok: boolean; cleared: number }>(
    "clear_file_watcher_report"
);
export const clearFileWatcherMap = callable<[], { ok: boolean; error?: string; cleared: number }>(
    "clear_file_watcher_map"
);
export const clearFileWatcherEverything = callable<[], { ok: boolean; cleared: number }>(
    "clear_file_watcher_everything"
);
export const clearFileWatcherRunTimes = callable<
    [],
    { ok: boolean; error?: string; lastCompletedAt: number; nextDueAt: number }
>("clear_file_watcher_run_times");

export const getDeckControllerStatus = callable<[], DeckControllerStatus>("get_deck_controller_status");
export const setDeckControllerDisabled = callable<[boolean], SetDeckControllerResponse>("set_deck_controller_disabled");
export const saveLanguage = callable<[LanguageCode], { ok: boolean; language: LanguageCode }>("save_language");
export const saveFriendRefreshDelayMs = callable<[number], { ok: boolean; friendRefreshDelayMs: number }>(
    "save_friend_refresh_delay_ms"
);
export const saveActivityCacheMinutes = callable<[number], { ok: boolean; activityCacheMinutes: number }>(
    "save_activity_cache_minutes"
);
export const saveTrickleLookbackHours = callable<[number], { ok: boolean; trickleLookbackHours: number }>(
    "save_trickle_lookback_hours"
);
export const saveActivityFriendsPerTick = callable<[number], { ok: boolean; activityFriendsPerTick: number }>(
    "save_activity_friends_per_tick"
);
export const saveSocialGameTicker = callable<[boolean], { ok: boolean; socialGameTicker: boolean }>(
    "save_social_game_ticker"
);
export const saveSocialHubTicker = callable<[boolean], { ok: boolean; socialHubTicker: boolean }>(
    "save_social_hub_ticker"
);
export const saveSocialActivityTrickleService = callable<[boolean], { ok: boolean; socialActivityTrickleService: boolean }>(
    "save_social_activity_trickle_service"
);
export const saveTrickleFavoritesOnly = callable<[boolean], { ok: boolean; trickleFavoritesOnly: boolean }>(
    "save_trickle_favorites_only"
);
export const saveFriendAutoRefresh = callable<[boolean], { ok: boolean; friendAutoRefresh: boolean }>(
    "save_friend_auto_refresh"
);
export const saveShowReminderTicker = callable<[boolean], { ok: boolean; showReminderTicker: boolean }>(
    "save_show_reminder_ticker"
);
export const saveShowNotesDot = callable<[boolean], { ok: boolean; showNotesDot: boolean }>(
    "save_show_notes_dot"
);
export const saveShowBellDot = callable<[boolean], { ok: boolean; showBellDot: boolean }>(
    "save_show_bell_dot"
);
export const saveDoNotDisturb = callable<[boolean], { ok: boolean; doNotDisturb: boolean }>(
    "save_do_not_disturb"
);
export const saveDoNotDisturbDisablesDot = callable<[boolean], { ok: boolean; doNotDisturbDisablesDot: boolean }>(
    "save_do_not_disturb_disables_dot"
);
export const saveDoNotDisturbDisablesToast = callable<[boolean], { ok: boolean; doNotDisturbDisablesToast: boolean }>(
    "save_do_not_disturb_disables_toast"
);
export const saveNightMode = callable<[boolean], { ok: boolean; nightMode: boolean }>(
    "save_night_mode"
);
export const saveNightModeBrightness = callable<[number], { ok: boolean; nightModeBrightness: number }>(
    "save_night_mode_brightness"
);
export const saveBatterySaver = callable<[boolean], { ok: boolean; batterySaver: boolean }>(
    "save_battery_saver"
);
export const saveBatterySaverDisablesSocialActivity = callable<[boolean], { ok: boolean; batterySaverDisablesSocialActivity: boolean }>(
    "save_battery_saver_disables_social_activity"
);
export const saveBatterySaverDisablesComments = callable<[boolean], { ok: boolean; batterySaverDisablesComments: boolean }>(
    "save_battery_saver_disables_comments"
);
export const saveBatterySaverDisablesFriendAvatars = callable<[boolean], { ok: boolean; batterySaverDisablesFriendAvatars: boolean }>(
    "save_battery_saver_disables_friend_avatars"
);
export const saveBatterySaverDisablesPlayersNearYou = callable<[boolean], { ok: boolean; batterySaverDisablesPlayersNearYou: boolean }>(
    "save_battery_saver_disables_players_near_you"
);
export const saveBatterySaverDisablesTrackedSets = callable<[boolean], { ok: boolean; batterySaverDisablesTrackedSets: boolean }>(
    "save_battery_saver_disables_tracked_sets"
);

// Notifications
export const NOTIFICATION_EVENT = "cheevodeck_notification";
export const getNotifications = callable<[], NotificationsPayload>("get_notifications");
export const markNotificationsSeen = callable<[], { ok: boolean; lastSeenAt: number }>(
    "mark_notifications_seen"
);
export const clearAllNotifications = callable<[], { ok: boolean }>("clear_all_notifications");
export const getArchivedNotifications = callable<[], { archived: ArchivedNotification[] }>(
    "get_archived_notifications"
);
export const archiveNotification = callable<
    [notification: CheevoNotification],
    { ok: boolean; error?: string; archived?: ArchivedNotification }
>("archive_notification");
export const unarchiveNotification = callable<[notificationId: string], OkResult>(
    "unarchive_notification"
);
export const clearArchivedNotifications = callable<[], { ok: boolean }>("clear_archived_notifications");
export const fireTestDebugNotification = callable<[], { ok: boolean }>("fire_test_debug_notification");
export const fireTestUpdateNotification = callable<[], { ok: boolean; version?: string }>(
    "fire_test_update_notification"
);
export const fireTestCommentNotification = callable<[], { ok: boolean; chars?: number }>(
    "fire_test_comment_notification"
);
export const fireTestTrackedSetCompletion = callable<
    [],
    { ok: boolean; fired?: boolean; setName?: string; reason?: string }
>("fire_test_tracked_set_completion");
export const injectFakeSelfName = callable<[], { ok: boolean; username?: string }>(
    "inject_fake_self_name"
);
export const injectFakeFriendName = callable<
    [],
    { ok: boolean; renamed: boolean; username?: string | null }
>("inject_fake_friend_name");
export const saveNotifyNoteReminderEnabled = callable<[boolean], { ok: boolean; notifyNoteReminderEnabled: boolean }>(
    "save_notify_note_reminder_enabled"
);
export const saveNotifyNoteReminderToast = callable<[boolean], { ok: boolean; notifyNoteReminderToast: boolean }>(
    "save_notify_note_reminder_toast"
);
export const saveNotifyTrackedSetEnabled = callable<[boolean], { ok: boolean; notifyTrackedSetEnabled: boolean }>(
    "save_notify_tracked_set_enabled"
);
export const saveNotifyTrackedSetToast = callable<[boolean], { ok: boolean; notifyTrackedSetToast: boolean }>(
    "save_notify_tracked_set_toast"
);
export const saveNotifyCommentTrackerEnabled = callable<[boolean], { ok: boolean; notifyCommentTrackerEnabled: boolean }>(
    "save_notify_comment_tracker_enabled"
);
export const saveNotifyCommentTrackerToast = callable<[boolean], { ok: boolean; notifyCommentTrackerToast: boolean }>(
    "save_notify_comment_tracker_toast"
);
export const saveNotifyWallEnabled = callable<[boolean], { ok: boolean; notifyWallEnabled: boolean }>(
    "save_notify_wall_enabled"
);
export const saveNotifyWallToast = callable<[boolean], { ok: boolean; notifyWallToast: boolean }>(
    "save_notify_wall_toast"
);
export const saveNotifySystemEnabled = callable<[boolean], { ok: boolean; notifySystemEnabled: boolean }>(
    "save_notify_system_enabled"
);
export const saveNotifySystemToast = callable<[boolean], { ok: boolean; notifySystemToast: boolean }>(
    "save_notify_system_toast"
);
export const saveNotifyTrackedEnabled = callable<[boolean], { ok: boolean; notifyTrackedEnabled: boolean }>(
    "save_notify_tracked_enabled"
);
export const saveNotifyTrackedToast = callable<[boolean], { ok: boolean; notifyTrackedToast: boolean }>(
    "save_notify_tracked_toast"
);
export const saveNotifySocialUnlockEnabled = callable<[boolean], { ok: boolean; notifySocialUnlockEnabled: boolean }>(
    "save_notify_social_unlock_enabled"
);
export const saveNotifySocialUnlockToast = callable<[boolean], { ok: boolean; notifySocialUnlockToast: boolean }>(
    "save_notify_social_unlock_toast"
);
export const saveNotifyNearYouEnabled = callable<[boolean], { ok: boolean; notifyNearYouEnabled: boolean }>(
    "save_notify_near_you_enabled"
);
export const saveNotifyNearYouToast = callable<[boolean], { ok: boolean; notifyNearYouToast: boolean }>(
    "save_notify_near_you_toast"
);
export const saveNotifyMilestoneEnabled = callable<[boolean], { ok: boolean; notifyMilestoneEnabled: boolean }>(
    "save_notify_milestone_enabled"
);
export const saveNotifyMilestoneToast = callable<[boolean], { ok: boolean; notifyMilestoneToast: boolean }>(
    "save_notify_milestone_toast"
);
export const saveNotifyPromotionEnabled = callable<[boolean], { ok: boolean; notifyPromotionEnabled: boolean }>(
    "save_notify_promotion_enabled"
);
export const saveNotifyDebugEnabled = callable<[boolean], { ok: boolean; notifyDebugEnabled: boolean }>(
    "save_notify_debug_enabled"
);
export const saveNotifyDebugToast = callable<[boolean], { ok: boolean; notifyDebugToast: boolean }>(
    "save_notify_debug_toast"
);
export const saveLegacyAchievementLinks = callable<[boolean], { ok: boolean; legacyAchievementLinks: boolean }>(
    "save_legacy_achievement_links"
);
export const saveLegacyGameLinks = callable<[boolean], { ok: boolean; legacyGameLinks: boolean }>(
    "save_legacy_game_links"
);
export const saveShowDeveloperOptions = callable<[boolean], { ok: boolean; showDeveloperOptions: boolean }>(
    "save_show_developer_options"
);
export const saveAutoPurgeService = callable<[boolean], { ok: boolean; autoPurgeService: boolean }>(
    "save_auto_purge_service"
);
export const saveDebugLogging = callable<[boolean], { ok: boolean; debugLogging: boolean }>(
    "save_debug_logging"
);
export const saveIpcSlowThresholdMs = callable<[number], { ok: boolean; ipcSlowThresholdMs: number }>(
    "save_ipc_slow_threshold_ms"
);
export const saveLargeViewportBonusEnabled = callable<[boolean], { ok: boolean; largeViewportBonusEnabled: boolean }>(
    "save_large_viewport_bonus_enabled"
);
export const saveLargeViewportBonus = callable<[number], { ok: boolean; largeViewportBonus: number }>(
    "save_large_viewport_bonus"
);
export const saveQamReturnDelayMs = callable<[number], { ok: boolean; qamReturnDelayMs: number }>(
    "save_qam_return_delay_ms"
);
export const saveParallelRaCalls = callable<[number], { ok: boolean; parallelRaCalls: number }>(
    "save_parallel_ra_calls"
);
export const saveParallelCdnFetches = callable<[number], { ok: boolean; parallelCdnFetches: number }>(
    "save_parallel_cdn_fetches"
);
export const saveMaxIconWorkers = callable<[number], { ok: boolean; maxIconWorkers: number }>(
    "save_max_icon_workers"
);
export const saveAvatarWorkers = callable<[number], { ok: boolean; avatarWorkers: number }>(
    "save_avatar_workers"
);
export const saveGameIconWorkers = callable<[number], { ok: boolean; gameIconWorkers: number }>(
    "save_game_icon_workers"
);
export const saveGameArtCacheCap = callable<[number], { ok: boolean; gameArtCacheCap: number }>(
    "save_game_art_cache_cap"
);
export const saveAvatarCacheCap = callable<[number], { ok: boolean; avatarCacheCap: number }>(
    "save_avatar_cache_cap"
);
export const saveAchievementIconCacheGames = callable<[number], { ok: boolean; achievementIconCacheGames: number }>(
    "save_achievement_icon_cache_games"
);
export const saveFriendImageService = callable<[boolean], { ok: boolean; friendImageService: boolean }>(
    "save_friend_image_service"
);
export const saveValidateFriendsRoster = callable<[boolean], { ok: boolean; validateFriendsRoster: boolean }>(
    "save_validate_friends_roster"
);
export const saveFisTickFrequencyMinutes = callable<[number], { ok: boolean; fisTickFrequencyMinutes: number }>(
    "save_fis_tick_frequency_minutes"
);
export const saveCommentsServiceTickMinutes = callable<[number], { ok: boolean; commentsServiceTickMinutes: number }>(
    "save_comments_service_tick_minutes"
);
export const saveCommentsServiceFetchAmount = callable<[number], { ok: boolean; commentsServiceFetchAmount: number }>(
    "save_comments_service_fetch_amount"
);
export const saveCommentsServiceWallCheck = callable<[boolean], { ok: boolean; commentsServiceWallCheck: boolean }>(
    "save_comments_service_wall_check"
);
export const saveFisRosterRefreshIntervalHours = callable<
    [number],
    { ok: boolean; fisRosterRefreshIntervalHours: number }
>("save_fis_roster_refresh_interval_hours");
export const saveFisVerifyFavoriteAvatars = callable<
    [boolean],
    { ok: boolean; fisVerifyFavoriteAvatars: boolean }
>("save_fis_verify_favorite_avatars");
export const saveFisVerifyAllAvatars = callable<
    [boolean],
    { ok: boolean; fisVerifyAllAvatars: boolean }
>("save_fis_verify_all_avatars");
export const savePlayersNearYouEnabled = callable<[boolean], { ok: boolean; playersNearYouEnabled: boolean }>(
    "save_players_near_you_enabled"
);
export const savePlayersNearYouLookbehind = callable<[number], { ok: boolean; playersNearYouLookbehind: number }>(
    "save_players_near_you_lookbehind"
);
export const savePlayersNearYouLookahead = callable<[number], { ok: boolean; playersNearYouLookahead: number }>(
    "save_players_near_you_lookahead"
);
export const savePlayersNearYouMinTickMinutes = callable<[number], { ok: boolean; playersNearYouMinTickMinutes: number }>(
    "save_players_near_you_min_tick_minutes"
);
export const savePlayersNearYouMaxTickMinutes = callable<[number], { ok: boolean; playersNearYouMaxTickMinutes: number }>(
    "save_players_near_you_max_tick_minutes"
);
export const saveGamesListCacheMinutes = callable<[number], { ok: boolean; gamesListCacheMinutes: number }>(
    "save_games_list_cache_minutes"
);
export const saveWantToPlayCacheMinutes = callable<[number], { ok: boolean; wantToPlayCacheMinutes: number }>(
    "save_want_to_play_cache_minutes"
);
export const saveAwardsListCacheMinutes = callable<[number], { ok: boolean; awardsListCacheMinutes: number }>(
    "save_awards_list_cache_minutes"
);
export const savePlayersNearYouTapMode = callable<
    [PlayersNearYouTapMode],
    { ok: boolean; playersNearYouTapMode: PlayersNearYouTapMode }
>("save_players_near_you_tap_mode");
export const savePlayersNearYouCollapsed = callable<[boolean], { ok: boolean; playersNearYouCollapsed: boolean }>(
    "save_players_near_you_collapsed"
);
export const saveRichPresenceExpanded = callable<[boolean], { ok: boolean; richPresenceExpanded: boolean }>(
    "save_rich_presence_expanded"
);
export const savePlayersNearYouMode = callable<
    [number | null | undefined, PlayersNearYouMode],
    { ok: boolean; mode: PlayersNearYouMode | null }
>("save_players_near_you_mode");
export const saveDolphinAdvancedCollapsed = callable<[boolean], { ok: boolean; dolphinAdvancedCollapsed: boolean }>(
    "save_dolphin_advanced_collapsed"
);
export const saveDolphinPadOrderCollapsed = callable<[boolean], { ok: boolean; dolphinPadOrderCollapsed: boolean }>(
    "save_dolphin_pad_order_collapsed"
);
export const getSteamControllerSlots = callable<[], { slots: SteamControllerSlot[] }>("get_steam_controller_slots");
export const saveDolphinCollapsedTags = callable<[string[]], { ok: boolean; collapsedTags: string[] }>(
    "save_dolphin_collapsed_tags"
);
const logCommentsDebugEvent = callable<[string, string, string], { ok: boolean }>(
    "log_comments_debug_event"
);
const logWantToPlayDebugEvent = callable<[string, string, string], { ok: boolean }>(
    "log_wanttoplay_debug_event"
);
const logFocusDebugEvent = callable<[string, string, string], { ok: boolean }>(
    "log_focus_debug_event"
);
const logNavDebugEvent = callable<[string, string, string], { ok: boolean }>(
    "log_nav_debug_event"
);
const logSortDebugEvent = callable<[string, string, string], { ok: boolean }>(
    "log_sort_debug_event"
);
const logInjectDebugEvent = callable<[string, string, string], { ok: boolean }>(
    "log_inject_debug_event"
);
const logFriendFetchDebugEvent = callable<[string, string, string], { ok: boolean }>(
    "log_friend_fetch_debug_event"
);
const logGuidesDebugEvent = callable<[string, string, string], { ok: boolean }>(
    "log_guides_debug_event"
);
const logSysviewDebugEvent = callable<[string, string, string], { ok: boolean }>(
    "log_sysview_debug_event"
);
const logCardCornerDebugEvent = callable<[string, string, string], { ok: boolean }>(
    "log_cardcorner_debug_event"
);
const logNotificationsDebugEvent = callable<[string, string, string], { ok: boolean }>(
    "log_notifications_debug"
);

// Dynamic loading
export const saveBigListThreshold = callable<[number], { ok: boolean; bigListThreshold: number }>(
    "save_big_list_threshold"
);
export const saveAlwaysStaggerMounting = callable<[boolean], { ok: boolean; alwaysStaggerMounting: boolean }>(
    "save_always_stagger_mounting"
);
export const saveReturnStaggerFrames = callable<[number], { ok: boolean; returnStaggerFrames: number }>(
    "save_return_stagger_frames"
);
export const saveDynamicLoading = callable<[boolean], { ok: boolean; dynamicLoading: boolean }>(
    "save_dynamic_loading"
);
export const saveDynamicInitialRows = callable<[number], { ok: boolean; dynamicInitialRows: number }>(
    "save_dynamic_initial_rows"
);
export const saveDynamicRowStep = callable<[number], { ok: boolean; dynamicRowStep: number }>(
    "save_dynamic_row_step"
);
export const saveDynamicPrefetchDistance = callable<[number], { ok: boolean; dynamicPrefetchDistance: number }>(
    "save_dynamic_prefetch_distance"
);
export const saveDynamicSentinelRootMargin = callable<[number], { ok: boolean; dynamicSentinelRootMargin: number }>(
    "save_dynamic_sentinel_root_margin"
);
export const saveDynamicTrackedListLoading = callable<[boolean], { ok: boolean; dynamicTrackedListLoading: boolean }>(
    "save_dynamic_tracked_list_loading"
);
export const saveDynamicTrackedListInitialRows = callable<[number], { ok: boolean; dynamicTrackedListInitialRows: number }>(
    "save_dynamic_tracked_list_initial_rows"
);
export const saveDynamicTrackedListRowStep = callable<[number], { ok: boolean; dynamicTrackedListRowStep: number }>(
    "save_dynamic_tracked_list_row_step"
);
export const saveDynamicTrackedListPrefetchDistance = callable<[number], { ok: boolean; dynamicTrackedListPrefetchDistance: number }>(
    "save_dynamic_tracked_list_prefetch_distance"
);
export const saveDynamicTrackedListSentinelRootMargin = callable<[number], { ok: boolean; dynamicTrackedListSentinelRootMargin: number }>(
    "save_dynamic_tracked_list_sentinel_root_margin"
);
export const saveDynamicTrackedSetsListLoading = callable<[boolean], { ok: boolean; dynamicTrackedSetsListLoading: boolean }>(
    "save_dynamic_tracked_sets_list_loading"
);
export const saveDynamicTrackedSetsListInitialRows = callable<[number], { ok: boolean; dynamicTrackedSetsListInitialRows: number }>(
    "save_dynamic_tracked_sets_list_initial_rows"
);
export const saveDynamicTrackedSetsListRowStep = callable<[number], { ok: boolean; dynamicTrackedSetsListRowStep: number }>(
    "save_dynamic_tracked_sets_list_row_step"
);
export const saveDynamicTrackedSetsListPrefetchDistance = callable<[number], { ok: boolean; dynamicTrackedSetsListPrefetchDistance: number }>(
    "save_dynamic_tracked_sets_list_prefetch_distance"
);
export const saveDynamicTrackedSetsListSentinelRootMargin = callable<[number], { ok: boolean; dynamicTrackedSetsListSentinelRootMargin: number }>(
    "save_dynamic_tracked_sets_list_sentinel_root_margin"
);
export const saveDynamicGameNotesLoading = callable<[boolean], { ok: boolean; dynamicGameNotesLoading: boolean }>(
    "save_dynamic_game_notes_loading"
);
export const saveDynamicGameNotesInitialRows = callable<[number], { ok: boolean; dynamicGameNotesInitialRows: number }>(
    "save_dynamic_game_notes_initial_rows"
);
export const saveDynamicGameNotesRowStep = callable<[number], { ok: boolean; dynamicGameNotesRowStep: number }>(
    "save_dynamic_game_notes_row_step"
);
export const saveDynamicGameNotesPrefetchDistance = callable<[number], { ok: boolean; dynamicGameNotesPrefetchDistance: number }>(
    "save_dynamic_game_notes_prefetch_distance"
);
export const saveDynamicGameNotesSentinelRootMargin = callable<[number], { ok: boolean; dynamicGameNotesSentinelRootMargin: number }>(
    "save_dynamic_game_notes_sentinel_root_margin"
);
export const saveDynamicComments = callable<[boolean], { ok: boolean; dynamicComments: boolean }>(
    "save_dynamic_comments"
);
export const saveDynamicCommentsInitialRows = callable<[number], { ok: boolean; dynamicCommentsInitialRows: number }>(
    "save_dynamic_comments_initial_rows"
);
export const saveDynamicCommentsRowStep = callable<[number], { ok: boolean; dynamicCommentsRowStep: number }>(
    "save_dynamic_comments_row_step"
);
export const saveDynamicCommentsSentinelRootMargin = callable<[number], { ok: boolean; dynamicCommentsSentinelRootMargin: number }>(
    "save_dynamic_comments_sentinel_root_margin"
);
export const saveDynamicFriendLoading = callable<[boolean], { ok: boolean; dynamicFriendLoading: boolean }>(
    "save_dynamic_friend_loading"
);
export const saveDynamicLeaderboardLoading = callable<[boolean], { ok: boolean; dynamicLeaderboardLoading: boolean }>(
    "save_dynamic_leaderboard_loading"
);
export const saveDynamicLeaderboardResults = callable<[boolean], { ok: boolean; dynamicLeaderboardResults: boolean }>(
    "save_dynamic_leaderboard_results"
);
export const saveDynamicActivityFeed = callable<[boolean], { ok: boolean; dynamicActivityFeed: boolean }>(
    "save_dynamic_activity_feed"
);
export const saveDynamicCompare = callable<[boolean], { ok: boolean; dynamicCompare: boolean }>(
    "save_dynamic_compare"
);
export const saveDynamicFriendPicker = callable<[boolean], { ok: boolean; dynamicFriendPicker: boolean }>(
    "save_dynamic_friend_picker"
);
export const saveDynamicAllGames = callable<[boolean], { ok: boolean; dynamicAllGames: boolean }>(
    "save_dynamic_all_games"
);
export const saveDynamicTrackedGames = callable<[boolean], { ok: boolean; dynamicTrackedGames: boolean }>(
    "save_dynamic_tracked_games"
);
export const saveDynamicBadges = callable<[boolean], { ok: boolean; dynamicBadges: boolean }>(
    "save_dynamic_badges"
);
export const saveDynamicFollowedRanking = callable<[boolean], { ok: boolean; dynamicFollowedRanking: boolean }>(
    "save_dynamic_followed_ranking"
);

// Reset and maintenance
export const resetOptionSettings = callable<[], OkResult & SettingsResponse>("reset_option_settings");
export const applySetupProfile = callable<[string, boolean], OkResult & SettingsResponse>("apply_setup_profile");
export const markIntroViewed = callable<[], { ok: boolean; viewedIntro: boolean }>("mark_intro_viewed");
export const announceWelcome = callable<[], { ok: boolean; announced: boolean }>("announce_welcome");
export const setupStepsDue = callable<[], { due: boolean; milestones: boolean }>("setup_steps_due");
export const markSetupStepsSeen = callable<[], { ok: boolean }>("mark_setup_steps_seen");
export const setFriendFavorite = callable<[string, boolean], { ok: boolean; favoriteFriends: string[] }>(
    "set_friend_favorite"
);
export const clearApiKey = callable<[], { ok: boolean }>("clear_api_key");
export const clearCache = callable<[], { ok: boolean; cleared: string[] }>("clear_cache");
export const factoryReset = callable<[], { ok: boolean; error?: string; streamShortcut?: number }>("factory_reset");
export const clearCacheGroup = callable<
    [CacheClearGroup],
    { ok: boolean; group?: CacheClearGroup; cleared: string[]; error?: string }
>("clear_cache_group");
export const clearResolvedAvatars = callable<
    [],
    { ok: boolean; verdicts: number; routes: number }
>("clear_resolved_avatars");
export const cleanupUserDirectories = callable<
    [],
    { ok: boolean; removed: number; error?: string }
>("cleanup_user_directories");
export const getCachedPayload = callable<[], CachedResponse>("get_cached_payload");
export const getPluginVersion = callable<[], { version: string }>("get_plugin_version");
export const takeSnapshot = callable<[], { ok: boolean; error: string; path: string }>("take_snapshot");
export const getUpdateStatus = callable<[], UpdateStatusResponse>("get_update_status");
export const checkForUpdateNow = callable<[], UpdateStatusResponse>("check_for_update_now");
export const downloadUpdateZip = callable<
    [string],
    { ok: boolean; error?: string; name?: string; path?: string }
>("download_update_zip");
export const placeDesktopUpdater = callable<
    [],
    { ok: boolean; error?: string; name?: string; path?: string }
>("place_desktop_updater");

// Social feeds
export const getCachedFriends = callable<[], CachedFriendsResponse>("get_cached_friends");
export const getSocialActivity = callable<[], SocialActivityResponse>("get_social_activity");
export const getPlayersNearYou = callable<[number | null | undefined], PlayersNearYouResponse>("get_players_near_you");
export const getNowPlayingActivity = callable<[number | null | undefined], NowPlayingActivityResponse>(
    "get_now_playing_activity"
);
export const getGameTickerEvent = callable<[], GameTickerResponse>("get_game_ticker_event");
export const clearGameTickerEvent = callable<[], OkResult>("clear_game_ticker_event");
export const getSocialHubTickerEvent = callable<[], SocialHubTickerResponse>("get_social_hub_ticker_event");
export const clearSocialHubTickerEvent = callable<[], OkResult>("clear_social_hub_ticker_event");
export const getNewsFeed = callable<[], NewsFeedResponse>("get_news_feed");
export const getAchievementOfTheWeek = callable<[], AchievementOfTheWeekResponse>("get_achievement_of_the_week");
export const getNewSetsAndRevisions = callable<[NewSetsFilter], NewSetsAndRevisionsResponse>(
    "get_new_sets_and_revisions"
);

// Comments
export const getGameComments = callable<
    [number | null | undefined, "newest" | "oldest", number, number],
    GameCommentsResponse
>("get_game_comments");
export const getAchievementComments = callable<
    [number | null | undefined, "newest" | "oldest", number, number],
    GameCommentsResponse
>("get_achievement_comments");
export const getUserComments = callable<
    [string | null | undefined, "newest" | "oldest", number, number],
    GameCommentsResponse
>("get_user_comments");
export type GameHashRow = {
    md5: string;
    name: string;
    labels: string[];
    patchUrl: string | null;
};
export type GameHashesResponse = {
    results?: GameHashRow[];
    error?: string | null;
    needsSettings?: boolean;
};
export const downloadGamePatch = callable<
    [string, string],
    { ok: boolean; error?: string; name?: string; path?: string }
>("download_game_patch");
export const getGameHashes = callable<
    [number | null | undefined],
    GameHashesResponse
>("get_game_hashes");
export type PatchOption = {
    id: string;
    name: string;
    folder: string;
    format: string;
    tracks: number[] | null;
};
type PatchProgress = {
    done?: number;
    total?: number;
    n?: number;
    m?: number;
};
export type PatchOutcome = {
    ok?: boolean;
    already?: boolean;
    stopped?: boolean;
    code?: string;
    name?: string;
    folder?: string;
    note?: string;
    n?: number;
    m3u?: string;
    m3uExists?: boolean;
    m3uFailed?: boolean;
};
export type PatchFetchState = {
    key: string;
    state: "downloading" | "ready" | "failed";
    step: string;
    pct: number | null;
    detail: PatchProgress;
    error: string;
    n: number;
    gameId: number;
    targetMd5: string;
    options: PatchOption[];
    committed: boolean;
    outcome: PatchOutcome | null;
    outcomeJob: string;
};
export type PatchJobState = {
    job: string;
    key: string;
    gameId: number;
    targetMd5: string;
    step: string;
    pct: number | null;
    detail: PatchProgress;
    n: number;
    m: number;
};
export type PatchBaseRow = { md5: string; name: string };
export const patchCopyDefaults = callable<
    [number, string, PatchBaseRow[]],
    { file: string; proven: boolean; dest: string; start: string; dolphinInstalled: boolean }
>("patch_copy_defaults");
export const patchFetch = callable<
    [number, number, string, string, string, string],
    { key?: string; error?: string }
>("patch_fetch");
export const patchProbe = callable<
    [string, string],
    { options?: { id: string; fits: boolean | null }[]; default?: string; error?: string }
>("patch_probe");
export const patchCreate = callable<
    [string, string, string, string, boolean, { discs: string[]; up: boolean } | null],
    { job?: string; error?: string }
>("patch_create");
export const patchStop = callable<[string], { ok: boolean }>("patch_stop");
export const patchM3uPlan = callable<
    [string, number, string, string[]],
    { m3u: { name: string; suggest: boolean; here: boolean; parent: string; parentHas: boolean } | null }
>("patch_m3u_plan");
export const patchDestState = callable<[string], { writable: boolean | null }>("patch_dest_state");
export const patchMakeWritable = callable<[string], { ok: boolean; error?: string }>("patch_make_writable");
export const patchRelease = callable<[string], { ok: boolean }>("patch_release");
export const patchStatus = callable<
    [],
    { fetches?: PatchFetchState[]; job?: PatchJobState | null }
>("patch_status");

// Game and friend data
export const refreshCurrentGame = callable<[boolean?, boolean?], RefreshResponse>("refresh_current_game");
export const refreshFriends = callable<[boolean?], FriendsRefreshResponse>("refresh_friends");
export const manualRefreshFriends = callable<[], FriendsRefreshResponse>("manual_refresh_friends");
export const deepRefreshFriends = callable<[], FriendsRefreshResponse & { verdicts?: number }>(
    "deep_refresh_friends"
);
export const getFriendGameProgress = callable<[string, number | null | undefined, boolean?], FriendGameResponse>(
    "get_friend_game_progress"
);
export const getCachedFriendGame = callable<[string, number | null | undefined], FriendGamePayload | null>(
    "get_cached_friend_game"
);
export const refreshFriendRow = callable<[string], FriendRowRefreshResponse>("refresh_friend_row");
export const resolveFriendAvatar = callable<[string, string], { ok: boolean }>("resolve_friend_avatar");
export const checkCurrentGame = callable<[], CheckCurrentGameResponse>("check_current_game");
export const clearCurrentGame = callable<[], GamePayloadResponse>("clear_current_game");
const getGamePayloadCall = callable<[number | null | undefined, boolean?, boolean?], GamePayloadResponse>("get_game_payload");
export const getGameSets = callable<[number, number | null], { ok: boolean; sets: GameSetRow[] }>("get_game_sets");
export const systemListDue = callable<[], { ok: boolean; due: boolean }>("system_list_due");
const getUserGamePayloadCall = callable<[string, number | null | undefined, boolean?], GamePayloadResponse>(
    "get_user_game_payload"
);

const gamePayloadInFlight = new Map<string, Promise<GamePayloadResponse>>();

function sharedGamePayloadFetch(key: string, start: () => Promise<GamePayloadResponse>): Promise<GamePayloadResponse> {
    const pending = gamePayloadInFlight.get(key);
    if (pending) {
        return pending;
    }
    const run = start();
    gamePayloadInFlight.set(key, run);
    const clear = () => {
        gamePayloadInFlight.delete(key);
    };
    run.then(clear, clear);
    return run;
}

export function getGamePayload(gameId?: number | null, force = false, cacheOnly = false): Promise<GamePayloadResponse> {
    if (force || cacheOnly) {
        return getGamePayloadCall(gameId, force, cacheOnly);
    }
    return sharedGamePayloadFetch(`own:${gameId ?? ""}`, () => getGamePayloadCall(gameId, false, false));
}

export function getUserGamePayload(user: string, gameId?: number | null, force = false): Promise<GamePayloadResponse> {
    if (force) {
        return getUserGamePayloadCall(user, gameId, true);
    }
    return sharedGamePayloadFetch(`user:${user}:${gameId ?? ""}`, () => getUserGamePayloadCall(user, gameId, false));
}
export const getRecentUnlockHistory = callable<[number | null | undefined], UnlockHistoryResponse>(
    "get_recent_unlock_history"
);

// Achievement icons
export const getAchievementIcons = callable<[number | null | undefined, string[]], { icons: Record<string, string> }>(
    "get_achievement_icons"
);

let ACHIEVEMENT_ICON_CACHE_GAME_LIMIT = 8;
const achievementIconMemoryCache = new Map<string, string>();
const achievementIconCacheGameOrder: number[] = [];

function achievementIconCacheKey(gameId: number, badgeName: string): string {
    return `${gameId}:${badgeName}`;
}

const achievementIconListeners = new Map<string, Set<(dataUri: string | null) => void>>();

export function subscribeToAchievementIcon(
    gameId: number | null | undefined,
    badgeName: string,
    onResolve: (dataUri: string | null) => void
): () => void {
    if (gameId == null || !badgeName) {
        return () => { };
    }
    const key = achievementIconCacheKey(gameId, badgeName);
    let set = achievementIconListeners.get(key);
    if (!set) {
        set = new Set();
        achievementIconListeners.set(key, set);
    }
    set.add(onResolve);
    return () => {
        const current = achievementIconListeners.get(key);
        if (!current) {
            return;
        }
        current.delete(onResolve);
        if (current.size === 0) {
            achievementIconListeners.delete(key);
        }
    };
}

function notifyAchievementIconListeners(key: string, dataUri: string | null) {
    const listeners = achievementIconListeners.get(key);
    if (!listeners) {
        return;
    }
    for (const fn of listeners) {
        try {
            fn(dataUri);
        }
        catch (e) {
            logError("achievementIcon listener", e);
        }
    }
}

function dropAchievementIconsForGame(gameId: number) {
    const prefix = `${gameId}:`;
    const keysToDelete: string[] = [];
    for (const key of achievementIconMemoryCache.keys()) {
        if (key.startsWith(prefix)) {
            keysToDelete.push(key);
        }
    }
    for (const key of keysToDelete) {
        achievementIconMemoryCache.delete(key);
    }
    const orderIndex = achievementIconCacheGameOrder.indexOf(gameId);
    if (orderIndex >= 0) {
        achievementIconCacheGameOrder.splice(orderIndex, 1);
    }
}

export function getCachedAchievementIcons(
    gameId: number | null | undefined,
    badgeNames: string[]
): Record<string, string> {
    if (gameId == null) {
        return {};
    }
    const result: Record<string, string> = {};
    for (const badgeName of badgeNames) {
        const cached = achievementIconMemoryCache.get(achievementIconCacheKey(gameId, badgeName));
        if (cached) {
            result[badgeName] = cached;
        }
    }
    return result;
}

export function cacheAchievementIcons(
    gameId: number | null | undefined,
    icons: Record<string, string>
) {
    if (gameId == null) {
        return;
    }
    let touchedGame = false;
    for (const badgeName of Object.keys(icons)) {
        const dataUri = icons[badgeName];
        if (dataUri) {
            const key = achievementIconCacheKey(gameId, badgeName);
            achievementIconMemoryCache.set(key, dataUri);
            notifyAchievementIconListeners(key, dataUri);
            touchedGame = true;
        }
    }
    if (!touchedGame) {
        return;
    }

    const existingOrderIndex = achievementIconCacheGameOrder.indexOf(gameId);
    if (existingOrderIndex >= 0) {
        achievementIconCacheGameOrder.splice(existingOrderIndex, 1);
    }
    achievementIconCacheGameOrder.push(gameId);

    while (achievementIconCacheGameOrder.length > ACHIEVEMENT_ICON_CACHE_GAME_LIMIT) {
        const oldestGameId = achievementIconCacheGameOrder[0];
        dropAchievementIconsForGame(oldestGameId);
    }
}

export function applyAchievementIconCacheGames(value: number) {
    if (!Number.isFinite(value) || value < 1) {
        return;
    }
    ACHIEVEMENT_ICON_CACHE_GAME_LIMIT = Math.floor(value);
    while (achievementIconCacheGameOrder.length > ACHIEVEMENT_ICON_CACHE_GAME_LIMIT) {
        const oldestGameId = achievementIconCacheGameOrder[0];
        dropAchievementIconsForGame(oldestGameId);
    }
}

export function clearAchievementIconMemoryCache() {
    achievementIconMemoryCache.clear();
    achievementIconCacheGameOrder.length = 0;
}

const getGameIcon = callable<
    [number | null | undefined, string | null | undefined],
    { dataUri: string | null }
>("get_game_icon");

let GAME_ICON_CACHE_LIMIT = 1024;
const gameIconMemoryCache = new Map<number, string>();
const gameIconCacheOrder: number[] = [];
const gameIconSource = new Map<number, string>();

function artFile(url: string | null | undefined): string {
    const path = String(url ?? "").trim().split(/[?#]/)[0];
    return path.slice(path.lastIndexOf("/") + 1).toLowerCase();
}

function iconFits(gameId: number, imageIcon: string | null | undefined): boolean {
    const want = artFile(imageIcon);
    return !want || gameIconSource.get(gameId) === want;
}

export function gameIconIsStale(gameId: number, imageIcon: string | null | undefined): boolean {
    return isNonRaGame(gameId) && !iconFits(gameId, imageIcon);
}

// Game icons
export function getCachedGameIconDataUri(gameId: number | null | undefined): string | null {
    if (gameId == null) {
        return null;
    }
    return gameIconMemoryCache.get(gameId) ?? null;
}

function storeGameIcon(gameId: number, dataUri: string, source: string) {
    const existingIndex = gameIconCacheOrder.indexOf(gameId);
    if (existingIndex >= 0) {
        gameIconCacheOrder.splice(existingIndex, 1);
    }
    gameIconCacheOrder.push(gameId);
    gameIconMemoryCache.set(gameId, dataUri);
    gameIconSource.set(gameId, source);

    while (gameIconCacheOrder.length > GAME_ICON_CACHE_LIMIT) {
        const oldestGameId = gameIconCacheOrder.shift();
        if (oldestGameId !== undefined) {
            gameIconMemoryCache.delete(oldestGameId);
            gameIconSource.delete(oldestGameId);
        }
    }

    notifyGameIconListeners(gameId, dataUri);
}

const gameIconListeners = new Map<number, Set<(dataUri: string | null) => void>>();

export function subscribeToGameIcon(
    gameId: number,
    onResolve: (dataUri: string | null) => void
): () => void {
    let set = gameIconListeners.get(gameId);
    if (!set) {
        set = new Set();
        gameIconListeners.set(gameId, set);
    }
    set.add(onResolve);
    return () => {
        const current = gameIconListeners.get(gameId);
        if (!current) {
            return;
        }
        current.delete(onResolve);
        if (current.size === 0) {
            gameIconListeners.delete(gameId);
        }
    };
}

function notifyGameIconListeners(gameId: number, dataUri: string | null) {
    const listeners = gameIconListeners.get(gameId);
    if (!listeners) {
        return;
    }
    for (const fn of listeners) {
        try {
            fn(dataUri);
        }
        catch (e) {
            logError("gameIcon listener", e);
        }
    }
}

const gameIconInFlight = new Map<string, Promise<{ dataUri: string | null }>>();

export async function getGameIconCached(
    gameId: number | null | undefined,
    imageIcon: string | null | undefined
): Promise<{ dataUri: string | null }> {
    if (gameId == null) {
        return { dataUri: null };
    }
    const cached = gameIconMemoryCache.get(gameId);
    if (cached && iconFits(gameId, imageIcon)) {
        return { dataUri: cached };
    }

    const key = `${gameId}|${imageIcon ?? ""}`;
    const pending = gameIconInFlight.get(key);
    if (pending) {
        return pending;
    }

    const run = (async () => {
        const result = await getGameIcon(gameId, imageIcon);
        const dataUri = result?.dataUri ?? null;
        if (dataUri) {
            storeGameIcon(gameId, dataUri, artFile(imageIcon));
        }
        return { dataUri };
    })();
    gameIconInFlight.set(key, run);
    try {
        return await run;
    }
    finally {
        gameIconInFlight.delete(key);
    }
}

export function clearGameIconMemoryCache() {
    gameIconMemoryCache.clear();
    gameIconCacheOrder.length = 0;
    gameIconSource.clear();
}

function populateGameIconMemoryCache(
    icons: Record<string | number, string | null> | null | undefined,
    asked: ReadonlyArray<{ gameId: number; imageIcon: string | null }>
): void {
    if (!icons) {
        return;
    }
    const sources = new Map(asked.map((entry) => [entry.gameId, artFile(entry.imageIcon)]));
    for (const rawKey of Object.keys(icons)) {
        const gameId = Number(rawKey);
        if (!isGameId(gameId)) {
            continue;
        }
        const dataUri = icons[rawKey];
        if (dataUri) {
            storeGameIcon(gameId, dataUri, sources.get(gameId) ?? "");
        }
    }
}

export const getGameIcons = callable<
    [Array<{ gameId: number; imageIcon: string | null }>],
    { icons: Record<string, string | null> }
>("get_game_icons");

const getTabGameIcons = callable<
    [Array<{ gameId: number; imageIcon: string | null }>],
    { icons: Record<string, string | null> }
>("get_tab_game_icons");

let tabIconGeneration = 0;

const cancelTabGameIconsRaw = callable<[], { ok: boolean }>("cancel_tab_game_icons");

export function cancelTabGameIcons(): Promise<{ ok: boolean }> {
    tabIconGeneration += 1;
    return cancelTabGameIconsRaw();
}

const gameIconPendingBatch = new Set<number>();

export function isGameIconBatchPending(gameId: number): boolean {
    return gameIconPendingBatch.has(gameId);
}

export async function prefetchGameIcons(
    entries: ReadonlyArray<{ gameId: number | null | undefined; imageIcon: string | null | undefined }>
): Promise<void> {
    const needed: Array<{ gameId: number; imageIcon: string | null }> = [];
    const seen = new Set<number>();
    for (const raw of entries) {
        const gameId = raw?.gameId;
        if (!isGameId(gameId) || (isNonRaGame(gameId) && !raw.imageIcon)) {
            continue;
        }
        if (seen.has(gameId)) {
            continue;
        }
        seen.add(gameId);
        if (gameIconMemoryCache.has(gameId) && iconFits(gameId, raw?.imageIcon)) {
            continue;
        }
        needed.push({
            gameId,
            imageIcon: raw?.imageIcon ?? null,
        });
    }
    if (needed.length === 0) {
        return;
    }
    for (const entry of needed) {
        gameIconPendingBatch.add(entry.gameId);
    }
    try {
        const chunkSize = 24;
        for (let i = 0; i < needed.length; i += chunkSize) {
            const chunk = needed.slice(i, i + chunkSize);
            const result = await getGameIcons(chunk);
            populateGameIconMemoryCache(result?.icons, chunk);
        }
    }
    catch (e) {
        logError("prefetchGameIcons", e);
    }
    finally {
        for (const entry of needed) {
            gameIconPendingBatch.delete(entry.gameId);
        }
        for (const entry of needed) {
            if (gameIconMemoryCache.has(entry.gameId)) {
                continue;
            }
            notifyGameIconListeners(entry.gameId, null);
        }
    }
}

const AWARD_ICON_CACHE_LIMIT = 1024;
const awardIconMemoryCache = new Map<string, string>();
const awardIconCacheOrder: string[] = [];

// Award icons
export function getCachedAwardIconDataUri(url: string | null | undefined): string | null {
    if (!url) {
        return null;
    }
    return awardIconMemoryCache.get(url) ?? null;
}

function storeAwardIcon(url: string, dataUri: string) {
    const existingIndex = awardIconCacheOrder.indexOf(url);
    if (existingIndex >= 0) {
        awardIconCacheOrder.splice(existingIndex, 1);
    }
    awardIconCacheOrder.push(url);
    awardIconMemoryCache.set(url, dataUri);

    while (awardIconCacheOrder.length > AWARD_ICON_CACHE_LIMIT) {
        const oldestUrl = awardIconCacheOrder.shift();
        if (oldestUrl !== undefined) {
            awardIconMemoryCache.delete(oldestUrl);
        }
    }

    notifyAwardIconListeners(url, dataUri);
}

const awardIconListeners = new Map<string, Set<(dataUri: string | null) => void>>();

export function subscribeToAwardIcon(
    url: string,
    onResolve: (dataUri: string | null) => void
): () => void {
    let set = awardIconListeners.get(url);
    if (!set) {
        set = new Set();
        awardIconListeners.set(url, set);
    }
    set.add(onResolve);
    return () => {
        const current = awardIconListeners.get(url);
        if (!current) {
            return;
        }
        current.delete(onResolve);
        if (current.size === 0) {
            awardIconListeners.delete(url);
        }
    };
}

function notifyAwardIconListeners(url: string, dataUri: string | null) {
    const listeners = awardIconListeners.get(url);
    if (!listeners) {
        return;
    }
    for (const fn of listeners) {
        try {
            fn(dataUri);
        }
        catch (e) {
            logError("awardIcon listener", e);
        }
    }
}

export function clearAwardIconMemoryCache() {
    awardIconMemoryCache.clear();
    awardIconCacheOrder.length = 0;
}

function populateAwardIconMemoryCache(
    icons: Record<string, string | null> | null | undefined
): void {
    if (!icons) {
        return;
    }
    for (const url of Object.keys(icons)) {
        if (!url) {
            continue;
        }
        const dataUri = icons[url];
        if (dataUri) {
            storeAwardIcon(url, dataUri);
        }
    }
}

const getAwardIcons = callable<
    [Array<{ url: string }>],
    { icons: Record<string, string | null> }
>("get_award_icons");

const awardIconPendingBatch = new Set<string>();

export async function prefetchAwardIcons(
    urls: ReadonlyArray<string | null | undefined>
): Promise<void> {
    const needed: string[] = [];
    const seen = new Set<string>();
    for (const raw of urls) {
        const url = (raw ?? "").trim();
        if (!url || seen.has(url)) {
            continue;
        }
        seen.add(url);
        if (awardIconMemoryCache.has(url)) {
            continue;
        }
        needed.push(url);
    }
    if (needed.length === 0) {
        return;
    }
    for (const url of needed) {
        awardIconPendingBatch.add(url);
    }
    try {
        const chunkSize = 24;
        for (let i = 0; i < needed.length; i += chunkSize) {
            const chunk = needed.slice(i, i + chunkSize);
            const result = await getAwardIcons(chunk.map((url) => ({ url })));
            populateAwardIconMemoryCache(result?.icons);
        }
    }
    catch (e) {
        logError("prefetchAwardIcons", e);
    }
    finally {
        for (const url of needed) {
            awardIconPendingBatch.delete(url);
        }
        for (const url of needed) {
            if (awardIconMemoryCache.has(url)) {
                continue;
            }
            notifyAwardIconListeners(url, null);
        }
    }
}

export async function prefetchTabGameIcons(
    entries: ReadonlyArray<{ gameId: number | null | undefined; imageIcon: string | null | undefined }>
): Promise<void> {
    const needed: Array<{ gameId: number; imageIcon: string | null }> = [];
    const seen = new Set<number>();
    for (const raw of entries) {
        const gameId = raw?.gameId;
        if (gameId == null || !Number.isFinite(gameId) || gameId <= 0) {
            continue;
        }
        if (seen.has(gameId)) {
            continue;
        }
        seen.add(gameId);
        if (gameIconMemoryCache.has(gameId) && iconFits(gameId, raw?.imageIcon)) {
            continue;
        }
        needed.push({
            gameId,
            imageIcon: raw?.imageIcon ?? null,
        });
    }
    if (needed.length === 0) {
        return;
    }
    const gen = tabIconGeneration;
    try {
        const chunkSize = 24;
        for (let i = 0; i < needed.length; i += chunkSize) {
            if (tabIconGeneration !== gen) {
                return;
            }
            const chunk = needed.slice(i, i + chunkSize);
            const result = await getTabGameIcons(chunk);
            populateGameIconMemoryCache(result?.icons, chunk);
        }
    }
    catch (e) {
        logError("prefetchTabGameIcons", e);
    }
}

// Game artwork
export type GameImageKind = "icon" | "ingame" | "title" | "boxart";

const getGameImage = callable<
    [number | null | undefined, GameImageKind, string | null | undefined],
    { dataUri: string | null }
>("get_game_image");

let GAME_IMAGE_CACHE_LIMIT = 1024;
const gameImageMemoryCache = new Map<string, string>();
const gameImageCacheOrder: string[] = [];
const gameImageSource = new Map<string, string>();

function gameImageCacheKey(gameId: number, kind: GameImageKind): string {
    return `${gameId}:${kind}`;
}

export function getCachedGameImageDataUri(
    gameId: number | null | undefined,
    kind: GameImageKind
): string | null {
    if (gameId == null) {
        return null;
    }
    return gameImageMemoryCache.get(gameImageCacheKey(gameId, kind)) ?? null;
}

function storeGameImage(key: string, dataUri: string, source: string) {
    const existingIndex = gameImageCacheOrder.indexOf(key);
    if (existingIndex >= 0) {
        gameImageCacheOrder.splice(existingIndex, 1);
    }
    gameImageCacheOrder.push(key);
    gameImageMemoryCache.set(key, dataUri);
    gameImageSource.set(key, source);

    while (gameImageCacheOrder.length > GAME_IMAGE_CACHE_LIMIT) {
        const oldest = gameImageCacheOrder.shift();
        if (oldest !== undefined) {
            gameImageMemoryCache.delete(oldest);
            gameImageSource.delete(oldest);
        }
    }
}

export function applyGameArtCacheCap(value: number) {
    if (!Number.isFinite(value) || value < 1) {
        return;
    }
    const cap = Math.floor(value);
    GAME_ICON_CACHE_LIMIT = cap;
    GAME_IMAGE_CACHE_LIMIT = cap;

    while (gameIconCacheOrder.length > GAME_ICON_CACHE_LIMIT) {
        const oldestGameId = gameIconCacheOrder.shift();
        if (oldestGameId !== undefined) {
            gameIconMemoryCache.delete(oldestGameId);
            gameIconSource.delete(oldestGameId);
        }
    }
    while (gameImageCacheOrder.length > GAME_IMAGE_CACHE_LIMIT) {
        const oldest = gameImageCacheOrder.shift();
        if (oldest !== undefined) {
            gameImageMemoryCache.delete(oldest);
            gameImageSource.delete(oldest);
        }
    }
}

export async function getGameImageCached(
    gameId: number | null | undefined,
    kind: GameImageKind,
    imageUrl: string | null | undefined
): Promise<{ dataUri: string | null }> {
    if (gameId == null) {
        return { dataUri: null };
    }
    const memoryKey = gameImageCacheKey(gameId, kind);
    const cached = gameImageMemoryCache.get(memoryKey);
    const want = artFile(imageUrl);
    if (cached && (!want || gameImageSource.get(memoryKey) === want)) {
        return { dataUri: cached };
    }
    const result = await getGameImage(gameId, kind, imageUrl);
    const dataUri = result?.dataUri ?? null;
    if (dataUri) {
        storeGameImage(memoryKey, dataUri, want);
    }
    return { dataUri };
}

function forgetGamePictures(gameId?: number) {
    const wanted = (id: number) => (gameId === undefined ? isNonRaGame(id) : id === gameId);
    for (const id of gameIconCacheOrder.filter(wanted)) {
        gameIconMemoryCache.delete(id);
        gameIconSource.delete(id);
        gameIconCacheOrder.splice(gameIconCacheOrder.indexOf(id), 1);
    }
    for (const key of gameImageCacheOrder.filter((each) => wanted(Number(each.split(":")[0])))) {
        gameImageMemoryCache.delete(key);
        gameImageSource.delete(key);
        gameImageCacheOrder.splice(gameImageCacheOrder.indexOf(key), 1);
    }
}

async function changePictures<T>(ask: () => Promise<T>, gameId?: number): Promise<T> {
    forgetGamePictures(gameId);
    const answer = await ask();
    forgetGamePictures(gameId);
    return answer;
}

const setGamePictureCall = callable<[number, PictureSlot, PictureSource, string], OwnGameInfo>("set_game_picture");
const clearGamePictureCall = callable<[number, PictureSlot], OwnGameInfo>("clear_game_picture");
const clearNonRaPicturesCall = callable<[], { ok: boolean; held: boolean }>("clear_non_ra_pictures");

export function setGamePicture(gameId: number, slot: PictureSlot, source: PictureSource, value: string) {
    return changePictures(() => setGamePictureCall(gameId, slot, source, value), gameId);
}

export function clearGamePicture(gameId: number, slot: PictureSlot) {
    return changePictures(() => clearGamePictureCall(gameId, slot), gameId);
}

export function clearNonRaPictures() {
    return changePictures(() => clearNonRaPicturesCall());
}

export function clearGameImageMemoryCache() {
    gameImageMemoryCache.clear();
    gameImageCacheOrder.length = 0;
    gameImageSource.clear();
}

const getUserAvatarCached = callable<[string], { dataUri: string | null }>(
    "get_user_avatar_cached"
);

const getUserAvatarsCached = callable<
    [string[]],
    { avatars: Record<string, string | null> }
>("get_user_avatars_cached");

let USER_AVATAR_CACHE_LIMIT = 1024;
const userAvatarMemoryCache = new Map<string, string>();
const userAvatarCacheOrder: string[] = [];

function normaliseAvatarKey(username: string | null | undefined): string | null {
    const text = String(username || "").trim().toLowerCase();
    return text || null;
}

function cleanAvatarName(username: string | null | undefined): string | null {
    const text = String(username || "").trim();
    return text || null;
}

// User avatars
export function getCachedUserAvatarDataUri(username: string | null | undefined): string | null {
    const key = normaliseAvatarKey(username);
    if (!key) {
        return null;
    }
    return userAvatarMemoryCache.get(key) ?? null;
}

function storeUserAvatar(key: string, dataUri: string) {
    const existingIndex = userAvatarCacheOrder.indexOf(key);
    if (existingIndex >= 0) {
        userAvatarCacheOrder.splice(existingIndex, 1);
    }
    userAvatarCacheOrder.push(key);
    userAvatarMemoryCache.set(key, dataUri);

    while (userAvatarCacheOrder.length > USER_AVATAR_CACHE_LIMIT) {
        const oldest = userAvatarCacheOrder.shift();
        if (oldest !== undefined) {
            userAvatarMemoryCache.delete(oldest);
        }
    }

    notifyUserAvatarListeners(key, dataUri);
}

export function applyAvatarCacheCap(value: number) {
    if (!Number.isFinite(value) || value < 1) {
        return;
    }
    USER_AVATAR_CACHE_LIMIT = Math.floor(value);
    while (userAvatarCacheOrder.length > USER_AVATAR_CACHE_LIMIT) {
        const oldest = userAvatarCacheOrder.shift();
        if (oldest !== undefined) {
            userAvatarMemoryCache.delete(oldest);
        }
    }
}

const userAvatarListeners = new Map<string, Set<(dataUri: string | null) => void>>();

export function subscribeToUserAvatar(
    username: string,
    onResolve: (dataUri: string | null) => void
): () => void {
    const key = normaliseAvatarKey(username);
    if (!key) {
        return () => { };
    }
    let set = userAvatarListeners.get(key);
    if (!set) {
        set = new Set();
        userAvatarListeners.set(key, set);
    }
    set.add(onResolve);
    return () => {
        const current = userAvatarListeners.get(key);
        if (!current) {
            return;
        }
        current.delete(onResolve);
        if (current.size === 0) {
            userAvatarListeners.delete(key);
        }
    };
}

function notifyUserAvatarListeners(key: string, dataUri: string | null) {
    const listeners = userAvatarListeners.get(key);
    if (!listeners) {
        return;
    }
    for (const fn of listeners) {
        try {
            fn(dataUri);
        }
        catch (e) {
            logError("userAvatar listener", e);
        }
    }
}

const userAvatarPendingBatch = new Set<string>();

export function isUserAvatarBatchPending(username: string | null | undefined): boolean {
    const key = normaliseAvatarKey(username);
    if (!key) {
        return false;
    }
    return userAvatarPendingBatch.has(key);
}

const userAvatarInFlight = new Map<string, Promise<{ dataUri: string | null }>>();

async function fetchUserAvatarOnce(key: string, name: string): Promise<{ dataUri: string | null }> {
    const result = await getUserAvatarCached(name);
    const dataUri = result?.dataUri ?? null;
    if (dataUri) {
        storeUserAvatar(key, dataUri);
    }
    return { dataUri };
}

export async function resolveUserAvatar(
    username: string | null | undefined
): Promise<{ dataUri: string | null }> {
    const key = normaliseAvatarKey(username);
    const name = cleanAvatarName(username);
    if (!key || !name) {
        return { dataUri: null };
    }
    const cached = userAvatarMemoryCache.get(key);
    if (cached) {
        return { dataUri: cached };
    }
    const pending = userAvatarInFlight.get(key);
    if (pending) {
        return pending;
    }

    const request = fetchUserAvatarOnce(key, name);
    userAvatarInFlight.set(key, request);
    try {
        return await request;
    } finally {
        userAvatarInFlight.delete(key);
    }
}

export async function refreshHealedUserAvatar(
    username: string | null | undefined
): Promise<void> {
    const key = normaliseAvatarKey(username);
    const name = cleanAvatarName(username);
    if (!key || !name) {
        return;
    }
    try {
        const result = await getUserAvatarCached(name);
        const dataUri = result?.dataUri ?? null;
        if (dataUri) {
            storeUserAvatar(key, dataUri);
        }
    }
    catch (e) {
        logError("refreshHealedUserAvatar", e);
    }
}

export async function prefetchUserAvatars(
    usernames: ReadonlyArray<string | null | undefined>
): Promise<void> {
    const needed: string[] = [];
    const neededKeys: string[] = [];
    const seen = new Set<string>();
    for (const raw of usernames) {
        const key = normaliseAvatarKey(raw);
        const name = cleanAvatarName(raw);
        if (!key || !name || seen.has(key)) {
            continue;
        }
        seen.add(key);
        if (userAvatarMemoryCache.has(key)) {
            continue;
        }
        needed.push(name);
        neededKeys.push(key);
    }
    if (neededKeys.length === 0) {
        return;
    }
    for (const key of neededKeys) {
        userAvatarPendingBatch.add(key);
    }
    try {
        const chunkSize = 24;
        for (let i = 0; i < needed.length; i += chunkSize) {
            const chunk = needed.slice(i, i + chunkSize);
            const result = await getUserAvatarsCached(chunk);
            const avatars = result?.avatars;
            if (avatars) {
                for (const key of Object.keys(avatars)) {
                    const dataUri = avatars[key];
                    if (dataUri) {
                        storeUserAvatar(key, dataUri);
                    }
                }
            }
        }
    }
    catch (e) {
        logError("prefetchUserAvatars", e);
    }
    finally {
        for (const key of neededKeys) {
            userAvatarPendingBatch.delete(key);
        }
        for (const key of neededKeys) {
            if (userAvatarMemoryCache.has(key)) {
                continue;
            }
            notifyUserAvatarListeners(key, null);
        }
    }
}

export function clearUserAvatarMemoryCache() {
    userAvatarMemoryCache.clear();
    userAvatarCacheOrder.length = 0;
}

let accurateAvatarDebug = false;

// Debug logging
export function setAccurateAvatarDebug(on: boolean) {
    accurateAvatarDebug = Boolean(on);
}

export function debugLoggingEnabled(): boolean {
    return accurateAvatarDebug;
}

export function logCommentsDebug(stage: string, id: string | number, extra?: string) {
    if (!accurateAvatarDebug) {
        return;
    }
    void logCommentsDebugEvent(stage, String(id), extra || "").catch(() => { });
}

export function logWantToPlayDebug(stage: string, username: string, extra?: string) {
    if (!accurateAvatarDebug) {
        return;
    }
    void logWantToPlayDebugEvent(stage, username, extra || "").catch(() => { });
}

export function logFocusDebug(stage: string, key: string, extra?: string) {
    if (!accurateAvatarDebug) {
        return;
    }
    void logFocusDebugEvent(stage, key, extra || "").catch(() => { });
}

export function logNavDebug(stage: string, view: string, extra?: string) {
    if (!accurateAvatarDebug) {
        return;
    }
    void logNavDebugEvent(stage, view, extra || "").catch(() => { });
}

export function logSortDebug(stage: string, who: string, extra?: string) {
    if (!accurateAvatarDebug) {
        return;
    }
    void logSortDebugEvent(stage, who, extra || "").catch(() => { });
}

export function logInjectDebug(stage: string, who: string, extra?: string) {
    if (!accurateAvatarDebug) {
        return;
    }
    void logInjectDebugEvent(stage, who, extra || "").catch(() => { });
}

export function logFriendFetchDebug(stage: string, friend: string, extra?: string) {
    if (!accurateAvatarDebug) {
        return;
    }
    void logFriendFetchDebugEvent(stage, friend, extra || "").catch(() => { });
}

export function logGuidesDebug(stage: string, key: string, extra?: string) {
    if (!accurateAvatarDebug) {
        return;
    }
    void logGuidesDebugEvent(stage, key, extra || "").catch(() => { });
}

export function logNotificationsDebug(stage: string, key: string, extra?: string) {
    if (!accurateAvatarDebug) {
        return;
    }
    void logNotificationsDebugEvent(stage, key, extra || "").catch(() => { });
}

export function logSysviewDebug(stage: string, consoleName: string, extra?: string) {
    if (!accurateAvatarDebug) {
        return;
    }
    void logSysviewDebugEvent(stage, consoleName, extra || "").catch(() => { });
}

export function logCardCornerDebug(stage: string, key: string, extra?: string) {
    if (!accurateAvatarDebug) {
        return;
    }
    void logCardCornerDebugEvent(stage, key, extra || "").catch(() => { });
}

// Leaderboards
export const getGameLeaderboards = callable<[number | null | undefined, boolean?], GameLeaderboardsResponse>(
    "get_game_leaderboards"
);
export const getLeaderboardDetail = callable<
    [number | null | undefined, number?, (number | null | undefined)?],
    LeaderboardDetailResponse
>("get_leaderboard_detail");
export const getLeaderboardIcons = callable<
    [
        number | null | undefined,
        Array<{ id: number; title?: string | null; format?: string | null; rankAsc?: boolean | null }>
    ],
    { icons: Record<string, string> }
>("get_leaderboard_icons");
export const saveShowSocialHubButton = callable<[boolean], { ok: boolean; showSocialHubButton: boolean }>(
    "save_show_social_hub_button"
);
export const saveShowTrackedSetsButton = callable<[boolean], { ok: boolean; showTrackedSetsButton: boolean }>(
    "save_show_tracked_sets_button"
);
export const savePutUpdaterOnDesktop = callable<[boolean], { ok: boolean; putUpdaterOnDesktop: boolean }>(
    "save_put_updater_on_desktop"
);
export const saveShowOptionsButton = callable<[boolean], { ok: boolean; showOptionsButton: boolean }>(
    "save_show_options_button"
);
export const saveShowEventsButton = callable<[boolean], { ok: boolean; showEventsButton: boolean }>(
    "save_show_events_button"
);
export const saveHiddenGameButtons = callable<
    [HideableGameButton[]],
    { ok: boolean; hiddenGameButtons: HideableGameButton[] }
>("save_hidden_game_buttons");
export const saveOptionsCollapsedSections = callable<
    [string[]],
    { ok: boolean; optionsCollapsedSections: string[] }
>("save_options_collapsed_sections");
export const saveShowMilestonesButton = callable<[boolean], { ok: boolean; showMilestonesButton: boolean }>(
    "save_show_milestones_button"
);
export const saveShowMilestones = callable<[boolean], { ok: boolean; showMilestones: boolean }>(
    "save_show_milestones"
);
export const saveQuickMenuShortcuts = callable<
    [QuickMenuShortcut[]],
    { ok: boolean; quickMenuShortcuts: QuickMenuShortcut[] }
>("save_quick_menu_shortcuts");
export const saveLastScalePreset = callable<[ScalePreset], { ok: boolean; lastScalePreset: ScalePreset }>(
    "save_last_scale_preset"
);
export const saveShortcutBinding = callable<
    [ShortcutButton, ShortcutAction],
    { ok: boolean; shortcutBindings: Record<ShortcutButton, ShortcutAction> }
>("save_shortcut_binding");
export const saveShowAllToggleMain = callable<[boolean], { ok: boolean; showAllToggleMain: boolean }>(
    "save_show_all_toggle_main"
);
export const saveShowAllToggleFriend = callable<[boolean], { ok: boolean; showAllToggleFriend: boolean }>(
    "save_show_all_toggle_friend"
);
export const saveShowTrackedNotesMain = callable<[boolean], { ok: boolean; showTrackedNotesMain: boolean }>(
    "save_show_tracked_notes_main"
);
export const saveShowRichPresence = callable<[boolean], { ok: boolean; showRichPresence: boolean }>(
    "save_show_rich_presence"
);
export const saveShowPlayButtonMain = callable<[boolean], { ok: boolean; showPlayButtonMain: boolean }>(
    "save_show_play_button_main"
);
export const saveShowPlayButtonGameOverview = callable<[boolean], { ok: boolean; showPlayButtonGameOverview: boolean }>(
    "save_show_play_button_game_overview"
);
export const saveShowPlayButtonSearchGames = callable<[boolean], { ok: boolean; showPlayButtonSearchGames: boolean }>(
    "save_show_play_button_search_games"
);
export const saveShowPlayTogether = callable<[boolean], { ok: boolean; showPlayTogether: boolean }>(
    "save_show_play_together"
);
export const saveShowRetroPoints = callable<[boolean], { ok: boolean; showRetroPoints: boolean }>(
    "save_show_retro_points"
);

// Tracked achievements
export const getTrackedAchievements = callable<[number | null | undefined], TrackedAchievementsResponse>(
    "get_tracked_achievements"
);
export const toggleTrackedAchievement = callable<
    [number | null | undefined, number, string | null | undefined, string | null | undefined, string | null | undefined],
    ToggleTrackedResponse
>("toggle_tracked_achievement");
export const bulkToggleTracked = callable<
    [
        number | null | undefined,
        number[],
        BulkToggleTrackedAction,
        string | null | undefined,
        string | null | undefined,
        string | null | undefined,
    ],
    BulkToggleTrackedResponse
>("bulk_toggle_tracked");

export const saveTrackedNote = callable<
    [number | null | undefined, number, string, NoteColor | null | undefined],
    SaveTrackedNoteResponse
>("save_tracked_note");
export const bulkTagTracked = callable<
    [number | null | undefined, number[], string],
    SaveTrackedNoteResponse
>("bulk_tag_tracked");
export const saveDefaultNoteColor = callable<[NoteColor], SaveDefaultNoteColorResponse>(
    "save_default_note_color"
);
export const saveTrackedSortForGame = callable<
    [number | null | undefined, TrackedAchievementSort],
    SaveTrackedSortForGameResponse
>("save_tracked_sort_for_game");
export const saveTrackedCollapsedTags = callable<
    [number | null | undefined, string[]],
    SaveTrackedCollapsedTagsResponse
>("save_tracked_collapsed_tags");
export const clearTrackedAchievements = callable<[number | null | undefined], ClearTrackedResponse>(
    "clear_tracked_achievements"
);
export const clearAllTrackedAchievements = callable<[], ClearAllTrackedResponse>("clear_all_tracked_achievements");
export const getTotalTrackedCount = callable<[], TotalTrackedCountResponse>("get_total_tracked_count");
export const getAllTrackedGames = callable<[], AllTrackedGamesResponse>("get_all_tracked_games");
export const getRecentTagsForGame = callable<[number | null], RecentTagsResponse>("get_recent_tags_for_game");

// Game notes
export const loadGameNotes = callable<[number | null], GameNotesPayload>("load_game_notes");
export const loadGameNotesReminderDots = callable<[number[]], { ok: boolean; dots: Record<string, boolean> }>(
    "load_game_notes_reminder_dots"
);

export const createGameNote = callable<
    [
        number | null,
        string,
        string,
        string | null | undefined,
        NoteColor,
        "off" | "once" | "every",
        number | null | undefined,
        number | null | undefined,
        "minutes" | "hours" | "days" | null | undefined,
    ],
    GameNoteSingleResponse
>("create_game_note");

export const updateGameNote = callable<
    [
        number | null,
        string,
        string,
        string,
        string | null | undefined,
        NoteColor,
        "off" | "once" | "every",
        number | null | undefined,
        number | null | undefined,
        "minutes" | "hours" | "days" | null | undefined,
        boolean,
    ],
    GameNoteSingleResponse
>("update_game_note");

export const deleteGameNote = callable<[number | null, string], GameNoteDeleteResponse>("delete_game_note");

export const reorderGameNotes = callable<[number | null, string[]], OkResult>("reorder_game_notes");

export const setGameNotesSortMode = callable<[number | null, GameNoteSortMode], GameNoteSortResponse>(
    "set_game_notes_sort_mode"
);

export const saveGameNotesCollapsedTags = callable<
    [number | null, string[]],
    SaveGameNotesCollapsedTagsResponse
>("save_game_notes_collapsed_tags");

export const getPendingGameNoteReminders = callable<
    [number | null],
    PendingGameNoteRemindersResponse
>("get_pending_game_note_reminders");

export const ackGameNoteReminders = callable<
    [number | null, string[]],
    AckGameNoteRemindersResponse
>("ack_game_note_reminders");

export const clearNoteFiredDot = callable<
    [number | null, string],
    ClearNoteFiredDotResponse
>("clear_note_fired_dot");

export const markGameNoteCompleted = callable<
    [number | null, string, boolean],
    GameNoteSingleResponse
>("mark_game_note_completed");

export const deleteAllNotes = callable<[], { ok: boolean; deletedNotes: number }>("delete_all_notes");

// Guides
export const loadGameGuides = callable<[number | null], GameGuidesRecord>("load_game_guides");

export const saveGuideMapping = callable<
    [number | null, string, string, string],
    { ok: boolean; gamefaqs?: GuidesMapping; error?: string }
>("save_guide_mapping");

export const clearGuideMapping = callable<[number | null], { ok: boolean }>("clear_guide_mapping");

export const saveGuideTypeFilter = callable<
    [number | null, string],
    { ok: boolean; typeFilter?: string }
>("save_guide_type_filter");

export const upsertGuideMeta = callable<
    [number | null, string, string, string, string, string, string],
    { ok: boolean; guide?: GuideUserData; error?: string }
>("upsert_guide_meta");

export const saveGuidePosition = callable<
    [number | null, string, number, string, number, number, string],
    OkResult
>("save_guide_position");

export const addGuideBookmark = callable<
    [number | null, string, string, number, string, number],
    { ok: boolean; bookmark?: GuideBookmark; error?: string }
>("add_guide_bookmark");

export const removeGuideBookmark = callable<
    [number | null, string, string],
    { ok: boolean; deletedId?: string; error?: string }
>("remove_guide_bookmark");

export const renameGuideBookmark = callable<
    [number | null, string, string, string],
    { ok: boolean; bookmark?: GuideBookmark; error?: string }
>("rename_guide_bookmark");

export const getCachedGuidePage = callable<
    [number | null, string, string, boolean?],
    { ok: boolean; cached: boolean; stale?: boolean; html?: string }
>("get_cached_guide_page");

export const saveCachedGuidePage = callable<
    [number | null, string, string, string, string[]?],
    { ok: boolean; cached: boolean; shapeMoved?: boolean }
>("save_cached_guide_page");

export const beginGuideRevalidate = callable<
    [number | null, string, string],
    { ok: boolean; allowed: boolean; generation: number; why?: string }
>("begin_guide_revalidate");

export const finishGuideRevalidate = callable<
    [number | null, string, string, string, number, string[]?],
    { ok: boolean; written?: boolean; changed?: boolean; superseded?: boolean; error?: string }
>("finish_guide_revalidate");

export const getCachedGuideList = callable<
    [number | null, boolean?],
    { ok: boolean; cached: boolean; entries?: GuideListEntry[] }
>("get_cached_guide_list");

export const saveCachedGuideList = callable<
    [number | null, GuideListEntry[]],
    { ok: boolean; cached: boolean }
>("save_cached_guide_list");

export const pruneGuideCacheTo = callable<
    [number | null, string, string[]],
    { ok: boolean; removed: number }
>("prune_guide_cache_to");

export const getCachedGuidePages = callable<
    [number | null, string, string[]],
    { ok: boolean; pages: string[] }
>("get_cached_guide_pages");

export const getOfflineGuides = callable<
    [number | null],
    { ok: boolean; guides: { faqId: string; title: string; author: string; type: string }[] }
>("get_offline_guides");

export const probeGamefaqsReachable = callable<
    [number],
    { ok: boolean; reachable: boolean | null; why?: string }
>("probe_gamefaqs_reachable");

export const clearGuideCache = callable<[], { ok: boolean; removedFiles: number }>("clear_guide_cache");

export const clearAllGuideData = callable<[], { ok: boolean; removedGames: number }>("clear_all_guide_data");

const lastKnownTrackedCountByGame = new Map<number, number>();
const lastKnownTrackedIdsByGame = new Map<number, number[]>();
const lastKnownTrackedNotesByGame = new Map<number, TrackedNotes>();
const lastKnownTrackedNotesColorByGame = new Map<number, TrackedNotesColor>();

export function getCachedTrackedCount(gameId: number | null | undefined): number | null {
    if (gameId == null) {
        return null;
    }
    const cached = lastKnownTrackedCountByGame.get(gameId);
    return cached == null ? null : cached;
}

export function cacheTrackedCount(gameId: number | null | undefined, count: number) {
    if (gameId == null) {
        return;
    }
    lastKnownTrackedCountByGame.set(gameId, Math.max(0, count));
}

export function getCachedTrackedIds(gameId: number | null | undefined): number[] | null {
    if (gameId == null) {
        return null;
    }
    const cached = lastKnownTrackedIdsByGame.get(gameId);
    if (!cached) {
        return null;
    }
    return cached.slice();
}

export function cacheTrackedIds(gameId: number | null | undefined, achievementIds: number[]) {
    if (gameId == null) {
        return;
    }
    lastKnownTrackedIdsByGame.set(gameId, achievementIds.slice());
}

export function getCachedTrackedNotes(gameId: number | null | undefined): TrackedNotes | null {
    if (gameId == null) {
        return null;
    }
    const cached = lastKnownTrackedNotesByGame.get(gameId);
    if (!cached) {
        return null;
    }
    return { ...cached };
}

export function cacheTrackedNotes(gameId: number | null | undefined, notes: TrackedNotes) {
    if (gameId == null) {
        return;
    }
    lastKnownTrackedNotesByGame.set(gameId, { ...notes });
}

export function getCachedTrackedNotesColor(gameId: number | null | undefined): TrackedNotesColor | null {
    if (gameId == null) {
        return null;
    }
    const cached = lastKnownTrackedNotesColorByGame.get(gameId);
    if (!cached) {
        return null;
    }
    return { ...cached };
}

export function cacheTrackedNotesColor(gameId: number | null | undefined, notesColor: TrackedNotesColor) {
    if (gameId == null) {
        return;
    }
    lastKnownTrackedNotesColorByGame.set(gameId, { ...notesColor });
}

export function clearTrackedCountMemoryCache() {
    lastKnownTrackedCountByGame.clear();
    lastKnownTrackedIdsByGame.clear();
    lastKnownTrackedNotesByGame.clear();
    lastKnownTrackedNotesColorByGame.clear();
}

export const loadGamesListCache = callable<[string], GamesListCacheResult>("load_games_list_cache");
export const loadAwardsListCache = callable<[string], AwardsListCacheResult>("load_awards_list_cache");
export const loadWantToPlayCache = callable<[string], WantToPlayCacheResult>("load_want_to_play_cache");
export const loadFriendsCache = callable<[], { payload: FriendsPayload | null; meta?: unknown }>(
    "load_friends_cache"
);
export const patchFriendRow = callable<[FriendRow], { ok: boolean }>("patch_friend_row");
export const fetchFriendAllGamesFull = callable<[string, string], FriendAllGamesResponse>("fetch_friend_all_games_full");
export const getUserAwards = callable<[string, string], UserAwardsResponse>("get_user_awards");
export const getUserWantToPlay = callable<[string, number?, number?, string?], WantToPlayResponse>(
    "get_user_want_to_play"
);
export const saveResumeState = callable<[ResumeState | null | undefined], ResumeStateResponse>("save_resume_state");
export const clearResumeState = callable<[], { ok: boolean }>("clear_resume_state");

// Tracked sets
export const loadTrackedSets = callable<[], LoadTrackedSetsResponse>("load_tracked_sets");
export const createTrackedSet = callable<[string], TrackedSetResponse>("create_tracked_set");
export const renameTrackedSet = callable<[string, string], TrackedSetResponse>("rename_tracked_set");
export const deleteTrackedSet = callable<[string], OkResult>("delete_tracked_set");
export const setTrackedSetGameSort = callable<[string, TrackedSetGameSort], TrackedSetResponse>(
    "set_tracked_set_game_sort",
);
export const setTrackedSetGameFilter = callable<[string, TrackedSetFilter], TrackedSetResponse>(
    "set_tracked_set_game_filter",
);
export const setTrackedSetViewMode = callable<[string, TrackedSetViewMode], TrackedSetResponse>(
    "set_tracked_set_view_mode",
);
export const touchTrackedSetOpened = callable<[string], TrackedSetResponse>("touch_tracked_set_opened");
export const addGameToSet = callable<[string, AddTrackedSetGamePayload], AddTrackedSetGameResponse>("add_game_to_set");
export const removeGameFromSet = callable<[string, number], TrackedSetResponse>("remove_game_from_set");
export const updateSetGameNote = callable<[string, number, string, NoteColor], TrackedSetResponse>(
    "update_set_game_note",
);
export const reorderSetGames = callable<[string, (string | number)[], TrackedSetViewMode], TrackedSetResponse>("reorder_set_games");
export const clearAllTrackedSets = callable<[], ClearAllTrackedSetsResponse>("clear_all_tracked_sets");
export const getSetConsoleList = callable<[refresh?: boolean], TrackedSetConsoleListResponse>("get_set_console_list");
export const getSetGameList = callable<[number, boolean?], TrackedSetGameListResponse>("get_set_game_list");
export const myGamesList = callable<[], MyGamesList>("my_games_list");
export const refreshMyGames = callable<[], MyGamesList>("refresh_my_games");
export const saveMyGamesLastSystemId = callable<[number], { ok: boolean; myGamesLastSystemId: number }>(
    "save_my_games_last_system_id"
);
export const noteGamePlayed = callable<[number], { ok: boolean }>("note_game_played");
export const noteRunningGame = callable<[number], { ok: boolean; found: boolean }>("note_running_game");
export const saveGameSearchTab = callable<[MyGamesList["searchTab"]], { ok: boolean; gameSearchTab: string }>(
    "save_game_search_tab"
);
export const saveGameKindFilter = callable<[GameKindFilter], { ok: boolean; gameKindFilter: GameKindFilter }>(
    "save_game_kind_filter"
);
export const gameCollectionsList = callable<[], GameCollectionsResponse>("game_collections_list");
export const createGameCollection = callable<[string, string, TrackedSetPickerGame | null], GameCollectionsResponse>(
    "create_game_collection"
);
export const renameGameCollection = callable<[string, string, string], GameCollectionsResponse>("rename_game_collection");
export const deleteGameCollection = callable<[string], GameCollectionsResponse>("delete_game_collection");
export const addGameToCollection = callable<[string, TrackedSetPickerGame], GameCollectionsResponse>("add_game_to_collection");
export const removeGameFromCollection = callable<[string, number], GameCollectionsResponse>("remove_game_from_collection");
export const checkSetCompletion = callable<[string, boolean], TrackedSetResponse>("check_set_completion");
export const checkAllSetsCompletion = callable<[], CheckAllSetsResponse>("check_all_sets_completion");
export const saveTrackedSetsAutoCheck = callable<[boolean], { ok: boolean; trackedSetsAutoCheck: boolean }>(
    "save_tracked_sets_auto_check",
);
export const saveTrackedSetsServiceEnabled = callable<[boolean], { ok: boolean; trackedSetsServiceEnabled: boolean }>(
    "save_tracked_sets_service_enabled",
);
export const saveTrackedSetsKeepGamesFresh = callable<[boolean], { ok: boolean; trackedSetsKeepGamesFresh: boolean }>(
    "save_tracked_sets_keep_games_fresh",
);
export const saveTrackedSetsRefreshMinutes = callable<[number], { ok: boolean; trackedSetsRefreshMinutes: number }>(
    "save_tracked_sets_refresh_minutes",
);
export const saveMilestonesServiceEnabled = callable<[boolean], { ok: boolean; milestonesServiceEnabled: boolean }>(
    "save_milestones_service_enabled",
);
export const saveMilestonesTickMinutes = callable<[number], { ok: boolean; milestonesTickMinutes: number }>(
    "save_milestones_tick_minutes",
);
export const saveActivityCacheMonths = callable<[number], { ok: boolean; activityCacheMonths: number }>(
    "save_activity_cache_months",
);
export const saveTrackedSetsSelectorSort = callable<[TrackedSetSelectorSort], SaveTrackedSetsSelectorSortResponse>(
    "save_tracked_sets_selector_sort",
);
export const saveTrackedSetsSelectorFilter = callable<[TrackedSetFilter], SaveTrackedSetsSelectorFilterResponse>(
    "save_tracked_sets_selector_filter",
);

export const getSubscriptions = callable<[], SubscriptionsResponse>("get_subscriptions");
export const addSubscription = callable<[AddSubscriptionPayload], AddSubscriptionResponse>("add_subscription");
export const removeSubscription = callable<[SubscriptionKind, number], RemoveSubscriptionResponse>("remove_subscription");

export const getSavedCommentKeys = callable<[], SavedCommentKeysResponse>("get_saved_comment_keys");
export const getSavedComments = callable<[], SavedCommentsResponse>("get_saved_comments");
export const saveComment = callable<[SaveCommentPayload], SaveCommentResponse>("save_comment");
export const unsaveComment = callable<[commentId: string], UnsaveCommentResponse>("unsave_comment");
export const clearSavedComments = callable<[], ClearSavedCommentsResponse>("clear_saved_comments");

export const getCalculatorHistory = callable<[], CalculatorHistoryResponse>("get_calculator_history");
export const addCalculatorHistoryEntry = callable<
    [expression: string, result: string],
    CalculatorHistoryResponse
>("add_calculator_history_entry");
export const clearCalculatorHistory = callable<[], CalculatorHistoryResponse>("clear_calculator_history");

export const loadBrowserSettings = callable<[], BrowserSettingsResponse>("load_browser_settings");
export const resetBrowserSettings = callable<[], BrowserSettingsResponse>("reset_browser_settings");
export const saveBrowserPageZoom = callable<[number], BrowserSettingsResponse>("save_browser_page_zoom");
export const saveBrowserHistoryRetention = callable<
    [BrowserHistoryRetention],
    BrowserSettingsResponse
>("save_browser_history_retention");
export const saveBrowserSearchEngine = callable<[BrowserSearchEngine], BrowserSettingsResponse>(
    "save_browser_search_engine"
);
export const saveBrowserNewTabPage = callable<[BrowserNewTabPage], BrowserSettingsResponse>(
    "save_browser_new_tab_page"
);
export const saveBrowserCustomNewTabUrl = callable<[string], BrowserSettingsResponse>(
    "save_browser_custom_new_tab_url"
);
export const saveBrowserCustomSearchUrl = callable<[string], BrowserSettingsResponse>(
    "save_browser_custom_search_url"
);
export const saveBrowserExpanded = callable<[boolean], BrowserSettingsResponse>(
    "save_browser_expanded"
);
export const saveBrowserOpenLinksInNewTab = callable<[boolean], BrowserSettingsResponse>(
    "save_browser_open_links_in_new_tab"
);
export const saveBrowserBlockAds = callable<[boolean], BrowserSettingsResponse>(
    "save_browser_block_ads"
);
export const saveBrowserBlockYouTubeAds = callable<[boolean], BrowserSettingsResponse>(
    "save_browser_block_youtube_ads"
);
export const saveBrowserFastForwardYouTubeAds = callable<[boolean], BrowserSettingsResponse>(
    "save_browser_fast_forward_youtube_ads"
);
export const saveBrowserFastForwardPrerollAds = callable<[boolean], BrowserSettingsResponse>(
    "save_browser_fast_forward_preroll_ads"
);
export const saveBrowserActiveTabs = callable<[number], BrowserSettingsResponse>(
    "save_browser_active_tabs"
);
export const saveBrowserPauseMediaOnTabSwitch = callable<[boolean], BrowserSettingsResponse>(
    "save_browser_pause_media_on_tab_switch"
);
export const saveBrowserMaxDownloads = callable<[number], BrowserSettingsResponse>(
    "save_browser_max_downloads"
);
export const saveBrowserDownloadFolder = callable<[string], BrowserSettingsResponse>(
    "save_browser_download_folder"
);
export const saveBrowserRememberDownloadFolder = callable<[boolean], BrowserSettingsResponse>(
    "save_browser_remember_download_folder"
);
export const getBrowserDownloadFolder = callable<[], { ok: boolean; path: string }>(
    "get_browser_download_folder"
);
export const startBrowserDownload = callable<
    [url: string, folder: string, suggestedName: string, cookie: string, userAgent: string, referer: string, chosenName: string, origin: string],
    { ok: boolean; id?: string; queued?: boolean; error?: string }
>("start_browser_download");
export const getBrowserDownloads = callable<[], BrowserDownloadsResponse>("get_browser_downloads");
export const cancelBrowserDownload = callable<[downloadId: string], { ok: boolean }>("cancel_browser_download");
export const pauseBrowserDownload = callable<[downloadId: string], { ok: boolean }>("pause_browser_download");
export const resumeBrowserDownload = callable<[downloadId: string, cookie: string, userAgent: string, fallbackCookie: string], BrowserDownloadsResponse>(
    "resume_browser_download"
);
export const restartBrowserDownload = callable<[downloadId: string, cookie: string, userAgent: string, fallbackCookie: string], BrowserDownloadsResponse>(
    "restart_browser_download"
);
export const removeBrowserDownload = callable<[downloadId: string], BrowserDownloadsResponse>("remove_browser_download");
export const deleteBrowserDownloadFile = callable<[downloadId: string], BrowserDownloadsResponse>("delete_browser_download_file");

export const getBrowserTabs = callable<[prune?: boolean], BrowserTabsResponse>("get_browser_tabs");
export const addBrowserTab = callable<
    [url: string, title: string, evictOldest: boolean],
    BrowserTabsResponse
>("add_browser_tab");
export const closeBrowserTab = callable<[tabId: string], BrowserTabsResponse>("close_browser_tab");
export const closeAllBrowserTabs = callable<[], BrowserTabsResponse>("close_all_browser_tabs");
export const setActiveBrowserTab = callable<[tabId: string], BrowserTabsResponse>("set_active_browser_tab");
export const setBrowserPanelTab = callable<[panelTab: BrowserPanelTab], BrowserTabsResponse>("set_browser_panel_tab");
export const setBrowserTabScroll = callable<
    [tabId: string, scroll: number, anchor?: string, url?: string],
    BrowserTabsResponse
>("set_browser_tab_scroll");
export const setBrowserTabTitle = callable<
    [tabId: string, title: string],
    BrowserTabsResponse
>("set_browser_tab_title");
export const navigateBrowserTab = callable<
    [tabId: string, url: string, title: string],
    BrowserTabsResponse
>("navigate_browser_tab");
export const replaceBrowserTabEntry = callable<
    [tabId: string, oldUrl: string, newUrl: string],
    BrowserTabsResponse
>("replace_browser_tab_entry");
export const setBrowserTabHistoryIndex = callable<
    [tabId: string, index: number],
    BrowserTabsResponse
>("set_browser_tab_history_index");

export const getBrowserHistory = callable<[], BrowserHistoryResponse>("get_browser_history");
export const addBrowserHistoryEntry = callable<
    [url: string, title: string],
    BrowserHistoryResponse
>("add_browser_history_entry");
export const removeBrowserHistoryEntry = callable<
    [entryId: string],
    BrowserHistoryResponse
>("remove_browser_history_entry");
export const clearBrowserHistory = callable<[number], BrowserHistoryResponse>("clear_browser_history");
export const forgetBrowserBackHistory = callable<[], BrowserTabsResponse>("forget_browser_back_history");

export const getBrowserBookmarks = callable<[], BrowserBookmarksResponse>("get_browser_bookmarks");
export const addBrowserBookmark = callable<
    [url: string, title: string],
    BrowserBookmarksResponse
>("add_browser_bookmark");
export const removeBrowserBookmark = callable<
    [bookmarkId: string],
    BrowserBookmarksResponse
>("remove_browser_bookmark");
export const renameBrowserBookmark = callable<
    [bookmarkId: string, title: string],
    BrowserBookmarksResponse
>("rename_browser_bookmark");
export const addBrowserBookmarkCategory = callable<
    [name: string],
    BrowserBookmarksResponse
>("add_browser_bookmark_category");
export const renameBrowserBookmarkCategory = callable<
    [categoryId: string, name: string],
    BrowserBookmarksResponse
>("rename_browser_bookmark_category");
export const removeBrowserBookmarkCategory = callable<
    [categoryId: string],
    BrowserBookmarksResponse
>("remove_browser_bookmark_category");
export const setDefaultBrowserBookmarkCategory = callable<
    [categoryId: string],
    BrowserBookmarksResponse
>("set_default_browser_bookmark_category");
export const setBrowserCategoryCollapsed = callable<
    [categoryId: string, collapsed: boolean],
    BrowserBookmarksResponse
>("set_browser_category_collapsed");

export const getBrowserAdExemptions = callable<[], BrowserAdExemptionsResponse>("get_browser_ad_exemptions");
export const addBrowserAdExemption = callable<[host: string], BrowserAdExemptionsResponse>("add_browser_ad_exemption");
export const removeBrowserAdExemption = callable<[host: string], BrowserAdExemptionsResponse>("remove_browser_ad_exemption");
export const getBrowserLegacySites = callable<[], BrowserLegacySitesResponse>("get_browser_legacy_sites");
export const addBrowserLegacySite = callable<[host: string], BrowserLegacySitesResponse>("add_browser_legacy_site");
export const removeBrowserLegacySite = callable<[host: string], BrowserLegacySitesResponse>("remove_browser_legacy_site");
export const fetchBrowserLegacySite = callable<
    [url: string, headers: Record<string, string>],
    { ok: boolean; reason?: string; status?: number; headers?: [string, string][]; body?: string; truncated?: boolean }
>("fetch_browser_legacy_site");
export const getVideoFilters = callable<[], VideoFilterResponse>("get_video_filters");
export const reportVideoFilter = callable<[revision: number, name: string, videoId: string], { ok: boolean; dead: boolean }>("report_video_filter");

type EventsWriteError = { ok: false; error: string };

export const openEventsTab = callable<[force: boolean], EventsTabResponse>("open_events_tab");
export const refreshEventsSite = callable<[], { ok: boolean; updated: boolean }>("refresh_events_site");
export const getEventDetail = callable<
    [eventGameId: number],
    { ok: boolean; event: EventDetail | null; games: Record<string, EventChecklistGame> }
>("get_event_detail");
export const setEventTracked = callable<
    [ulid: string, eventGameId: number, tracked: boolean],
    { ok: true; tracked: boolean; state: TrackedEventsState } | EventsWriteError
>("set_event_tracked");
export const saveTrackedEventOrder = callable<
    [ulid: string, order: string[]],
    { ok: true; state: TrackedEventsState } | EventsWriteError
>("save_tracked_event_order");
export const saveTrackedEventNote = callable<
    [ulid: string, eventGameId: number, note: string, color: string],
    { ok: true; state: TrackedEventsState } | EventsWriteError
>("save_tracked_event_note");
export const saveTrackedEventsCollapsedTags = callable<
    [ulid: string, keys: string[]],
    { ok: true; state: TrackedEventsState } | EventsWriteError
>("save_tracked_events_collapsed_tags");
export const bulkTagTrackedEvents = callable<
    [ulid: string, eventGameIds: number[], tag: string],
    { ok: true; state: TrackedEventsState } | EventsWriteError
>("bulk_tag_tracked_events");
export const saveEventsPrefs = callable<
    [ulid: string, prefs: Partial<{ all: Partial<EventsPrefs["all"]>; tracked: Partial<EventsPrefs["tracked"]>; listView: EventsPrefs["listView"] }>],
    { ok: true; prefs: EventsPrefs } | EventsWriteError
>("save_events_prefs");
export const setEventCompleted = callable<
    [ulid: string, eventGameId: number, completed: boolean],
    { ok: true; completed: Record<string, { at: number }>; state: TrackedEventsState } | EventsWriteError
>("set_event_completed");
export const setChecklistTick = callable<
    [ulid: string, eventGameId: number, gameId: number, value: ChecklistTick | null],
    { ok: true; ticks: Record<string, ChecklistTick> } | EventsWriteError
>("set_checklist_tick");
export const saveChecklistView = callable<
    [ulid: string, eventGameId: number, view: ChecklistView, filterValue: ChecklistFilter],
    { ok: true; view: ChecklistViewPrefs } | EventsWriteError
>("save_checklist_view");
export const touchEventOpened = callable<
    [ulid: string, eventGameId: number, progress: { earned: number; total: number; points: number | null } | null],
    { ok: true; activity: EventActivity } | EventsWriteError
>("touch_event_opened");
export const getChecklistProgress = callable<
    [eventGameId: number, force: boolean],
    { ok: boolean; games: Record<string, ChecklistGameProgress>; refreshedAt: number | null; error: string | null }
>("get_checklist_progress");

export const getMilestonesState = callable<[], MilestonesStateResponse>("get_milestones_state");
export const requestMilestonesCheck = callable<[], OkResult>("request_milestones_check");
export const recordMilestoneEventCall = callable<[kind: string, detail: string | null], { ok: boolean }>("record_milestone_event");
export const rerollQuest = callable<[period: QuestPeriod], MilestonesStateResponse & { rerolled?: boolean }>("reroll_quest");
export const markMilestonesSeen = callable<[], { ok: boolean }>("mark_milestones_seen");
export const saveMilestonesCollapsed = callable<[categories: string[]], { ok: boolean; collapsed: string[] }>(
    "save_milestones_collapsed"
);
export const saveMilestonesSort = callable<[sort: MilestonesSort], { ok: boolean; milestonesSort: MilestonesSort }>(
    "save_milestones_sort"
);
export const clearMilestoneProgress = callable<[], { ok: boolean }>("clear_milestone_progress");
export const getActivityMonth = callable<[ulid: string, month: string, force: boolean, savedOnly?: boolean], ActivityMonthResponse>(
    "get_activity_month"
);
export const clearActivityCache = callable<[], { ok: boolean; removed: number }>("clear_activity_cache");
