import os
import time

from utils import is_ra_game


def _active(demoted: dict, game_id):
    row = demoted.get(game_id)
    if row is None or row.get("back"):
        return None
    return row["to"]


def final(ids: dict, aliases: dict, demoted: dict, game_id: int) -> int:
    seen = set()
    while game_id not in seen:
        seen.add(game_id)
        if is_ra_game(game_id):
            target = _active(demoted, game_id)
            if target is None:
                return game_id
            game_id = target
            continue
        alias = aliases.get(game_id)
        if alias is not None and _active(demoted, alias["to"]) is None:
            return alias["to"]
        row = ids.get(game_id)
        if row is None or "set" not in row or row["set"] not in ids:
            return game_id
        game_id = row["set"]
    return game_id


def move_map(ids: dict, aliases: dict, demoted: dict) -> dict:
    moves = {}
    named = set(aliases) | {key for key, row in ids.items() if "set" in row} | set(demoted)
    for game_id in sorted(named):
        target = final(ids, aliases, demoted, game_id)
        if target != game_id:
            moves[game_id] = target
    return moves


def bring_back(moves: dict, demoted: dict) -> dict:
    moves = dict(moves)
    for game_id in sorted(demoted):
        row = demoted[game_id]
        if not row.get("back"):
            continue
        holder = moves.get(row["to"], row["to"])
        if is_ra_game(holder):
            continue
        for source in moves:
            if moves[source] == holder:
                moves[source] = game_id
        moves[holder] = game_id
    return {key: moves[key] for key in sorted(moves)}


def _hit(console, digest):
    if not isinstance(console, dict):
        return None
    hashes = console.get("hashes")
    if not isinstance(hashes, dict):
        return None
    game_id = hashes.get(digest)
    return game_id if is_ra_game(game_id) else None


def _has_table(console) -> bool:
    return isinstance(console, dict) and isinstance(console.get("hashes"), dict)


def recognized(consoles: dict, console_id: int, digest: str):
    found = _hit(consoles.get(str(console_id)), digest)
    if found is not None:
        return found
    hits = []
    for key, console in consoles.items():
        if not (key.isascii() and key.isdigit()):
            continue
        found = _hit(console, digest)
        if found is not None:
            hits.append(found)
    return hits[0] if len(hits) == 1 else None


def _canonical(ids: dict, game_id: int) -> int:
    seen = set()
    while game_id not in seen:
        seen.add(game_id)
        row = ids.get(game_id)
        if row is None or "set" not in row or row["set"] not in ids:
            return game_id
        game_id = row["set"]
    return game_id


def hashes_of(ids: dict, game_id: int) -> set:
    return {row["seed"].partition(":")[2] for member, row in ids.items() if _canonical(ids, member) == game_id}


def place(ids: dict, aliases: dict, consoles: dict):
    now = int(time.time())
    groups = {}
    for game_id in sorted(ids):
        row = ids[game_id]
        if row.get("method") != "ra":
            continue
        key, _, digest = row["seed"].partition(":")
        if not (key.isascii() and key.isdigit()):
            continue
        groups.setdefault(_canonical(ids, game_id), []).append((game_id, int(key), digest))

    added = {}
    for unit in sorted(groups):
        if unit in aliases:
            continue
        row = ids.get(unit)
        if row is not None and row.get("set") in ids:
            continue
        hits = {}
        for member, system_id, digest in groups[unit]:
            target = recognized(consoles, system_id, digest)
            if target is not None:
                hits[member] = (target, digest, system_id)
        if not hits:
            continue
        target, digest, system_id = hits[unit] if unit in hits else hits[min(hits)]
        added[unit] = {"to": target, "hash": digest, "systemId": system_id, "at": now}

    moved = {}
    for game_id in sorted(aliases):
        row = aliases[game_id]
        if not _has_table(consoles.get(str(row["systemId"]))):
            continue
        target = recognized(consoles, row["systemId"], row["hash"])
        if target is not None and target != row["to"]:
            moved[game_id] = {**row, "to": target}
    return added, moved


