#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Hikka tiny index for VOC-ALL.

Reads the existing fallback snapshot (data/fallback/anime_fallback.json.gz,
releases_fallback.json.gz, teams_fallback.json.gz, and posters_fallback.json.gz;
supports legacy .json too) and writes data/fallback/hikka_tiny.json — a compact
index "hikka_slug -> releases & posters" for the Hikka Plus browser extension
(block «Українською» on hikka.io anime pages).

No DB access: automatically invoked by fallback_builder.py, or run standalone:
    python backend/app/services/hikka_tiny_builder.py

Format (keys are short on purpose; empty fields are omitted):
{
  "v": 1,
  "at": "<generated_at of the anime snapshot>",
  "teams": { "<team_id>": ["<name>", "<logo url or null>"] },
  "anime": {
    "<hikka_slug>": {
      "id": <VOC-ALL anime id>,          # link: https://drbryanman.github.io/VOC-ALL/#/anime/<id>
      "p": [                             # optional: localized posters, main first
        ["<file_path>", "<author or team>"]
      ],
      "r": [                              # releases, primary versions first
        {
          "id": <release id>,             # link: .../#/release/<id>
          "t": [<team_id>, ...],
          "n": "<custom/historical team name>", # only when the release shows a different team name
          "s": "<status>",                # Завершено / В процесі / Закинуто / Субтитровано / ...
          "e": "<episodes dubbed>",  "es": "<episodes subbed>",
          "d": 1, "sb": 1,                # has dub / has subs
          "vc": <voice count>,
          "w": ["ТҐ", "Сайт", ...],       # where to watch (were_watch names)
          "site": "<sitelink>", "fex": "<fexlink>",
          "tor": <active torrent links count>,
          "tl": [["https://toloka.to/t...", "<release label>"], ...],  # active Toloka links
          "ver": "<version name>", "alt": 1,   # alt = not the primary version
          "u": "YYYY-MM-DD"               # last episodes update
        }
      ]
    }
  }
}
"""

import gzip
import hashlib
import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

ROOT = Path(__file__).resolve().parent.parent.parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.dub_constants import VOICE_TYPES

if sys.platform == "win32":
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except AttributeError:
            pass

SRC = ROOT / "data" / "fallback"
OUT = SRC / "hikka_tiny.json"
VOICE_TYPES_SET = frozenset(VOICE_TYPES)


def load_section(name: str, src_dir: Path = SRC) -> Dict[str, Any]:
    """Loads a fallback section from .json.gz (v2) with fallback to legacy .json (v1)."""
    gz_path = src_dir / f"{name}_fallback.json.gz"
    if gz_path.exists():
        with gzip.open(gz_path, "rt", encoding="utf-8") as f:
            return json.load(f)
    json_path = src_dir / f"{name}_fallback.json"
    if json_path.exists():
        with open(json_path, "r", encoding="utf-8") as f:
            return json.load(f)
    raise FileNotFoundError(f"Fallback file not found for section '{name}' in {src_dir}")


def _save_atomic_bytes(filepath: Path, payload: bytes) -> None:
    filepath.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = filepath.with_suffix(filepath.suffix + ".tmp")
    with open(tmp_path, "wb") as f:
        f.write(payload)
    os.replace(tmp_path, filepath)


def _extract_release_teams(
    raw_teams: List[Any],
    teams_by_id: Dict[int, Dict[str, Any]],
    used_teams: Dict[str, List[Optional[str]]],
) -> tuple[List[int], Optional[str]]:
    tids: List[int] = []
    custom: Optional[str] = None

    for entry in raw_teams:
        if isinstance(entry, list):
            if not entry:
                continue
            tid = entry[0]
            custom_name = entry[2] if len(entry) > 2 else ""
            diff_name = entry[3] if len(entry) > 3 else ""
            tinfo = teams_by_id.get(tid)
            tname = tinfo["name"] if tinfo else ""
            tlogo = tinfo.get("logo") if tinfo else None
            alt_name = custom_name or diff_name
        elif isinstance(entry, dict):
            tid = entry.get("id")
            if tid is None:
                continue
            tinfo = teams_by_id.get(tid)
            tname = entry.get("name") or (tinfo["name"] if tinfo else "")
            tlogo = entry.get("logo") if entry.get("logo") is not None else (tinfo.get("logo") if tinfo else None)
            alt_name = entry.get("custom_name") or entry.get("display_name") or ""
        else:
            continue

        tids.append(tid)
        if tname or str(tid) not in used_teams:
            used_teams.setdefault(str(tid), [tname, tlogo])
        if alt_name and alt_name != tname and custom is None:
            custom = alt_name

    return tids, custom


def _is_excluded_poster_path(file_path: str) -> bool:
    clean = file_path.strip().lstrip("/")
    return (
        clean.startswith("Постери/Невідсортовані/")
        or clean.startswith("images/Постери/Невідсортовані/")
    )


def _format_poster_credit(poster: Dict[str, Any]) -> str:
    author = str(poster.get("author") or "").strip()
    team = str(poster.get("team") or "").strip()
    if author and team:
        if author.lower() == team.lower():
            return author
        return f"{author} ({team})"
    return author or team


def build_hikka_tiny(src_dir: Path = SRC, out_path: Optional[Path] = None) -> Dict[str, Any]:
    """Builds hikka_tiny.json from anime, releases, teams, and posters fallback files."""
    target_out = out_path if out_path is not None else (src_dir / "hikka_tiny.json")

    anime_data = load_section("anime", src_dir)
    releases_data = load_section("releases", src_dir)
    try:
        teams_data = load_section("teams", src_dir)
    except FileNotFoundError:
        teams_data = {"items": []}
    try:
        posters_data = load_section("posters", src_dir)
    except FileNotFoundError:
        posters_data = {"items": []}

    rel_version = str((releases_data.get("metadata") or {}).get("version") or "1.0.0")
    is_v2_releases = rel_version.startswith("2.")

    teams_by_id: Dict[int, Dict[str, Any]] = {
        t["id"]: t for t in (teams_data.get("items") or []) if isinstance(t, dict) and "id" in t
    }

    posters_by_anime: Dict[int, List[Dict[str, Any]]] = {}
    posters_by_slug: Dict[str, List[Dict[str, Any]]] = {}
    for p in (posters_data.get("items") or []):
        if not isinstance(p, dict):
            continue
        fp = str(p.get("file_path") or "").strip()
        if not fp or _is_excluded_poster_path(fp):
            continue
        if p.get("anime_id") is not None:
            posters_by_anime.setdefault(p["anime_id"], []).append(p)
        elif p.get("hikka_slug"):
            posters_by_slug.setdefault(str(p["hikka_slug"]).strip(), []).append(p)

    releases_by_id: Dict[int, Dict[str, Any]] = {}
    releases_by_anime: Dict[int, List[Dict[str, Any]]] = {}
    for r in (releases_data.get("items") or []):
        rid = r["id"]
        releases_by_id[rid] = r
        linked_aids = list(r.get("anime_ids") or [])
        if not linked_aids and r.get("anime_titles"):
            linked_aids = [
                at["id"] for at in r["anime_titles"]
                if isinstance(at, dict) and at.get("id") is not None
            ]
        for aid in linked_aids:
            releases_by_anime.setdefault(aid, []).append(r)

    used_teams: Dict[str, List[Optional[str]]] = {}
    out_anime: Dict[str, Dict[str, Any]] = {}

    for a in (anime_data.get("items") or []):
        slug = a.get("hikka_slug")
        if not slug:
            continue

        aid = a["id"]
        rel_list = releases_by_anime.get(aid)
        if rel_list is None:
            # Legacy v1 fallback where anime.releases held references
            rel_list = []
            for ref in (a.get("releases") or []):
                ref_id = ref["id"] if isinstance(ref, dict) else ref
                found = releases_by_id.get(ref_id)
                if found:
                    rel_list.append(found)

        rows: List[Dict[str, Any]] = []
        for r in rel_list:
            tids, custom = _extract_release_teams(r.get("teams") or [], teams_by_id, used_teams)

            raw_status = r.get("status")
            is_dropped = bool(r.get("is_pseudo_dropped")) or (
                raw_status == "Призупинено" and bool(r.get("dropped_date"))
            )
            status = "Закинуто" if is_dropped else raw_status

            dub_info = r.get("dub_info") or []
            sub_info_clean = [s for s in (r.get("sub_info") or []) if s and s != "Відсутні"]
            ep_voice = (r.get("episodes") or "").strip()
            ep_sub = (r.get("episodes_sub") or "").strip()
            voice_count = r.get("voice_count") or 0

            has_voice_tag = any(tag in VOICE_TYPES_SET for tag in dub_info)
            has_dub = bool(voice_count > 0 or has_voice_tag or (ep_voice and raw_status != "Субтитровано"))

            has_sub_links = bool(r.get("sub_release_ids") or r.get("sub_releases"))
            has_dub_sub_tag = any(
                ("+ субтитри" in str(tag) or str(tag) == "Субтитри") for tag in dub_info
            )
            has_subs = bool(
                ep_sub or sub_info_clean or has_sub_links or raw_status == "Субтитровано" or has_dub_sub_tag
            )

            if is_v2_releases:
                is_primary = bool(r.get("is_primary_version"))
            else:
                is_primary = bool(r.get("is_primary_version", True))

            watch_names = [
                w["name"]
                for w in (r.get("were_watch") or [])
                if isinstance(w, dict) and w.get("name")
            ] or None

            active_torrents = [
                x
                for x in (r.get("torrent_links") or [])
                if isinstance(x, dict) and x.get("status", "active") == "active"
            ]
            tor_count = len(active_torrents) or None
            toloka_links: List[List[str]] = []
            seen_tl = set()
            for x in active_torrents:
                href = str(x.get("href") or "").strip()
                if href and "toloka.to" in href.lower() and href not in seen_tl:
                    seen_tl.add(href)
                    label = str(x.get("text") or "").strip()
                    if label == href:
                        label = ""
                    toloka_links.append([href, label])

            row = {
                "id": r["id"],
                "t": tids,
                "n": custom,
                "s": status,
                "e": ep_voice or None,
                "es": ep_sub or None,
                "d": 1 if has_dub else None,
                "sb": 1 if has_subs else None,
                "vc": voice_count or None,
                "w": watch_names,
                "site": r.get("sitelink"),
                "fex": r.get("fexlink"),
                "tor": tor_count,
                "tl": toloka_links or None,
                "ver": r.get("version_name"),
                "alt": None if is_primary else 1,
                "u": (r.get("episodes_last_update") or "")[:10] or None,
            }
            rows.append({k: v for k, v in row.items() if v not in (None, [], "")})

        raw_posters = list(posters_by_anime.get(aid) or [])
        if slug in posters_by_slug:
            raw_posters.extend(posters_by_slug[slug])
        raw_posters.sort(
            key=lambda p: (
                0 if p.get("is_main") else 1,
                0 if not p.get("release_id") else 1,
                -int(p.get("id") or 0),
            )
        )
        posters_list: List[List[str]] = []
        seen_paths = set()
        for p in raw_posters:
            fp = str(p.get("file_path") or "").strip()
            if fp and fp not in seen_paths:
                seen_paths.add(fp)
                posters_list.append([fp, _format_poster_credit(p)])

        if rows or posters_list:
            rows.sort(key=lambda x: (x.get("alt", 0), -x["id"]))
            entry: Dict[str, Any] = {"id": aid, "r": rows}
            if posters_list:
                entry["p"] = posters_list
            out_anime[slug] = entry

    payload = {
        "v": 1,
        "at": (anime_data.get("metadata") or {}).get("generated_at"),
        "teams": used_teams,
        "anime": out_anime,
    }
    raw_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    _save_atomic_bytes(target_out, raw_bytes)

    sha256_short = hashlib.sha256(raw_bytes).hexdigest()[:16]
    size_bytes = len(raw_bytes)
    print(f"[✓] {target_out.name}: {len(out_anime)} тайтлів, {len(used_teams)} команд ({size_bytes / 1024:.1f} КБ)")
    return {
        "section": "hikka_tiny",
        "file": target_out.name,
        "file_name": target_out.name,
        "sha256": sha256_short,
        "size_bytes": size_bytes,
        "raw_bytes": size_bytes,
        "size_kb": round(size_bytes / 1024, 1),
        "size_mb": round(size_bytes / (1024 * 1024), 2),
        "count": len(out_anime),
        "teams_count": len(used_teams),
    }


def main() -> int:
    build_hikka_tiny()
    return 0


if __name__ == "__main__":
    sys.exit(main())
