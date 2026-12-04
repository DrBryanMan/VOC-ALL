#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Standalone JSON Fallback Generator for VOC-ALL Catalog:
Reads data from PostgreSQL and generates normalized, pre-compressed (.json.gz)
section-based fallback files plus a lightweight manifest.json:
  - data/fallback/manifest.json
  - data/fallback/releases_fallback.json.gz
  - data/fallback/anime_fallback.json.gz
  - data/fallback/teams_fallback.json.gz
  - data/fallback/people_fallback.json.gz
  - data/fallback/posters_fallback.json.gz
  - data/fallback/stats_fallback.json.gz
  - data/fallback/search_index_fallback.json.gz
"""

import os
import sys
import json
import gzip
import hashlib
import argparse
from datetime import datetime, date
from decimal import Decimal
from uuid import UUID
from pathlib import Path
from typing import Any, Dict, Optional, Set

# Adjust path to find backend modules (backend/app/services/fallback_builder.py -> project root)
BASE_DIR = str(Path(__file__).resolve().parent.parent.parent.parent)
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from backend.app.config import settings
from backend.app.db import get_cursor
from backend.app.repositories.release_repo import ReleaseRepository, resolve_team_identity

# Windows utf-8 safe console
if sys.platform == "win32":
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except AttributeError:
            pass

OUTPUT_DIR = str(settings.BASE_DIR / "data" / "fallback")
SCHEMA_VERSION = "2.0.0"

SECTION_GZ_FILES = {
    "releases": "releases_fallback.json.gz",
    "anime": "anime_fallback.json.gz",
    "teams": "teams_fallback.json.gz",
    "people": "people_fallback.json.gz",
    "posters": "posters_fallback.json.gz",
    "stats": "stats_fallback.json.gz",
    "search_index": "search_index_fallback.json.gz",
}

ALL_MANIFEST_FILES = {
    **SECTION_GZ_FILES,
    "hikka_tiny": "hikka_tiny.json",
}


class CustomJsonEncoder(json.JSONEncoder):
    """Handles serialization of dates, datetimes, decimals, and UUIDs."""

    def default(self, obj):
        if isinstance(obj, (datetime, date)):
            return obj.isoformat()
        if isinstance(obj, UUID):
            return str(obj)
        if isinstance(obj, Decimal):
            return float(obj)
        if isinstance(obj, set):
            return list(obj)
        return super().default(obj)


def _is_empty_value(val: Any) -> bool:
    if val is None or val is False:
        return True
    if isinstance(val, str) and val == "":
        return True
    if isinstance(val, (list, dict)) and len(val) == 0:
        return True
    return False


def strip_empty(obj: Any, drop_keys: Optional[Set[str]] = None) -> Any:
    """Recursively strips null/empty/False fields and dropped keys while preserving 0 integers."""
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            if drop_keys and k in drop_keys:
                continue
            cleaned = strip_empty(v, drop_keys)
            if not _is_empty_value(cleaned):
                out[k] = cleaned
        return out
    if isinstance(obj, list):
        return [strip_empty(x, drop_keys) for x in obj]
    return obj


def _trim_tuple(values: list) -> list:
    """Removes trailing None / '' / 0 values from compact positional tuples."""
    end = len(values)
    while end > 1 and (values[end - 1] is None or values[end - 1] == "" or values[end - 1] == 0):
        end -= 1
    return values[:end]


def save_atomic_bytes(filepath: str, raw_bytes: bytes) -> None:
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    temp_path = filepath + ".tmp"
    with open(temp_path, "wb") as f:
        f.write(raw_bytes)
    os.replace(temp_path, filepath)


def save_atomic_gzip_json(section: str, data: dict) -> dict:
    """Serializes JSON deterministically, gzips at level 9 (mtime=0), writes atomically."""
    filename = SECTION_GZ_FILES[section]
    filepath = os.path.join(OUTPUT_DIR, filename)

    json_bytes = json.dumps(
        data,
        ensure_ascii=False,
        indent=None,
        separators=(",", ":"),
        cls=CustomJsonEncoder,
    ).encode("utf-8")

    gz_bytes = gzip.compress(json_bytes, compresslevel=9, mtime=0)
    save_atomic_bytes(filepath, gz_bytes)

    # Remove legacy uncompressed .json file if present so only .json.gz + manifest remain
    legacy_path = os.path.join(OUTPUT_DIR, f"{section}_fallback.json")
    if os.path.exists(legacy_path):
        try:
            os.remove(legacy_path)
        except OSError:
            pass

    sha256_short = hashlib.sha256(gz_bytes).hexdigest()[:16]
    return {
        "file": filename,
        "sha256": sha256_short,
        "size_bytes": len(gz_bytes),
        "raw_bytes": len(json_bytes),
        "size_kb": round(len(gz_bytes) / 1024, 1),
        "size_mb": round(len(gz_bytes) / (1024 * 1024), 2),
    }


def update_manifest(section_entries: Dict[str, Dict[str, Any]]) -> dict:
    """Updates data/fallback/manifest.json with latest hashes, sizes, and item counts."""
    manifest_path = os.path.join(OUTPUT_DIR, "manifest.json")
    existing_sections: Dict[str, Any] = {}
    if os.path.exists(manifest_path):
        try:
            with open(manifest_path, "r", encoding="utf-8") as f:
                existing = json.load(f)
                if isinstance(existing, dict) and isinstance(existing.get("sections"), dict):
                    existing_sections = existing["sections"]
        except Exception:
            existing_sections = {}

    now_iso = datetime.now().isoformat(timespec="seconds")
    now_display = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    for sec_name, info in section_entries.items():
        existing_sections[sec_name] = {
            "file": info["file"],
            "sha256": info["sha256"],
            "size_bytes": info["size_bytes"],
            "raw_bytes": info["raw_bytes"],
            "count": info.get("count", 0),
            "updated_at": now_display,
            "generated_at": now_iso,
        }

    # Drop entries for files that no longer exist on disk
    cleaned_sections = {}
    for sec_name, filename in ALL_MANIFEST_FILES.items():
        filepath = os.path.join(OUTPUT_DIR, filename)
        if not os.path.exists(filepath):
            continue
        if sec_name in existing_sections:
            cleaned_sections[sec_name] = existing_sections[sec_name]
        else:
            raw_file_bytes = Path(filepath).read_bytes()
            stat = os.stat(filepath)
            count = 0
            try:
                if filename.endswith(".gz"):
                    parsed = json.loads(gzip.decompress(raw_file_bytes).decode("utf-8"))
                else:
                    parsed = json.loads(raw_file_bytes.decode("utf-8"))
                count = (
                    parsed.get("metadata", {}).get("total_items")
                    if isinstance(parsed.get("metadata"), dict)
                    else None
                )
                if count is None and isinstance(parsed.get("items"), list):
                    count = len(parsed["items"])
                elif count is None and isinstance(parsed.get("anime"), dict):
                    count = len(parsed["anime"])
                count = int(count or 0)
            except Exception:
                count = 0
            cleaned_sections[sec_name] = {
                "file": filename,
                "sha256": hashlib.sha256(raw_file_bytes).hexdigest()[:16],
                "size_bytes": len(raw_file_bytes),
                "raw_bytes": 0 if filename.endswith(".gz") else len(raw_file_bytes),
                "count": count,
                "updated_at": datetime.fromtimestamp(stat.st_mtime).strftime("%Y-%m-%d %H:%M:%S"),
                "generated_at": datetime.fromtimestamp(stat.st_mtime).isoformat(timespec="seconds"),
            }

    manifest = {
        "version": SCHEMA_VERSION,
        "generated_at": now_iso,
        "sections": cleaned_sections,
    }
    manifest_bytes = json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8")
    save_atomic_bytes(manifest_path, manifest_bytes)
    return manifest


def build_releases_fallback() -> dict:
    print("[*] Генерація розділу 'releases'...")
    with get_cursor() as cur:
        cur.execute("""
            SELECT
                r.id, r.title, r.status, r.poster, r.episodes, r.episodes_sub,
                r.dub_info, r.sub_info, r.were_watch, r.torrent_links,
                r.fexlink, r.sitelink, r.start_date, r.end_date, r.dropped_date,
                r.version_name, r.is_primary_version,
                r.episodes_last_update, r.torrent_links_last_added, r.created_time, r.last_edited
            FROM anime_releases r
            ORDER BY r.id DESC;
        """)
        releases = cur.fetchall()
        pseudo_ids = ReleaseRepository.get_pseudo_dropped_release_ids()

        cur.execute("""
            SELECT
                rt.release_id,
                t.id, t.name, t.logo, rt.is_collab, rt.custom_name,
                COALESCE(
                    (SELECT json_agg(json_build_object('name', tfn.name, 'renamed_at', tfn.renamed_at, 'logo', tfn.logo) ORDER BY tfn.renamed_at ASC)
                     FROM team_former_names tfn WHERE tfn.team_id = t.id),
                    '[]'::json
                ) AS former_names
            FROM teams t
            JOIN release_teams rt ON rt.team_id = t.id
            ORDER BY rt.is_collab ASC, t.name ASC;
        """)
        teams_by_rel: Dict[int, list] = {}
        for row in cur.fetchall():
            teams_by_rel.setdefault(row["release_id"], []).append(row)

        cur.execute("""
            SELECT atr.release_id, a.id AS title_id
            FROM anime_titles a
            JOIN anime_title_releases atr ON atr.title_id = a.id
            ORDER BY a.year ASC NULLS LAST, a.id ASC;
        """)
        title_ids_by_rel: Dict[int, list] = {}
        for row in cur.fetchall():
            title_ids_by_rel.setdefault(row["release_id"], []).append(row["title_id"])

        cur.execute("""
            SELECT ars.dubbed_release_id, ars.subbed_release_id
            FROM anime_release_subtitles ars
            ORDER BY ars.dubbed_release_id ASC, ars.subbed_release_id ASC;
        """)
        sub_ids_by_rel: Dict[int, list] = {}
        for row in cur.fetchall():
            sub_ids_by_rel.setdefault(row["dubbed_release_id"], []).append(row["subbed_release_id"])

        cur.execute("""
            SELECT
                arp.release_id,
                arp.person_id,
                arp.role,
                arp.extra_info,
                arp.guest_team_id
            FROM anime_release_people arp
            JOIN people p ON p.id = arp.person_id
            ORDER BY arp.role ASC, p.name ASC;
        """)
        people_by_rel: Dict[int, list] = {}
        for row in cur.fetchall():
            people_by_rel.setdefault(row["release_id"], []).append(row)

    items = []
    for r in releases:
        rid = r["id"]
        rel_teams = teams_by_rel.get(rid, [])
        compact_teams = []
        for t in rel_teams:
            display_name, display_logo = resolve_team_identity(
                t, r["status"], r["end_date"], r["start_date"]
            )
            diff_name = display_name if display_name and display_name != t["name"] else ""
            diff_logo = display_logo if display_logo and display_logo != t.get("logo") else ""
            compact_teams.append(_trim_tuple([
                t["id"],
                1 if t.get("is_collab") else 0,
                t.get("custom_name") or "",
                diff_name,
                diff_logo,
            ]))

        rel_people = people_by_rel.get(rid, [])
        voice_count = len({p["person_id"] for p in rel_people if p.get("role") == "voice"})
        compact_people = [
            _trim_tuple([
                p["person_id"],
                p["role"],
                p.get("extra_info") or "",
                p.get("guest_team_id") or 0,
            ])
            for p in rel_people
        ]

        st = (r.get("status") or "Невідомо").strip()
        item = strip_empty({
            "id": rid,
            "title": r["title"],
            "status": st,
            "poster": r.get("poster"),
            "episodes": r.get("episodes"),
            "episodes_sub": r.get("episodes_sub"),
            "dub_info": r.get("dub_info") or [],
            "voice_count": voice_count or None,
            "sub_info": r.get("sub_info") or [],
            "were_watch": r.get("were_watch") or [],
            "torrent_links": r.get("torrent_links") or [],
            "fexlink": r.get("fexlink"),
            "sitelink": r.get("sitelink"),
            "start_date": r.get("start_date"),
            "end_date": r.get("end_date"),
            "dropped_date": r.get("dropped_date"),
            "version_name": r.get("version_name"),
            "is_primary_version": bool(r.get("is_primary_version")),
            "is_pseudo_dropped": rid in pseudo_ids,
            "episodes_last_update": r.get("episodes_last_update"),
            "torrent_links_last_added": r.get("torrent_links_last_added"),
            "created_time": r.get("created_time"),
            "last_edited": r.get("last_edited"),
            "teams": compact_teams,
            "anime_ids": title_ids_by_rel.get(rid, []),
            "sub_release_ids": sub_ids_by_rel.get(rid, []),
            "people": compact_people,
        })
        items.append(item)

    payload = {
        "metadata": {
            "section": "releases",
            "version": SCHEMA_VERSION,
            "generated_at": datetime.now().isoformat(timespec="seconds"),
            "total_items": len(items),
            "is_fallback": True,
        },
        "items": items,
    }
    saved = save_atomic_gzip_json("releases", payload)
    saved["section"] = "releases"
    saved["file_name"] = saved["file"]
    saved["count"] = len(items)
    print(f"[✓] {saved['file']}: {len(items)} записів ({saved['size_kb']:.1f} КБ gz / {saved['raw_bytes']/1024:.1f} КБ json)")
    return saved


def build_anime_fallback() -> dict:
    print("[*] Генерація розділу 'anime'...")
    with get_cursor() as cur:
        cur.execute("""
            SELECT
                a.id, a.title, a.romaji, a.synonyms,
                a.media_type, a.format, a.format_cpr, a.year, a.genre, a.status,
                a.season, a.duration, a.score_mal, a.score_hikka, a.scoredby_mal, a.scoredby_hikka,
                a.anitube, a.uaserial, a.uakino, a.mikai, a.tg_channel, a.episodes,
                a.source, a.mal_id, a.cover, a.poster, a.hikka_url, a.hikka_slug,
                a.hikka_poster, a.created_time, a.last_edited,
                COUNT(DISTINCT atr.release_id) AS releases_count
            FROM anime_titles a
            LEFT JOIN anime_title_releases atr ON atr.title_id = a.id
            GROUP BY a.id
            ORDER BY a.id DESC;
        """)
        anime_rows = cur.fetchall()

        cur.execute("""
            SELECT title_id, related_title_id, relation_type
            FROM anime_title_relations
            ORDER BY title_id ASC, related_title_id ASC;
        """)
        relations_by_anime: Dict[int, list] = {}
        for row in cur.fetchall():
            relations_by_anime.setdefault(row["title_id"], []).append([
                row["related_title_id"],
                row["relation_type"],
            ])

        cur.execute("""
            SELECT
                af.title_id,
                f.id AS franchise_id,
                f.name AS franchise_name,
                af.order_index,
                COUNT(*) OVER (PARTITION BY f.id) AS titles_count
            FROM anime_franchises af
            JOIN franchises f ON f.id = af.franchise_id;
        """)
        franchise_by_anime: Dict[int, tuple] = {}
        franchises_dict: Dict[str, dict] = {}
        for row in cur.fetchall():
            aid = row["title_id"]
            fid = row["franchise_id"]
            if aid not in franchise_by_anime:
                franchise_by_anime[aid] = (fid, row.get("order_index"))
            fid_str = str(fid)
            if fid_str not in franchises_dict:
                franchises_dict[fid_str] = {
                    "name": row["franchise_name"],
                    "titles_count": row["titles_count"],
                }

    year_set = set()
    format_set = set()
    status_set = set()
    genre_counter: Dict[str, int] = {}

    items = []
    for a in anime_rows:
        aid = a["id"]
        yr = a.get("year")
        if yr:
            year_set.add(yr)
        fmt = a.get("format")
        if fmt:
            format_set.add(fmt)
        st = a.get("status")
        if st:
            status_set.add(st)

        raw_genres = a.get("genre") or ""
        for g in (x.strip().lower() for x in raw_genres.split(",") if x.strip()):
            genre_counter[g] = genre_counter.get(g, 0) + 1

        fr_info = franchise_by_anime.get(aid)
        media_type = a.get("media_type")
        item = strip_empty({
            "id": aid,
            "title": a["title"],
            "romaji": a.get("romaji"),
            "synonyms": a.get("synonyms") or [],
            "media_type": media_type if media_type and media_type != "Аніме" else None,
            "format": fmt,
            "format_cpr": a.get("format_cpr"),
            "year": yr,
            "genre": raw_genres or None,
            "status": st,
            "season": a.get("season"),
            "duration": a.get("duration"),
            "score_mal": a.get("score_mal"),
            "score_hikka": a.get("score_hikka"),
            "scoredby_mal": a.get("scoredby_mal"),
            "scoredby_hikka": a.get("scoredby_hikka"),
            "anitube": a.get("anitube"),
            "uaserial": a.get("uaserial"),
            "uakino": a.get("uakino"),
            "mikai": a.get("mikai"),
            "tg_channel": a.get("tg_channel"),
            "episodes": a.get("episodes"),
            "source": a.get("source"),
            "mal_id": a.get("mal_id"),
            "cover": a.get("cover"),
            "poster": a.get("poster"),
            "hikka_url": a.get("hikka_url"),
            "hikka_slug": a.get("hikka_slug"),
            "hikka_poster": a.get("hikka_poster"),
            "created_time": a.get("created_time"),
            "last_edited": a.get("last_edited"),
            "releases_count": a.get("releases_count") or None,
            "relations": relations_by_anime.get(aid, []),
            "franchise_id": fr_info[0] if fr_info else None,
            "franchise_order": fr_info[1] if fr_info and fr_info[1] is not None else None,
        })
        items.append(item)

    facets = {
        "years": sorted(list(year_set), reverse=True),
        "formats": sorted(list(format_set)),
        "statuses": sorted(list(status_set)),
        "genres": [k for k, _ in sorted(genre_counter.items(), key=lambda x: x[1], reverse=True)],
        "total_count": len(items),
    }

    payload = {
        "metadata": {
            "section": "anime",
            "version": SCHEMA_VERSION,
            "generated_at": datetime.now().isoformat(timespec="seconds"),
            "total_items": len(items),
            "is_fallback": True,
        },
        "facets": facets,
        "franchises": franchises_dict,
        "items": items,
    }
    saved = save_atomic_gzip_json("anime", payload)
    saved["section"] = "anime"
    saved["file_name"] = saved["file"]
    saved["count"] = len(items)
    print(f"[✓] {saved['file']}: {len(items)} записів ({saved['size_kb']:.1f} КБ gz / {saved['raw_bytes']/1024:.1f} КБ json)")
    return saved


def build_teams_fallback() -> dict:
    print("[*] Генерація розділу 'teams'...")
    with get_cursor() as cur:
        cur.execute("""
            SELECT
                t.id, t.name, t.altname, t.cover, t.logo,
                t.founded, t.stopped_at, t.type_team, t.type_activity, t.status,
                t.site, t.anitube, t.youtube, t.insta, t.tiktok, t.tg, t.tg_video,
                t.created_time, t.last_edited,
                (SELECT COUNT(DISTINCT rt.release_id) FROM release_teams rt WHERE rt.team_id = t.id) AS releases_count,
                (SELECT COUNT(DISTINCT tm.person_id) FROM team_members tm WHERE tm.team_id = t.id) AS members_count,
                COALESCE(
                    (SELECT json_agg(json_build_object('id', tfn.id, 'name', tfn.name, 'renamed_at', tfn.renamed_at, 'logo', tfn.logo) ORDER BY tfn.renamed_at ASC)
                     FROM team_former_names tfn WHERE tfn.team_id = t.id),
                    '[]'::json
                ) AS former_names
            FROM teams t
            ORDER BY releases_count DESC, t.name ASC;
        """)
        team_rows = cur.fetchall()

        cur.execute("""
            SELECT
                tm.team_id,
                p.id AS person_id,
                tm.is_current,
                COUNT(DISTINCT rt.release_id) AS works_count
            FROM team_members tm
            JOIN people p ON p.id = tm.person_id
            LEFT JOIN anime_release_people arp ON arp.person_id = p.id
                AND NOT EXISTS (
                    SELECT 1 FROM anime_release_absorptions ara
                    WHERE ara.child_release_id = arp.release_id
                )
            LEFT JOIN release_teams rt ON rt.release_id = arp.release_id
                AND rt.team_id = tm.team_id
                AND (rt.is_collab IS FALSE OR rt.is_collab IS NULL)
            GROUP BY tm.team_id, p.id, p.name, tm.is_current
            ORDER BY tm.team_id ASC, tm.is_current DESC, works_count DESC, p.name ASC;
        """)
        members_by_team: Dict[int, list] = {}
        for row in cur.fetchall():
            members_by_team.setdefault(row["team_id"], []).append([
                row["person_id"],
                int(row.get("works_count") or 0),
                1 if row.get("is_current", True) else 0,
            ])

        cur.execute("""
            SELECT
                rt.team_id,
                p.id AS person_id,
                COUNT(DISTINCT arp.release_id) AS works_count
            FROM people p
            JOIN anime_release_people arp ON arp.person_id = p.id
            JOIN release_teams rt ON rt.release_id = arp.release_id
            WHERE (rt.is_collab IS FALSE OR rt.is_collab IS NULL)
              AND NOT EXISTS (
                  SELECT 1 FROM team_members tm
                  WHERE tm.team_id = rt.team_id AND tm.person_id = p.id
              )
              AND NOT EXISTS (
                  SELECT 1 FROM anime_release_absorptions ara
                  WHERE ara.child_release_id = arp.release_id
              )
            GROUP BY rt.team_id, p.id, p.name
            ORDER BY rt.team_id ASC, works_count DESC, p.name ASC;
        """)
        collaborators_by_team: Dict[int, list] = {}
        for row in cur.fetchall():
            collaborators_by_team.setdefault(row["team_id"], []).append([
                row["person_id"],
                int(row.get("works_count") or 0),
            ])

    status_set = set()
    type_set = set()

    items = []
    for t in team_rows:
        tid = t["id"]
        st = (t.get("status") or "Невідомо").strip()
        status_set.add(st)
        types = t.get("type_team") or []
        for tp in types:
            if tp:
                type_set.add(tp.strip())

        item = strip_empty({
            "id": tid,
            "name": t["name"],
            "altname": t.get("altname") or [],
            "cover": t.get("cover"),
            "logo": t.get("logo"),
            "founded": t.get("founded"),
            "stopped_at": t.get("stopped_at"),
            "type_team": types,
            "type_activity": t.get("type_activity") or [],
            "status": st,
            "site": t.get("site"),
            "anitube": t.get("anitube"),
            "youtube": t.get("youtube"),
            "insta": t.get("insta"),
            "tiktok": t.get("tiktok"),
            "tg": t.get("tg"),
            "tg_video": t.get("tg_video"),
            "created_time": t.get("created_time"),
            "last_edited": t.get("last_edited"),
            "releases_count": t.get("releases_count") or None,
            "members_count": t.get("members_count") or None,
            "former_names": t.get("former_names") or [],
            "members": members_by_team.get(tid, []),
            "collaborators": collaborators_by_team.get(tid, []),
        })
        items.append(item)

    facets = {
        "statuses": sorted(list(status_set)),
        "type_teams": sorted(list(type_set)),
        "total_count": len(items),
    }

    payload = {
        "metadata": {
            "section": "teams",
            "version": SCHEMA_VERSION,
            "generated_at": datetime.now().isoformat(timespec="seconds"),
            "total_items": len(items),
            "is_fallback": True,
        },
        "facets": facets,
        "items": items,
    }
    saved = save_atomic_gzip_json("teams", payload)
    saved["section"] = "teams"
    saved["file_name"] = saved["file"]
    saved["count"] = len(items)
    print(f"[✓] {saved['file']}: {len(items)} записів ({saved['size_kb']:.1f} КБ gz / {saved['raw_bytes']/1024:.1f} КБ json)")
    return saved


def build_people_fallback() -> dict:
    print("[*] Генерація розділу 'people'...")
    with get_cursor() as cur:
        cur.execute("""
            SELECT
                p.id, p.name, p.real_name, p.synonyms, p.roles,
                p.birth_date, p.avatar, p.cover, p.tg, p.tg_channel, p.youtube,
                p.tiktok, p.instagram, p.service_status, p.fallen_date, p.service_note,
                p.created_time, p.last_edited,
                (SELECT COUNT(DISTINCT arp.release_id) FROM anime_release_people arp WHERE arp.person_id = p.id) AS releases_count
            FROM people p
            ORDER BY releases_count DESC, p.name ASC;
        """)
        people_rows = cur.fetchall()

        cur.execute("""
            SELECT tm.person_id, tm.team_id, tm.is_current
            FROM team_members tm
            JOIN teams t ON t.id = tm.team_id
            ORDER BY tm.person_id ASC, tm.is_current DESC, t.name ASC;
        """)
        teams_by_person: Dict[int, list] = {}
        for row in cur.fetchall():
            teams_by_person.setdefault(row["person_id"], []).append([
                row["team_id"],
                1 if row.get("is_current", True) else 0,
            ])

    role_counter: Dict[str, int] = {}
    items = []
    for p in people_rows:
        pid = p["id"]
        roles = p.get("roles") or []
        for r in roles:
            if r:
                r_clean = r.strip()
                role_counter[r_clean] = role_counter.get(r_clean, 0) + 1

        item = strip_empty({
            "id": pid,
            "name": p["name"],
            "real_name": p.get("real_name"),
            "synonyms": p.get("synonyms") or [],
            "roles": roles,
            "birth_date": p.get("birth_date"),
            "avatar": p.get("avatar"),
            "cover": p.get("cover"),
            "tg": p.get("tg"),
            "tg_channel": p.get("tg_channel"),
            "youtube": p.get("youtube"),
            "tiktok": p.get("tiktok"),
            "instagram": p.get("instagram"),
            "service_status": p.get("service_status"),
            "fallen_date": p.get("fallen_date"),
            "service_note": p.get("service_note"),
            "created_time": p.get("created_time"),
            "last_edited": p.get("last_edited"),
            "releases_count": p.get("releases_count") or None,
            "teams": teams_by_person.get(pid, []),
        })
        items.append(item)

    facets = {
        "roles": [k for k, _ in sorted(role_counter.items(), key=lambda x: x[1], reverse=True)],
        "total_count": len(items),
    }

    payload = {
        "metadata": {
            "section": "people",
            "version": SCHEMA_VERSION,
            "generated_at": datetime.now().isoformat(timespec="seconds"),
            "total_items": len(items),
            "is_fallback": True,
        },
        "facets": facets,
        "items": items,
    }
    saved = save_atomic_gzip_json("people", payload)
    saved["section"] = "people"
    saved["file_name"] = saved["file"]
    saved["count"] = len(items)
    print(f"[✓] {saved['file']}: {len(items)} записів ({saved['size_kb']:.1f} КБ gz / {saved['raw_bytes']/1024:.1f} КБ json)")
    return saved


def build_posters_fallback() -> dict:
    print("[*] Генерація розділу 'posters'...")
    with get_cursor() as cur:
        cur.execute("""
            SELECT
                p.id, p.anime_id, p.release_id, p.hikka_slug, p.category,
                p.author, p.team, p.filename, p.file_path, p.is_main,
                p.is_release_main,
                a.title AS anime_title,
                r.title AS release_title
            FROM anime_posters p
            LEFT JOIN anime_titles a ON a.id = p.anime_id
            LEFT JOIN anime_releases r ON r.id = p.release_id
            ORDER BY p.id DESC;
        """)
        posters_rows = cur.fetchall()

    items = []
    for p in posters_rows:
        cat = p.get("category") or "Загальні"
        item = strip_empty({
            "id": p["id"],
            "anime_id": p.get("anime_id"),
            "release_id": p.get("release_id"),
            "anime_title": p.get("anime_title"),
            "release_title": p.get("release_title"),
            "hikka_slug": p.get("hikka_slug"),
            "category": cat,
            "author": p.get("author"),
            "team": p.get("team"),
            "filename": p["filename"],
            "file_path": p["file_path"],
            "is_main": bool(p.get("is_main")),
            "is_release_main": bool(p.get("is_release_main")),
        })
        items.append(item)

    payload = {
        "metadata": {
            "section": "posters",
            "version": SCHEMA_VERSION,
            "generated_at": datetime.now().isoformat(timespec="seconds"),
            "total_items": len(items),
            "is_fallback": True,
        },
        "items": items,
    }
    saved = save_atomic_gzip_json("posters", payload)
    saved["section"] = "posters"
    saved["file_name"] = saved["file"]
    saved["count"] = len(items)
    print(f"[✓] {saved['file']}: {len(items)} записів ({saved['size_kb']:.1f} КБ gz / {saved['raw_bytes']/1024:.1f} КБ json)")
    return saved


def build_stats_fallback() -> dict:
    print("[*] Генерація розділу 'stats'...")
    from backend.app.repositories.stats_repo import StatsRepository
    from backend.app.repositories.anime_repo import AnimeRepository

    stats_summary = StatsRepository.get_stats()
    latest_releases = strip_empty(ReleaseRepository.get_latest_added_releases(limit=12), drop_keys={"notion_id"})
    latest_anime = strip_empty(AnimeRepository.get_latest_added_titles(limit=12), drop_keys={"notion_id"})
    recent_updates = strip_empty(ReleaseRepository.get_recent_updates(limit=30), drop_keys={"notion_id"})
    timeline = strip_empty(ReleaseRepository.get_timeline_releases(), drop_keys={"notion_id"})

    payload = {
        "metadata": {
            "section": "stats",
            "version": SCHEMA_VERSION,
            "generated_at": datetime.now().isoformat(timespec="seconds"),
            "is_fallback": True,
        },
        "stats": stats_summary,
        "latest_releases": latest_releases,
        "latest_anime": latest_anime,
        "recent_updates": recent_updates,
        "timeline": timeline,
    }
    saved = save_atomic_gzip_json("stats", payload)
    saved["section"] = "stats"
    saved["file_name"] = saved["file"]
    saved["count"] = len(timeline) if isinstance(timeline, list) else 0
    print(f"[✓] {saved['file']}: ({saved['size_kb']:.1f} КБ gz / {saved['raw_bytes']/1024:.1f} КБ json)")
    return saved


def build_search_index_fallback() -> dict:
    print("[*] Генерація розділу 'search_index'...")
    with get_cursor() as cur:
        cur.execute("""
            SELECT a.id, a.title, a.romaji, a.synonyms, a.format, a.year, a.status,
                   a.poster, a.hikka_poster, a.cover, a.score_mal, a.score_hikka
            FROM anime_titles a
            ORDER BY a.id DESC;
        """)
        anime_rows = cur.fetchall()

        cur.execute("""
            SELECT r.id, r.title, r.status,
                   COALESCE(r.poster, a.hikka_poster, a.cover, a.poster) AS poster
            FROM anime_releases r
            LEFT JOIN LATERAL (
                SELECT a.hikka_poster, a.cover, a.poster
                FROM anime_title_releases atr
                JOIN anime_titles a ON a.id = atr.title_id
                WHERE atr.release_id = r.id
                ORDER BY a.year ASC NULLS LAST, a.id ASC
                LIMIT 1
            ) a ON TRUE
            ORDER BY r.id DESC;
        """)
        release_rows = cur.fetchall()

        cur.execute("""
            SELECT rt.release_id, t.name
            FROM release_teams rt
            JOIN teams t ON t.id = rt.team_id
            ORDER BY rt.is_collab ASC, t.name ASC;
        """)
        rel_teams_map: Dict[int, list] = {}
        for row in cur.fetchall():
            rel_teams_map.setdefault(row["release_id"], []).append(row["name"])

        cur.execute("""
            SELECT t.id, t.name, t.altname, t.type_team, t.logo, t.status,
                   COALESCE(
                       (SELECT json_agg(tfn.name ORDER BY tfn.renamed_at ASC)
                        FROM team_former_names tfn WHERE tfn.team_id = t.id),
                       '[]'::json
                   ) AS former_names
            FROM teams t
            ORDER BY t.id DESC;
        """)
        team_rows = cur.fetchall()

        cur.execute("""
            SELECT p.id, p.name, p.real_name, p.synonyms, p.roles, p.avatar,
                   (SELECT t.name FROM team_members tm JOIN teams t ON t.id = tm.team_id WHERE tm.person_id = p.id LIMIT 1) AS team_name,
                   (SELECT COUNT(DISTINCT arp.release_id) FROM anime_release_people arp WHERE arp.person_id = p.id) AS releases_count
            FROM people p
            ORDER BY p.id DESC;
        """)
        people_rows = cur.fetchall()

    anime_idx = [
        strip_empty({
            "id": a["id"],
            "title": a["title"],
            "romaji": a.get("romaji"),
            "synonyms": a.get("synonyms") or [],
            "subtitle": " • ".join([x for x in [a.get("format"), str(a.get("year")) if a.get("year") else None] if x]) or None,
            "image": a.get("poster") or a.get("hikka_poster") or a.get("cover"),
            "badge": a.get("status"),
            "score": float(a["score_hikka"] or a["score_mal"]) if (a.get("score_hikka") or a.get("score_mal")) else None,
        })
        for a in anime_rows
    ]
    releases_idx = [
        strip_empty({
            "id": r["id"],
            "title": r["title"],
            "teams": rel_teams_map.get(r["id"], []),
            "image": r.get("poster"),
            "badge": r.get("status"),
        })
        for r in release_rows
    ]
    teams_idx = [
        strip_empty({
            "id": t["id"],
            "name": t["name"],
            "altname": t.get("altname") or [],
            "former_names": t.get("former_names") or [],
            "subtitle": ", ".join(t["type_team"]) if isinstance(t.get("type_team"), list) else (t.get("type_team") or None),
            "image": t.get("logo"),
            "badge": t.get("status"),
        })
        for t in team_rows
    ]
    people_idx = [
        strip_empty({
            "id": p["id"],
            "name": p["name"],
            "real_name": p.get("real_name"),
            "synonyms": p.get("synonyms") or [],
            "team_name": p.get("team_name"),
            "roles": p.get("roles") or [],
            "releases_count": p.get("releases_count") or None,
            "image": p.get("avatar"),
        })
        for p in people_rows
    ]

    total_items = len(anime_idx) + len(releases_idx) + len(teams_idx) + len(people_idx)
    payload = {
        "metadata": {
            "section": "search_index",
            "version": SCHEMA_VERSION,
            "generated_at": datetime.now().isoformat(timespec="seconds"),
            "total_items": total_items,
            "is_fallback": True,
        },
        "anime": anime_idx,
        "releases": releases_idx,
        "teams": teams_idx,
        "people": people_idx,
    }
    saved = save_atomic_gzip_json("search_index", payload)
    saved["section"] = "search_index"
    saved["file_name"] = saved["file"]
    saved["count"] = total_items
    print(f"[✓] {saved['file']}: {total_items} записів ({saved['size_kb']:.1f} КБ gz / {saved['raw_bytes']/1024:.1f} КБ json)")
    return saved


def build_hikka_tiny_section() -> dict:
    print("[*] Генерація розділу 'hikka_tiny'...")
    from backend.app.services.hikka_tiny_builder import build_hikka_tiny
    return build_hikka_tiny(src_dir=Path(OUTPUT_DIR))


def _can_build_hikka_tiny() -> bool:
    out_dir = Path(OUTPUT_DIR)
    for req in ("anime", "releases", "teams"):
        if not ((out_dir / f"{req}_fallback.json.gz").exists() or (out_dir / f"{req}_fallback.json").exists()):
            return False
    return True


def build_fallback_json(section: str = "all") -> dict:
    start_time = datetime.now()
    print("==================================================")
    print("VOC-ALL JSON Fallback Generator (v2.0 gzip)")
    print(f"Розділ: {section}")
    print(f"Час старту: {start_time.strftime('%Y-%m-%d %H:%M:%S')}")
    print(f"Цільова папка: {OUTPUT_DIR}")
    print("==================================================")

    results = {}
    db_sections_map = {
        "releases": build_releases_fallback,
        "anime": build_anime_fallback,
        "teams": build_teams_fallback,
        "people": build_people_fallback,
        "posters": build_posters_fallback,
        "stats": build_stats_fallback,
        "search_index": build_search_index_fallback,
    }
    sections_map = {
        **db_sections_map,
        "hikka_tiny": build_hikka_tiny_section,
    }

    if section == "all":
        for sec_name, builder_fn in db_sections_map.items():
            results[sec_name] = builder_fn()
        results["hikka_tiny"] = build_hikka_tiny_section()
    elif section in sections_map:
        results[section] = sections_map[section]()
        if section in ("anime", "releases", "teams", "posters") and _can_build_hikka_tiny():
            results["hikka_tiny"] = build_hikka_tiny_section()
    else:
        raise ValueError(f"Невідомий розділ '{section}'. Допустимі: {list(sections_map.keys()) + ['all']}")

    update_manifest(results)

    total_gz_kb = sum(r.get("size_bytes", 0) for r in results.values()) / 1024
    total_raw_kb = sum(r.get("raw_bytes", 0) for r in results.values()) / 1024
    elapsed = (datetime.now() - start_time).total_seconds()
    print("--------------------------------------------------")
    print(f"[✓] Генерацію завершено за {elapsed:.2f} сек. Разом на диску: {total_gz_kb/1024:.2f} МБ (сирий JSON: {total_raw_kb/1024:.2f} МБ)")
    print("==================================================")
    return {
        "success": True,
        "section": section,
        "elapsed_seconds": round(elapsed, 2),
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "sections": results,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Build VOC-ALL gzipped JSON fallback files per section")
    parser.add_argument(
        "--section",
        choices=["all", "releases", "anime", "teams", "people", "posters", "stats", "search_index", "hikka_tiny"],
        default="all",
        help="Цільовий розділ для генерації",
    )
    args = parser.parse_args()
    try:
        build_fallback_json(section=args.section)
    except Exception as e:
        print(f"[ERROR] Помилка генерації фолбеку: {e}", file=sys.stderr)
        import traceback
        traceback.print_exc()
        sys.exit(1)
