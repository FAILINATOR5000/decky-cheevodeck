from contextlib import AbstractAsyncContextManager
from pathlib import Path

import ssl
import asyncio
import threading

from cache_store import CacheStore
from ra_client import RetroAchievementsClient
from services.cheevo_check_service import CheevoCheckService
from services.current_game_service import CurrentGameService
from services.file_watcher_service import FileWatcherService
from services.friends_service import FriendsService
from services.friends_roster_service import FriendsRosterService
from services.game_activity_history_service import GameActivityHistoryService
from services.icon_service import IconService
from services.leaderboards_service import LeaderboardsService
from services.social_activity_cache_service import SocialActivityCacheService
from services.social_activity_trickle_service import SocialActivityTrickleService
from services.players_near_you_service import PlayersNearYouService
from services.smb_mount_service import SmbMountService
from services.notes_reminder_service import NotesReminderService
from services.news_service import NewsService
from services.aotw_service import AotwService
from services.game_comments_service import GameCommentsService
from services.game_hashes_service import GameHashesService
from services.patch_service import PatchService
from services.memories_video_service import MemoriesVideoService
from services.comments_service import CommentsService
from services.new_sets_service import NewSetsService
from services.tracked_sets_monitor_service import TrackedSetsMonitorService
from services.video_filter_service import VideoFilterService
from guides_store import GuidesStore
from memories_store import MemoriesStore
from notes_store import NotesStore
from players_near_you_store import PlayersNearYouStore
from games_list_cache_store import GamesListCacheStore
from awards_list_cache_store import AwardsListCacheStore
from want_to_play_cache_store import WantToPlayCacheStore
from tracked_sets_store import TrackedSetsStore
from milestones_store import MilestonesStore
from activity_store import ActivityStore
from services.activity_service import ActivityService
from services.milestones_service import MilestonesService
from subscriptions_store import SubscriptionsStore
from saved_comments_store import SavedCommentsStore
from game_collections_store import GameCollectionsStore
from recent_games_store import RecentGamesStore
from events_store import EventsStore
from events_cache_store import EventsCacheStore
from comment_baselines_store import CommentBaselinesStore
from resolved_avatar_store import ResolvedAvatarStore
from cheevo_check_store import CheevoCheckStore
from game_sets import GameSets
from calculator_store import CalculatorStore
from browser_store import BrowserStore
from video_filter_store import VideoFilterStore
from file_watcher_store import FileWatcherStore
from dolphin_mappings_store import DolphinMappingsStore
from smb_shares_store import SmbSharesStore
from settings_store import SettingsStore
from notifications import NotificationsStore


