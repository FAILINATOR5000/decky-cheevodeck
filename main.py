import asyncio
import contextlib
import functools
from concurrent.futures import ThreadPoolExecutor
import shutil
import threading
import time
from pathlib import Path

import decky
import snapshot

from cache_store import CacheStore
from ra_client import RetroAchievementsClient
from services import lobby_client
from services.back_button_service import BACK_BUTTON_EVENT, BackButtonService
from services.freeze_watchdog_service import FreezeWatchdogService
from services.session_mode_service import SessionModeService
from services.cache_maintenance_service import CacheMaintenanceService
from services.cheevo_check_service import CheevoCheckService
from services.file_watcher_service import FileWatcherService
from services.current_game_service import CurrentGameService
from services.friends_service import FriendsService
from services.friends_roster_service import FriendsRosterService
from services.game_activity_history_service import GameActivityHistoryService
from services.icon_service import IconService
from services.leaderboards_service import LeaderboardsService
from services.social_activity_cache_service import SocialActivityCacheService
from services.social_activity_trickle_service import SocialActivityTrickleService
from services.players_near_you_service import PlayersNearYouService
from services.notes_reminder_service import NotesReminderService
from services.news_service import NewsService
from services.aotw_service import AotwService
from services.game_comments_service import GameCommentsService
from services.game_hashes_service import GameHashesService
from services.patch_service import PatchService
from services.memories_video_service import MEDIA_FOLDERS as MEMORIES_MEDIA_FOLDERS
from services.memories_video_service import SENTINEL_NAME as MEMORIES_VIDEO_SENTINEL
from services.memories_video_service import MemoriesVideoService, remove_empty_root, root_for as memories_video_root
from services.memories_transfer_service import MemoriesTransferService
from services.data_transfer_service import DataTransferService
from services.nearby_transfer_service import NearbyTransferService
from services.multiplayer_service import MultiplayerService
from services.save_backups import SaveBackups
from services import xbox_folder
from services.dolphin_game_mappings import DolphinGameMappings
from dolphin_game_mappings_store import DolphinGameMappingsStore
from save_backup_settings_store import SaveBackupSettingsStore
from services.offline_hotspot_service import AP_INTERFACE, OfflineHotspotService, wifi_driver
from services.stream_setup import StreamSetup
from services.emulator_service import EmulatorService
from services.stream_host import StreamHost
from services.steady_wifi import SteadyWifi
from services.wifi_events import WifiEvents
from services.game_clock import GameClock
from services.round_saves import RoundSaves
from services.voice_canceller import VoiceCanceller
from services.multiplayer_friends_service import MultiplayerFriendsService
from services.ez_friends_heal_service import EzFriendsHealService
from multiplayer_friends_store import MultiplayerFriendsStore
from multiplayer_messages_store import MultiplayerMessagesStore
from multiplayer_volumes_store import MultiplayerVolumesStore
from stream_store import StreamStore
from emulators_store import EmulatorsStore
from services.smb_mount_service import SmbMountService
from services.comments_service import CommentsService
from services.new_sets_service import NewSetsService
from services.tracked_sets_monitor_service import TrackedSetsMonitorService
from services.update_checker_service import UpdateCheckerService, installed_version
from services.developer_message_service import DeveloperMessageService
from services.video_filter_service import VideoFilterService
from services.repair_service import RepairService
from services.promotion_service import PromotionService
from services.game_art_service import FETCH_TIMEOUT_SECONDS, GameArtService
from services.activity_service import ActivityService
from services.milestones_service import MilestonesService
from services.emulator_login_sync_service import EmulatorLoginSyncService
from memories_store import MemoriesStore, is_media_folder_name
from notes_store import NotesStore
from guides_store import GuidesStore
from players_near_you_store import PlayersNearYouStore
from games_list_cache_store import GamesListCacheStore
from awards_list_cache_store import AwardsListCacheStore
from want_to_play_cache_store import WantToPlayCacheStore
from game_activity_history_store import GameActivityHistoryStore
from tracked_sets_store import TrackedSetsStore
from milestones_defs import load_definitions as load_milestone_definitions
from milestones_store import MilestonesStore
from activity_store import ActivityStore
from subscriptions_store import SubscriptionsStore
from saved_comments_store import SavedCommentsStore
from game_collections_store import GameCollectionsStore
from recent_games_store import RecentGamesStore
from events_store import EventsStore
from events_cache_store import EventsCacheStore
from comment_baselines_store import CommentBaselinesStore
from resolved_avatar_store import ResolvedAvatarStore
from developer_message_store import DeveloperMessageStore
from video_filter_store import VideoFilterStore
from cheevo_check_store import CheevoCheckStore
from non_ra_index_store import NonRaIndexStore
from game_art_store import GameArtStore
from game_info_store import GameInfoStore
from game_sets import GameSets
from calculator_store import CalculatorStore
from browser_store import DEFAULT_PAGE_ZOOM, DOWNLOADS_FILENAME, STEAM_MACHINE_PAGE_ZOOM, BrowserStore
from file_watcher_store import FileWatcherStore
from dolphin_mappings_store import DolphinMappingsStore
from freeze_incidents_store import INCIDENT_EVENT, FreezeIncidentsStore
from smb_shares_store import SmbSharesStore
from settings_store import SettingsStore
from notifications import NotificationsStore, NotificationsArchiveStore, NOTIFICATION_EVENT, emit_notification, is_type_enabled, set_game_mode_check
from utils import (
    chown_to_data_owner,
    ensure_dir,
    init_data_owner,
    is_network_error,
    is_non_ra_game,
    norm_game_id,
    set_newer_schema_listener,
    set_write_roots,
    ssl_context,
)

from mixins.notifications import NotificationsMixin
from mixins.memories import MemoriesMixin
from mixins.notes import NotesMixin
from mixins.tracked_achievements import TrackedAchievementsMixin
from mixins.tracked_sets import TrackedSetsMixin
from mixins.comments import CommentsMixin
from mixins.leaderboards import LeaderboardsMixin
from mixins.friends_social import FriendsSocialMixin
from mixins.players_near_you import PlayersNearYouMixin
from mixins.icons_media import IconsMediaMixin
from mixins.news_events import NewsEventsMixin
from mixins.games_achievements import GamesAchievementsMixin
from mixins.game_info import GameInfoMixin
from mixins.hashes import GameHashesMixin
from mixins.options import OptionsMixin
from mixins.dolphin_mapper import DolphinMapperMixin
from mixins.smb_shares import SmbSharesMixin
from mixins.cheevo_check import CheevoCheckMixin
from mixins.file_watcher import FileWatcherMixin
from mixins.file_browser import FileBrowserMixin
from mixins.guides import GuidesMixin
from mixins.library_badge import LibraryBadgeMixin
from mixins.calculator import CalculatorMixin
from mixins.browser import BrowserMixin
from mixins.events import EventsMixin
from mixins.completion_walk import CompletionWalkMixin
from mixins.activity import ActivityMixin
from mixins.milestones import MilestonesMixin
from mixins.data_transfer import DataTransferMixin
from mixins.multiplayer import MultiplayerMixin
from mixins.my_games import MyGamesMixin
from mixins.save_backups import SaveBackupsMixin
from mixins.stream_play import StreamPlayMixin
from mixins.offline_hotspot import OfflineHotspotMixin
from mixins.emulators import EmulatorsMixin


DEFAULT_IPC_SLOW_THRESHOLD_MS = 250
DEFAULT_POOL_WORKERS = 32
NET_LOOKUP_WORKERS = 4
LOOP_LAG_TICK_SECONDS = 0.25
LOOP_LAG_REPORT_MS = 50
LOOP_LAG_GAP_SECONDS = 10

GUEST_USER_DIR = "GUEST"
RESUME_GAME_KEYS = ("primaryGameId", "gameOverviewGameId", "gameNotesGameId", "aoGameId", "trackedSelectedGameId")


def _off_achievement_pages(resume: dict) -> dict:
    pages = {"tracked", "comparePicker"}
    if resume["unlockHistorySource"] != "friendGame":
        pages.add("unlockHistory")
    if resume["leaderboardsSourceView"] == "achievements":
        pages.update(("leaderboards", "leaderboardDetail"))
    if resume["view"] in pages:
        return {**resume, "view": "achievements", "navStack": None}
    if resume["aoSource"] in pages:
        return {**resume, "aoSource": "main"}
    return resume


def _off_other_games_guide(resume: dict, game_id) -> dict:
    if resume["view"] != "guides" or resume["primaryGameId"] in (None, game_id):
        return resume
    return {**resume, "guidesSubView": "list", "guidesFaqId": None, "focusKey": "guides:back"}


def _timed_ipc(method):
    @functools.wraps(method)
    async def wrapper(self, *args, **kwargs):
        if not getattr(self, "_debug_logging", False):
            return await method(self, *args, **kwargs)
        start = time.monotonic()
        try:
            return await method(self, *args, **kwargs)
        finally:
            elapsed_ms = (time.monotonic() - start) * 1000.0
            threshold = getattr(self, "_ipc_slow_threshold_ms", DEFAULT_IPC_SLOW_THRESHOLD_MS)
            if elapsed_ms >= threshold:
                decky.logger.warning(
                    "ipc slow: %s took %.0fms",
                    method.__name__,
                    elapsed_ms,
                )
    return wrapper


class CredentialError(Exception):
    def __init__(self, message: str, code: str):
        super().__init__(message)
        self.code = code


