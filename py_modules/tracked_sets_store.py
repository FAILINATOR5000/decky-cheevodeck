from pathlib import Path

import threading
import time
import uuid

from settings_store import _NOTE_COLOR_OPTIONS
from utils import (
    ensure_dir,
    is_newer_schema,
    is_ra_game,
    load_json_file,
    norm_game_id,
    read_store_file,
    refuse_newer_file,
    refuses_newer_schema,
    report_newer_schema,
    save_json_file,
    to_int,
)


SET_NAME_MAX_LEN = 60
GAME_NOTE_MAX_LEN = 2000

GAME_TITLE_MAX_LEN = 200

CONSOLE_NAME_MAX_LEN = 60

MAX_SETS = 500
MAX_GAMES_PER_SET = 500

GAME_SORT_OPTIONS = ("manual", "recent", "oldest")
DEFAULT_GAME_SORT = "manual"

AWARD_KINDS = ("mastered", "completed", "beaten-hardcore", "beaten-softcore")

GAME_FILTER_OPTIONS = ("all", "completed", "incomplete")
DEFAULT_GAME_FILTER = "all"

VIEW_MODE_OPTIONS = ("all", "system", "systemYear", "retroHistory", "retroHistoryAlpha")
DEFAULT_VIEW_MODE = "system"

ORDER_FIELD_BY_VIEW = {
    "all": "manualOrder",
    "system": "systemOrder",
    "systemYear": "systemYearOrder",
    "retroHistory": "retroOrder",
    "retroHistoryAlpha": "retroAlphaOrder",
}

CURRENT_SCHEMA_VERSION = 1

CLOCK_SKEW_SECONDS = 300

LAG_GRACE_SECONDS = 600


