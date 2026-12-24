import threading

from services.new_sets_service import NewSetsService
from utils import load_json_file, norm_game_id, to_int

_SUBSET_SUFFIX_RE = NewSetsService._SUBSET_SUFFIX_RE
_RETIRED_TAG = "~Z~"


def split_title(title):
    text = str(title or "").strip()
    found = _SUBSET_SUFFIX_RE.search(text)
    if found is None:
        return text, None
    return text[:found.start()].rstrip(), found.group(1).strip() or None


def _comparable(title: str) -> str:
    text = title.strip()
    if text.startswith(_RETIRED_TAG):
        text = text[len(_RETIRED_TAG):]
    return " ".join(text.replace(" -", ":").split()).casefold()


def _names(title: str) -> set:
    return {_comparable(part) for part in title.split(" | ") if part.strip()}


def is_retired(row: dict) -> bool:
    return row["title"].startswith(_RETIRED_TAG) or row["achievements"] <= 0


def load_whitelist(path) -> dict:
    raw = load_json_file(path, {})
    out = {}
    if not isinstance(raw, dict):
        return out
    for key, bases in raw.items():
        subset_id = norm_game_id(key)
        if subset_id is None or not isinstance(bases, list):
            continue
        out[subset_id] = [base for base in (norm_game_id(value) for value in bases) if base is not None]
    return out


def build_index(consoles: dict, whitelist: dict) -> dict:
    games = {}
    subsets = []
    for console_id, rows in consoles.items():
        by_name = {}
        for game_id, row in rows.items():
            base_part, label = split_title(row["title"])
            games[game_id] = {**row, "label": label, "consoleId": console_id}
            if label is None:
                for name in _names(row["title"]):
                    by_name.setdefault(name, []).append(game_id)
            else:
                subsets.append((game_id, base_part, by_name))
    bases_of = {}
    subsets_of = {}
    for game_id, base_part, by_name in subsets:
        if game_id in whitelist:
            bases = [base for base in whitelist[game_id] if base in games and base != game_id]
        else:
            bases = sorted({base for name in _names(base_part) for base in by_name.get(name, [])})
            with_sets = [base for base in bases if games[base]["achievements"] > 0]
            if with_sets:
                bases = with_sets
        bases_of[game_id] = bases
        for base in bases:
            subsets_of.setdefault(base, []).append(game_id)
    for listed in subsets_of.values():
        listed.sort()
    return {"games": games, "basesOf": bases_of, "subsetsOf": subsets_of}


def sets_for(index: dict, game_id: int, base_id=None) -> list:
    games = index["games"]
    entry = games.get(game_id)
    if entry is None:
        return []
    if entry["label"] is None:
        base = game_id
    else:
        if is_retired(entry):
            return []
        bases = index["basesOf"].get(game_id) or []
        if not bases:
            return []
        base = base_id if base_id in bases else bases[0]
    live = [subset for subset in index["subsetsOf"].get(base, []) if not is_retired(games[subset])]
    if not live:
        return []
    return [_set_row(base, games[base])] + [_set_row(subset, games[subset]) for subset in live]


def _set_row(game_id: int, entry: dict) -> dict:
    return {
        "gameId": game_id,
        "title": entry["title"],
        "label": entry["label"],
        "imageIcon": entry["imageIcon"],
        "achievements": entry["achievements"],
        "isCore": entry["label"] is None,
    }


def _ra_data_rows(games: dict) -> dict:
    rows = {}
    for key, game in games.items():
        game_id = norm_game_id(key)
        if game_id is None or not isinstance(game, dict):
            continue
        rows[game_id] = {
            "title": str(game.get("title") or ""),
            "achievements": to_int(game.get("achievements"), 0),
            "imageIcon": str(game.get("imageIcon") or ""),
        }
    return rows


def _game_list_rows(games: list) -> dict:
    rows = {}
    for game in games:
        if not isinstance(game, dict):
            continue
        game_id = norm_game_id(game.get("gameId"))
        if game_id is None:
            continue
        rows[game_id] = {
            "title": str(game.get("title") or ""),
            "achievements": to_int(game.get("maxPossible"), 0),
            "imageIcon": str(game.get("imageIcon") or ""),
        }
    return rows


class GameSets:
    def __init__(self, *, cheevo_check_store, cache_store, whitelist_path):
        self._check_store = cheevo_check_store
        self._cache_store = cache_store
        self._whitelist_path = whitelist_path
        self._whitelist = None
        self._lock = threading.Lock()
        self._stamp = None
        self._index = None
        self._fetched = {}

    def sets_for(self, game_id, base_id=None) -> list:
        target = norm_game_id(game_id)
        if target is None:
            return []
        return sets_for(self._current(), target, norm_game_id(base_id))

    def bases_of(self, game_id) -> list:
        index = self._current()
        bases = index["basesOf"].get(norm_game_id(game_id)) or []
        if len(bases) < 2:
            return []
        return [{"gameId": base, "title": index["games"][base]["title"]} for base in bases]

    def knows(self, game_id) -> bool:
        target = norm_game_id(game_id)
        return target is not None and target in self._current()["games"]

    def row_of(self, game_id):
        return self._current()["games"].get(norm_game_id(game_id))

    def list_fetched_at(self, console_id):
        self._current()
        return self._fetched.get(str(console_id))

    def _current(self) -> dict:
        with self._lock:
            stamp = (self._check_store.ra_data_stamp(), self._cache_store.sets_list_stamp())
            if self._index is None or stamp != self._stamp:
                if self._whitelist is None:
                    self._whitelist = load_whitelist(self._whitelist_path)
                fetched = {}
                self._index = build_index(self._consoles(fetched), self._whitelist)
                self._fetched = fetched
                self._stamp = stamp
            return self._index

    def _consoles(self, fetched: dict) -> dict:
        consoles = {}
        data = self._check_store.load_ra_data() or {}
        for key, console in (data.get("consoles") or {}).items():
            if isinstance(console, dict) and isinstance(console.get("games"), dict):
                consoles[str(key)] = _ra_data_rows(console["games"])
                if "fetchedAt" in console and not console.get("backfilled"):
                    fetched[str(key)] = to_int(console.get("fetchedAt"), 0)
        lists = self._cache_store.load_sets_list()
        stamps = lists.get("fetchedAt") or {}
        for key, games in (lists.get("gameLists") or {}).items():
            if str(key) not in consoles and isinstance(games, list):
                consoles[str(key)] = _game_list_rows(games)
                fetched[str(key)] = to_int(stamps.get(str(key)), 0)
        return consoles