class Plugin(
    NotificationsMixin,
    NotesMixin,
    MemoriesMixin,
    TrackedAchievementsMixin,
    TrackedSetsMixin,
    CommentsMixin,
    LeaderboardsMixin,
    FriendsSocialMixin,
    PlayersNearYouMixin,
    IconsMediaMixin,
    NewsEventsMixin,
    GamesAchievementsMixin,
    GameInfoMixin,
    GameHashesMixin,
    OptionsMixin,
    DolphinMapperMixin,
    SmbSharesMixin,
    CheevoCheckMixin,
    FileWatcherMixin,
    FileBrowserMixin,
    GuidesMixin,
    LibraryBadgeMixin,
    CalculatorMixin,
    BrowserMixin,
    EventsMixin,
    CompletionWalkMixin,
    ActivityMixin,
    MilestonesMixin,
    DataTransferMixin,
    MultiplayerMixin,
    MyGamesMixin,
    SaveBackupsMixin,
    StreamPlayMixin,
    OfflineHotspotMixin,
    EmulatorsMixin,
):
    DEFAULT_LANGUAGE = "en"
    RECENT_UNLOCK_LOOKBACK_MINUTES = 1440
    RECENT_UNLOCK_HISTORY_DAYS = -1
    STALE_CACHE_FULL_REFRESH_SECONDS = 24 * 60 * 60
    FRIENDS_ROSTER_REFRESH_MAX_AGE_SECONDS = 5 * 60
    FRIENDS_PAGE_SIZE = 500
    FRIEND_GAME_CACHE_MAX_AGE_SECONDS = 10 * 60
    RECENT_GAMES_COUNT = 25
    FRIENDS_ROW_REFRESH_RECENT_COUNT = 5
    GAME_CHECK_GATE_WAIT_SECONDS = 15.0
    BACKGROUND_RA_MIN_GAP_SECONDS = 1.5
    RA_QUIET_WAIT_CAP_SECONDS = 10
    ACHIEVEMENT_ICON_MAX_AGE_SECONDS = 30 * 24 * 60 * 60
    ACHIEVEMENT_ICON_MAX_WORKERS = 6
    USER_AVATAR_MAX_WORKERS = 4
    GAME_ICON_MAX_WORKERS = 6
    LEADERBOARD_ICON_MAX_AGE_SECONDS = 30 * 24 * 60 * 60
    LEADERBOARDS_CACHE_MAX_AGE_SECONDS = 24 * 60 * 60
    GAME_ICON_MAX_AGE_SECONDS = 60 * 24 * 60 * 60
    GAME_IMAGE_MAX_AGE_SECONDS = 60 * 24 * 60 * 60
    USER_AVATAR_MAX_AGE_SECONDS = 48 * 60 * 60

    GAME_BUNDLE_DISK_LIMIT = 2048
    USER_AVATAR_DISK_LIMIT = 2048
    AWARD_ICON_DISK_LIMIT = 1024
    FRIEND_GAME_CACHE_LIMIT = 100
    FRIEND_GAME_PAYLOAD_CACHE_LIMIT = 60
    GAMES_LIST_CACHE_DISK_LIMIT = 16
    AWARDS_LIST_CACHE_DISK_LIMIT = 16
    WANT_TO_PLAY_CACHE_DISK_LIMIT = 16

    COMMENTS_CACHE_TTL_SECONDS = 5.0
    COMMENTS_CACHE_MAX_ENTRIES = 64

    def __init__(self):
        self.settings_dir = Path(
            getattr(
                decky,
                "DECKY_PLUGIN_SETTINGS_DIR",
                "/home/deck/homebrew/settings/decky-cheevodeck",
            )
        )
        self.runtime_dir = Path(
            getattr(
                decky,
                "DECKY_PLUGIN_RUNTIME_DIR",
                "/home/deck/homebrew/data/decky-cheevodeck",
            )
        )
        self.settings_dir.mkdir(parents=True, exist_ok=True)
        self.runtime_dir.mkdir(parents=True, exist_ok=True)

        self.config_file = self.settings_dir / "settings.json"
        self.tracked_dir = self.runtime_dir / "tracked"
        self.favorites_file = self.runtime_dir / "favorites.json"
        self.notes_dir = self.runtime_dir / "notes"
        self.memories_dir = self.runtime_dir / "memories"
        self.memory_thumbs_dir = self.runtime_dir / "memory_thumbs"
        self.memories_transfer_scratch_dir = self.runtime_dir / "transfer-temp"
        self.memories_save_scratch_dir = self.runtime_dir / "save-temp"
        self.memories_share_scratch_dir = self.runtime_dir / "share-temp"
        self.guides_dir = self.runtime_dir / "guides"
        self.tracked_sets_dir = self.runtime_dir
        self.dolphin_mappings_dir = self.runtime_dir
        self.smb_shares_dir = self.runtime_dir
        self.cheevo_check_dir = self.runtime_dir
        self.cheevo_check_scratch_dir = self.runtime_dir / "scan-temp"
        self.cheevo_check_ram_scratch_dir = Path("/run/cheevodeck-scan-temp")
        self.file_watcher_dir = self.runtime_dir
        self.browser_dir = self.runtime_dir / GUEST_USER_DIR / "browser"
        self.plugin_dir = Path(
            getattr(decky, "DECKY_PLUGIN_DIR", str(Path(__file__).resolve().parent))
        )
        self.user_home = Path(getattr(decky, "DECKY_USER_HOME", "/home/deck"))

        init_data_owner(self.runtime_dir, self.settings_dir, self.user_home)
        chown_to_data_owner(self.settings_dir)
        chown_to_data_owner(self.runtime_dir)
        set_write_roots(self.settings_dir, self.runtime_dir)

        self.dolphin_defaults_dir = self.plugin_dir / "dolphin"
        if not self.dolphin_defaults_dir.exists():
            self.dolphin_defaults_dir = self.plugin_dir / "defaults" / "dolphin"
        self.help_dir = self.plugin_dir / "help"
        if not self.help_dir.exists():
            self.help_dir = self.plugin_dir / "defaults" / "help"
        self.cache_file = self.runtime_dir / "last_payload.json"
        self.friends_cache_file = self.runtime_dir / "friends_cache.json"
        self.game_icons_dir = self.runtime_dir / "gameicons"
        self.game_art_dir = self.runtime_dir / "game_art"
        self.game_info_dir = self.runtime_dir / "game_info"
        self.user_avatars_dir = self.runtime_dir / "user_avatars"
        self.award_icons_dir = self.runtime_dir / "award_icons"
        self.friend_games_dir = self.runtime_dir / "friend_games"
        self.friend_game_payloads_dir = self.runtime_dir / "friend_game_payloads"
        self.leaderboards_cache_file = self.runtime_dir / "leaderboards_cache.json"
        self.leaderboard_icons_cache_file = self.runtime_dir / "leaderboard_icons_cache.json"
        self.social_activity_cache_file = self.runtime_dir / "social_activity_cache.json"
        self.players_near_you_dir = self.runtime_dir / "players_near_you"
        self.game_activity_history_dir = self.runtime_dir / "game_activity_history"
        self.games_list_cache_dir = self.runtime_dir / "games_list_cache"
        self.awards_lists_dir = self.runtime_dir / "awards_lists"
        self.events_cache_dir = self.runtime_dir / "events_cache"
        self.want_to_play_dir = self.runtime_dir / "want_to_play"
        self.news_cache_file = self.runtime_dir / "news_cache.json"
        self.aotw_cache_file = self.runtime_dir / "aotw_cache.json"
        self.new_sets_cache_file = self.runtime_dir / "new_sets_cache.json"
        self.user_avatars_cache_file = self.runtime_dir / "user_avatars_cache.json"
        self.friend_games_cache_file = self.runtime_dir / "friend_games_cache.json"
        self.sets_list_cache_file = self.runtime_dir / "sets_list_cache.json"
        self.card_collage_cache_file = self.runtime_dir / "card_collage_cache.json"

        try:
            self.user_avatars_cache_file.unlink()
        except FileNotFoundError:
            pass
        except OSError as e:
            decky.logger.warning(
                "startup: could not remove legacy avatar cache: %s",
                type(e).__name__,
            )

        try:
            self.friend_games_cache_file.unlink()
        except FileNotFoundError:
            pass
        except OSError as e:
            decky.logger.warning(
                "startup: could not remove legacy friend games cache: %s",
                type(e).__name__,
            )

        shutil.rmtree(self.memories_share_scratch_dir, ignore_errors=True)
        shutil.rmtree(self.memories_save_scratch_dir, ignore_errors=True)

        self._ssl_ctx = ssl_context()
        self.ra = RetroAchievementsClient(self._ssl_ctx)
        self.settings_store = SettingsStore(
            config_file=self.config_file,
            tracked_dir=self.tracked_dir,
            favorites_file=self.favorites_file,
            default_language=self.DEFAULT_LANGUAGE,
            recent_unlock_lookback_minutes=self.RECENT_UNLOCK_LOOKBACK_MINUTES,
            recent_unlock_history_days=self.RECENT_UNLOCK_HISTORY_DAYS,
            default_share_quality="high" if self._is_steam_machine() else "medium",
        )
        self.notes_store = NotesStore(
            notes_dir=self.notes_dir,
        )
        picked_video_path = self.settings_store.get_memories_video_path(
            self.settings_store.load_config()
        )
        self.memories_store = MemoriesStore(
            memories_dir=self.memories_dir,
            thumbs_dir=self.memory_thumbs_dir,
            pictures_dir=(self.user_home / "Pictures").joinpath(*MEMORIES_MEDIA_FOLDERS),
            videos_dir=memories_video_root(picked_video_path, self.user_home),
        )
        decky.logger.info(
            "memories: clips are read from %s (setting %s)",
            self.memories_store.videos_root(),
            picked_video_path or "the default location",
        )
        self.guides_store = GuidesStore(
            guides_dir=self.guides_dir,
        )
        self.players_near_you_store = PlayersNearYouStore(
            store_dir=self.players_near_you_dir,
        )
        self.games_list_cache_store = GamesListCacheStore(
            store_dir=self.games_list_cache_dir,
        )
        self.awards_list_cache_store = AwardsListCacheStore(
            store_dir=self.awards_lists_dir,
        )
        self.want_to_play_cache_store = WantToPlayCacheStore(
            store_dir=self.want_to_play_dir,
        )
        self.game_activity_history_store = GameActivityHistoryStore(
            store_dir=self.game_activity_history_dir,
        )
        self.tracked_sets_store = TrackedSetsStore(
            base_dir=self.tracked_sets_dir,
        )
        self.milestones_store = MilestonesStore(base_dir=self.runtime_dir)
        self.multiplayer_friends_store = MultiplayerFriendsStore(base_dir=self.runtime_dir)
        self.multiplayer_messages_store = MultiplayerMessagesStore(base_dir=self.runtime_dir)
        self.multiplayer_volumes_store = MultiplayerVolumesStore(base_dir=self.runtime_dir)
        self.stream_store = StreamStore(base_dir=self.runtime_dir)
        milestones_defs_path = self.plugin_dir / "milestones" / "milestones.json"
        if not milestones_defs_path.exists():
            milestones_defs_path = self.plugin_dir / "defaults" / "milestones" / "milestones.json"
        self.milestones_defs = load_milestone_definitions(milestones_defs_path)
        self.activity_store = ActivityStore(base_dir=self.runtime_dir / "activity")
        self.dolphin_mappings_store = DolphinMappingsStore(
            base_dir=self.dolphin_mappings_dir,
        )
        self.smb_shares_store = SmbSharesStore(
            base_dir=self.smb_shares_dir,
        )
        self.cheevo_check_store = CheevoCheckStore(
            base_dir=self.cheevo_check_dir,
        )
        self.game_info_store = GameInfoStore(self.game_info_dir)
        self.non_ra_index = NonRaIndexStore(base_dir=self.cheevo_check_dir)
        self.game_art_store = GameArtStore(self.game_art_dir)
        self.file_watcher_store = FileWatcherStore(
            base_dir=self.file_watcher_dir,
        )
        self.freeze_incidents_store = FreezeIncidentsStore(
            base_dir=self.runtime_dir,
            on_change=self._emit_freeze_incident,
        )
        self.subscriptions_store = SubscriptionsStore(
            base_dir=self.runtime_dir,
        )
        self.calculator_store = CalculatorStore(
            base_dir=self.runtime_dir,
        )
        self.browser_store = BrowserStore(
            base_dir=self.browser_dir,
            default_page_zoom=STEAM_MACHINE_PAGE_ZOOM if self._is_steam_machine() else DEFAULT_PAGE_ZOOM,
        )
        self.saved_comments_store = SavedCommentsStore(
            base_dir=self.runtime_dir,
        )
        self.game_collections_store = GameCollectionsStore(
            base_dir=self.runtime_dir,
        )
        self.recent_games_store = RecentGamesStore(
            base_dir=self.runtime_dir,
        )
        self.events_store = EventsStore(
            base_dir=self.runtime_dir,
        )
        events_seed = self.plugin_dir / "events" / "events.json"
        if not events_seed.exists():
            events_seed = self.plugin_dir / "defaults" / "events" / "events.json"
        self.events_cache_store = EventsCacheStore(
            store_dir=self.events_cache_dir,
            seed_path=events_seed,
        )
        self.video_filter_store = VideoFilterStore(
            base_dir=self.runtime_dir / "video_filters",
            seed_paths=(
                self.plugin_dir / "filters" / "v1" / "video.json",
                self.plugin_dir / "defaults" / "filters" / "v1" / "video.json",
            ),
        )
        self.notifications_store = NotificationsStore(
            base_dir=self.runtime_dir,
        )
        self.notifications_archive_store = NotificationsArchiveStore(
            base_dir=self.runtime_dir,
        )
        self.comment_baselines_store = CommentBaselinesStore(
            base_dir=self.runtime_dir,
        )
        self.resolved_avatar_store = ResolvedAvatarStore(
            base_dir=self.runtime_dir,
        )
        self.developer_message_store = DeveloperMessageStore(
            base_dir=self.runtime_dir,
        )
        self.cache_store = CacheStore(
            cache_file=self.cache_file,
            friends_cache_file=self.friends_cache_file,
            friend_games_dir=self.friend_games_dir,
            friend_game_payloads_dir=self.friend_game_payloads_dir,
            game_icons_dir=self.game_icons_dir,
            leaderboards_cache_file=self.leaderboards_cache_file,
            leaderboard_icons_cache_file=self.leaderboard_icons_cache_file,
            social_activity_cache_file=self.social_activity_cache_file,
            news_cache_file=self.news_cache_file,
            aotw_cache_file=self.aotw_cache_file,
            new_sets_cache_file=self.new_sets_cache_file,
            user_avatars_dir=self.user_avatars_dir,
            award_icons_dir=self.award_icons_dir,
            sets_list_cache_file=self.sets_list_cache_file,
            card_collage_cache_file=self.card_collage_cache_file,
            stale_full_refresh_seconds=self.STALE_CACHE_FULL_REFRESH_SECONDS,
        )
        self.leaderboards_service = LeaderboardsService(
            ra=self.ra,
            cache_store=self.cache_store,
            leaderboards_cache_max_age_seconds=self.LEADERBOARDS_CACHE_MAX_AGE_SECONDS,
        )
        try:
            _startup_cfg = self.settings_store.load_config()
            achievement_icon_max_workers = self.settings_store.get_max_icon_workers(_startup_cfg)
            user_avatar_max_workers = self.settings_store.get_avatar_workers(_startup_cfg)
            game_icon_workers = self.settings_store.get_game_icon_workers(_startup_cfg)
            game_bundle_disk_limit = self.settings_store.get_game_art_cache_cap(_startup_cfg) * 2
            user_avatar_disk_limit = self.settings_store.get_avatar_cache_cap(_startup_cfg) * 2
        except Exception:
            _startup_cfg = {}
            achievement_icon_max_workers = self.ACHIEVEMENT_ICON_MAX_WORKERS
            user_avatar_max_workers = self.USER_AVATAR_MAX_WORKERS
            game_icon_workers = self.GAME_ICON_MAX_WORKERS
            game_bundle_disk_limit = self.GAME_BUNDLE_DISK_LIMIT
            user_avatar_disk_limit = self.USER_AVATAR_DISK_LIMIT
        self._apply_user_scope(self._user_dir_key(_startup_cfg))
        self.icon_service = IconService(
            ra=self.ra,
            cache_store=self.cache_store,
            achievement_icon_max_age_seconds=self.ACHIEVEMENT_ICON_MAX_AGE_SECONDS,
            achievement_icon_max_workers=achievement_icon_max_workers,
            leaderboard_icon_max_age_seconds=self.LEADERBOARD_ICON_MAX_AGE_SECONDS,
            game_icon_max_age_seconds=self.GAME_ICON_MAX_AGE_SECONDS,
            game_image_max_age_seconds=self.GAME_IMAGE_MAX_AGE_SECONDS,
            user_avatar_max_age_seconds=self.USER_AVATAR_MAX_AGE_SECONDS,
            user_avatar_max_workers=user_avatar_max_workers,
            game_icon_max_workers=game_icon_workers,
            resolved_avatar_store=self.resolved_avatar_store,
            debug_logging_provider=lambda: getattr(self, "_debug_logging", False),
            art_store=self.game_art_store,
        )
        self.current_game_service = CurrentGameService(
            ra=self.ra,
            cache_store=self.cache_store,
            settings_store=self.settings_store,
            icon_service=self.icon_service,
            notifications_store=self.notifications_store,
            memories_store=self.memories_store,
        )
        self.tracked_sets_monitor_service = TrackedSetsMonitorService(
            tracked_sets_store=self.tracked_sets_store,
            settings_store=self.settings_store,
            notifications_store=self.notifications_store,
            plugin=self,
        )
        self.current_game_service.set_tracked_sets_monitor(self.tracked_sets_monitor_service)
        self.activity_service = ActivityService(
            ra=self.ra,
            activity_store=self.activity_store,
        )
        self.milestones_service = MilestonesService(
            store=self.milestones_store,
            defs=self.milestones_defs,
            activity_service=self.activity_service,
            activity_store=self.activity_store,
            settings_store=self.settings_store,
            tracked_sets_store=self.tracked_sets_store,
            cache_store=self.cache_store,
            awards_cache_store=self.awards_list_cache_store,
            notifications_store=self.notifications_store,
            multiplayer_friends_store=self.multiplayer_friends_store,
            plugin=self,
        )
        self.current_game_service.set_milestones_service(self.milestones_service)
        self.social_activity_cache_service = SocialActivityCacheService(
            ra=self.ra,
            cache_store=self.cache_store,
            settings_store=self.settings_store,
        )
        self.game_activity_history_service = GameActivityHistoryService(
            store=self.game_activity_history_store,
        )
        self.social_activity_trickle_service = SocialActivityTrickleService(
            social_activity_cache_service=self.social_activity_cache_service,
            game_activity_history_service=self.game_activity_history_service,
            settings_store=self.settings_store,
            plugin=self,
            notifications_store=self.notifications_store,
        )
        self.players_near_you_service = PlayersNearYouService(
            ra=self.ra,
            cache_store=self.cache_store,
            settings_store=self.settings_store,
            players_near_you_store=self.players_near_you_store,
            plugin=self,
            notifications_store=self.notifications_store,
        )
        self.notes_reminder_service = NotesReminderService(
            notes_store=self.notes_store,
            settings_store=self.settings_store,
            notifications_store=self.notifications_store,
            plugin=self,
        )
        self.update_checker_service = UpdateCheckerService(
            settings_store=self.settings_store,
            ssl_context=self._ssl_ctx,
            user_home=self.user_home,
            notifications_store=self.notifications_store,
        )
        record_milestone = self.milestones_service.record_event
        self.settings_store.set_milestone_event(record_milestone)
        self.notes_store.set_milestone_event(record_milestone)
        self.tracked_sets_monitor_service.set_milestone_event(record_milestone)
        self.voice_canceller = VoiceCanceller(user_home=self.user_home)
        self.stream_setup = StreamSetup(
            store=self.stream_store,
            ssl_context=self._ssl_ctx,
            user_home=self.user_home,
            emit=self._emit_from_thread,
        )
        self.emulator_service = EmulatorService(
            user_home=self.user_home,
            runtime_dir=self.runtime_dir,
            ssl_context=self._ssl_ctx,
            store=EmulatorsStore(base_dir=self.runtime_dir),
            cheevo_check_store=self.cheevo_check_store,
            emit=self._emit_from_thread,
            keep_backups=lambda: bool(self.settings_store.load_config().get("emulatorKeepBackups", True)),
        )
        self.steady_wifi = SteadyWifi(
            runtime_dir=self.runtime_dir,
            user_home=self.user_home,
            debug_on=lambda: getattr(self, "_debug_logging", False),
            settings_store=self.settings_store,
        )
        self.wifi_events = WifiEvents(debug_on=lambda: getattr(self, "_debug_logging", False))
        self.round_saves = RoundSaves(
            runtime_dir=self.runtime_dir,
            debug_on=lambda: getattr(self, "_debug_logging", False),
        )
        self.game_clock = GameClock(runtime_dir=self.runtime_dir)
        self.repair_service = RepairService(
            update_checker_service=self.update_checker_service,
            memories_store=self.memories_store,
            milestones_store=self.milestones_store,
            milestones_service=self.milestones_service,
            multiplayer_friends_store=self.multiplayer_friends_store,
            multiplayer_messages_store=self.multiplayer_messages_store,
            settings_store=self.settings_store,
            dolphin_mappings_store=self.dolphin_mappings_store,
            user_home=self.user_home,
            voice_canceller=self.voice_canceller,
            stream_setup=self.stream_setup,
            emulator_service=self.emulator_service,
            steady_wifi=self.steady_wifi,
            round_saves=self.round_saves,
            game_clock=self.game_clock,
            non_ra_index=self.non_ra_index,
            cheevo_check_store=self.cheevo_check_store,
            start_promotion=lambda: self.promotion.start_if_due(),
        )
        self.developer_message_service = DeveloperMessageService(
            settings_store=self.settings_store,
            message_store=self.developer_message_store,
            ssl_context=self._ssl_ctx,
            notifications_store=self.notifications_store,
        )
        self.video_filter_service = VideoFilterService(
            settings_store=self.settings_store,
            browser_store=self.browser_store,
            filter_store=self.video_filter_store,
            ssl_context=self._ssl_ctx,
        )
        self.emulator_login_sync_service = EmulatorLoginSyncService(
            debug_logging_provider=lambda: getattr(self, "_debug_logging", False),
            home_dir=self.user_home,
        )
        self.friends_service = FriendsService(
            ra=self.ra,
            cache_store=self.cache_store,
            current_game_service=self.current_game_service,
            icon_service=self.icon_service,
            friends_page_size=self.FRIENDS_PAGE_SIZE,
            friends_roster_refresh_max_age_seconds=self.FRIENDS_ROSTER_REFRESH_MAX_AGE_SECONDS,
            friends_row_refresh_recent_count=self.FRIENDS_ROW_REFRESH_RECENT_COUNT,
            friend_game_cache_max_age_seconds=self.FRIEND_GAME_CACHE_MAX_AGE_SECONDS,
            recent_games_count=self.RECENT_GAMES_COUNT,
            debug_logging_provider=lambda: getattr(self, "_debug_logging", False),
            validate_friends_roster_provider=lambda: getattr(self, "_validate_friends_roster", True),
            self_ulid_provider=lambda: str(self.settings_store.load_config().get("activeUlid") or ""),
        )
        self.friends_roster_service = FriendsRosterService(
            friends_service=self.friends_service,
            cache_store=self.cache_store,
            settings_store=self.settings_store,
            resolved_avatar_store=self.resolved_avatar_store,
            ra=self.ra,
            icon_service=self.icon_service,
            plugin=self,
            notifications_store=self.notifications_store,
        )
        self.news_service = NewsService(
            ra=self.ra,
            cache_store=self.cache_store,
        )
        self.aotw_service = AotwService(
            ra=self.ra,
            cache_store=self.cache_store,
            icon_service=self.icon_service,
            debug_logging_provider=lambda: getattr(self, "_debug_logging", False),
        )
        self.new_sets_service = NewSetsService(
            ra=self.ra,
            cache_store=self.cache_store,
            icon_service=self.icon_service,
        )
        subsets_dir = self.plugin_dir / "subsets"
        if not subsets_dir.exists():
            subsets_dir = self.plugin_dir / "defaults" / "subsets"
        self.set_index = GameSets(
            cheevo_check_store=self.cheevo_check_store,
            cache_store=self.cache_store,
            whitelist_path=subsets_dir / "bases.json",
        )
        self.game_comments_service = GameCommentsService(
            ra=self.ra,
            icon_service=self.icon_service,
        )
        self.game_hashes_service = GameHashesService(
            ra=self.ra,
        )
        self.memories_video_service = MemoriesVideoService(
            home=self.user_home,
            on_finished=self._memories_job_finished,
        )
        self.memories_transfer_service = MemoriesTransferService(
            store=self.memories_store,
            settings_store=self.settings_store,
            notifications_store=self.notifications_store,
            home=self.user_home,
            scratch_dir=self.memories_transfer_scratch_dir,
            title_now=self._title_now,
            on_finished=self._memories_job_finished,
            on_capture_turned_on=self.milestones_service.state_changed,
        )
        for discard in (
            self.memories_transfer_service.discard_abandoned_export,
            self.memories_transfer_service.discard_abandoned_import,
            self.memories_transfer_service.discard_abandoned_receive,
        ):
            try:
                discard()
            except Exception as e:
                decky.logger.warning("startup: %s failed: %s", discard.__name__, type(e).__name__)
        self.smb_mount_service = SmbMountService(
            debug_logging=lambda: getattr(self, "_debug_logging", False),
        )
        cheevo_check_bin = self.plugin_dir / "bin"
        if not cheevo_check_bin.exists():
            cheevo_check_bin = self.plugin_dir / "defaults" / "bin"
        cheevo_check_dats = self.plugin_dir / "dats"
        if not cheevo_check_dats.exists():
            cheevo_check_dats = self.plugin_dir / "defaults" / "dats"
        self.cheevo_check_service = CheevoCheckService(
            ra=self.ra,
            store=self.cheevo_check_store,
            settings_store=self.settings_store,
            notifications_store=self.notifications_store,
            bin_dir=cheevo_check_bin,
            dats_dir=cheevo_check_dats,
            data_dats_dir=self.runtime_dir / "cheevo_check" / "dats",
            scratch_dir=self.cheevo_check_scratch_dir,
            ram_scratch_dir=self.cheevo_check_ram_scratch_dir,
            user_home=self.user_home,
            debug_logging=lambda: getattr(self, "_debug_logging", False),
            non_ra_index=self.non_ra_index,
        )
        self.cheevo_check_service.set_milestone_event(self.milestones_service.record_event)
        self.file_watcher_service = FileWatcherService(
            store=self.file_watcher_store,
            settings_store=self.settings_store,
            notifications_store=self.notifications_store,
            debug_logging=lambda: getattr(self, "_debug_logging", False),
        )
        self.session_mode_service = SessionModeService(
            on_change=self._sync_game_mode_services,
        )
        set_game_mode_check(self.session_mode_service.is_game_mode)
        self.back_button_service = BackButtonService(
            settings_store=self.settings_store,
            debug_logging=lambda: getattr(self, "_debug_logging", False),
            emit=self._emit_back_button,
            user_home=self.user_home,
            game_mode=self.session_mode_service.is_game_mode,
            incidents=self.freeze_incidents_store,
        )
        self.freeze_watchdog_service = FreezeWatchdogService(
            settings_store=self.settings_store,
            user_home=self.user_home,
            game_mode=self.session_mode_service.is_game_mode,
            incidents=self.freeze_incidents_store,
        )
        self.comments_service = CommentsService(
            game_comments_service=self.game_comments_service,
            subscriptions_store=self.subscriptions_store,
            comment_baselines_store=self.comment_baselines_store,
            settings_store=self.settings_store,
            plugin=self,
            notifications_store=self.notifications_store,
        )
        self.cache_maintenance_service = CacheMaintenanceService(
            cache_store=self.cache_store,
            game_icons_dir=self.game_icons_dir,
            user_avatars_dir=self.user_avatars_dir,
            award_icons_dir=self.award_icons_dir,
            friend_games_dir=self.friend_games_dir,
            friend_game_payloads_dir=self.friend_game_payloads_dir,
            games_list_cache_dir=self.games_list_cache_dir,
            awards_lists_dir=self.awards_lists_dir,
            want_to_play_dir=self.want_to_play_dir,
            runtime_dir=self.runtime_dir,
            games_list_cache_store=self.games_list_cache_store,
            awards_list_cache_store=self.awards_list_cache_store,
            want_to_play_cache_store=self.want_to_play_cache_store,
            game_bundle_disk_limit=game_bundle_disk_limit,
            user_avatar_disk_limit=user_avatar_disk_limit,
            award_icon_disk_limit=self.AWARD_ICON_DISK_LIMIT,
            friend_game_cache_limit=self.FRIEND_GAME_CACHE_LIMIT,
            friend_game_payload_cache_limit=self.FRIEND_GAME_PAYLOAD_CACHE_LIMIT,
            games_list_cache_disk_limit=self.GAMES_LIST_CACHE_DISK_LIMIT,
            awards_list_cache_disk_limit=self.AWARDS_LIST_CACHE_DISK_LIMIT,
            want_to_play_cache_disk_limit=self.WANT_TO_PLAY_CACHE_DISK_LIMIT,
            settings_store=self.settings_store,
        )

        try:
            cfg = self.settings_store.load_config()
            self._debug_logging = self.settings_store.get_debug_logging(cfg)
            self._ipc_slow_threshold_ms = self.settings_store.get_ipc_slow_threshold_ms(cfg)
            parallel_ra_calls = self.settings_store.get_parallel_ra_calls(cfg)
            parallel_cdn_fetches = self.settings_store.get_parallel_cdn_fetches(cfg)
            self._validate_friends_roster = self.settings_store.get_validate_friends_roster(cfg)
        except Exception:
            self._debug_logging = False
            self._ipc_slow_threshold_ms = DEFAULT_IPC_SLOW_THRESHOLD_MS
            parallel_ra_calls = 4
            parallel_cdn_fetches = 5
            self._validate_friends_roster = True

        self._ra_semaphore = asyncio.Semaphore(parallel_ra_calls)
        self._ra_slots_in_use = 0
        self._ra_slots_lock = threading.Lock()

        self._image_semaphore = asyncio.Semaphore(parallel_cdn_fetches)

        self._ra_pool = ThreadPoolExecutor(max_workers=parallel_ra_calls + 2, thread_name_prefix="cheevodeck-ra")
        self._cdn_pool = ThreadPoolExecutor(max_workers=parallel_cdn_fetches + 2, thread_name_prefix="cheevodeck-cdn")
        self._net_pool = ThreadPoolExecutor(max_workers=NET_LOOKUP_WORKERS, thread_name_prefix="cheevodeck-net")
        lobby_client.set_lookup_pool(self._net_pool)
        self._es_de_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="cheevodeck-es-de")

        self._bg_ra_pace_lock = asyncio.Lock()
        self._bg_ra_next_allowed = 0.0

        self._friend_fetch_lock = asyncio.Lock()

        self._memories_adopt_lock = asyncio.Lock()

        self._memories_job_ended = asyncio.Event()

        self.data_transfer_service = DataTransferService(
            settings_store=self.settings_store,
            cache_store=self.cache_store,
            notes_store=self.notes_store,
            events_store=self.events_store,
            guides_store=self.guides_store,
            milestones_service=self.milestones_service,
            notes_reminder_service=self.notes_reminder_service,
            notifications_store=self.notifications_store,
            shown_payload=self._shown_payload,
            user_base=lambda: self._user_scope_base(self._user_dir_key(self.settings_store.load_config())),
        )

        self.nearby_transfer_service = NearbyTransferService(
            settings_store=self.settings_store,
            transfer=self.memories_transfer_service,
            video_busy=self.memories_video_service.running,
            adopt_lock=self._memories_adopt_lock,
            game_mode=self.session_mode_service.is_game_mode,
            data=self.data_transfer_service,
        )

        self.stream_host = StreamHost(
            setup=self.stream_setup,
            user_home=self.user_home,
            debug=self._stream_debug,
        )
        self.save_backup_settings_store = SaveBackupSettingsStore(base_dir=self.runtime_dir,
                                                                  settings_store=self.settings_store)
        self.save_backups = SaveBackups(runtime_dir=self.runtime_dir, settings_store=self.settings_store,
                                        game_settings=self.save_backup_settings_store)
        self.dolphin_game_mappings_store = DolphinGameMappingsStore(base_dir=self.runtime_dir,
                                                                    settings_store=self.settings_store)
        self.dolphin_launch_mappings = DolphinGameMappings(
            store=self.dolphin_game_mappings_store,
            mappings_store=self.dolphin_mappings_store,
            settings_store=self.settings_store,
            apply=self._apply_dolphin_mapping_sync,
            bluetooth=self._set_launch_bluetooth_sync,
            user_home=self.user_home,
        )
        shaders_dir = self.plugin_dir / "shaders"
        if not shaders_dir.exists():
            shaders_dir = self.plugin_dir / "defaults" / "shaders"
        self.multiplayer_service = MultiplayerService(
            settings_store=self.settings_store,
            game_mode=self.session_mode_service.is_game_mode,
            user_home=self.user_home,
            runtime_dir=self.runtime_dir,
            cheevo_check_service=self.cheevo_check_service,
            cheevo_check_store=self.cheevo_check_store,
            bin_dir=cheevo_check_bin,
            voice_canceller=self.voice_canceller,
            voice_room_changed=self.back_button_service.set_voice_room,
            stream_setup=self.stream_setup,
            stream_host=self.stream_host,
            emulator_service=self.emulator_service,
            save_backups=self.save_backups,
            dolphin_mappings=self.dolphin_launch_mappings,
            steady_wifi=self.steady_wifi,
            wifi_events=self.wifi_events,
            round_saves=self.round_saves,
            clock=self.game_clock,
            shaders_dir=shaders_dir,
            set_index=self.set_index,
            non_ra_index=self.non_ra_index,
        )
        self.save_backups.flush_drive = self.multiplayer_service.flush_drive
        self.xbox_folder = xbox_folder.XboxFolder(
            runtime_dir=self.runtime_dir,
            settings_store=self.settings_store,
            game_settings=self.save_backup_settings_store,
            backups=self.save_backups,
            title_of=self.multiplayer_service.game_title,
            notify=self._toast_save_folder,
        )
        self.save_backups.ended = self._save_folder_after
        self.stream_setup.set_hosting(self.multiplayer_service.hosting_stream, self.multiplayer_service.stream_round_running)
        self.patch_service = PatchService(
            runtime_dir=self.runtime_dir,
            settings_dir=self.settings_dir,
            plugin_dir=self.plugin_dir,
            user_home=self.user_home,
            settings_store=self.settings_store,
            notifications_store=self.notifications_store,
            game_hashes=self.game_hashes_service,
            cheevo_check=self.cheevo_check_service,
            multiplayer=self.multiplayer_service,
            share_mounted=self.smb_mount_service.is_mounted,
        )
        self.ez_friends_heal_service = EzFriendsHealService(
            plugin=self,
            settings_store=self.settings_store,
            store=self.multiplayer_friends_store,
            ra=self.ra,
            ra_friends=self.friends_service,
            resolved_avatars=self.resolved_avatar_store,
            game_mode=self.session_mode_service.is_game_mode,
        )
        self.multiplayer_friends_service = MultiplayerFriendsService(
            store=self.multiplayer_friends_store,
            messages_store=self.multiplayer_messages_store,
            settings_store=self.settings_store,
            game_mode=self.session_mode_service.is_game_mode,
            multiplayer=self.multiplayer_service,
            notifications_store=self.notifications_store,
            ra_friends=self.friends_service,
            resolved_avatars=self.resolved_avatar_store,
            heal=self.ez_friends_heal_service,
            ra_call=self.run_ra_call_for_trickle,
            ra=self.ra,
            own_rank=self.milestones_service.own_rank,
            notice_store=self.developer_message_store,
        )
        self.milestones_service.set_rank_listener(self.multiplayer_friends_service.rank_changed)
        self.multiplayer_service.set_milestone_event(self.milestones_service.record_event)
        self.multiplayer_friends_service.set_milestone_event(self.milestones_service.record_event)
        self.multiplayer_service.set_friends(self.multiplayer_friends_service)
        self.offline_hotspot_service = OfflineHotspotService(
            settings_store=self.settings_store,
            game_mode=self.session_mode_service.is_game_mode,
            room_role=self.multiplayer_service.room_role,
            notifications_store=self.notifications_store,
        )
        self.multiplayer_service.set_hotspot(self.offline_hotspot_service)
        self.wifi_events.set_hotspot(self.offline_hotspot_service)
        self.wifi_events.set_steady(self.steady_wifi)
        self.steady_wifi.set_hotspot(self.offline_hotspot_service)
        self.multiplayer_friends_service.set_hotspot(self.offline_hotspot_service)

        self._memory_share_lock = threading.Lock()
        self._memory_share_cancel = None

        self._events_tab_lock = asyncio.Lock()
        self._events_site_lock = asyncio.Lock()
        self._events_site_attempt_at = 0.0

        self._completion_walk_lock = threading.Lock()
        self._last_completion_walk = None

        self._game_check_gate = asyncio.Event()
        self._game_check_gate.set()

        self._trickle_tick_lock = threading.Lock()

        self.game_art = GameArtService(
            store=self.game_art_store,
            info_store=self.game_info_store,
            non_ra_index=self.non_ra_index,
            fetch_ra_image=self._fetch_ra_image,
            on_changed=self._tell_new_images,
            on_made=self._tell_images_made,
            first_games=self._games_to_picture_first,
            settings_store=self.settings_store,
            scratch_dir=self.runtime_dir / "game-art-temp",
            user_home=self.user_home,
        )
        self.cheevo_check_service.set_on_finished(self.game_art.start)
        self.promotion = PromotionService(
            runtime_dir=self.runtime_dir,
            non_ra_dir=self.cheevo_check_dir / "cheevo_check" / "non_ra",
            non_ra_index=self.non_ra_index,
            cheevo_check_store=self.cheevo_check_store,
            cheevo_check_service=self.cheevo_check_service,
            notes_store=self.notes_store,
            guides_store=self.guides_store,
            memories_store=self.memories_store,
            collections_store=self.game_collections_store,
            recent_store=self.recent_games_store,
            volumes_store=self.multiplayer_volumes_store,
            multiplayer_service=self.multiplayer_service,
            dolphin_game_mappings_store=self.dolphin_game_mappings_store,
            backup_settings_store=self.save_backup_settings_store,
            save_backups=self.save_backups,
            cache_store=self.cache_store,
            icon_service=self.icon_service,
            memories_busy=self._memories_job_running,
            settings_store=self.settings_store,
            post_card=self._post_promotion_card,
            tracked_sets_store=self.tracked_sets_store,
            friends_service=self.friends_service,
            emit=self._emit_from_thread,
            on_done=functools.partial(self.game_art.start, fill=False),
        )
        for store in (
            self.notes_store, self.guides_store, self.memories_store, self.game_collections_store,
            self.recent_games_store, self.multiplayer_volumes_store, self.dolphin_game_mappings_store,
            self.save_backup_settings_store, self.save_backups,
        ):
            store.touch = self.promotion.touch
        self.multiplayer_service.set_touch(self.promotion.touch)
        self.cheevo_check_store.listen_for_unlinked(self.non_ra_index.record_unlinked)
        self.cheevo_check_store.listen_for_ra_data(self.promotion.on_table_saved)
        self.non_ra_index.listen_for_registry(self.promotion.request)

        self._account_switch_lock = threading.Lock()

        self._held_promotion_toasts = []
        self._held_promotion_toasts_lock = threading.Lock()

        self._clear_waiting = 0
        self._clear_waiting_lock = threading.Lock()

        self._comments_cache = {}
        self._comments_cache_lock = threading.Lock()

        self._asyncio_loop = None
        self._folder_look = None

        self._background_tasks = set()
        self._store_call_lock = asyncio.Lock()

        self._cheevo_check_schedule = None
        self._cheevo_check_due = 0.0
        self._cheevo_check_made = 0.0

        self._welcome_owed = False

        self._memories_last_resolve_at = 0.0
        self._memories_deferred_resolve = None
        self._memories_switch_pending = {}
        self._memories_asked = None
        self._learns_failed = {}
        self._list_learns_failed = {}
        self._promote_tried = set()
        self._promote_learns_failed = {}
        self._unknown_learns = {}
        self._list_covered = set()
        self._running_look = None
        self._presses = 0
        self._last_ra_answer = None
        self._left_game = None
        self._es_de_read = None
        self._es_de_reading = None

    @contextlib.asynccontextmanager
    async def _ra_slot(self, wait_for_game_check=True):
        if wait_for_game_check and not self._game_check_gate.is_set():
            try:
                await asyncio.wait_for(
                    self._game_check_gate.wait(),
                    self.GAME_CHECK_GATE_WAIT_SECONDS,
                )
            except asyncio.TimeoutError:
                pass
        async with self._ra_semaphore:
            with self._ra_slots_lock:
                self._ra_slots_in_use += 1
            try:
                yield
            finally:
                with self._ra_slots_lock:
                    self._ra_slots_in_use -= 1

    @contextlib.asynccontextmanager
    async def _game_check_slot(self):
        self._game_check_gate.clear()
        try:
            look = await self._running_game()
            async with self._ra_slot(wait_for_game_check=False):
                yield look
        finally:
            self._game_check_gate.set()

    @contextlib.asynccontextmanager
    async def _image_slot(self):
        async with self._image_semaphore:
            yield

    def ra_is_quiet(self):
        with self._ra_slots_lock:
            return self._ra_slots_in_use == 0

    def wait_for_ra_quiet(self, stop_event):
        waited = 0.0
        while waited < self.RA_QUIET_WAIT_CAP_SECONDS:
            if self.ra_is_quiet():
                return True
            if stop_event.wait(5.0):
                return False
            waited += 5.0
        return False

    async def run_ra(self, fn, *args, **kwargs):
        return await asyncio.get_running_loop().run_in_executor(self._ra_pool, functools.partial(fn, *args, **kwargs))

    async def run_cdn(self, fn, *args, **kwargs):
        return await asyncio.get_running_loop().run_in_executor(self._cdn_pool, functools.partial(fn, *args, **kwargs))

    def _fetch_ra_image(self, game_id: int, kind: str, path: str):
        loop = self._asyncio_loop
        if loop is None:
            return None
        try:
            asked = asyncio.run_coroutine_threadsafe(self.get_game_image(game_id, kind, path), loop)
            return asked.result(FETCH_TIMEOUT_SECONDS)["dataUri"]
        except Exception:
            return None

    async def _watch_loop_lag(self):
        loop = asyncio.get_running_loop()
        last = 0.0
        while True:
            if not self._debug_logging:
                await asyncio.sleep(5)
                continue
            started = loop.time()
            await asyncio.sleep(LOOP_LAG_TICK_SECONDS)
            late = (loop.time() - started - LOOP_LAG_TICK_SECONDS) * 1000
            if late < LOOP_LAG_REPORT_MS or loop.time() - last < LOOP_LAG_GAP_SECONDS:
                continue
            last = loop.time()
            pools = {"default": getattr(loop, "_default_executor", None), "ra": self._ra_pool, "cdn": self._cdn_pool,
                     "net": self._net_pool}
            depth = ", ".join(f"{name} {pool._work_queue.qsize()} queued/{len(pool._threads)} threads"
                              for name, pool in pools.items() if pool is not None)
            decky.logger.info("loop: woke %.0f ms late (%s)", late, depth)

    async def run_ra_call_for_trickle(self, fn, *args, **kwargs):
        await self._await_background_ra_pacing()
        async with self._ra_slot():
            return await self.run_ra(fn, *args, **kwargs)

    async def _await_background_ra_pacing(self):
        async with self._bg_ra_pace_lock:
            wait = self._bg_ra_next_allowed - time.monotonic()
            if wait > 0:
                await asyncio.sleep(wait)
            self._bg_ra_next_allowed = time.monotonic() + self.BACKGROUND_RA_MIN_GAP_SECONDS

    def _spawn_background_task(self, coro):
        task = asyncio.create_task(coro)
        self._background_tasks.add(task)
        task.add_done_callback(self._background_tasks.discard)
        return task

    async def _on_store(self, call, game_id, *args, **kwargs):
        async with self._store_call_lock:
            if self.promotion.busy_with(norm_game_id(game_id)):
                return await asyncio.to_thread(call, game_id, *args, **kwargs)
            return call(game_id, *args, **kwargs)

    def _emit_back_button(self, payload: dict) -> None:
        loop = getattr(self, "_asyncio_loop", None)
        if loop is None:
            return
        try:
            asyncio.run_coroutine_threadsafe(decky.emit(BACK_BUTTON_EVENT, payload), loop)
        except Exception as exc:
            decky.logger.warning("back buttons: event emit failed (%s: %s)", type(exc).__name__, exc)

    def _stream_debug(self, message: str, *args) -> None:
        if self.settings_store.get_debug_logging(self.settings_store.load_config()):
            decky.logger.info(message, *args)

    def _emit_from_thread(self, event: str, payload: dict) -> None:
        loop = getattr(self, "_asyncio_loop", None)
        if loop is None:
            return
        try:
            asyncio.run_coroutine_threadsafe(decky.emit(event, payload), loop)
        except Exception as exc:
            decky.logger.warning("%s: event emit failed (%s)", event, type(exc).__name__)

    def _toast_save_folder(self, line: str, said: dict) -> None:
        self._emit_from_thread(NOTIFICATION_EVENT, {"toast": True, "titleKey": "Save Folder", "lineKey": line, "vars": said})

    def _emit_freeze_incident(self) -> None:
        loop = getattr(self, "_asyncio_loop", None)
        if loop is None:
            return
        asyncio.run_coroutine_threadsafe(decky.emit(INCIDENT_EVENT, {}), loop)

    def _sync_game_mode_services(self) -> None:
        self.back_button_service.sync()
        self.freeze_watchdog_service.sync()
        self.nearby_transfer_service.sync()
        self.multiplayer_service.sync()
        self.multiplayer_friends_service.sync()
        self.ez_friends_heal_service.sync()
        self.offline_hotspot_service.sync()

    def _toast_newer_schema(self) -> None:
        emit_notification(
            ntype="system",
            title_key="Not Compatible",
            line_key="Save for this is newer.",
            force_toast=True,
            settings_store=self.settings_store,
            event_loop=getattr(self, "_asyncio_loop", None),
        )

    async def _main(self):
        asyncio.get_running_loop().set_default_executor(ThreadPoolExecutor(max_workers=DEFAULT_POOL_WORKERS))
        self._asyncio_loop = asyncio.get_running_loop()

        self.session_mode_service.start()
        self._loop_lag_task = asyncio.create_task(self._watch_loop_lag())

        try:
            await asyncio.to_thread(self.repair_service.run_startup_repairs)
        except Exception as e:
            decky.logger.warning(
                "repair: startup repairs dispatch failed: %s",
                type(e).__name__,
            )

        self.current_game_service.set_event_loop(self._asyncio_loop)

        self.social_activity_trickle_service.set_event_loop(self._asyncio_loop)
        self.social_activity_trickle_service.start()
        self.players_near_you_service.set_event_loop(self._asyncio_loop)
        self.players_near_you_service.start()
        self.friends_roster_service.set_event_loop(self._asyncio_loop)
        self.friends_roster_service.start()
        self.comments_service.set_event_loop(self._asyncio_loop)
        self.comments_service.start()
        self.notes_reminder_service.set_event_loop(asyncio.get_running_loop())
        self.notes_reminder_service.start()

        self.tracked_sets_monitor_service.set_event_loop(self._asyncio_loop)
        self.tracked_sets_monitor_service.start()

        self.milestones_service.set_event_loop(self._asyncio_loop)
        self.milestones_service.start_with_boot_check()

        self.update_checker_service.set_event_loop(self._asyncio_loop)
        self.update_checker_service.start()
        self.developer_message_service.set_event_loop(self._asyncio_loop)
        self.developer_message_service.start()
        self.video_filter_service.start()

        self.cheevo_check_service.set_event_loop(self._asyncio_loop)
        self.patch_service.set_event_loop(self._asyncio_loop)
        self.memories_transfer_service.set_event_loop(self._asyncio_loop)
        self.data_transfer_service.set_event_loop(self._asyncio_loop)
        self.nearby_transfer_service.set_event_loop(self._asyncio_loop)
        self.multiplayer_service.set_event_loop(self._asyncio_loop)
        self.multiplayer_friends_service.set_event_loop(self._asyncio_loop)
        self.ez_friends_heal_service.set_event_loop(self._asyncio_loop)
        self.ez_friends_heal_service.start()
        self.offline_hotspot_service.set_event_loop(self._asyncio_loop)
        self.offline_hotspot_service.start()
        try:
            await asyncio.to_thread(self.cheevo_check_service.prepare)
        except Exception as e:
            decky.logger.warning(
                "cheevocheck: load-time prepare failed: %s",
                type(e).__name__,
            )
        try:
            await asyncio.to_thread(self.patch_service.prepare)
        except Exception as e:
            decky.logger.warning("patch: load-time prepare failed: %s", type(e).__name__)

        self.file_watcher_service.set_event_loop(self._asyncio_loop)
        try:
            await asyncio.to_thread(self.file_watcher_service.prepare)
            self.file_watcher_service.start()
        except Exception as e:
            decky.logger.warning(
                "filewatcher: load-time prepare failed: %s",
                type(e).__name__,
            )

        self.back_button_service.sync()
        self.freeze_watchdog_service.sync()

        try:
            cfg = self.settings_store.load_config()
            if self.settings_store.get_auto_purge_service(cfg):
                await asyncio.to_thread(self.cache_maintenance_service.run_startup_sweep)
        except Exception as e:
            decky.logger.warning(
                "cache_maintenance: startup sweep dispatch failed: %s",
                type(e).__name__,
            )

        self._sweep_interrupted_downloads()
        self._forget_back_history_if_off()

        self._spawn_background_task(self._delayed_startup_roster_check())

        await self._announce_changelog()

    async def _announce_changelog(self) -> None:
        version = installed_version()
        if not version or version == "unknown":
            return

        cfg = self.settings_store.load_config()
        if version == self.settings_store.get_changelog_version(cfg):
            return

        if not self.settings_store.get_viewed_intro(cfg):
            self.settings_store.save_changelog_version(version)
            return

        document = await self.load_help_document("changelog")
        text = str(document.get("text") or "").strip()
        if not text:
            return

        self.settings_store.save_changelog_version(version)
        decky.logger.info("changelog: first load on %s, announcing", version)

        if not is_type_enabled("system", self.settings_store, cfg):
            return

        self.notifications_store.append({
            "type": "system",
            "kind": "actionable",
            "iconSource": "none",
            "title": "What's New in CheevoDeck",
            "body": text,
            "source": "notifications",
            "target": {"view": "changelog"},
            "meta": {"version": version},
        })

    def _heal_active_username_from_ra(self, cfg: dict) -> None:
        active_ulid = str(cfg.get("activeUlid") or "").strip()
        web_api_key = str(cfg.get("webApiKey") or "").strip()
        slot_name = str(cfg.get("username") or "").strip()
        if not active_ulid or not web_api_key:
            return

        try:
            profile = self.ra.get_user_profile(active_ulid, web_api_key)
        except Exception as exc:
            decky.logger.info(
                "boot username heal skipped (%s): %s",
                type(exc).__name__,
                exc,
            )
            return

        canonical = str((profile or {}).get("User") or (profile or {}).get("user") or "").strip()
        returned_ulid = str((profile or {}).get("ULID") or (profile or {}).get("ulid") or "").strip()
        if not canonical or returned_ulid != active_ulid:
            return
        if canonical == slot_name:
            return

        self.settings_store.heal_active_username(canonical)
        decky.logger.info("boot username heal: %s -> %s", slot_name, canonical)

    async def _delayed_startup_roster_check(self):
        try:
            await asyncio.sleep(10)
            cfg = self.settings_store.load_config()
            username = str(cfg.get("username", "")).strip()
            web_api_key = str(cfg.get("webApiKey", "")).strip()
            if not username or not web_api_key:
                return
            async with self._ra_slot():
                await self.run_ra(self._heal_active_username_from_ra, cfg)
                cfg = self.settings_store.load_config()
                username = str(cfg.get("username", "")).strip()

                if self.settings_store.get_battery_saver(cfg):
                    return

                await self.run_ra(
                    self.friends_service.refresh_friends,
                    username,
                    web_api_key,
                    False,
                )
        except Exception as exc:
            decky.logger.warning(
                "startup roster check failed: %s (%s)",
                type(exc).__name__,
                exc,
            )

    async def _unload(self):
        self.social_activity_trickle_service.stop()
        self.players_near_you_service.stop()
        self.friends_roster_service.stop()
        self.comments_service.stop()
        self.notes_reminder_service.stop()
        self.tracked_sets_monitor_service.stop()
        self.milestones_service.stop()
        self.update_checker_service.stop()
        self.developer_message_service.stop()
        self.video_filter_service.stop()
        self.file_watcher_service.stop()
        self.session_mode_service.stop()
        self.back_button_service.shutdown()
        self.freeze_watchdog_service.stop()
        self.nearby_transfer_service.stop()
        self.steady_wifi.end(closing=True)
        self.wifi_events.end_round()
        self.multiplayer_service.stop()
        self.multiplayer_service.settle(1.0)
        self.save_backups.stop()
        self.emulator_service.stop()
        self.patch_service.stop()
        self.game_art.stop()
        self.multiplayer_friends_service.stop()
        self.ez_friends_heal_service.stop()
        self.data_transfer_service.stop()
        self._restore_deck_controller_safe()
        await asyncio.to_thread(self.offline_hotspot_service.stop)
        self._loop_lag_task.cancel()
        for pool in (self._ra_pool, self._cdn_pool, self._net_pool, self._es_de_pool):
            pool.shutdown(wait=False, cancel_futures=True)

    def _validate_credentials_or_raise(self, username: str, web_api_key: str, *, expected_ulid: str = "", skip_name_match: bool = False):
        username = str(username or "").strip()
        web_api_key = str(web_api_key or "").strip()
        expected_ulid = str(expected_ulid or "").strip()
        if not username or not web_api_key:
            raise CredentialError("Please enter your RetroAchievements username and Web API key.", "missing_fields")

        query_user = expected_ulid or username
        try:
            profile = self.ra.get_user_profile(query_user, web_api_key)
        except Exception as e:
            if is_network_error(e):
                decky.logger.exception("credential validation hit a network error: %s (%s)", type(e).__name__, e)
                raise CredentialError("Could not reach RetroAchievements. Please try again.", "network_error")
            decky.logger.warning("credential validation rejected (%s)", type(e).__name__)
            raise CredentialError("Invalid RetroAchievements username or Web API key. Please try again.", "invalid_credentials")

        profile_user = str((profile or {}).get("User") or (profile or {}).get("user") or "").strip()
        enforce_name_match = not expected_ulid and not skip_name_match
        if enforce_name_match and (not profile_user or profile_user.lower() != username.lower()):
            raise CredentialError("Invalid RetroAchievements username or Web API key. Please try again.", "invalid_credentials")

        raw_ulid = (profile or {}).get("ULID", (profile or {}).get("ulid"))
        ulid = str(raw_ulid or "").strip()
        if not ulid:
            raise CredentialError(
                "RetroAchievements didn't return a stable account ID for these credentials, so they can't be used. Please try again.",
                "no_stable_ulid",
            )

        if expected_ulid and ulid != expected_ulid:
            decky.logger.warning("credential validation rejected: account id mismatch")
            raise CredentialError("Invalid RetroAchievements username or Web API key. Please try again.", "invalid_credentials")

        return profile_user, ulid

    def _is_safe_user_dir_key(self, key: str) -> bool:
        if not key:
            return False
        return all(c in "0123456789ABCDEFGHJKMNPQRSTVWXYZ" for c in key)

    def _user_dir_key(self, cfg: dict) -> str:
        return str(cfg.get("activeUlid") or "")

    def _active_ra_user(self, cfg: dict) -> str:
        active_ulid = str(cfg.get("activeUlid") or "").strip()
        return active_ulid or str(cfg.get("username", "")).strip()

    def _user_scope_base(self, user_key: str) -> Path:
        if user_key and self._is_safe_user_dir_key(user_key):
            return self.runtime_dir / user_key
        return self.runtime_dir

    def _apply_user_scope(self, user_key: str) -> None:
        if user_key and not self._is_safe_user_dir_key(user_key):
            decky.logger.warning("user dir key failed the safety check, using runtime_dir: %r", user_key)
            user_key = ""
        base = self._user_scope_base(user_key)
        if user_key:
            ensure_dir(base)

        try:
            self.settings_store.set_tracked_dir(base / "tracked")
            self.settings_store.set_favorites_file(base / "favorites.json")
            self.notes_store.repoint(base / "notes")
            self.memories_store.repoint(base / "memories", base / "memory_thumbs", user_key)
            self.guides_store.repoint(base / "guides")
            self.players_near_you_store.repoint(base / "players_near_you")
            self.game_activity_history_store.repoint(base / "game_activity_history")
            self.tracked_sets_store.repoint(base)
            self.milestones_store.repoint(base, user_key)
            self.multiplayer_friends_store.repoint(base, user_key)
            self.multiplayer_messages_store.repoint(base, user_key)
            self.multiplayer_volumes_store.repoint(base, user_key)
            self.activity_store.repoint(base / "activity")
            self.subscriptions_store.repoint(base)
            self.calculator_store.repoint(base)
            browser_base = base if user_key else self.runtime_dir / GUEST_USER_DIR
            self.browser_store.repoint(browser_base / "browser")
            self.saved_comments_store.repoint(base)
            self.game_collections_store.repoint(base)
            self.recent_games_store.repoint(base)
            self.events_store.repoint(base, user_key)
            self.comment_baselines_store.repoint(base)
            self.notifications_store.repoint(base)
            self.notifications_archive_store.repoint(base)
            self.cache_store.repoint_user_scope(base)
        except Exception:
            decky.logger.exception(
                "user scope repoint FAILED partway through for base=%s — the per-account "
                "stores may now be split across two accounts. Reload the plugin to re-point "
                "them together; background services that compare two stores will sit out "
                "until you do.",
                base,
            )
            raise

        try:
            self.memories_store.rebuild_games_index()
        except Exception as e:
            decky.logger.warning(
                "memories: games index rebuild on account scope failed: %s",
                type(e).__name__,
            )

    async def get_settings(self):
        set_newer_schema_listener(self._toast_newer_schema)
        cfg = self.settings_store.load_config()

        response = self.settings_store.settings_response(cfg)
        response["isSteamMachine"] = self._is_steam_machine()
        response["wifiDriver"] = self._wifi_driver()
        response["gameMode"] = self.session_mode_service.refresh(from_frontend=True)
        self._release_promotion_toasts()
        return response

    def _wifi_driver(self) -> str:
        cached = getattr(self, "_wifi_driver_cached", "")
        if cached:
            return cached
        for wireless in sorted(Path("/sys/class/net").glob("*/wireless")):
            if wireless.parent.name != AP_INTERFACE:
                driver = wifi_driver(wireless.parent.name)
                if driver:
                    self._wifi_driver_cached = driver
                    return driver
        return ""

    def _is_steam_machine(self) -> bool:
        cached = getattr(self, "_is_steam_machine_cached", None)
        if cached is not None:
            return cached
        try:
            name = Path("/sys/class/dmi/id/product_name").read_text(
                encoding="utf-8", errors="ignore"
            ).strip()
        except OSError:
            name = ""
        result = name.lower() == "fremont"
        self._is_steam_machine_cached = result
        return result

    async def save_settings(self, username: str, webApiKey: str):
        cfg = self.settings_store.load_config()
        next_username = str(username or "").strip()
        next_key = str(webApiKey or "").strip()
        current_key = str(cfg.get("webApiKey", "") or "").strip()
        current_username = str(cfg.get("username", "") or "").strip()
        key_to_validate = next_key or current_key
        active_ulid = str(cfg.get("activeUlid") or "").strip()

        async with self._ra_slot():
            canonical, validated_ulid = await self.run_ra(
                self._validate_credentials_or_raise,
                next_username,
                key_to_validate,
                skip_name_match=bool(active_ulid),
            )

        is_first_time_setup = (not current_username) and (not current_key)

        if is_first_time_setup or not active_ulid:
            cfg = await asyncio.to_thread(
                self._establish_account_under_locks, canonical, key_to_validate, validated_ulid
            )

        elif validated_ulid == active_ulid:
            cfg = self.settings_store.update_credentials(canonical, key_to_validate)

        else:
            raise ValueError(
                "These credentials are for a different RetroAchievements account. Edit Credentials only updates your current account -- to add or switch to another account, use Add User in Options."
            )

        self._spawn_background_task(self._post_credentials_roster_check(
            next_username,
            next_key or current_key,
        ))

        return {
            "ok": True,
            **self.settings_store.settings_response(cfg),
        }

    def _establish_account_under_locks(self, canonical: str, web_api_key: str, ulid: str):
        with self._trickle_tick_lock, self._account_switch_lock:
            self.settings_store.add_user(canonical, web_api_key, ulid)
            cfg = self.settings_store.activate_user(canonical, ulid)
            self._apply_user_scope(self._user_dir_key(cfg))
            self.notes_reminder_service.reset_pending()
            self.milestones_service.account_changed()
            self.nearby_transfer_service.account_changed()
            self.multiplayer_service.account_changed()
            self.multiplayer_friends_service.account_changed()
            return cfg

    def _run_clear_under_trickle_lock(self, clear_fn):
        with self._clear_waiting_lock:
            self._clear_waiting += 1
        try:
            with self._trickle_tick_lock:
                return clear_fn()
        finally:
            with self._clear_waiting_lock:
                self._clear_waiting -= 1

    async def _post_credentials_roster_check(self, username: str, web_api_key: str):
        try:
            await asyncio.sleep(3)
            async with self._ra_slot():
                await self.run_ra(
                    self.friends_service.refresh_friends,
                    username,
                    web_api_key,
                    True,
                )
            try:
                self.friends_roster_service.wake_now()
            except Exception:
                pass
        except Exception as exc:
            decky.logger.warning(
                "post-credentials roster check failed: %s (%s)",
                type(exc).__name__,
                exc,
            )

    async def add_user(self, username: str, webApiKey: str):
        async with self._ra_slot():
            _canonical, validated_ulid = await self.run_ra(
                self._validate_credentials_or_raise, username, webApiKey
            )
        users = await asyncio.to_thread(self.settings_store.add_user, username, webApiKey, validated_ulid)

        return {"ok": True, "users": users}

    async def remove_user(self, username: str):
        users = await asyncio.to_thread(self.settings_store.remove_user, username)

        return {"ok": True, "users": users}

    async def switch_user(self, username: str):
        target = str(username or "").strip()
        if not target:
            raise Exception("No account selected to switch to.")

        stored_key = await asyncio.to_thread(self.settings_store.get_user_key, target)
        if not stored_key:
            raise Exception("That account is no longer saved. Add it again and retry.")
        saved_ulid = await asyncio.to_thread(self.settings_store.get_user_ulid, target)

        try:
            async with self._ra_slot():
                canonical, validated_ulid = await self.run_ra(
                    self._validate_credentials_or_raise,
                    target,
                    stored_key,
                    expected_ulid=saved_ulid,
                )
        except CredentialError as e:
            if e.code == "network_error":
                return {"ok": False, "error": "network_error"}

            rejected_cfg = await asyncio.to_thread(
                self._switch_commit_under_trickle_lock, target, target, saved_ulid
            )

            inject_result = None
            inject_enabled = await asyncio.to_thread(self._inject_enabled_now)
            connect_token, connect_hardcore = await asyncio.to_thread(
                self.settings_store.get_user_connect_login, target
            )
            if inject_enabled and connect_token:
                running = await asyncio.to_thread(self.emulator_login_sync_service.detect_running_emulators)
                if not running:
                    inject_result = await asyncio.to_thread(
                        self._inject_under_trickle_lock, target, connect_token, connect_hardcore
                    )

            await decky.emit(NOTIFICATION_EVENT, {"toast": False})
            return {
                "ok": True,
                "credentialsRejected": True,
                "inject": inject_result,
                **self.settings_store.settings_response(rejected_cfg),
            }

        inject_enabled = await asyncio.to_thread(self._inject_enabled_now)
        connect_token, connect_hardcore = await asyncio.to_thread(
            self.settings_store.get_user_connect_login, target
        )
        want_inject = inject_enabled and bool(connect_token)
        if want_inject:
            running = await asyncio.to_thread(self.emulator_login_sync_service.detect_running_emulators)
            if running:
                return {"ok": False, "error": "emulator-running", "emulators": running}

        cfg = await asyncio.to_thread(self._switch_commit_under_trickle_lock, target, canonical, validated_ulid)

        inject_result = None
        if want_inject:
            inject_result = await asyncio.to_thread(
                self._inject_under_trickle_lock, canonical, connect_token, connect_hardcore
            )

        await decky.emit(NOTIFICATION_EVENT, {"toast": False})

        active_name = str(cfg.get("username") or "")
        active_key = str(cfg.get("webApiKey") or "")
        self._spawn_background_task(self._post_credentials_roster_check(active_name, active_key))

        return {
            "ok": True,
            "inject": inject_result,
            **self.settings_store.settings_response(cfg),
        }

    def _switch_commit_under_trickle_lock(self, username: str, canonical: str, ulid: str):
        with self._trickle_tick_lock, self._account_switch_lock:
            cfg = self.settings_store.activate_user(username, ulid)

            slot_name = str(cfg.get("username") or "").strip()
            if canonical and canonical != slot_name:
                cfg = self.settings_store.heal_active_username(canonical)

            self._apply_user_scope(self._user_dir_key(cfg))
            self.notes_reminder_service.reset_pending()
            self.milestones_service.account_changed()
            self.nearby_transfer_service.account_changed()
            self.multiplayer_service.account_changed()
            self.multiplayer_friends_service.account_changed()

            return cfg

    def _inject_enabled_now(self) -> bool:
        return self.settings_store.get_inject_emulator_login(self.settings_store.load_config())

    def _inject_under_trickle_lock(self, username: str, token: str, hardcore: bool):
        with self._trickle_tick_lock:
            return self.emulator_login_sync_service.inject(username, token, hardcore)

    async def generate_connect_token(self, username: str, password: str, hardcore: bool):
        target = str(username or "").strip()
        if not target:
            return {"ok": False, "error": "missing_fields"}

        try:
            async with self._ra_slot():
                token = await self.run_ra(self.ra.fetch_connect_token, target, password)
        except RuntimeError as e:
            return {"ok": False, "error": "invalid_credentials", "message": str(e)}
        except Exception as e:
            if is_network_error(e):
                return {"ok": False, "error": "network_error"}
            raise

        users = await asyncio.to_thread(
            self.settings_store.set_connect_login, target, token, bool(hardcore)
        )
        return {"ok": True, "users": users}

    async def clear_connect_login(self, username: str):
        target = str(username or "").strip()
        users = await asyncio.to_thread(self.settings_store.clear_connect_login, target)

        return {"ok": True, "users": users}

    def _log_inject_debug(self, stage, extra=""):
        if not getattr(self, "_debug_logging", False):
            return
        text = str(extra or "").strip()
        if text:
            decky.logger.info("inject: %s %s", stage, text)
        else:
            decky.logger.info("inject: %s", stage)

    async def reinject_active_login(self):
        self._log_inject_debug("reinject", "start")
        cfg = await asyncio.to_thread(self.settings_store.load_config)
        if not self.settings_store.get_inject_emulator_login(cfg):
            self._log_inject_debug("reinject-skip", "inject toggle off")
            return {"ok": True, "outcome": "disabled"}

        active_name = str(cfg.get("username") or "").strip()
        connect_token, connect_hardcore = await asyncio.to_thread(
            self.settings_store.get_user_connect_login, active_name
        )
        if not active_name or not connect_token:
            self._log_inject_debug(
                "reinject-skip",
                "no token for name=%s (token=%s)" % (active_name or "(none)", "yes" if connect_token else "no"),
            )
            return {"ok": True, "outcome": "no-token"}

        running = await asyncio.to_thread(self.emulator_login_sync_service.detect_running_emulators)
        if running:
            self._log_inject_debug("reinject-skip", "emulator running: %s" % ", ".join(running))
            return {"ok": False, "error": "emulator-running", "emulators": running}

        result = await asyncio.to_thread(
            self._inject_under_trickle_lock, active_name, connect_token, connect_hardcore
        )
        return {"ok": True, "outcome": "injected", "inject": result}

    async def log_comments_debug_event(self, stage=None, target_id=None, extra=None):
        if not getattr(self, "_debug_logging", False):
            return {"ok": True}
        stage_text = str(stage or "").strip() or "?"
        id_text = str(target_id or "").strip() or "?"
        extra_text = str(extra or "").strip()
        if extra_text:
            decky.logger.info("comments: %s %s %s", stage_text, id_text, extra_text)
        else:
            decky.logger.info("comments: %s %s", stage_text, id_text)
        return {"ok": True}

    async def log_wanttoplay_debug_event(self, stage=None, username=None, extra=None):
        if not getattr(self, "_debug_logging", False):
            return {"ok": True}
        stage_text = str(stage or "").strip() or "?"
        user_text = str(username or "").strip() or "?"
        extra_text = str(extra or "").strip()
        if extra_text:
            decky.logger.info("wtp: %s %s %s", stage_text, user_text, extra_text)
        else:
            decky.logger.info("wtp: %s %s", stage_text, user_text)
        return {"ok": True}

    async def log_friend_fetch_debug_event(self, stage=None, friend=None, extra=None):
        if not getattr(self, "_debug_logging", False):
            return {"ok": True}
        stage_text = str(stage or "").strip() or "?"
        friend_text = str(friend or "").strip() or "?"
        extra_text = str(extra or "").strip()
        if extra_text:
            decky.logger.info("ffetch: %s %s %s", stage_text, friend_text, extra_text)
        else:
            decky.logger.info("ffetch: %s %s", stage_text, friend_text)
        return {"ok": True}

    async def log_inject_debug_event(self, stage=None, who=None, extra=None):
        if not getattr(self, "_debug_logging", False):
            return {"ok": True}
        stage_text = str(stage or "").strip() or "?"
        who_text = str(who or "").strip() or "?"
        extra_text = str(extra or "").strip()
        if extra_text:
            decky.logger.info("inject: %s %s %s", stage_text, who_text, extra_text)
        else:
            decky.logger.info("inject: %s %s", stage_text, who_text)
        return {"ok": True}

    async def log_sort_debug_event(self, stage=None, who=None, extra=None):
        if not getattr(self, "_debug_logging", False):
            return {"ok": True}
        stage_text = str(stage or "").strip() or "?"
        who_text = str(who or "").strip() or "?"
        extra_text = str(extra or "").strip()
        if extra_text:
            decky.logger.info("sort: %s %s %s", stage_text, who_text, extra_text)
        else:
            decky.logger.info("sort: %s %s", stage_text, who_text)
        return {"ok": True}

    async def log_nav_debug_event(self, stage=None, view=None, extra=None):
        if not getattr(self, "_debug_logging", False):
            return {"ok": True}
        stage_text = str(stage or "").strip() or "?"
        view_text = str(view or "").strip() or "?"
        extra_text = str(extra or "").strip()
        if extra_text:
            decky.logger.info("nav: %s %s %s", stage_text, view_text, extra_text)
        else:
            decky.logger.info("nav: %s %s", stage_text, view_text)
        return {"ok": True}

    async def log_focus_debug_event(self, stage=None, key=None, extra=None):
        if not getattr(self, "_debug_logging", False):
            return {"ok": True}
        stage_text = str(stage or "").strip() or "?"
        key_text = str(key or "").strip() or "?"
        extra_text = str(extra or "").strip()
        if extra_text:
            decky.logger.info("focus: %s %s %s", stage_text, key_text, extra_text)
        else:
            decky.logger.info("focus: %s %s", stage_text, key_text)
        return {"ok": True}

    async def log_guides_debug_event(self, stage=None, key=None, extra=None):
        if not getattr(self, "_debug_logging", False):
            return {"ok": True}
        stage_text = str(stage or "").strip() or "?"
        key_text = str(key or "").strip() or "?"
        extra_text = str(extra or "").strip()
        if extra_text:
            decky.logger.info("guides: %s %s %s", stage_text, key_text, extra_text)
        else:
            decky.logger.info("guides: %s %s", stage_text, key_text)
        return {"ok": True}

    async def log_notifications_debug(self, stage=None, key=None, extra=None):
        if not getattr(self, "_debug_logging", False):
            return {"ok": True}
        stage_text = str(stage or "").strip() or "?"
        key_text = str(key or "").strip() or "?"
        extra_text = str(extra or "").strip()
        if extra_text:
            decky.logger.info("notifications-debug: %s %s %s", stage_text, key_text, extra_text)
        else:
            decky.logger.info("notifications-debug: %s %s", stage_text, key_text)
        return {"ok": True}

    async def log_sysview_debug_event(self, stage=None, console_name=None, extra=None):
        if not getattr(self, "_debug_logging", False):
            return {"ok": True}
        stage_text = str(stage or "").strip() or "?"
        console_text = str(console_name or "").strip() or "?"
        extra_text = str(extra or "").strip()
        if extra_text:
            decky.logger.info("sysview: %s %s %s", stage_text, console_text, extra_text)
        else:
            decky.logger.info("sysview: %s %s", stage_text, console_text)
        return {"ok": True}

    async def log_cardcorner_debug_event(self, stage=None, key=None, extra=None):
        if not getattr(self, "_debug_logging", False):
            return {"ok": True}
        stage_text = str(stage or "").strip() or "?"
        key_text = str(key or "").strip() or "?"
        extra_text = str(extra or "").strip()
        if extra_text:
            decky.logger.info("corner: %s %s %s", stage_text, key_text, extra_text)
        else:
            decky.logger.info("corner: %s %s", stage_text, key_text)
        return {"ok": True}

    async def reset_option_settings(self):
        was_frozen = self._guides_frozen()
        cfg = self.settings_store.reset_option_settings()
        self._restart_guide_clock_if_thawed(was_frozen)
        self.players_near_you_service.wake_for_reschedule()
        self.social_activity_trickle_service.wake_for_reschedule()
        self.back_button_service.sync()
        self.freeze_watchdog_service.sync()
        self.multiplayer_friends_service.settings_changed()

        return {
            "ok": True,
            **self.settings_store.settings_response(cfg),
        }

    async def apply_setup_profile(self, profile: str, preserve_other_settings: bool = False):
        was_frozen = self._guides_frozen()
        cfg = self.settings_store.apply_setup_profile(profile, preserve_other_settings)
        self._restart_guide_clock_if_thawed(was_frozen)
        self.players_near_you_service.wake_for_reschedule()
        self.social_activity_trickle_service.wake_for_reschedule()
        self.back_button_service.sync()
        self.freeze_watchdog_service.sync()
        self.multiplayer_friends_service.settings_changed()

        return {
            "ok": True,
            **self.settings_store.settings_response(cfg),
        }

    async def mark_intro_viewed(self):
        if not self.settings_store.get_viewed_intro(self.settings_store.load_config()):
            self.multiplayer_friends_service.hold_notices()
            self._welcome_owed = True
        self.settings_store.update_viewed_intro(True)

        return {
            "ok": True,
            "viewedIntro": True,
        }

    async def setup_steps_due(self):
        return self.settings_store.setup_steps_due()

    async def mark_setup_steps_seen(self):
        self.settings_store.mark_setup_steps_seen()
        return {"ok": True}

    async def announce_welcome(self):
        """The greeting, posted when the last of the intro modals closes."""
        if not self._welcome_owed:
            return {"ok": True, "announced": False}
        self._welcome_owed = False

        document = await self.load_help_document("welcome")
        text = str(document.get("text") or "").strip()
        if not text:
            self.multiplayer_friends_service.release_held_notice()
            return {"ok": True, "announced": False}

        cfg = self.settings_store.load_config()
        decky.logger.info("welcome: intro finished, announcing")

        if is_type_enabled("system", self.settings_store, cfg):
            self.notifications_store.append({
                "type": "system",
                "kind": "actionable",
                "iconSource": "none",
                "title": "Message from FAILINATOR5000",
                "body": text,
                "source": "notifications",
                "target": {"view": "message"},
                "meta": {"welcome": True},
            })

        emit_notification(
            ntype="system",
            title_key="Message from FAILINATOR5000",
            line_key="View in Notifications",
            settings_store=self.settings_store,
            event_loop=self._asyncio_loop,
        )
        self.multiplayer_friends_service.release_held_notice()

        return {"ok": True, "announced": True}

    async def clear_api_key(self):
        self.settings_store.clear_api_key()

        return {
            "ok": True,
        }

    async def clear_cache(self):
        def _clear_everything():
            cleared = self.cache_store.clear_all()
            cleared += self.players_near_you_store.clear_all_games()
            cleared += self.game_activity_history_store.clear_all_games()
            cleared += self.games_list_cache_store.clear_all()
            cleared += self.awards_list_cache_store.clear_all()
            cleared += self.want_to_play_cache_store.clear_all()
            cleared += self.events_cache_store.clear_all()
            cleared += self.guides_store.clear_cache().get("removed", [])
            cleared += self.cheevo_check_store.clear_hash_cache()
            cleared += self.cheevo_check_store.clear_ra_data()
            cleared += self.multiplayer_service.clear_version_labels()
            return cleared

        self.players_near_you_service.note_cache_cleared()
        cleared = await asyncio.to_thread(
            self._run_clear_under_trickle_lock,
            _clear_everything,
        )
        return {
            "ok": True,
            "cleared": cleared,
        }

    def _clear_scan_results(self) -> list:
        return self.cheevo_check_store.clear_results() + self.non_ra_index.clear_games()

    UNTICKED_CLEAR_GROUPS = frozenset((
        "cheevoCheckResults",
        "pickedGameFiles",
        "cheevoCheckHashes",
        "cheevoCheckRaData",
        "memoryThumbs",
        "events",
    ))

    async def clear_cache_group(self, group=None):
        group_key = str(group or "").strip()
        dispatch = {
            "gameData": self.cache_store.clear_game_data,
            "leaderboards": self.cache_store.clear_leaderboards,
            "friendGamePayloads": self.cache_store.clear_friend_game_payloads,
            "friends": self.cache_store.clear_friends,
            "images": self.cache_store.clear_images,
            "awardIcons": self.cache_store.clear_award_icons,
            "socialActivity": self.cache_store.clear_social_activity,
            "gameActivity": self.game_activity_history_store.clear_all_games,
            "playersNearYou": self.players_near_you_store.clear_all_games,
            "gamesList": self.games_list_cache_store.clear_all,
            "awardsList": self.awards_list_cache_store.clear_all,
            "wantToPlayList": self.want_to_play_cache_store.clear_all,
            "events": self.events_cache_store.clear_all,
            "setsList": self.cache_store.clear_sets_list_cache,
            "cheevoCheckResults": self._clear_scan_results,
            "pickedGameFiles": self.cheevo_check_store.clear_picked,
            "cheevoCheckHashes": self.cheevo_check_store.clear_hash_cache,
            "cheevoCheckRaData": self.cheevo_check_store.clear_ra_data,
            "memoryThumbs": self.memories_store.clear_thumbs,
        }
        clear_fn = dispatch.get(group_key)
        if clear_fn is None:
            return {
                "ok": False,
                "error": f"Unknown cache group '{group_key}'.",
                "cleared": [],
            }
        if group_key == "playersNearYou":
            self.players_near_you_service.note_cache_cleared()
        if group_key in self.UNTICKED_CLEAR_GROUPS:
            cleared = await asyncio.to_thread(clear_fn)
        else:
            cleared = await asyncio.to_thread(
                self._run_clear_under_trickle_lock,
                clear_fn,
            )
        if getattr(self, "_debug_logging", False):
            decky.logger.info(
                "cache clear: group=%s removed=%s sample=%s",
                group_key,
                len(cleared),
                cleared[:5],
            )
            if group_key == "gameActivity":
                decky.logger.info(
                    "cache clear: gameActivity dir=%s",
                    self.game_activity_history_store.store_dir,
                )
        return {
            "ok": True,
            "group": group_key,
            "cleared": cleared,
        }

    async def clear_resolved_avatars(self):
        counts = await asyncio.to_thread(
            self._run_clear_under_trickle_lock,
            self.resolved_avatar_store.clear,
        )
        return {
            "ok": True,
            **counts,
        }

    def _sweep_orphan_user_dirs(self) -> int:
        cfg = self.settings_store.load_config()

        keep = {
            str(record.get("ulid") or "").strip()
            for record in (cfg.get("users") or [])
        }
        keep.add(str(cfg.get("activeUlid") or "").strip())
        keep.discard("")

        removed = 0
        for entry in self.runtime_dir.iterdir():
            if entry.is_symlink() or not entry.is_dir():
                continue
            if entry.name == GUEST_USER_DIR:
                continue
            if not self._is_safe_user_dir_key(entry.name):
                continue
            if entry.name in keep:
                continue
            with self.promotion.paused():
                for media_root in (self.memories_store.pictures_root(), self.memories_store.videos_root()):
                    shutil.rmtree(media_root / entry.name, ignore_errors=True)
                try:
                    self._drop_download_parts(entry / "browser" / DOWNLOADS_FILENAME)
                except Exception as exc:
                    decky.logger.warning("cleanup: download .part files not removed (%s)", type(exc).__name__)
                try:
                    shutil.rmtree(entry)
                    removed += 1
                except FileNotFoundError:
                    pass
        return removed

    async def cleanup_user_directories(self):
        if self._memories_job_running():
            return {"ok": False, "error": "busy", "removed": 0}
        removed = await asyncio.to_thread(
            self._run_clear_under_trickle_lock,
            self._sweep_orphan_user_dirs,
        )
        return {"ok": True, "removed": removed}

    def _empty_dir_contents(self, target: Path, keep=()) -> None:
        if not target.exists():
            return
        for entry in target.iterdir():
            if entry.name in keep:
                continue
            if entry.is_dir() and not entry.is_symlink():
                shutil.rmtree(entry, ignore_errors=True)
            else:
                try:
                    entry.unlink()
                except FileNotFoundError:
                    pass

    def _delete_memories_media(self, root: Path) -> None:
        if root.parts[-len(MEMORIES_MEDIA_FOLDERS):] != MEMORIES_MEDIA_FOLDERS:
            return
        try:
            children = list(root.iterdir())
        except OSError:
            return
        for child in children:
            if child.is_dir() and not child.is_symlink() and is_media_folder_name(child.name):
                shutil.rmtree(child, ignore_errors=True)
        try:
            (root / MEMORIES_VIDEO_SENTINEL).unlink()
        except OSError:
            pass
        remove_empty_root(root)

    def _run_factory_reset_locked(self) -> None:
        with self._trickle_tick_lock:
            for media_root in (self.memories_store.pictures_root(), self.memories_store.videos_root()):
                self._delete_memories_media(media_root)

            def _wipe():
                self._empty_dir_contents(self.runtime_dir, keep=(xbox_folder.HOME,))
                self._empty_dir_contents(self.settings_dir)
                self.memories_store.set_videos_root(memories_video_root("", self.user_home))

                version = installed_version()
                if version and version != "unknown":
                    self.settings_store.save_changelog_version(version)

            with self._account_switch_lock:
                self.settings_store.run_under_config_lock(_wipe)

                self._apply_user_scope("")
                self.notes_reminder_service.reset_pending()
                self.milestones_service.account_changed()
                self.nearby_transfer_service.account_changed()
                self.multiplayer_service.account_changed()
                self.multiplayer_friends_service.account_changed()
                self._last_completion_walk = None
            self.file_watcher_service.prepare()
            self.file_watcher_service.start()
            self.back_button_service.sync()
            self.freeze_watchdog_service.sync()

    async def factory_reset(self):
        if self._memories_job_running():
            return {"ok": False, "error": "busy"}

        await asyncio.to_thread(self.offline_hotspot_service.turn_off, "reset")

        self.players_near_you_service.note_cache_cleared()

        await asyncio.to_thread(self.file_watcher_service.quiesce)

        pending = self._cheevo_check_schedule
        if pending is not None:
            pending.cancel()
            self._cheevo_check_schedule = None
        await asyncio.to_thread(self.cheevo_check_service.quiesce)
        await asyncio.to_thread(self.game_art.quiesce)
        await asyncio.to_thread(self.promotion.forget)
        await asyncio.to_thread(self.non_ra_index.forget)
        await asyncio.to_thread(self.patch_service.quiesce)

        try:
            await asyncio.to_thread(self._clear_downloads_for_reset)
        except Exception as exc:
            decky.logger.warning("factory reset: downloads not cleared (%s)", type(exc).__name__)

        await self.multiplayer_friends_service.retire()
        left = await asyncio.to_thread(self.multiplayer_service.put_back_game_volumes)
        self.multiplayer_service.close()
        wifi_left = await asyncio.to_thread(self.steady_wifi.end)
        removed = await asyncio.to_thread(self.stream_setup.remove)
        if not removed.get("ok"):
            decky.logger.warning("factory reset: streaming not removed (%s)", removed.get("error", ""))
        try:
            await asyncio.to_thread(self.multiplayer_service.revert_shaders)
        except Exception as exc:
            decky.logger.warning("factory reset: shader lines not put back (%s)", type(exc).__name__)
        await asyncio.to_thread(self.round_saves.flush, True)
        await asyncio.to_thread(self.promotion.forget)
        await asyncio.to_thread(self._run_factory_reset_locked)
        await asyncio.to_thread(self.promotion.forget)
        await asyncio.to_thread(self.non_ra_index.forget)
        await asyncio.to_thread(self.game_art.resume)
        self.steady_wifi.keep(wifi_left)
        await asyncio.to_thread(self.multiplayer_service.keep_game_volume_records, left)
        return {"ok": True, "streamShortcut": removed.get("appid", 0) if removed.get("ok") else 0}

    async def get_cached_payload(self):
        return {"payload": await self._first_paint_payload()}

    async def get_plugin_version(self):
        version = getattr(decky, "DECKY_PLUGIN_VERSION", "") or "unknown"
        return {"version": version}

    async def take_snapshot(self):
        return await asyncio.to_thread(snapshot.capture)

    async def get_update_status(self):
        return await asyncio.to_thread(self.update_checker_service.get_status)

    async def check_for_update_now(self):
        return await asyncio.to_thread(self.update_checker_service.check, True)

    async def download_update_zip(self, dest_dir):
        return await asyncio.to_thread(
            self.update_checker_service.download_release, dest_dir
        )

    async def place_desktop_updater(self):
        return await asyncio.to_thread(
            self.update_checker_service.place_desktop_launcher
        )

    async def get_resume_state(self):
        resume = self.settings_store.load_resume_state()
        if isinstance(resume, dict) and any(self._resumes_elsewhere(resume.get(key)) for key in RESUME_GAME_KEYS):
            resume = await asyncio.to_thread(self._resolved_resume, resume)
        return {
            "ok": True,
            "resumeState": resume,
        }

    def _resumes_elsewhere(self, game_id) -> bool:
        return is_non_ra_game(game_id) or self.non_ra_index.is_demoted(game_id)

    def _resolved_resume(self, resume: dict) -> dict:
        resolved = dict(resume)
        for key in RESUME_GAME_KEYS:
            if self._resumes_elsewhere(resolved.get(key)):
                resolved[key] = self.non_ra_index.resolve(resolved[key])
        return resolved

    async def get_boot_state(self):
        settings = await self.get_settings()
        cached = await self.get_cached_payload()
        resume = await self.get_resume_state()
        payload = cached.get("payload")
        game_id = payload.get("gameId") if isinstance(payload, dict) else None
        if is_non_ra_game(game_id) and resume["resumeState"]:
            resume["resumeState"] = _off_achievement_pages(resume["resumeState"])
        if game_id and resume["resumeState"]:
            main_id = await asyncio.to_thread(self.non_ra_index.resolve, game_id)
            resume["resumeState"] = _off_other_games_guide(resume["resumeState"], main_id)
        tracked = None
        game_notes = None
        if game_id:
            try:
                tracked = await self.get_tracked_achievements(game_id)
            except Exception as e:
                decky.logger.warning("boot: tracked read failed: %s", type(e).__name__)
            try:
                game_notes = await self.load_game_notes(game_id)
            except Exception as e:
                decky.logger.warning("boot: notes read failed: %s", type(e).__name__)
        return {
            "settings": settings,
            "cached": cached,
            "resume": resume,
            "tracked": tracked,
            "gameNotes": game_notes,
        }

    async def save_resume_state(self, resume_state=None):
        return {
            "ok": True,
            "resumeState": self.settings_store.save_resume_state(resume_state),
        }

    async def clear_resume_state(self):
        self.settings_store.save_resume_state(None)
        return {"ok": True}


for _name in dir(Plugin):
    _attr = getattr(Plugin, _name)
    if asyncio.iscoroutinefunction(_attr):
        setattr(Plugin, _name, _timed_ipc(_attr))