class TrackedSetsStore:
    """Whole-game completion goals, grouped into user-created sets.

    Storage layout: one user-level file, ``<base_dir>/tracked_sets.json``,
    holding every set and the game cards inside each. Metadata only, with no
    images: the box art comes from the existing image cache keyed on the RA
    image URL. The file is small and loads in one read.

    One file rather than one per set, because a set is an in-file key rather
    than something that needs its own atomic write surface. The page only ever
    renders one set's cards at a time, so one file never turns into painting a
    thousand cards; that is a render choice handled on the frontend rather than
    a storage problem. Keeping it one file means a reorder or a completion
    check is a single atomic read-modify-write.

    Threading: a single master lock guards the whole read-modify-write. Unlike
    the notes store there is no per-game lock dict, because there is only one
    file. Same threading.Lock rather than asyncio.Lock reasoning as the notes
    store: the auto-check path and the RPC handlers can come from different
    places and have to serialize against each other cleanly.
    """

    def __init__(self, *, base_dir: Path):
        self._base_dir = base_dir
        self._lock = threading.Lock()
        ensure_dir(self._base_dir)

    def repoint(self, base_dir: Path) -> None:
        with self._lock:
            self._base_dir = base_dir
            ensure_dir(self._base_dir)

    def _path(self) -> Path:
        return self._base_dir / "tracked_sets.json"

    def _load_raw(self) -> dict:
        raw = load_json_file(self._path(), {})
        if not isinstance(raw, dict):
            return self._empty_file()

        if is_newer_schema(raw, CURRENT_SCHEMA_VERSION):
            report_newer_schema(self._path())
            return self._empty_file()

        schema = to_int(raw.get("schemaVersion", 0), 0)
        if schema != CURRENT_SCHEMA_VERSION:
            return self._empty_file()

        return self._normalize_file(raw)

    def _save_raw(self, data: dict) -> None:
        refuse_newer_file(self._path(), CURRENT_SCHEMA_VERSION)
        save_json_file(self._path(), data, compact=True)

    def _empty_file(self) -> dict:
        return {
            "schemaVersion": CURRENT_SCHEMA_VERSION,
            "sets": [],
        }

    def _clean_name(self, raw) -> str:
        if not isinstance(raw, str):
            return ""
        return raw.strip()[:SET_NAME_MAX_LEN]

    def _clean_title(self, raw) -> str:
        if not isinstance(raw, str):
            return ""
        return raw.strip()[:GAME_TITLE_MAX_LEN]

    def _clean_note(self, raw) -> str:
        if not isinstance(raw, str):
            return ""
        return raw.strip()[:GAME_NOTE_MAX_LEN]

    def _clean_console_name(self, raw) -> str:
        if not isinstance(raw, str):
            return ""
        return raw.strip()[:CONSOLE_NAME_MAX_LEN]

    def _clean_color(self, raw) -> str:
        if raw in _NOTE_COLOR_OPTIONS:
            return raw
        return "default"

    def _clean_game_sort(self, raw) -> str:
        if raw in GAME_SORT_OPTIONS:
            return raw
        return DEFAULT_GAME_SORT

    def _clean_game_filter(self, raw) -> str:
        if raw in GAME_FILTER_OPTIONS:
            return raw
        return DEFAULT_GAME_FILTER

    def _clean_view_mode(self, raw) -> str:
        if raw in VIEW_MODE_OPTIONS:
            return raw
        return DEFAULT_VIEW_MODE

    def _opt_timestamp(self, raw):
        if raw is None:
            return None
        coerced = to_int(raw, 0)
        return coerced or None

    def _opt_count(self, raw):
        if raw is None:
            return None
        return to_int(raw, 0)

    def _opt_award(self, raw):
        if not isinstance(raw, str):
            return None
        token = raw.strip().lower()
        if token in AWARD_KINDS:
            return token
        return None

    def _normalize_game(self, raw):
        if not isinstance(raw, dict):
            return None

        game_id = norm_game_id(raw.get("gameId"))
        if game_id is None:
            return None

        return {
            "gameId": game_id,
            "title": self._clean_title(raw.get("title")),
            "imageIcon": raw.get("imageIcon") if isinstance(raw.get("imageIcon"), str) else "",
            "consoleName": self._clean_console_name(raw.get("consoleName")),
            "note": self._clean_note(raw.get("note")),
            "color": self._clean_color(raw.get("color")),
            "manualOrder": to_int(raw.get("manualOrder"), 0),
            "systemOrder": to_int(raw.get("systemOrder"), 0),
            "systemYearOrder": to_int(raw.get("systemYearOrder"), 0),
            "retroOrder": to_int(raw.get("retroOrder"), 0),
            "retroAlphaOrder": to_int(raw.get("retroAlphaOrder"), 0),
            "numAwarded": self._opt_count(raw.get("numAwarded")),
            "maxPossible": self._opt_count(raw.get("maxPossible")),
            "highestAward": self._opt_award(raw.get("highestAward")),
            "lastCheckedAt": self._opt_timestamp(raw.get("lastCheckedAt")),
        }

    def _repack_orders(self, games) -> None:
        for field in ("systemOrder", "systemYearOrder", "retroOrder", "retroAlphaOrder", "manualOrder"):
            games.sort(key=lambda g, f=field: g[f])
            for index, game in enumerate(games):
                game[field] = index

    def _normalize_set(self, raw):
        if not isinstance(raw, dict):
            return None

        set_id = raw.get("id")
        if not isinstance(set_id, str) or not set_id:
            return None

        games = []
        for raw_game in raw.get("games", []) or []:
            cleaned = self._normalize_game(raw_game)
            if cleaned is not None:
                games.append(cleaned)
            if len(games) >= MAX_GAMES_PER_SET:
                break

        games.sort(key=lambda g: g["manualOrder"])
        self._repack_orders(games)

        return {
            "id": set_id,
            "name": self._clean_name(raw.get("name")),
            "color": self._clean_color(raw.get("color")),
            "manualOrder": to_int(raw.get("manualOrder"), 0),
            "gameSort": self._clean_game_sort(raw.get("gameSort")),
            "gameFilter": self._clean_game_filter(raw.get("gameFilter")),
            "viewMode": self._clean_view_mode(raw.get("viewMode")),
            "lastOpenedAt": self._opt_timestamp(raw.get("lastOpenedAt")),
            "games": games,
        }

    def _normalize_file(self, raw: dict) -> dict:
        sets = []
        for raw_set in raw.get("sets", []) or []:
            cleaned = self._normalize_set(raw_set)
            if cleaned is not None:
                sets.append(cleaned)
            if len(sets) >= MAX_SETS:
                break

        sets.sort(key=lambda s: s["manualOrder"])
        for index, item in enumerate(sets):
            item["manualOrder"] = index

        return {
            "schemaVersion": CURRENT_SCHEMA_VERSION,
            "sets": sets,
        }

    def _new_set_id(self) -> str:
        return f"set_{uuid.uuid4().hex}"

    def _find_set(self, data: dict, set_id: str):
        for item in data["sets"]:
            if item["id"] == set_id:
                return item
        return None

    def load_all(self) -> dict:
        with self._lock:
            data = self._load_raw()
        return data

    @refuses_newer_schema
    def create_set(self, name) -> dict:
        cleaned = self._clean_name(name)
        if not cleaned:
            return {"ok": False, "error": "empty_name"}

        with self._lock:
            data = self._load_raw()
            if len(data["sets"]) >= MAX_SETS:
                return {"ok": False, "error": "too_many_sets"}

            new_set = {
                "id": self._new_set_id(),
                "name": cleaned,
                "color": "default",
                "manualOrder": len(data["sets"]),
                "gameSort": DEFAULT_GAME_SORT,
                "gameFilter": DEFAULT_GAME_FILTER,
                "viewMode": DEFAULT_VIEW_MODE,
                "lastOpenedAt": int(time.time()),
                "games": [],
            }
            data["sets"].append(new_set)
            self._save_raw(data)

        return {"ok": True, "set": new_set}

    @refuses_newer_schema
    def rename_set(self, set_id: str, name) -> dict:
        if not isinstance(set_id, str) or not set_id:
            return {"ok": False, "error": "invalid_set_id"}

        cleaned = self._clean_name(name)
        if not cleaned:
            return {"ok": False, "error": "empty_name"}

        with self._lock:
            data = self._load_raw()
            target = self._find_set(data, set_id)
            if target is None:
                return {"ok": False, "error": "not_found"}

            target["name"] = cleaned
            self._save_raw(data)

        return {"ok": True, "set": target}

    @refuses_newer_schema
    def set_game_sort(self, set_id: str, sort) -> dict:
        if not isinstance(set_id, str) or not set_id:
            return {"ok": False, "error": "invalid_set_id"}

        with self._lock:
            data = self._load_raw()
            target = self._find_set(data, set_id)
            if target is None:
                return {"ok": False, "error": "not_found"}

            target["gameSort"] = self._clean_game_sort(sort)
            self._save_raw(data)

        return {"ok": True, "set": target}

    @refuses_newer_schema
    def set_game_filter(self, set_id: str, game_filter) -> dict:
        if not isinstance(set_id, str) or not set_id:
            return {"ok": False, "error": "invalid_set_id"}

        with self._lock:
            data = self._load_raw()
            target = self._find_set(data, set_id)
            if target is None:
                return {"ok": False, "error": "not_found"}

            target["gameFilter"] = self._clean_game_filter(game_filter)
            self._save_raw(data)

        return {"ok": True, "set": target}

    @refuses_newer_schema
    def set_view_mode(self, set_id: str, mode) -> dict:
        if not isinstance(set_id, str) or not set_id:
            return {"ok": False, "error": "invalid_set_id"}

        with self._lock:
            data = self._load_raw()
            target = self._find_set(data, set_id)
            if target is None:
                return {"ok": False, "error": "not_found"}

            target["viewMode"] = self._clean_view_mode(mode)
            self._save_raw(data)

        return {"ok": True, "set": target}

    @refuses_newer_schema
    def touch_opened(self, set_id: str) -> dict:
        if not isinstance(set_id, str) or not set_id:
            return {"ok": False, "error": "invalid_set_id"}

        with self._lock:
            data = self._load_raw()
            target = self._find_set(data, set_id)
            if target is None:
                return {"ok": False, "error": "not_found"}

            target["lastOpenedAt"] = int(time.time())
            self._save_raw(data)

        return {"ok": True, "set": target}

    @refuses_newer_schema
    def delete_set(self, set_id: str) -> dict:
        if not isinstance(set_id, str) or not set_id:
            return {"ok": False, "error": "invalid_set_id"}

        with self._lock:
            data = self._load_raw()
            before = len(data["sets"])
            data["sets"] = [s for s in data["sets"] if s["id"] != set_id]
            if len(data["sets"]) == before:
                return {"ok": False, "error": "not_found"}

            for index, item in enumerate(data["sets"]):
                item["manualOrder"] = index
            self._save_raw(data)

        return {"ok": True}

    @refuses_newer_schema
    def add_game(self, set_id: str, game) -> dict:
        if not isinstance(set_id, str) or not set_id:
            return {"ok": False, "error": "invalid_set_id"}
        if not isinstance(game, dict):
            return {"ok": False, "error": "invalid_game"}

        game_id = norm_game_id(game.get("gameId"))
        if not is_ra_game(game_id):
            return {"ok": False, "error": "invalid_game_id"}

        with self._lock:
            data = self._load_raw()
            target = self._find_set(data, set_id)
            if target is None:
                return {"ok": False, "error": "not_found"}

            if len(target["games"]) >= MAX_GAMES_PER_SET:
                return {"ok": False, "error": "set_full"}

            for existing in target["games"]:
                if existing["gameId"] == game_id:
                    return {"ok": True, "set": target, "alreadyPresent": True}

            card = self._normalize_game({
                "gameId": game_id,
                "title": game.get("title"),
                "imageIcon": game.get("imageIcon"),
                "consoleName": game.get("consoleName"),
                "note": "",
                "color": "default",
                "manualOrder": len(target["games"]),
                "systemOrder": len(target["games"]),
                "systemYearOrder": len(target["games"]),
                "retroOrder": len(target["games"]),
                "retroAlphaOrder": len(target["games"]),
                "numAwarded": None,
                "maxPossible": game.get("maxPossible"),
                "highestAward": None,
                "lastCheckedAt": None,
            })
            target["games"].append(card)
            self._save_raw(data)

        return {"ok": True, "set": target}

    @refuses_newer_schema
    def remove_game(self, set_id: str, game_id) -> dict:
        if not isinstance(set_id, str) or not set_id:
            return {"ok": False, "error": "invalid_set_id"}

        normalized = norm_game_id(game_id)
        if normalized is None:
            return {"ok": False, "error": "invalid_game_id"}

        with self._lock:
            data = self._load_raw()
            target = self._find_set(data, set_id)
            if target is None:
                return {"ok": False, "error": "not_found"}

            before = len(target["games"])
            target["games"] = [g for g in target["games"] if g["gameId"] != normalized]
            if len(target["games"]) == before:
                return {"ok": False, "error": "game_not_found"}

            self._repack_orders(target["games"])
            self._save_raw(data)

        return {"ok": True, "set": target}

    def set_aside_game(self, base: Path, game_id: int) -> str:
        path = base / "tracked_sets.json"
        aside = base / "set_aside" / "tracked_sets" / f"{game_id}.json"
        with self._lock:
            found, raw = read_store_file(path)
            if found == "missing":
                return "none"
            if found != "ok":
                return "stuck"
            data = self._normalize_file(raw)
            live = {}
            for target in data["sets"]:
                for game in target["games"]:
                    if game["gameId"] == game_id:
                        live[target["id"]] = game
            if not live:
                return "none"

            found, raw = read_store_file(aside)
            if found not in ("ok", "missing"):
                return "stuck"
            cards = self._aside_cards(raw, game_id) if found == "ok" else {}
            for set_id, game in live.items():
                cards[set_id] = self._keep_note(game, cards.get(set_id))
            self._save_aside(aside, cards)

            for target in data["sets"]:
                if target["id"] in live:
                    target["games"] = [game for game in target["games"] if game["gameId"] != game_id]
                    self._repack_orders(target["games"])
            save_json_file(path, data, compact=True)
        return "ok"

    def put_back_game(self, base: Path, game_id: int) -> str:
        path = base / "tracked_sets.json"
        aside = base / "set_aside" / "tracked_sets" / f"{game_id}.json"
        with self._lock:
            found, raw = read_store_file(aside)
            if found == "missing":
                return "none"
            if found != "ok":
                return "stuck"
            cards = self._aside_cards(raw, game_id)

            found, raw = read_store_file(path)
            if found not in ("ok", "missing"):
                return "stuck"
            data = self._normalize_file(raw or {})
            changed = False
            waiting = {}
            for set_id, card in cards.items():
                target = self._find_set(data, set_id)
                if target is None:
                    continue
                games = target["games"]
                held = next((game for game in games if game["gameId"] == game_id), None)
                if held is not None:
                    kept = self._keep_note(held, card)
                    if kept != held:
                        games[games.index(held)] = kept
                        changed = True
                    continue
                if len(games) >= MAX_GAMES_PER_SET:
                    waiting[set_id] = card
                    continue
                for field in set(ORDER_FIELD_BY_VIEW.values()):
                    for game in games:
                        if game[field] >= card[field]:
                            game[field] += 1
                games.append(card)
                self._repack_orders(games)
                changed = True
            if changed:
                save_json_file(path, data, compact=True)
            if waiting:
                if waiting != cards:
                    self._save_aside(aside, waiting)
                return "stuck"
            aside.unlink()
        return "ok"

    def _save_aside(self, path: Path, cards: dict) -> None:
        save_json_file(path, {
            "schemaVersion": CURRENT_SCHEMA_VERSION,
            "cards": [{"setId": set_id, "game": game} for set_id, game in cards.items()],
        }, compact=True)

    def _aside_cards(self, raw: dict, game_id: int) -> dict:
        cards = {}
        rows = raw.get("cards")
        for row in rows if isinstance(rows, list) else ():
            game = self._normalize_game(row.get("game")) if isinstance(row, dict) else None
            if game is not None and game["gameId"] == game_id and isinstance(row.get("setId"), str):
                cards[row["setId"]] = game
        return cards

    def _keep_note(self, game: dict, card) -> dict:
        if card is None or game["note"]:
            return game
        return {**game, "note": card["note"], "color": card["color"]}

    @refuses_newer_schema
    def update_game_note(self, set_id: str, game_id, note, color) -> dict:
        if not isinstance(set_id, str) or not set_id:
            return {"ok": False, "error": "invalid_set_id"}

        normalized = norm_game_id(game_id)
        if normalized is None:
            return {"ok": False, "error": "invalid_game_id"}

        with self._lock:
            data = self._load_raw()
            target = self._find_set(data, set_id)
            if target is None:
                return {"ok": False, "error": "not_found"}

            card = None
            for game in target["games"]:
                if game["gameId"] == normalized:
                    card = game
                    break
            if card is None:
                return {"ok": False, "error": "game_not_found"}

            card["note"] = self._clean_note(note)
            card["color"] = self._clean_color(color)
            self._save_raw(data)

        return {"ok": True, "set": target}

    @refuses_newer_schema
    def reorder_games(self, set_id: str, ordered_ids, order: str = "all") -> dict:
        if not isinstance(set_id, str) or not set_id:
            return {"ok": False, "error": "invalid_set_id"}
        if not isinstance(ordered_ids, list):
            return {"ok": False, "error": "invalid_order"}

        field = ORDER_FIELD_BY_VIEW.get(order, "manualOrder")

        with self._lock:
            data = self._load_raw()
            target = self._find_set(data, set_id)
            if target is None:
                return {"ok": False, "error": "not_found"}

            by_id = {}
            for game in target["games"]:
                by_id[game["gameId"]] = game

            new_order = []
            seen = set()
            for raw_id in ordered_ids:
                normalized = norm_game_id(raw_id)
                if normalized is None or normalized in seen:
                    continue
                game = by_id.get(normalized)
                if game is None:
                    continue
                seen.add(normalized)
                new_order.append(game)

            leftovers = [g for g in target["games"] if g["gameId"] not in seen]
            leftovers.sort(key=lambda g: g[field])
            new_order.extend(leftovers)

            for index, game in enumerate(new_order):
                game[field] = index
            target["games"].sort(key=lambda g: g["manualOrder"])
            self._save_raw(data)

        return {"ok": True, "set": target}

    def _trusted_stamp(self, card, now):
        stamp = card.get("lastCheckedAt")
        if stamp is None or stamp > now + CLOCK_SKEW_SECONDS:
            return None
        return stamp

    def _write_counts_onto_set(self, target, results, as_of, complete, honor_lag_grace, now) -> bool:
        changed = False
        for card in target["games"]:
            stamp = self._trusted_stamp(card, now)
            if stamp is not None and stamp > as_of:
                continue

            entry = results.get(str(card["gameId"]))
            if isinstance(entry, dict):
                awarded = to_int(entry.get("numAwarded"), 0)
                max_possible = to_int(entry.get("maxPossible"), 0)
                award = self._opt_award(entry.get("highestAward"))
                title = self._clean_title(entry.get("title"))
            elif complete:
                awarded = 0
                max_possible = 0
                award = None
                title = ""
            else:
                continue

            if (
                honor_lag_grace
                and stamp is not None
                and as_of - stamp <= LAG_GRACE_SECONDS
                and card["numAwarded"] is not None
                and awarded < card["numAwarded"]
            ):
                continue

            before = (card["numAwarded"], card["maxPossible"], card["highestAward"], card["lastCheckedAt"], card["title"])
            card["numAwarded"] = awarded
            if len(title) > len(card["title"]) and title.startswith(card["title"]):
                card["title"] = title
            if max_possible > 0:
                card["maxPossible"] = max_possible
            card["highestAward"] = award
            card["lastCheckedAt"] = as_of
            if (card["numAwarded"], card["maxPossible"], card["highestAward"], card["lastCheckedAt"], card["title"]) != before:
                changed = True
        return changed

    def _write_game_counts(self, card, counts, data_at, now) -> bool:
        stamp = self._trusted_stamp(card, now)
        if stamp is not None and stamp > data_at:
            return False
        before = (card["numAwarded"], card["maxPossible"], card["highestAward"], card["lastCheckedAt"])
        card["numAwarded"] = to_int(counts.get("numAwarded"), 0)
        max_possible = to_int(counts.get("maxPossible"), 0)
        if max_possible > 0:
            card["maxPossible"] = max_possible
        award = self._opt_award(counts.get("highestAward"))
        if award in ("mastered", "completed"):
            card["highestAward"] = award
        elif card["highestAward"] in ("mastered", "completed"):
            card["highestAward"] = None
        card["lastCheckedAt"] = data_at
        return (card["numAwarded"], card["maxPossible"], card["highestAward"], card["lastCheckedAt"]) != before

    def _add_unlocks(self, card, candidates, now):
        if card["numAwarded"] is None:
            return False, False
        stamp = self._trusted_stamp(card, now)
        if stamp is None:
            return False, False
        earliest = {}
        for achievement_id, epoch in candidates:
            key = str(achievement_id)
            epoch = to_int(epoch, 0)
            if key not in earliest or epoch < earliest[key]:
                earliest[key] = epoch
        counted = [epoch for epoch in earliest.values() if epoch > stamp]
        if not counted:
            return False, False
        card["numAwarded"] += len(counted)
        card["lastCheckedAt"] = min(max(counted), now)
        max_possible = card["maxPossible"]
        return True, max_possible is not None and max_possible > 0 and card["numAwarded"] >= max_possible

    def _is_set_completed(self, target) -> bool:
        awarded = 0
        possible = 0
        any_checked = False
        for card in target["games"]:
            num = card.get("numAwarded")
            if num is not None:
                any_checked = True
                awarded += to_int(num, 0)
            max_possible = card.get("maxPossible")
            if max_possible is not None and to_int(max_possible, 0) > 0:
                possible += to_int(max_possible, 0)
        return any_checked and possible > 0 and awarded >= possible

    @refuses_newer_schema
    def apply_completion(self, results, *, as_of, complete, set_id=None, honor_lag_grace=True) -> dict:
        if not isinstance(results, dict):
            return {"ok": False, "error": "invalid_results", "completedSets": []}
        if set_id is not None and (not isinstance(set_id, str) or not set_id):
            return {"ok": False, "error": "invalid_set_id", "completedSets": []}

        as_of = to_int(as_of, 0)
        now = int(time.time())
        completed = []
        with self._lock:
            data = self._load_raw()
            if set_id is None:
                targets = data["sets"]
            else:
                target = self._find_set(data, set_id)
                if target is None:
                    return {"ok": False, "error": "not_found", "completedSets": []}
                targets = [target]

            changed = False
            for target in targets:
                before = self._is_set_completed(target)
                if self._write_counts_onto_set(target, results, as_of, complete, honor_lag_grace, now):
                    changed = True
                if self._is_set_completed(target) and not before:
                    completed.append(target)
            if changed:
                self._save_raw(data)

        if set_id is None:
            return {"ok": True, "sets": data["sets"], "completedSets": completed}
        return {"ok": True, "set": targets[0], "completedSets": completed}

    @refuses_newer_schema
    def apply_game_counts(self, game_id, *, data_at, counts=None, candidates=None) -> dict:
        normalized = norm_game_id(game_id)
        if normalized is None:
            return {"ok": False, "error": "invalid_game_id", "completedSets": []}

        data_at = to_int(data_at, 0)
        now = int(time.time())
        with self._lock:
            data = self._load_raw()
            done_before = {s["id"] for s in data["sets"] if self._is_set_completed(s)}
            moved = 0
            finishes_card = False
            for target in data["sets"]:
                for card in target["games"]:
                    if card["gameId"] != normalized:
                        continue
                    if counts is not None:
                        changed = self._write_game_counts(card, counts, data_at, now)
                    else:
                        changed, finished = self._add_unlocks(card, candidates or [], now)
                        finishes_card = finishes_card or finished
                    if changed:
                        moved += 1

            completed = [s for s in data["sets"] if s["id"] not in done_before and self._is_set_completed(s)]
            if counts is None and (finishes_card or completed):
                return {"ok": True, "needsConfirm": True, "completedSets": [], "cards": 0}
            if moved:
                self._save_raw(data)

        return {"ok": True, "completedSets": completed, "cards": moved}

    @refuses_newer_schema
    def clear_all_tracked_sets(self) -> dict:
        with self._lock:
            data = self._load_raw()
            deleted_sets = len(data["sets"])
            deleted_games = sum(len(s["games"]) for s in data["sets"])
            refuse_newer_file(self._path(), CURRENT_SCHEMA_VERSION)
            try:
                self._path().unlink()
            except FileNotFoundError:
                pass

        return {
            "ok": True,
            "deletedSets": deleted_sets,
            "deletedGames": deleted_games,
        }
