import re

KEY = re.compile(r"""[ \t]*([A-Za-z0-9_-]+|"[^"\\\n]*"|'[^'\n]*')[ \t]*""")
STRING = re.compile(
    r'"""(?:[^\\]|\\.)*?"{3,5}'
    r"|'''.*?'{3,5}"
    r'|"(?:[^"\\\n]|\\.)*"'
    r"|'[^'\n]*'",
    re.S,
)
LINE_REST = re.compile(r"[ \t]*(?:#[^\n]*)?(?:\r?\n|$)")
BLANK = re.compile(r"(?:[ \t\r\n]|#[^\n]*)*")
ESCAPE = re.compile(r"\\(u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|.)")
ESCAPES = {"b": "\b", "t": "\t", "n": "\n", "f": "\f", "r": "\r", '"': '"', "\\": "\\"}
PLAIN_NAME = re.compile(r"[A-Za-z0-9_]+")


class _Header:
    def __init__(self, section: tuple, listed: bool, start: int, end: int):
        self.section = section
        self.listed = listed
        self.start = start
        self.end = end


class _Value:
    def __init__(self, path: tuple, section: tuple, start: int, end: int, raw_start: int, raw_end: int):
        self.path = path
        self.section = section
        self.start = start
        self.end = end
        self.raw_start = raw_start
        self.raw_end = raw_end


def values(text: str) -> dict:
    return {row.path: text[row.raw_start:row.raw_end] for row in _statements(text) if isinstance(row, _Value)}


def string(raw: str) -> str:
    if len(raw) > 5 and raw[:3] == raw[-3:] and raw[:3] in ("'''", '"""') and "\n" not in raw:
        return raw[3:-3] if raw[0] == "'" else ESCAPE.sub(_unescaped, raw[3:-3])
    if len(raw) > 1 and raw[0] == raw[-1] == "'" and not raw.startswith("'''"):
        return raw[1:-1]
    if len(raw) < 2 or raw[0] != '"' or raw[-1] != '"' or raw.startswith('"""'):
        raise ValueError("not a string")
    return ESCAPE.sub(_unescaped, raw[1:-1])


def quoted(value: str) -> str:
    if "'" not in value and value.isprintable():
        return f"'{value}'"
    out = []
    for one in value:
        if one in '"\\':
            out.append("\\" + one)
        elif one.isprintable():
            out.append(one)
        else:
            out.append(f"\\u{ord(one):04x}")
    return '"' + "".join(out) + '"'


def edited(text: str, changes: dict) -> str:
    end = "\r\n" if "\r\n" in text else "\n"
    left = {path: raw for path, raw in changes.items() if raw is not None}
    cuts = []
    section_ends = {}
    taken = set()
    for row in _statements(text):
        if isinstance(row, _Header):
            if row.listed and any(row.section == path[:len(row.section)] for path in changes):
                raise ValueError("a list where a section should be")
            taken.add(row.section)
            section_ends[row.section] = row.end
            continue
        section_ends[row.section] = row.end
        if row.path in left:
            cuts.append((row.raw_start, row.raw_end, left.pop(row.path)))
        elif row.path in changes:
            cuts.append((row.start, row.end, ""))
        elif any(_inside(row.path, wanted) or _inside(wanted, row.path) for wanted in changes):
            raise ValueError("a value where a section should be")
        taken.update(row.path[:count] for count in range(len(row.section) + 1, len(row.path)))
    missing = {}
    for path, raw in left.items():
        if not all(PLAIN_NAME.fullmatch(name) for name in path):
            raise ValueError("not a name")
        missing.setdefault(path[:-1], []).append(f"{path[-1]} = {raw}{end}")
    tail = ""
    for section, lines in missing.items():
        if section in section_ends:
            at = section_ends[section]
            starts_a_line = at == 0 or text[at - 1] == "\n"
            cuts.append((at, at, ("" if starts_a_line else end) + "".join(lines)))
        elif section in taken:
            raise ValueError("a section written in another way")
        else:
            tail += f"{end}[{'.'.join(section)}]{end}" + "".join(lines)
    for start, stop, new in sorted(cuts, reverse=True):
        text = text[:start] + new + text[stop:]
    if tail and text and not text.endswith("\n"):
        text += end
    return text + tail


def _inside(path: tuple, section: tuple) -> bool:
    return section == path[:len(section)]


def _unescaped(found) -> str:
    code = found.group(1)
    if code[0] in "uU" and len(code) > 1:
        return chr(int(code[1:], 16))
    if code not in ESCAPES:
        raise ValueError("not a string")
    return ESCAPES[code]


def _names(text: str, at: int) -> tuple:
    names = []
    while True:
        found = KEY.match(text, at)
        if found is None:
            raise ValueError("not a key")
        names.append(found.group(1).strip("\"'"))
        at = found.end()
        if text[at:at + 1] != ".":
            return tuple(names), at
        at += 1


def _line_end(text: str, at: int) -> int:
    rest = LINE_REST.match(text, at)
    if rest is None:
        raise ValueError("something after a value")
    return rest.end()


def _value_end(text: str, start: int) -> int:
    depth = 0
    at = start
    while at < len(text):
        one = text[at]
        if one in "\"'":
            found = STRING.match(text, at)
            if found is None:
                raise ValueError("a string without an end")
            at = found.end()
            continue
        if one in "[{":
            depth += 1
        elif one in "]}":
            depth -= 1
        elif one in "#\n" and depth == 0:
            break
        elif one == "#":
            at = text.find("\n", at)
            if at < 0:
                break
        at += 1
    if depth or not text[start:at].strip():
        raise ValueError("a value without an end")
    return start + len(text[start:at].rstrip())


def _statements(text: str) -> list:
    found = []
    section = ()
    listed = False
    seen = set()
    at = 1 if text.startswith("\ufeff") else 0
    while True:
        at = BLANK.match(text, at).end()
        if at >= len(text):
            return found
        start = at
        if text[at] == "[":
            listed = text.startswith("[[", at)
            section, at = _names(text, at + 1 + listed)
            if not text.startswith("]]" if listed else "]", at):
                raise ValueError("a header without an end")
            at = _line_end(text, at + 1 + listed)
            if not listed and ("[", section) in seen:
                raise ValueError("a section twice")
            seen.add(("[", section))
            found.append(_Header(section, listed, start, at))
            continue
        names, at = _names(text, at)
        if text[at:at + 1] != "=":
            raise ValueError("no value")
        raw_start = at + 1
        while text[raw_start:raw_start + 1] in (" ", "\t"):
            raw_start += 1
        raw_end = _value_end(text, raw_start)
        at = _line_end(text, raw_end)
        if listed:
            continue
        path = section + names
        if path in seen:
            raise ValueError("a key twice")
        seen.add(path)
        found.append(_Value(path, section, start, at, raw_start, raw_end))
