"""
Shared constants and sanitization helpers for release dubbing types (dub_info).
"""

from typing import Any, List

LEGACY_VOICE_COUNT_TAGS = frozenset({
    "х1 голоса",
    "х2 голоса",
    "х3 голоса",
    "х4 голоса",
    "Багатоголоса",
})

TYPO_FIX_MAP = {
    "Професийна (ТБ)": "Професійна (ТБ)",
    "Професийна (студія)": "Професійна (студія)",
}

SERVICE_DUB_TAGS = frozenset({
    "Озвучка",
    "+ субтитри",
    "Субтитри",
})

VIRTUAL_DUB_FILTER_SMALL = "Малоголоска (1-4)"
VIRTUAL_DUB_FILTER_MULTI = "Багатоголоска (5+)"

VOICE_TYPES = [
    "Фандаб",
    "Професійна (ТБ)",
    "Офдаб",
    "Озвучка",
    "Професійна (студія)",
    "Закадрове",
]


def sanitize_dub_info(raw: Any) -> List[str]:
    """Normalizes dub_info values, fixes typos, removes legacy voice-count tags, and deduplicates."""
    if not raw:
        return []
    if isinstance(raw, str):
        items = [part.strip() for part in raw.split(",") if part.strip()]
    elif isinstance(raw, (list, tuple, set)):
        items = [str(part).strip() for part in raw if part is not None and str(part).strip()]
    else:
        return []

    seen = set()
    result: List[str] = []
    for item in items:
        normalized = TYPO_FIX_MAP.get(item, item)
        if normalized in LEGACY_VOICE_COUNT_TAGS:
            continue
        if normalized not in seen:
            seen.add(normalized)
            result.append(normalized)
    return result