def _seed_hit(consoles: dict, seed: str):
    key, _, digest = seed.partition(":")
    if not (key.isascii() and key.isdigit()):
        return None
    return recognized(consoles, int(key), digest)


def _journal_by_hash(unlinked: dict) -> dict:
    rows = {}
    for key in sorted(unlinked):
        rows.setdefault(key.partition(":")[2], []).append((key, unlinked[key]))
    return rows


def _journal_row(journal: dict, seed: str, game_id: int):
    found = [(key, row) for key, row in journal.get(seed.partition(":")[2], ()) if row["from"] == game_id]
    for key, row in found:
        if key == seed:
            return key, row
    return found[0] if found else None


def _still_lost(consoles: dict, seed: str, link) -> bool:
    if link is None or _seed_hit(consoles, seed) is not None:
        return False
    return all(_has_table(consoles.get(key.partition(":")[0])) for key in (seed, link[0]))


def _listed(consoles: dict, game_id: int):
    for key in sorted(consoles):
        console = consoles[key]
        if not isinstance(console, dict) or not isinstance(console.get("games"), dict):
            continue
        game = console["games"].get(str(game_id))
        if isinstance(game, dict):
            return str(game.get("title") or ""), str(game.get("imageIcon") or "")
    return None


def _inside(path: str, roots) -> bool:
    return any(path == root or path.startswith(root.rstrip("/") + "/") for root in roots)


def _held_elsewhere(hashes: dict, consoles: dict, roots, game_id: int) -> bool:
    for key, entry in hashes.items():
        console, _, path = str(key).partition("|")
        if not (console.isascii() and console.isdigit()) or _inside(path, roots):
            continue
        digest = entry.get("hash") if isinstance(entry, dict) else None
        if isinstance(digest, str) and recognized(consoles, int(console), digest) == game_id:
            return True
    return False


def _freed(ids: dict, seeds: dict, members: dict, state: dict, consoles: dict) -> dict:
    journal = _journal_by_hash(state["unlinked"])
    units = {}
    for key, items in ((state["scan"] or {}).get("lost") or {}).items():
        for item in items:
            link = _journal_row(journal, item["seed"], int(key))
            member = seeds.get(item["seed"])
            if member is None or not _still_lost(consoles, item["seed"], link):
                continue
            links = units.setdefault(_canonical(ids, member), {})
            links.setdefault((int(key), link[0]), set()).add(item["path"])
    freed = {}
    for unit in sorted(units):
        rows = [ids[member]["seed"] for member in members.get(unit, ())]
        if all(_has_table(consoles.get(seed.partition(":")[0])) and _seed_hit(consoles, seed) is None for seed in rows):
            freed[unit] = units[unit]
    return freed


