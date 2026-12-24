from pathlib import Path

import time

import decky

from game_sets import split_title
from utils import format_completion_percent, frontend_error, is_non_ra_game, is_ra_game, norm_game_id, to_int
from notifications import emit_notification, is_type_enabled
from services.friends_service import _parse_ra_utc_timestamp
from local_days import day_start_ts, today


def settle_current_game(slot, answer, running):
    if is_ra_game(running) or (slot is not None and not is_non_ra_game(slot["gameId"])):
        slot = None
    if is_non_ra_game(running):
        if slot is None or slot["gameId"] != running:
            return running, {"gameId": running, "answer": answer}
        return running, {**slot, "answer": answer} if slot["answer"] is None else slot
    if slot is None:
        return answer, None
    if answer is None or answer == slot["answer"]:
        return slot["gameId"], slot
    if slot["answer"] is None:
        return slot["gameId"], {**slot, "answer": answer}
    return answer, None


class CurrentGameService:
    """Fetches, normalises, and caches the user's current game payload."""

    def __init__(self, *, ra, cache_store, settings_store, icon_service, notifications_store=None, memories_store=None):
        self._ra = ra
        self._cache_store = cache_store
        self._settings_store = settings_store
        self._icon_service = icon_service
        self._memories_store = memories_store

        self._notifications = notifications_store

        self._event_loop = None

        self._tracked_sets_monitor = None

        self._milestones_service = None

        self._set_markers = {}
        self._other_markers = {}

    def set_milestones_service(self, service):
        self._milestones_service = service

    def _nudge_milestones(self, removed_ids, payload, account_key, recent):
        service = self._milestones_service
        if service is None:
            return
        fresh = self._unlocked_today(removed_ids, payload)
        if fresh:
            service.record_event("tracked_unlocked", count=fresh)
        service.note_unlocks(account_key, recent)

    @staticmethod
    def _unlocked_today(achievement_ids, payload):
        if not achievement_ids or not isinstance(payload, dict):
            return 0
        wanted = {str(a) for a in achievement_ids}
        since = day_start_ts(today()) or 0
        count = 0
        for achievement in payload.get("achievements") or []:
            if not isinstance(achievement, dict) or str(achievement.get("id")) not in wanted:
                continue
            earned = _parse_ra_utc_timestamp(achievement.get("dateEarnedHardcore") or achievement.get("dateEarned"))
            if earned is not None and earned >= since:
                count += 1
        return count

    def set_tracked_sets_monitor(self, monitor):
        self._tracked_sets_monitor = monitor

    def _nudge_tracked_sets_monitor(self, game_id, payload, account_key, data_at, kind, recent_items=None):
        monitor = self._tracked_sets_monitor
        game_id = norm_game_id(game_id)
        if monitor is None or game_id is None:
            return
        if kind == "full":
            counts = self.full_counts_from_payload(payload, game_id)
            if counts is not None:
                monitor.request_check(game_id, account_key, data_at, counts=counts)
            return

        if not isinstance(payload, dict) or norm_game_id(payload.get("gameId")) != game_id:
            return
        earned = set()
        for achievement in payload.get("achievements") or []:
            if achievement.get("dateEarned") or achievement.get("dateEarnedHardcore"):
                earned.add(str(achievement.get("id")))
        candidates = []
        for item in recent_items or []:
            if norm_game_id(item.get("GameID", item.get("gameId"))) != game_id:
                continue
            achievement_id = item.get("AchievementID", item.get("achievementId"))
            if achievement_id is None or str(achievement_id) in earned:
                continue
            unlocked_at = _parse_ra_utc_timestamp(item.get("Date", item.get("date")))
            if unlocked_at is None:
                continue
            candidates.append((str(achievement_id), unlocked_at))
        if candidates:
            monitor.request_check(game_id, account_key, data_at, candidates=candidates)

    def full_counts_from_payload(self, payload, game_id):
        if not isinstance(payload, dict) or norm_game_id(payload.get("gameId")) != norm_game_id(game_id):
            return None
        if to_int(payload.get("numAchievements"), 0) <= 0 or not payload.get("achievements"):
            return None
        return {
            "numAwarded": to_int(payload.get("numAwardedToUser"), 0),
            "maxPossible": to_int(payload.get("numAchievements"), 0),
            "highestAward": payload.get("highestAwardKind"),
        }

    def complete_achievement_list(self, game, game_id) -> bool:
        if not isinstance(game, dict) or norm_game_id(game.get("ID")) != norm_game_id(game_id):
            return False
        title = game.get("Title")
        if not isinstance(title, str) or not title.strip() or to_int(game.get("ConsoleID"), 0) <= 0:
            return False
        achievements = game.get("Achievements")
        if achievements == []:
            achievements = {}
        if not isinstance(achievements, dict):
            return False
        return to_int(game.get("NumAchievements"), -1) == len(achievements)

    def forget_memories_seed(self):
        store = self._memories_store
        if store is None:
            return
        try:
            store.forget_seeded_game()
        except Exception as e:
            decky.logger.warning(
                "memories: couldn't re-arm the seed on the game change: %s",
                type(e).__name__,
            )

    def set_event_loop(self, loop):
        self._event_loop = loop

    def _emit_tracked_unlock_notifications(self, payload, removed_ids):
        if not self._notifications or not removed_ids:
            return

        titles_by_id = {}
        for achievement in payload.get("achievements", []) or []:
            try:
                aid = int(achievement.get("id"))
            except (TypeError, ValueError):
                continue
            titles_by_id[aid] = str(achievement.get("title") or "").strip()

        game_id = norm_game_id(payload.get("gameId"))
        game_title = str(payload.get("title") or "").strip()

        unlocked = []
        for raw in removed_ids:
            try:
                aid = int(raw)
            except (TypeError, ValueError):
                continue
            unlocked.append((aid, titles_by_id.get(aid, "")))

        if not unlocked:
            return

        if is_type_enabled("tracked", self._settings_store):
            game_icon = str(payload.get("imageIcon") or "").strip() or None
            for aid, ach_title in unlocked:
                self._notifications.append({
                    "type": "tracked",
                    "kind": "actionable",
                    "title": "Unlocked Tracked Achievement",
                    "body": ach_title,
                    "iconSource": "game",
                    "iconGameId": int(game_id) if game_id else None,
                    "iconImageIcon": game_icon,
                    "target": {
                        "view": "achievementOverview",
                        "gameId": int(game_id) if game_id else None,
                        "achievementId": aid,
                    },
                    "source": "notifications",
                    "meta": {
                        "achievementTitle": ach_title,
                        "gameTitle": game_title,
                    },
                })

        if len(unlocked) == 1:
            line_kwargs = {"toast_line": unlocked[0][1]}
        else:
            line_kwargs = {"line_key": "Multiple Achievements"}
        emit_notification(
            ntype="tracked",
            title_key="Unlocked Tracked:",
            settings_store=self._settings_store,
            event_loop=self._event_loop,
            **line_kwargs,
        )

    def _normalize_measured_progress(self, raw):
        progress_candidates = [
            raw.get("MeasuredProgress"),
            raw.get("measuredProgress"),
            raw.get("Progress"),
            raw.get("progress"),
        ]
        measured_progress = None
        for candidate in progress_candidates:
            text = str(candidate or "").strip()
            if text:
                measured_progress = text
                break

        measured_percent = raw.get("MeasuredPercent")
        if measured_percent is None:
            measured_percent = raw.get("measuredPercent")
        try:
            measured_percent = float(measured_percent) if measured_percent is not None else None
        except (ValueError, TypeError, OverflowError):
            measured_percent = None

        measured_flag = raw.get("Measured")
        if measured_flag is None:
            measured_flag = raw.get("measured")

        measured = bool(measured_flag) or bool(measured_progress)
        return measured, measured_progress, measured_percent

    def _normalize_achievement(self, achievement_id, raw):
        display_order = raw.get("DisplayOrder")
        if display_order is None:
            display_order = raw.get("displayOrder")
        if display_order is None:
            try:
                display_order = int(achievement_id)
            except (ValueError, TypeError, OverflowError):
                display_order = 0

        points = raw.get("Points")
        if points is None:
            points = raw.get("points")
        try:
            points = int(points) if points is not None else 0
        except (ValueError, TypeError, OverflowError):
            points = 0

        true_ratio = raw.get("TrueRatio")
        if true_ratio is None:
            true_ratio = raw.get("trueRatio")
        try:
            true_ratio = float(true_ratio) if true_ratio is not None else 0.0
        except (ValueError, TypeError, OverflowError):
            true_ratio = 0.0

        ach_id = raw.get("ID", raw.get("id", achievement_id))
        try:
            ach_id = int(ach_id)
        except (ValueError, TypeError, OverflowError):
            pass

        measured, measured_progress, measured_percent = self._normalize_measured_progress(raw)

        return {
            "id": ach_id,
            "title": raw.get("Title", raw.get("title", "")),
            "description": raw.get("Description", raw.get("description", "")),
            "points": points,
            "trueRatio": true_ratio,
            "badgeName": raw.get("BadgeName", raw.get("badgeName", "")),
            "badgeUrl": self._icon_service.achievement_badge_url(raw.get("BadgeName", raw.get("badgeName", ""))),
            "displayOrder": to_int(display_order, 0),
            "type": raw.get("type") or raw.get("Type"),
            "dateEarned": raw.get("DateEarned", raw.get("dateEarned")),
            "dateEarnedHardcore": raw.get("DateEarnedHardcore", raw.get("dateEarnedHardcore")),
            "measured": measured,
            "measuredProgress": measured_progress,
            "measuredPercent": measured_percent,
            "numAwarded": to_int(raw.get("NumAwarded", raw.get("numAwarded", 0)), 0),
            "numAwardedHardcore": to_int(raw.get("NumAwardedHardcore", raw.get("numAwardedHardcore", 0)), 0),
        }

    def _sort_achievements(self, achievements):
        locked = []
        earned = []
        for achievement in achievements:
            if achievement.get("dateEarned") or achievement.get("dateEarnedHardcore"):
                earned.append(achievement)
            else:
                locked.append(achievement)
        achievements[:] = [*locked, *earned]
        return achievements

    def highest_award_from_counts(self, num_awarded, num_awarded_hardcore, num_achievements):
        if num_achievements <= 0:
            return None
        if num_awarded_hardcore >= num_achievements:
            return "mastered"
        if num_awarded >= num_achievements:
            return "completed"
        return None

    def normalize_game_payload(self, game, fallback_game_id=None) -> dict:
        """Normalise a raw API game response into the plugin's payload shape.

        Public so FriendsService can reuse it for friend-game payloads.
        """
        raw_achievements = game.get("Achievements") or game.get("achievements") or {}
        achievements = [
            self._normalize_achievement(achievement_id, raw)
            for achievement_id, raw in raw_achievements.items()
        ]
        if achievements and all(row["displayOrder"] == 0 for row in achievements):
            for row in achievements:
                row["displayOrder"] = to_int(row.get("id"), 0)
        self._sort_achievements(achievements)

        num_achievements = to_int(
            game.get("NumAchievements", game.get("numAchievements", len(achievements))),
            len(achievements),
        )
        num_awarded = to_int(game.get("NumAwardedToUser", game.get("numAwardedToUser", 0)), 0)
        num_awarded_hardcore = to_int(
            game.get("NumAwardedToUserHardcore", game.get("numAwardedToUserHardcore", 0)),
            0,
        )
        earned = sum(1 for row in achievements if row.get("dateEarned") or row.get("dateEarnedHardcore"))
        earned_hardcore = sum(1 for row in achievements if row.get("dateEarnedHardcore"))
        behind = earned > num_awarded or earned_hardcore > num_awarded_hardcore or num_awarded_hardcore > num_awarded
        num_awarded_hardcore = max(num_awarded_hardcore, earned_hardcore)
        num_awarded = max(num_awarded, earned, num_awarded_hardcore)

        user_completion = None if behind else game.get("UserCompletion", game.get("userCompletion"))
        if not user_completion:
            user_completion = format_completion_percent(num_awarded, num_achievements)

        user_completion_hardcore = None if behind else game.get("UserCompletionHardcore", game.get("userCompletionHardcore"))
        if not user_completion_hardcore:
            user_completion_hardcore = format_completion_percent(num_awarded_hardcore, num_achievements)

        return {
            "gameId": norm_game_id(game.get("ID", game.get("id", fallback_game_id))),
            "title": game.get("Title", game.get("title")),
            "consoleName": game.get("ConsoleName", game.get("consoleName")),
            "consoleId": to_int(game.get("ConsoleID", game.get("consoleId")), 0) or None,
            "developer": game.get("Developer", game.get("developer")),
            "publisher": game.get("Publisher", game.get("publisher")),
            "genre": game.get("Genre", game.get("genre")),
            "released": game.get("Released", game.get("released")),
            "releasedAtGranularity": game.get("ReleasedAtGranularity", game.get("releasedAtGranularity")),
            "imageIcon": self._icon_service.game_icon_url(game.get("ImageIcon", game.get("imageIcon"))),
            "imageIngame": self._icon_service.game_icon_url(game.get("ImageIngame", game.get("imageIngame"))),
            "imageBoxArt": self._icon_service.game_icon_url(game.get("ImageBoxArt", game.get("imageBoxArt"))),
            "status": None,
            "numAchievements": num_achievements,
            "numAwardedToUser": num_awarded,
            "numAwardedToUserHardcore": num_awarded_hardcore,
            "highestAwardKind": self.highest_award_from_counts(num_awarded, num_awarded_hardcore, num_achievements),
            "userCompletion": user_completion,
            "userCompletionHardcore": user_completion_hardcore,
            "numDistinctPlayers": to_int(game.get("NumDistinctPlayers", game.get("numDistinctPlayers", 0)), 0),
            "numDistinctPlayersCasual": to_int(game.get("NumDistinctPlayersCasual", game.get("numDistinctPlayersCasual", 0)), 0),
            "numDistinctPlayersHardcore": to_int(game.get("NumDistinctPlayersHardcore", game.get("numDistinctPlayersHardcore", 0)), 0),
            "achievements": achievements,
        }

    def _recent_item_hardcore(self, item) -> bool:
        value = item.get("HardcoreMode", item.get("hardcoreMode"))
        if isinstance(value, str):
            return value.strip().lower() in {"1", "true", "yes"}
        return bool(value)

    def base_set(self, reported, cached_id, sets_of):
        if reported is None:
            return None
        try:
            strip = sets_of(reported, cached_id)
        except Exception as e:
            decky.logger.warning("live sets: couldn't read the sets of %s (%s)", reported, e)
            return reported
        return strip[0]["gameId"] if strip else reported

    def _learn_unknown_sets(self, recent, payload, learn_console, knows) -> None:
        console_name = str((payload or {}).get("consoleName") or "")
        console_id = to_int((payload or {}).get("consoleId"), 0)
        if not console_name or console_id <= 0:
            return
        try:
            for item in recent or []:
                if str(item.get("ConsoleName", item.get("consoleName")) or "") != console_name:
                    continue
                game_id = norm_game_id(item.get("GameID", item.get("gameId")))
                if game_id is not None and not knows(game_id):
                    learn_console(console_id, game_id, "unknown")
                    return
        except Exception as e:
            decky.logger.warning("live sets: couldn't look for unknown sets on %s (%s)", console_name, e)

    def _moved_sets(self, account_key, current_game_id, recent, sets_of) -> list:
        moved = []
        for row in sets_of(current_game_id):
            set_id = row["gameId"]
            if set_id == current_game_id:
                continue
            marker = self._marker_from_item(self._find_latest_unlock_for_game(recent, set_id))
            key = (account_key, set_id)
            if marker is None:
                self._set_markers.setdefault(key, None)
            elif self._set_markers.get(key) != marker:
                moved.append((set_id, marker, self._recent_items_for_game(recent, set_id)))
        return moved

    def _rows_off_strip(self, account_key, current_game_id, recent, sets_of) -> list:
        strip = {row["gameId"] for row in sets_of(current_game_id)} | {current_game_id}
        by_game = {}
        for item in recent or []:
            game_id = norm_game_id(item.get("GameID", item.get("gameId")))
            if game_id is not None and game_id not in strip:
                by_game.setdefault(game_id, []).append(item)
        moved = []
        for game_id, items in by_game.items():
            marker = self._marker_from_item(self._find_latest_unlock_for_game(items, game_id))
            if marker is not None and self._other_markers.get((account_key, game_id)) != marker:
                moved.append((game_id, marker, items))
        return moved

    def note_set_fetched(self, account_key, game_id, payload, data_at):
        newest = 0
        for achievement in payload.get("achievements") or []:
            if not isinstance(achievement, dict):
                continue
            for field in ("dateEarned", "dateEarnedHardcore"):
                earned = _parse_ra_utc_timestamp(achievement.get(field))
                if earned is not None and earned > newest:
                    newest = earned
        stamp = max(data_at, min(newest, int(time.time())))
        self._nudge_tracked_sets_monitor(game_id, payload, account_key, stamp, "full")

    def note_other_game_placed(self, account_key, game_id, marker, before, items):
        self._other_markers[(account_key, game_id)] = marker
        self._nudge_tracked_sets_monitor(game_id, before or {"gameId": game_id, "achievements": []}, account_key,
                                         int(time.time()), "unlock", items)

    def place_set_unlocks(self, cached, set_id, items):
        known = {str(ach.get("id")) for ach in (cached or {}).get("achievements") or [] if isinstance(ach, dict)}
        unknown = [item for item in items if str(item.get("AchievementID", item.get("achievementId"))) not in known]
        if not cached:
            rows = self._rows_payload(set_id, items)
            return None, rows, False
        patched = self._patch_recent_unlocks_into_payload(cached, items)
        if not unknown:
            return patched, patched, False
        extra = self._rows_payload(set_id, unknown)["achievements"]
        return patched, {**patched, "achievements": [*(patched.get("achievements") or []), *extra]}, True

    def _rows_payload(self, set_id, items):
        rows = {}
        for item in items:
            ach_id = to_int(item.get("AchievementID", item.get("achievementId")), 0)
            if ach_id > 0:
                rows.setdefault(ach_id, {"id": ach_id, "title": str(item.get("Title", item.get("title")) or "")})
        first = items[0] if items else {}
        payload = {
            "gameId": set_id,
            "title": str(first.get("GameTitle", first.get("gameTitle")) or ""),
            "imageIcon": first.get("GameIcon", first.get("gameIcon")),
            "numAchievements": 0,
            "achievements": list(rows.values()),
        }
        return self._patch_recent_unlocks_into_payload(payload, items)

    def note_set_refreshed(self, account_key, tracked_dir, set_id, marker, payload, items, before) -> bool:
        with self._cache_store.payload_lock():
            if self._account_moved(account_key):
                return False
            cleanup = self._settings_store.cleanup_tracked_against_payload(payload, tracked_dir=tracked_dir)
        self._set_markers[(account_key, set_id)] = marker
        self._emit_tracked_unlock_notifications(payload, cleanup.get("removedIds"))
        self._nudge_tracked_sets_monitor(set_id, before or {"gameId": set_id, "achievements": []}, account_key,
                                         int(time.time()), "unlock", items)
        self._nudge_milestones(cleanup.get("removedIds"), payload, account_key, items)
        return True

    def _marker_from_item(self, item):
        if not item:
            return None
        achievement_id = item.get("AchievementID", item.get("achievementId"))
        date_value = item.get("Date", item.get("date")) or ""
        hardcore_flag = "1" if self._recent_item_hardcore(item) else "0"
        return f"{achievement_id}|{date_value}|{hardcore_flag}"

    def _recent_items_for_game(self, recent_achievements, game_id):
        game_id = norm_game_id(game_id)
        if game_id is None:
            return []
        items = []
        for item in recent_achievements or []:
            item_game_id = norm_game_id(item.get("GameID", item.get("gameId")))
            if item_game_id == game_id:
                items.append(item)
        return items

    def _find_latest_unlock_for_game(self, recent_achievements, game_id):
        best_item = None
        best_key = None
        for item in self._recent_items_for_game(recent_achievements, game_id):
            achievement_id = str(item.get("AchievementID", item.get("achievementId")) or "")
            date_value = str(item.get("Date", item.get("date")) or "")
            hardcore_flag = "1" if self._recent_item_hardcore(item) else "0"
            sort_key = (date_value, achievement_id, hardcore_flag)
            if best_key is None or sort_key > best_key:
                best_item = item
                best_key = sort_key
        return best_item

    def _patch_recent_unlocks_into_payload(self, payload, recent_items):
        if not payload or not recent_items:
            return payload

        dates_by_id = {}
        for item in recent_items:
            ach_id = item.get("AchievementID", item.get("achievementId"))
            unlock_date = item.get("Date", item.get("date"))
            if ach_id is None or not unlock_date:
                continue
            mode = "hardcore" if self._recent_item_hardcore(item) else "softcore"
            dates = dates_by_id.setdefault(str(ach_id), {})
            if mode not in dates or str(unlock_date) < str(dates[mode]):
                dates[mode] = unlock_date

        if not dates_by_id:
            return payload

        changed = False
        new_achievements = []

        for ach in payload.get("achievements", []):
            new_ach = dict(ach)
            dates = dates_by_id.get(str(new_ach.get("id")))
            if dates is not None:
                hardcore_date = dates.get("hardcore")
                first_date = min(dates.values(), key=str)
                if hardcore_date and not new_ach.get("dateEarnedHardcore"):
                    new_ach["dateEarnedHardcore"] = hardcore_date
                    changed = True
                if not new_ach.get("dateEarned"):
                    new_ach["dateEarned"] = first_date
                    changed = True
            new_achievements.append(new_ach)

        if not changed:
            return payload

        self._sort_achievements(new_achievements)
        num_awarded = sum(1 for ach in new_achievements if ach.get("dateEarned") or ach.get("dateEarnedHardcore"))
        num_awarded_hardcore = sum(1 for ach in new_achievements if ach.get("dateEarnedHardcore"))
        total_achievements = to_int(payload.get("numAchievements"), len(new_achievements))

        new_payload = dict(payload)
        new_payload["achievements"] = new_achievements
        new_payload["numAwardedToUser"] = num_awarded
        new_payload["numAwardedToUserHardcore"] = num_awarded_hardcore
        new_payload["highestAwardKind"] = self.highest_award_from_counts(num_awarded, num_awarded_hardcore, total_achievements)
        new_payload["userCompletion"] = format_completion_percent(num_awarded, total_achievements)
        new_payload["userCompletionHardcore"] = format_completion_percent(num_awarded_hardcore, total_achievements)
        return new_payload

    def empty_game_payload(self):
        return {
            "gameId": None,
            "title": None,
            "consoleName": None,
            "consoleId": None,
            "status": "No current or last-played game was returned.",
            "numAchievements": 0,
            "numAwardedToUser": 0,
            "numAwardedToUserHardcore": 0,
            "highestAwardKind": None,
            "userCompletion": None,
            "userCompletionHardcore": None,
            "achievements": [],
        }

    def _build_meta(self, game_id, recent_unlock_marker, refreshed_at=None):
        return {
            "gameId": norm_game_id(game_id),
            "recentUnlockMarker": recent_unlock_marker,
            "refreshFinishedAt": int(time.time()) if refreshed_at is None else refreshed_at,
        }

    def _downloaded_at(self, wrapper) -> int:
        meta = wrapper.get("meta") or {}
        return to_int(meta.get("refreshFinishedAt"), 0)

    def get_recent_unlock_history(self, username: str, web_api_key: str, game_id, minutes: int = 10080) -> dict:
        game_id = norm_game_id(game_id)
        if game_id is None:
            return {
                "gameId": None,
                "minutes": minutes,
                "count": 0,
                "results": [],
                "refreshedAt": int(time.time()),
            }

        recent = self._ra.get_recent_achievements(username, web_api_key, minutes)
        recent_same_game = self._recent_items_for_game(recent, game_id)

        rows_by_id = {}
        for item in recent_same_game:
            achievement_id = to_int(item.get("AchievementID", item.get("achievementId")), 0)
            if achievement_id <= 0:
                continue

            unlock_date = str(item.get("Date", item.get("date")) or "").strip()
            hardcore = self._recent_item_hardcore(item)
            row = {
                "achievementId": achievement_id,
                "dateEarned": unlock_date,
                "hardcore": hardcore,
            }

            current = rows_by_id.get(achievement_id)
            if current is None:
                rows_by_id[achievement_id] = row
                continue

            current_date = str(current.get("dateEarned") or "")
            if unlock_date > current_date:
                rows_by_id[achievement_id] = row
            elif unlock_date == current_date and hardcore and not bool(current.get("hardcore")):
                rows_by_id[achievement_id] = row

        rows = list(rows_by_id.values())
        rows.sort(
            key=lambda row: (
                str(row.get("dateEarned") or ""),
                int(row.get("achievementId") or 0),
            ),
            reverse=True,
        )

        return {
            "gameId": game_id,
            "minutes": minutes,
            "count": len(rows),
            "results": rows,
            "refreshedAt": int(time.time()),
        }

    @staticmethod
    def _rich_presence(profile) -> str | None:
        return str(profile.get("RichPresenceMsg", profile.get("richPresenceMsg")) or "").strip() or None

    def _account_moved(self, account_key: str) -> bool:
        return str(self._settings_store.load_config().get("activeUlid") or "") != account_key

    def check_current_game(self, username: str, web_api_key: str, unlock_lookback_minutes: int, auto_refresh: bool,
                           *, account_key: str, tracked_dir: Path, sets_of, learn_console, knows, settle) -> dict:
        cached_wrapper = self._cache_store.load_payload()
        cached = cached_wrapper.get("payload")
        cached_meta = cached_wrapper.get("meta", {})
        cached_game_id = norm_game_id(cached_meta.get("gameId"))

        try:
            profile = self._ra.get_user_profile(username, web_api_key)
            reported = norm_game_id(profile.get("LastGameID", profile.get("lastGameId")))
            answer = self.base_set(reported, cached_game_id, sets_of)
            current_game_id = settle(answer, cached_game_id, reported)
            if is_non_ra_game(current_game_id):
                return {}
            rich_presence = self._rich_presence(profile)

            same_game = bool(cached) and (current_game_id == cached_game_id)
            changed = not same_game
            payload = cached

            if same_game:
                learn_console(to_int(cached.get("consoleId"), 0), current_game_id, "list")

            if same_game and (self._cache_store.is_payload_stale_for_full_refresh(cached_meta) or "consoleId" not in cached):
                return {
                    "needsSettings": False,
                    "payload": payload,
                    "sameGame": False,
                    "changed": True,
                    "currentGameId": current_game_id,
                    "cachedGameId": cached_game_id,
                    "richPresence": rich_presence,
                }

            moved_sets = []
            other_rows = []
            unlocks_placed = False
            if same_game and auto_refresh:
                data_at = int(time.time())
                recent = self._ra.get_recent_achievements(username, web_api_key, unlock_lookback_minutes)
                self._learn_unknown_sets(recent, cached, learn_console, knows)
                try:
                    moved_sets = self._moved_sets(account_key, current_game_id, recent, sets_of)
                    other_rows = self._rows_off_strip(account_key, current_game_id, recent, sets_of)
                except Exception as e:
                    decky.logger.warning("live sets: couldn't read the sets of %s (%s)", current_game_id, e)
                recent_same_game = self._recent_items_for_game(recent, current_game_id)
                latest_recent_same_game = self._find_latest_unlock_for_game(recent_same_game, current_game_id)
                current_recent_marker = self._marker_from_item(latest_recent_same_game)
                cached_recent_marker = cached_meta.get("recentUnlockMarker")
                changed = current_recent_marker != cached_recent_marker

                if changed:
                    with self._cache_store.payload_lock():
                        fresh_wrapper = self._cache_store.load_payload()
                        fresh_cached = fresh_wrapper.get("payload")
                        if self._account_moved(account_key):
                            return {
                                "needsSettings": False,
                                "payload": fresh_cached,
                                "sameGame": False,
                                "changed": False,
                                "currentGameId": None,
                                "cachedGameId": cached_game_id,
                            }
                        payload = self._patch_recent_unlocks_into_payload(fresh_cached, recent_same_game)
                        unlocks_placed = payload is not fresh_cached
                        cleanup = self._settings_store.cleanup_tracked_against_payload(payload, tracked_dir=tracked_dir)
                        self._cache_store.save_payload(payload, self._build_meta(current_game_id, current_recent_marker,
                                                                                 self._downloaded_at(fresh_wrapper)))
                    self._emit_tracked_unlock_notifications(payload, cleanup.get("removedIds"))
                    self._nudge_tracked_sets_monitor(
                        current_game_id, fresh_cached, account_key, data_at, "unlock", recent_same_game,
                    )
                    self._nudge_milestones(cleanup.get("removedIds"), payload, account_key, recent)

            return {
                "needsSettings": False,
                "payload": payload,
                "sameGame": same_game,
                "changed": changed,
                "currentGameId": current_game_id,
                "cachedGameId": cached_game_id,
                "richPresence": rich_presence,
                "movedSets": moved_sets,
                "otherGameRows": other_rows,
                "unlocksPlaced": unlocks_placed,
            }
        except Exception as e:
            return {
                "needsSettings": False,
                "error": frontend_error("Couldn't check your current game right now.", e),
                "payload": cached,
                "sameGame": False,
                "changed": False,
                "currentGameId": None,
                "cachedGameId": cached_game_id,
            }

    def refresh_current_game(self, username: str, web_api_key: str, unlock_lookback_minutes: int, force: bool = False,
                             *, account_key: str, tracked_dir: Path, sets_of, learn_console, knows,
                             drop_vanished, settle) -> dict:
        cached_wrapper = self._cache_store.load_payload()
        cached = cached_wrapper.get("payload")
        cached_meta = cached_wrapper.get("meta", {})

        try:
            profile = self._ra.get_user_profile(username, web_api_key)
            cached_game_id = norm_game_id(cached_meta.get("gameId"))
            reported = norm_game_id(profile.get("LastGameID", profile.get("lastGameId")))
            answer = self.base_set(reported, cached_game_id, sets_of)
            current_game_id = settle(answer, cached_game_id, reported)
            if is_non_ra_game(current_game_id):
                return {}
            rich_presence = self._rich_presence(profile)

            game = None
            if current_game_id and current_game_id != cached_game_id:
                data_at = int(time.time())
                game = self._ra.get_game_info_and_user_progress(username, current_game_id, web_api_key)
                why = "subset" if split_title((game or {}).get("Title"))[1] is not None else "list"
                if learn_console(to_int((game or {}).get("ConsoleID"), 0), current_game_id, why):
                    base = self.base_set(current_game_id, cached_game_id, sets_of)
                    if base != current_game_id:
                        decky.logger.info("live sets: %s is a subset of %s", current_game_id, base)
                        current_game_id = base
                        game = None

            if not force and cached and current_game_id is not None and current_game_id == cached_game_id:
                data_at = int(time.time())
                recent = self._ra.get_recent_achievements(username, web_api_key, unlock_lookback_minutes)
                recent_same_game = self._recent_items_for_game(recent, current_game_id)
                latest_recent_same_game = self._find_latest_unlock_for_game(recent_same_game, current_game_id)
                current_recent_marker = self._marker_from_item(latest_recent_same_game)
                cached_recent_marker = cached_meta.get("recentUnlockMarker")
                self._learn_unknown_sets(recent, cached, learn_console, knows)

                if current_recent_marker == cached_recent_marker:
                    return {"payload": cached, "changed": False, "richPresence": rich_presence}

                with self._cache_store.payload_lock():
                    fresh_wrapper = self._cache_store.load_payload()
                    fresh_cached = fresh_wrapper.get("payload")
                    if self._account_moved(account_key):
                        return {"payload": fresh_cached, "changed": False}
                    patched_payload = self._patch_recent_unlocks_into_payload(fresh_cached, recent_same_game)
                    cleanup = self._settings_store.cleanup_tracked_against_payload(patched_payload, tracked_dir=tracked_dir)
                    self._cache_store.save_payload(patched_payload, self._build_meta(current_game_id, current_recent_marker,
                                                                                     self._downloaded_at(fresh_wrapper)))
                self._emit_tracked_unlock_notifications(patched_payload, cleanup.get("removedIds"))
                self._nudge_tracked_sets_monitor(
                    current_game_id, fresh_cached, account_key, data_at, "unlock", recent_same_game,
                )
                self._nudge_milestones(cleanup.get("removedIds"), patched_payload, account_key, recent)
                return {"payload": patched_payload, "changed": True, "richPresence": rich_presence,
                        "unlocksPlaced": patched_payload is not fresh_cached}

            recent = None
            if cached_game_id is not None and cached_game_id != current_game_id:
                self._cache_store.clear_pending_game_ticker_event()
                self.forget_memories_seed()
                if cached:
                    recent = self._ra.get_recent_achievements(username, web_api_key, unlock_lookback_minutes)
                    self._settle_previous_game(cached, cached_game_id, recent, account_key=account_key,
                                               tracked_dir=tracked_dir)

            if not current_game_id:
                payload = self.empty_game_payload()
                with self._cache_store.payload_lock():
                    if self._account_moved(account_key):
                        return {"payload": self._cache_store.load_payload().get("payload"), "changed": False}
                    self._cache_store.save_payload(payload, self._build_meta(None, None))
                return {"payload": payload, "changed": True}

            if game is None:
                data_at = int(time.time())
                game = self._ra.get_game_info_and_user_progress(username, current_game_id, web_api_key)
            payload = self.normalize_game_payload(game, fallback_game_id=current_game_id)
            if self.complete_achievement_list(game, current_game_id):
                drop_vanished(current_game_id, payload, data_at)
            if current_game_id == cached_game_id:
                learn_console(to_int(payload.get("consoleId"), 0), current_game_id, "list")

            if recent is None:
                recent = self._ra.get_recent_achievements(username, web_api_key, unlock_lookback_minutes)
            self._learn_unknown_sets(recent, payload, learn_console, knows)
            latest_recent_same_game = self._find_latest_unlock_for_game(recent, current_game_id)
            current_recent_marker = self._marker_from_item(latest_recent_same_game)

            payload = self._patch_recent_unlocks_into_payload(payload, self._recent_items_for_game(recent, current_game_id))
            with self._cache_store.payload_lock():
                if self._account_moved(account_key):
                    return {"payload": self._cache_store.load_payload().get("payload"), "changed": False}
                cleanup = self._settings_store.cleanup_tracked_against_payload(payload, tracked_dir=tracked_dir)
                self._cache_store.save_payload(payload, self._build_meta(payload["gameId"], current_recent_marker))
            self._emit_tracked_unlock_notifications(payload, cleanup.get("removedIds"))
            self._nudge_tracked_sets_monitor(current_game_id, payload, account_key, data_at, "full")
            if self._milestones_service is not None and cached_game_id is not None and current_game_id != cached_game_id:
                self._milestones_service.record_event("game_loaded")
            self._nudge_milestones(cleanup.get("removedIds"), payload, account_key, recent)

            other_rows = []
            left_sets = []
            try:
                if cached_game_id is not None and cached_game_id != current_game_id:
                    left_sets = self._moved_sets(account_key, cached_game_id, recent, sets_of)
                placing = {set_id for set_id, _marker, _items in left_sets}
                for moved in self._moved_sets(account_key, current_game_id, recent, sets_of):
                    if moved[0] not in placing:
                        left_sets.append(moved)
                left = {set_id for set_id, _marker, _items in left_sets}
                other_rows = [row for row in self._rows_off_strip(account_key, current_game_id, recent, sets_of)
                              if row[0] not in left]
            except Exception as e:
                decky.logger.warning("live sets: couldn't read the sets of %s (%s)", current_game_id, e)
            return {"payload": payload, "changed": True, "richPresence": rich_presence, "fullRefresh": True,
                    "gameChanged": current_game_id != cached_game_id, "movedSets": left_sets,
                    "otherGameRows": other_rows}
        except Exception as e:
            return {
                "needsSettings": False,
                "error": frontend_error("Couldn't refresh your achievements right now.", e),
                "payload": cached,
                "changed": False,
            }

    def _settle_previous_game(self, cached, game_id, recent, *, account_key, tracked_dir):
        items = self._recent_items_for_game(recent, game_id)
        if not items:
            return
        data_at = int(time.time())
        with self._cache_store.payload_lock():
            if self._account_moved(account_key):
                return
            patched = self._patch_recent_unlocks_into_payload(cached, items)
            if patched is cached:
                return
            cleanup = self._settings_store.cleanup_tracked_against_payload(patched, tracked_dir=tracked_dir)
        decky.logger.info("game switch: game %s settled from %d recent unlock(s) before leaving it, %d untracked",
                          game_id, len(items), len(cleanup.get("removedIds") or []))
        self._emit_tracked_unlock_notifications(patched, cleanup.get("removedIds"))
        self._nudge_tracked_sets_monitor(game_id, cached, account_key, data_at, "unlock", items)
        self._nudge_milestones(cleanup.get("removedIds"), patched, account_key, recent)

    def clear_current_game(self) -> dict:
        payload = self.empty_game_payload()
        with self._cache_store.payload_lock():
            self._cache_store.save_payload(payload, self._build_meta(None, None))
            self._cache_store.save_current_game(None)
        return {"payload": payload}