class PluginContext:
    ra: RetroAchievementsClient
    awards_list_cache_store: AwardsListCacheStore
    browser_store: BrowserStore
    calculator_store: CalculatorStore
    cache_store: CacheStore
    cheevo_check_store: CheevoCheckStore
    file_watcher_store: FileWatcherStore
    comment_baselines_store: CommentBaselinesStore
    games_list_cache_store: GamesListCacheStore
    guides_store: GuidesStore
    memories_store: MemoriesStore
    notes_store: NotesStore
    notifications_store: NotificationsStore
    players_near_you_store: PlayersNearYouStore
    resolved_avatar_store: ResolvedAvatarStore
    want_to_play_cache_store: WantToPlayCacheStore
    settings_store: SettingsStore
    subscriptions_store: SubscriptionsStore
    saved_comments_store: SavedCommentsStore
    game_collections_store: GameCollectionsStore
    recent_games_store: RecentGamesStore
    events_store: EventsStore
    events_cache_store: EventsCacheStore
    tracked_sets_store: TrackedSetsStore
    milestones_store: MilestonesStore
    milestones_defs: dict | None
    activity_store: ActivityStore
    activity_service: ActivityService
    milestones_service: MilestonesService
    dolphin_mappings_store: DolphinMappingsStore
    smb_shares_store: SmbSharesStore
    video_filter_store: VideoFilterStore
    _ssl_ctx: ssl.SSLContext
    dolphin_defaults_dir: Path
    help_dir: Path
    runtime_dir: Path
    user_home: Path
    aotw_service: AotwService
    cheevo_check_service: CheevoCheckService
    comments_service: CommentsService
    current_game_service: CurrentGameService
    file_watcher_service: FileWatcherService
    friends_roster_service: FriendsRosterService
    friends_service: FriendsService
    game_activity_history_service: GameActivityHistoryService
    game_comments_service: GameCommentsService
    game_hashes_service: GameHashesService
    patch_service: PatchService
    memories_video_service: MemoriesVideoService
    icon_service: IconService
    leaderboards_service: LeaderboardsService
    new_sets_service: NewSetsService
    news_service: NewsService
    set_index: GameSets
    notes_reminder_service: NotesReminderService
    players_near_you_service: PlayersNearYouService
    smb_mount_service: SmbMountService
    social_activity_cache_service: SocialActivityCacheService
    social_activity_trickle_service: SocialActivityTrickleService
    tracked_sets_monitor_service: TrackedSetsMonitorService
    video_filter_service: VideoFilterService
    _asyncio_loop: asyncio.AbstractEventLoop | None
    _comments_cache: dict
    _comments_cache_lock: threading.Lock
    _debug_logging: bool
    _friend_fetch_lock: asyncio.Lock
    _events_tab_lock: asyncio.Lock
    _events_site_lock: asyncio.Lock
    _events_site_attempt_at: float
    _completion_walk_lock: threading.Lock
    _last_completion_walk: tuple | None
    _account_switch_lock: threading.Lock
    _held_promotion_toasts: list[tuple[str, str]] | None
    _held_promotion_toasts_lock: threading.Lock
    _memories_adopt_lock: asyncio.Lock
    _memories_job_ended: asyncio.Event
    _memory_share_lock: threading.Lock
    _memory_share_cancel: threading.Event | None
    _ipc_slow_threshold_ms: int
    _validate_friends_roster: bool
    _memories_last_resolve_at: float
    _memories_deferred_resolve: asyncio.Task | None
    _memories_switch_pending: dict[str, tuple[int | None, int]]
    _memories_asked: tuple[asyncio.Task, float] | None
    _learns_failed: dict[int, float]
    _list_learns_failed: dict[int, float]
    _promote_tried: set[tuple[int, int]]
    _promote_learns_failed: dict[int, float]
    _unknown_learns: dict[int, float]
    _list_covered: set[int]
    _running_look: tuple[asyncio.Future, float, int] | None
    _presses: int
    _last_ra_answer: tuple[str, int | None] | None
    _left_game: tuple[str, int, dict] | None
    _es_de_read: int | None
    _es_de_reading: tuple[asyncio.Future, float] | None
    _store_call_lock: asyncio.Lock
    _cheevo_check_schedule: asyncio.Task | None
    _cheevo_check_due: float
    _cheevo_check_made: float
    _welcome_owed: bool

    def _take_current_game(self, game_id) -> None: ...
    def _current_game_row(self, game_id, answer, held=None) -> dict: ...
    def _non_ra_payload(self, game_id, title, system_id) -> dict: ...
    def _dress(self, row, title_key="title") -> dict: ...
    def _title_now(self, game_id, saved: str) -> str: ...
    def _non_ra_entry(self, game_id) -> dict: ...
    def _tell_new_images(self, game_id) -> None: ...
    def _tell_images_made(self) -> None: ...
    def _shown_payload(self) -> dict | None: ...
    def _may_be_ra_game(self, game_id, console_id) -> bool: ...
    def _ra_slot(self, wait_for_game_check: bool = True) -> AbstractAsyncContextManager[None]: ...
    def _image_slot(self) -> AbstractAsyncContextManager[None]: ...
    def _game_check_slot(self) -> AbstractAsyncContextManager[dict]: ...
    def _active_ra_user(self, cfg: dict) -> str: ...
    def _user_dir_key(self, cfg: dict) -> str: ...
    def _user_scope_base(self, user_key: str) -> Path: ...
    def _is_safe_user_dir_key(self, key: str) -> bool: ...
    def _emit_from_thread(self, event: str, payload: dict) -> None: ...
    def _run_clear_under_trickle_lock(self, clear_fn): ...
    def _spawn_background_task(self, coro) -> asyncio.Task: ...
    async def _on_store(self, call, game_id, *args, **kwargs): ...
