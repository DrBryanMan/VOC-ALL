"""
Release episode parsing, increment formatting, and subtitle-only detection helpers.
"""

import re
from typing import Any, Dict, Optional, Tuple

from backend.app.dub_constants import VOICE_TYPES, sanitize_dub_info

_PURE_INT_RE = re.compile(r"^\d+$")
_FRACTION_RE = re.compile(r"^(\d+)(\s*/\s*)(\d+)$")
_PLUS_RE = re.compile(r"^(\d+)(\s*\+\s*)(\d+)$")
_RANGE_RE = re.compile(r"^(\d+)(\s*-\s*)(\d+)$")
_VOICE_TYPES_LOWER = frozenset(v.lower() for v in VOICE_TYPES)


def increment_episode_value(raw_value: Optional[str]) -> Tuple[Optional[str], Optional[int], Optional[int]]:
    """
    Increments a release episode string by +1 across supported formats.
    Returns (new_value, new_count, explicit_total).
    If the format is unsupported, returns (None, None, None).
    """
    s = (raw_value or "").strip()
    if not s:
        return "1", 1, None

    if _PURE_INT_RE.fullmatch(s):
        n = int(s) + 1
        return str(n), n, None

    frac_match = _FRACTION_RE.fullmatch(s)
    if frac_match:
        n = int(frac_match.group(1)) + 1
        total = int(frac_match.group(3))
        return f"{n}{frac_match.group(2)}{total}", n, total

    plus_match = _PLUS_RE.fullmatch(s)
    if plus_match:
        n = int(plus_match.group(1)) + 1
        return f"{n}{plus_match.group(2)}{plus_match.group(3)}", n, None

    range_match = _RANGE_RE.fullmatch(s)
    if range_match:
        end = int(range_match.group(3)) + 1
        return f"{range_match.group(1)}{range_match.group(2)}{end}", end, None

    return None, None, None


def parse_total_episodes(raw_value: Optional[str]) -> Optional[int]:
    """Parses a positive integer episode total from an anime title's episodes string."""
    s = (raw_value or "").strip()
    if _PURE_INT_RE.fullmatch(s):
        val = int(s)
        return val if val > 0 else None
    return None


def is_subtitled_only_release(release_row: Dict[str, Any], voice_count: int = 0) -> bool:
    """Server-side equivalent of frontend isSubtitledRelease helper."""
    title = (release_row.get("title") or "").lower()
    status = (release_row.get("status") or "").strip().lower()
    dub_tags = sanitize_dub_info(release_row.get("dub_info"))
    sub_info = release_row.get("sub_info") or []
    ep_voice = str(release_row.get("episodes") or "").strip()
    ep_sub = str(release_row.get("episodes_sub") or "").strip()

    has_sub_info = any(s and str(s).strip() != "Відсутні" for s in sub_info)
    has_voice_tags = any(tag.lower() in _VOICE_TYPES_LOWER for tag in dub_tags)
    has_voice_info = voice_count > 0 or has_voice_tags

    if "(суб)" in title or "(sub)" in title:
        return True
    if status in ("субтитровано", "субтитри") and (not has_voice_info or not ep_sub):
        return True
    if (has_sub_info or ep_sub) and not has_voice_info and not ep_voice:
        return True
    return False
