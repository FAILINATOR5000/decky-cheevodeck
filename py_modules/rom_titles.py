import os
import re

import disc_sets

TITLES_VERSION = 1
NAME_LIMIT = 255

_GROUP = re.compile(r"\(([^()]*)\)|\[([^\[\]]*)\]")
_LEADING = re.compile(r"\[([^\[\]]*)\]\s*")
_LOOSE_VERSION = re.compile(r" (v[0-9]+(?:\.[0-9]+)+[a-z]?)$")
_TRAILING_ENGLISH = re.compile(r" English$", re.IGNORECASE)
_ARTICLE = re.compile(r"^(.+?), (The|A|An|Die|Der|Das|Le|La|Les|El|Il)((?: - .*)?)$")
_TOSEC = re.compile(r"\((?:19|20)[0-9x]{2}[^()]*\)\s*\(")

_TITLE_ID = re.compile(r"01[0-9A-Fa-f]{14}")
_BAD = re.compile(r"b[0-9]*(?:\s.*)?")
_DROPPED = re.compile(r"!|[aou][0-9]*|(?:cr|f|m|p|t)[0-9]*(?:\s.*)?|C|S")
_HACK = re.compile(r"[Hh]ack|h(?:[0-9]+|[A-Z])[0-9A-Za-z]*(?:\s.*)?|.*\b[Hh]ack\b.*")

_REGION_NAMES = frozenset((
    "USA", "Europe", "Japan", "World", "Korea", "Asia", "Brazil", "Australia", "China", "France",
    "Germany", "Spain", "Italy", "Netherlands", "Sweden", "Taiwan", "Hong Kong", "Canada", "Russia",
    "UK", "United Kingdom", "Scandinavia", "Denmark", "Finland", "Norway", "Portugal", "Greece",
    "Poland", "Mexico", "Argentina", "India", "Latin America", "New Zealand", "Belgium", "Austria",
    "Switzerland", "Ireland", "Israel", "South Africa", "Turkey", "Unknown",
))
_SHORT_REGIONS = {
    "U": "USA", "J": "Japan", "E": "Europe", "W": "World", "K": "Korea", "F": "France",
    "G": "Germany", "S": "Spain", "I": "Italy", "B": "Brazil", "A": "Australia", "C": "China",
    "UE": "USA, Europe", "JU": "Japan, USA", "JUE": "Japan, USA, Europe", "JE": "Japan, Europe",
    "UK": "UK", "NL": "Netherlands", "SW": "Sweden", "HK": "Hong Kong",
    "EU": "Europe", "EUR": "Europe", "US": "USA", "NTSC-J": "Japan", "NTSC-U": "USA",
}

_LANGUAGES = re.compile(r"[A-Z][a-z](?:-[A-Z][a-z])?(?:[,+][A-Z][a-z](?:-[A-Z][a-z])?)*")
_TOSEC_LANGUAGE_CODES = frozenset((
    "en", "ja", "fr", "de", "es", "it", "nl", "pt", "sv", "no", "da", "fi", "zh", "ko", "pl", "ru",
    "el", "tr", "cs", "hu", "ar", "he", "ca",
))
_TOSEC_COUNTRY = re.compile(r"[A-Z]{2}(?:-[A-Z]{2})*")
_TOSEC_COUNTRIES = {
    "JP": "Japan", "US": "USA", "EU": "Europe", "DE": "Germany", "FR": "France", "ES": "Spain",
    "IT": "Italy", "GB": "UK", "KR": "Korea", "BR": "Brazil", "AU": "Australia", "NL": "Netherlands",
    "SE": "Sweden", "CN": "China", "TW": "Taiwan", "RU": "Russia", "PL": "Poland", "PT": "Portugal",
}

_REVISION = re.compile(
    r"Rev\s*[0-9A-Z][0-9A-Za-z.]*|REV\s*[0-9A-Z]+|[vV]\s?[0-9][0-9A-Za-z.\-]*|Version\s+[0-9][0-9.]*"
    r"|[0-9]+(?:\.[0-9]+)+[a-z]?")
_STATUS = re.compile(
    r"(?:Beta|Proto|Prototype|Demo|Sample|Kiosk|Unl|Unlicensed|Pirate|Alt|Alpha|Debug|Preview|Promo"
    r"|Aftermarket|Homebrew|Tech Demo|Trial)(?:\s+[0-9A-Za-z.]+)?",
    re.IGNORECASE)
_TRANSLATED_TO = (
    "Eng|Spa|Fre|Fra|Ger|Deu|Ita|Por|Bra|Rus|Chi|Kor|Pol|Dut|Swe|Fin|Nor|Dan|Gre|Tur|Ara|Heb|Cat|Jap|Hun|Cze"
)
_TRANSLATION = re.compile(
    r".*\b(?:English|Eng\.?|Translat\w*)\b.*|En by .+|T[+-](?-i:(?:" + _TRANSLATED_TO + r")(?![a-z])).*"
    r"|tr [a-z]{2}\b.*|EPv[0-9.]+.*",
    re.IGNORECASE)