def plan_demotions(ids: dict, seeds: dict, games: dict, aliases: dict, demoted: dict, state: dict, consoles: dict,
                   picked, hashes: dict) -> dict:
    now = int(time.time())
    plan = {
        "demote": {}, "lost": {}, "back": [], "delete": [], "prune": [], "drop": [], "picks": [], "unlinked": {}, "told": [],
    }
    unlinked = state["unlinked"]
    plan["prune"] = [key for key in sorted(unlinked) if _seed_hit(consoles, key) is not None]

    members = {}
    for game_id in sorted(ids):
        if ids[game_id].get("method") == "ra":
            members.setdefault(_canonical(ids, game_id), []).append(game_id)

    def linked(unit):
        return any(_seed_hit(consoles, ids[member]["seed"]) is not None for member in members.get(unit, ()))

    def picked_as(game_id):
        pick = (picked or {}).get(str(game_id))
        if pick is None:
            return None
        if not _has_table(consoles.get(str(pick["systemId"]))):
            return "missing"
        return recognized(consoles, pick["systemId"], pick["raHash"])

    scan = state["scan"] or {}
    matched = set(scan.get("matched") or ())
    roots = state["roots"]
    for game_id in sorted(demoted):
        row = demoted[game_id]
        if row.get("back"):
            continue
        if recognized(consoles, row["systemId"], row["hash"]) is not None or linked(_canonical(ids, row["to"])):
            plan["delete"].append(game_id)
        elif game_id in matched or picked_as(game_id) == game_id or any(game_id in held for held in roots.values()):
            plan["back"].append(game_id)

    freed = _freed(ids, seeds, members, state, consoles)
    plan["drop"] = [game_id for game_id in sorted(aliases) if _canonical(ids, game_id) in freed]
    links = {}
    for found in freed.values():
        for (game_id, key), paths in found.items():
            links.setdefault(game_id, {})[key] = paths
    for game_id in sorted(links):
        pick = (picked or {}).get(str(game_id))
        if pick is not None and pick["raHash"] in {key.partition(":")[2] for key in links[game_id]}:
            plan["picks"].append((game_id, pick["raHash"]))
        fresh = {key: links[game_id][key] for key in sorted(links[game_id]) if not unlinked[key].get("told")}
        if not fresh:
            continue
        if any(game_id in held for held in roots.values()) or picked_as(game_id) == game_id:
            listed = _listed(consoles, game_id)
            plan["unlinked"][game_id] = {
                "title": listed[0] if listed else unlinked[min(fresh)]["title"],
                "links": {key: unlinked[key]["at"] for key in fresh},
                "files": sorted({os.path.basename(path) for paths in fresh.values() for path in paths}),
            }
            plan["told"] += fresh
        elif _active(demoted, game_id) is not None:
            plan["told"] += fresh

    if picked is None:
        return plan
    root = scan.get("root")
    if not isinstance(root, str):
        return plan
    scan_roots = {root, os.path.realpath(root)}
    lost = scan.get("lost") or {}
    journal = _journal_by_hash(unlinked)
    owned = {
        recognized(consoles, entry["systemId"], item["hash"]) for entry in games.values() for item in entry["files"]
    } if scan.get("clear") else set()
    for game_id in sorted(set(scan.get("clear") or ())):
        if game_id in matched or _active(demoted, game_id) is not None:
            continue
        if game_id in owned or any(game_id in held for held in roots.values()):
            continue
        if picked_as(game_id) in ("missing", game_id):
            continue
        if _held_elsewhere(hashes, consoles, scan_roots, game_id):
            continue
        paths = {}
        for item in lost.get(str(game_id)) or ():
            paths.setdefault(item["seed"], set()).add(item["path"])
        for entry in games.values():
            for item in entry["files"]:
                seed = f"{entry['systemId']}:{item['hash']}"
                if _journal_row(journal, seed, game_id) is not None:
                    paths.setdefault(seed, set()).add(item["path"])
        candidates = {}
        for seed in sorted(paths):
            member = seeds.get(seed)
            if member is None or not _still_lost(consoles, seed, _journal_row(journal, seed, game_id)):
                continue
            unit = _canonical(ids, member)
            if linked(unit):
                continue
            candidates.setdefault(unit, {})[seed] = paths[seed]
        if not candidates:
            continue
        pick = picked.get(str(game_id))
        chosen = None
        if pick is not None:
            for unit in sorted(candidates):
                if any(seed.partition(":")[2] == pick["raHash"] for seed in candidates[unit]):
                    chosen = unit
                    break
        if chosen is None:
            chosen = min(candidates, key=lambda unit: (-len(set().union(*candidates[unit].values())), unit))
        decider = min(candidates[chosen], key=lambda seed: (seeds[seed] != chosen, seeds[seed]))
        plan["lost"][game_id] = sorted(candidates)
        listed = _listed(consoles, game_id)
        if listed is None:
            row = _journal_row(journal, decider, game_id)[1]
            listed = (row["title"], row["icon"])
        console, _, digest = decider.partition(":")
        plan["demote"][game_id] = {
            "to": chosen,
            "hash": digest,
            "systemId": int(console),
            "at": now,
            "title": listed[0],
            "images": {"icon": listed[1], "ingame": "", "boxart": ""},
        }
        plan["told"] += links.get(game_id, ())
    return plan
