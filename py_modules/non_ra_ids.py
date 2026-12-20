import hashlib
import os

import disc_sets

METHOD_RA = "ra"

_PLAYLIST = 0
_NAME = 1
_NONE = 2
_DISC_ONE = ((_PLAYLIST, 0), (_NAME, (1, 0)), (_NAME, (1, 1)))


def seed_key(identity_key, digest: str) -> str:
    return f"{identity_key}:{digest}"


def derive_id(method: str, seed: str, probe: int = 0) -> int:
    text = f"{method}\n{seed}" + (f"\n{probe}" if probe else "")
    value = int(hashlib.sha256(text.encode("utf-8")).hexdigest()[:12], 16)
    return -((1 << 47) | (value & ((1 << 47) - 1)))


class _Links:
    def __init__(self, nodes):
        self._parent = {node: node for node in nodes}

    def find(self, node):
        root = node
        while self._parent[root] != root:
            root = self._parent[root]
        while node != root:
            above = self._parent[node]
            self._parent[node] = root
            node = above
        return root

    def join(self, first, second):
        first = self.find(first)
        second = self.find(second)
        if first == second:
            return
        if second < first:
            first, second = second, first
        self._parent[second] = first


def _offer_order(offer):
    path = offer[0]
    return os.path.basename(path).count("["), path


def _name_offer(row):
    name = os.path.basename(row["path"])
    found = disc_sets.parse(name)
    if found is None:
        return None
    stem, tail, position = found[0], found[1], found[2]
    if not any(char.isalnum() for char in stem):
        return None
    extension = os.path.splitext(name)[1].lower()
    return (row["systemId"], os.path.dirname(row["path"]), stem, tail, extension), position


def units(rows, playlists, registry):
    copies = {}
    for row in rows:
        copies.setdefault((row["systemId"], row["hash"]), []).append(row)
    for node in copies:
        copies[node].sort(key=lambda row: row["path"])

    own = {}
    for node in sorted(copies):
        own[node] = registry.own_id(seed_key(str(node[0]), node[1]))

    links = _Links(copies)
    order = {}
    playlist_of = {}

    by_real = {}
    for node, node_copies in copies.items():
        for row in node_copies:
            if row.get("real"):
                by_real.setdefault(row["real"], []).append(node)

    for playlist in sorted(playlists):
        reached = {}
        for index, entry in enumerate(playlists[playlist]):
            for node in by_real.get(entry, ()):
                found = reached.setdefault(node[0], {})
                if node not in found:
                    found[node] = index
        for found in reached.values():
            if len(found) < 2:
                continue
            nodes = list(found)
            for node in nodes[1:]:
                links.join(nodes[0], node)
            for node, index in found.items():
                if node not in order:
                    order[node] = (_PLAYLIST, index)
                    playlist_of[node] = playlist

    offers = {}
    for node, node_copies in copies.items():
        if node[0] not in disc_sets.SYSTEMS:
            continue
        for row in node_copies:
            offer = _name_offer(row)
            if offer is not None:
                offers.setdefault(offer[0], []).append((row["path"], node, offer[1]))
    name_order = {}
    for key in sorted(offers):
        taken = {}
        holders = {}
        for _path, node, position in sorted(offers[key], key=_offer_order):
            if position in taken or node in holders:
                continue
            taken[position] = node
            holders[node] = position
        nodes = list(holders)
        for node in nodes[1:]:
            links.join(nodes[0], node)
        for node, position in holders.items():
            if node not in name_order:
                name_order[node] = (_NAME, position)
    for node, place in name_order.items():
        if node not in order:
            order[node] = place

    sticky = {}
    by_sticky = {}
    for node in copies:
        key = registry.sticky(own[node])
        sticky[node] = key
        if key is not None:
            by_sticky.setdefault(key, []).append(node)
    for nodes in by_sticky.values():
        for node in nodes[1:]:
            links.join(nodes[0], node)

    components = {}
    for node in copies:
        components.setdefault(links.find(node), []).append(node)

    found_units = []
    for root in sorted(components):
        members = sorted(components[root], key=lambda node: (order.get(node, (_NONE, 0)), copies[node][0]["path"]))
        keys = sorted({sticky[node] for node in members if sticky[node] is not None})
        settled = [key for key in keys if not registry.provisional(key)]
        disc_one = None
        for node in members:
            if order.get(node) in _DISC_ONE:
                disc_one = node
                break

        if settled:
            unit_id = settled[0]
            provisional = False
        elif disc_one is not None and len(members) >= 2:
            unit_id = registry.resolve(own[disc_one])
            provisional = False
        elif keys:
            unit_id = keys[0]
            provisional = True
        else:
            unit_id = registry.resolve(own[members[0]])
            provisional = len(members) >= 2

        playlist = ""
        for node in members:
            if node in playlist_of:
                playlist = playlist_of[node]
                break

        unit_rows = []
        for node in members:
            unit_rows.extend(copies[node])

        found_units.append({
            "id": unit_id,
            "provisional": provisional,
            "nodes": members,
            "rows": unit_rows,
            "playlist": playlist,
            "members": {node: own[node] for node in members},
            "retired": [key for key in keys if key != unit_id],
        })
    return found_units