_YEAR = re.compile(r"(?:19|20)[0-9x]{2}(?:-[0-9x]{2}(?:-[0-9x]{2})?)?")


def title_source(file_name: str, inner_name: str = "") -> str:
    stem = _stem(file_name)
    if not inner_name:
        return stem
    inner = _stem(inner_name)
    if " " not in stem:
        if " " in inner:
            return inner
        return stem
    outer_title, outer_tags = title_and_tags(stem)
    inner_title, inner_tags = title_and_tags(inner)
    if _same_title(outer_title, inner_title) and len(inner_tags) > len(outer_tags):
        return inner
    return stem


def _same_title(first: str, second: str) -> bool:
    return _letters(first) == _letters(second)


def _letters(text: str) -> str:
    kept = []
    for char in text.casefold():
        if char.isalnum():
            kept.append(char)
    return "".join(kept)


def _stem(name: str) -> str:
    stem = os.path.splitext(os.path.basename(name))[0]
    if stem.lower().endswith(".xiso"):
        stem = stem[:-5]
    return stem.strip()


def _is_disc(text: str) -> bool:
    return disc_sets.parse(f"x ({text})") is not None or disc_sets.parse(f"x [{text}]") is not None


def _is_region(text: str, bracket: bool) -> bool:
    parts = [part.strip() for part in text.split(",")]
    if all(part in _REGION_NAMES for part in parts):
        return True
    if text in _SHORT_REGIONS:
        return not bracket or text.startswith("NTSC")
    return False


def _is_tosec_languages(text: str) -> bool:
    for code in text.split("-"):
        if code not in _TOSEC_LANGUAGE_CODES:
            return False
    return True


def _kind(text: str, bracket: bool, tosec: bool) -> str:
    if bracket:
        if _BAD.fullmatch(text):
            return "bad"
        if _TRANSLATION.fullmatch(text):
            return "translation"
        if _DROPPED.fullmatch(text):
            return ""
        if _HACK.fullmatch(text):
            return "hack"
    if _is_disc(text):
        return "disc"
    if _is_region(text, bracket):
        return "region"
    if _LANGUAGES.fullmatch(text):
        return "languages"
    if tosec and _is_tosec_languages(text):
        return "languages"
    if tosec and _TOSEC_COUNTRY.fullmatch(text):
        return "country"
    if _REVISION.fullmatch(text):
        return "revision"
    if _STATUS.fullmatch(text):
        return "status"
    if _TRANSLATION.fullmatch(text):
        return "translation"
    if _HACK.fullmatch(text):
        return "hack"
    if _YEAR.fullmatch(text):
        return "year"
    return "other"


def _add_tag(tags: list, text: str, bracket: bool, tosec: bool):
    text = text.strip()
    if not text or _TITLE_ID.fullmatch(text):
        return
    kind = _kind(text, bracket, tosec)
    if not kind:
        return
    if kind == "country":
        names = []
        for code in text.split("-"):
            names.append(_TOSEC_COUNTRIES.get(code, code))
        tags.append(["region", ", ".join(names)])
        return
    if kind == "region":
        text = _SHORT_REGIONS.get(text, text)
    tags.append([kind, text])


def title_and_tags(name: str):
    source = " ".join(name[:NAME_LIMIT].split())
    if " " not in source:
        source = source.replace("_", " ")

    tags = []
    while True:
        found = _LEADING.match(source)
        if found is None or found.end() >= len(source):
            break
        _add_tag(tags, found.group(1), True, False)
        source = source[found.end():]

    first = _GROUP.search(source)
    if first is None:
        title = source.strip()
        rest = ""
    else:
        title = source[:first.start()].strip()
        rest = source[first.start():]
    tosec = _TOSEC.search(rest) is not None

    version = _LOOSE_VERSION.search(title)
    if version is not None and version.start() > 0:
        tags.append(["revision", version.group(1)])
        title = title[:version.start()].strip()

    for group in _GROUP.finditer(rest):
        if group.group(2) is None:
            _add_tag(tags, group.group(1), False, tosec)
        else:
            _add_tag(tags, group.group(2), True, tosec)

    leftover = " ".join(_GROUP.sub(" ", rest).split())
    if leftover:
        version = _LOOSE_VERSION.search(" " + leftover)
        if version is not None:
            tags.append(["revision", version.group(1)])

    english = _TRAILING_ENGLISH.search(title)
    if english is not None and english.start() > 0:
        tags.append(["languages", "English"])
        title = title[:english.start()].strip()

    title = title.lstrip("-_. ").strip()
    parked = _ARTICLE.match(title)
    if parked is not None:
        title = f"{parked.group(2)} {parked.group(1)}{parked.group(3)}"

    for tag in tags:
        if tag[0] == "other" and tag[1].startswith("~"):
            alternate = tag[1][1:].strip()
            if title and alternate and not _same_title(title.split(" - ")[0], alternate.split(" - ")[0]):
                title = f"{title} ({alternate})"
                tags.remove(tag)
            break

    if not title:
        title = source or name
    return title, tags
