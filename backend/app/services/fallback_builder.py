#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Standalone JSON Fallback Generator for VOC-ALL Catalog:
Reads data from PostgreSQL and generates optimized section-based JSON fallback files:
  - data/fallback/releases_fallback.json
  - data/fallback/anime_fallback.json
  - data/fallback/teams_fallback.json
  - data/fallback/people_fallback.json
  - data/fallback/posters_fallback.json
  - data/fallback/stats_fallback.json

Allows the entire catalog or individual sections to function offline / failover
without requiring a monolithic JSON file.
"""

import os
import sys
import json
import argparse
from datetime import datetime, date
from decimal import Decimal
from uuid import UUID

from pathlib import Path

# Adjust path to find backend modules (backend/app/services/fallback_builder.py -> project root)
BASE_DIR = str(Path(__file__).resolve().parent.parent.parent.parent)
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from backend.app.config import settings
from backend.app.db import get_cursor
from backend.app.dub_constants import VOICE_TYPES
from backend.app.repositories.release_repo import ReleaseRepository, resolve_team_identity

# Windows utf-8 safe console
if sys.platform == "win32":
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except AttributeError:
            pass

OUTPUT_DIR = str(settings.BASE_DIR / "data" / "fallback")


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


def save_atomic_json(filepath: str, data: dict):
    """Writes JSON atomically using a .tmp file to prevent corruption."""
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    temp_path = filepath + ".tmp"
    with open(temp_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=None, separators=(",", ":"), cls=CustomJsonEncoder)
    if os.path.exists(filepath):
        os.remove(filepath)
    os.rename(temp_path, filepath)


def build_releases_fallback() -> dict:
    print("[*] Генерація розділу 'releases'...")
    with get_cursor() as cur:
        # 1. Fetch all releases
        cur.execute("""
            SELECT 
                r.id, r.notion_id, r.title, r.status, r.poster, r.episodes, r.episodes_sub,
                r.dub_info, r.sub_info, r.were_watch, r.torrent_links,
                r.fexlink, r.sitelink, r.start_date, r.end_date, r.dropped_date,
                r.version_name, r.is_primary_version,
                r.episodes_last_update, r.torrent_links_last_added, r.created_time, r.last_edited
            FROM anime_releases r
            ORDER BY r.id DESC;
        """)
        releases = cur.fetchall()
        pseudo_ids = ReleaseRepository.get_pseudo_dropped_release_ids()

        # 2. Batch fetch teams with former_names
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
        teams_rows = cur.fetchall()
        teams_by_rel = {}
        for row in teams_rows:
            rid = row["release_id"]
            if rid not in teams_by_rel:
                teams_by_rel[rid] = []
            teams_by_rel[rid].append(row)

        # 3. Batch fetch anime titles linked to releases
        cur.execute("""
            SELECT 
                atr.release_id,
                a.id, a.notion_id, a.title, a.romaji, a.cover, a.poster, a.hikka_poster, a.year, a.format
            FROM anime_titles a
            JOIN anime_title_releases atr ON atr.title_id = a.id
            ORDER BY a.year ASC NULLS LAST, a.id ASC;
        """)
        titles_rows = cur.fetchall()
        titles_by_rel = {}
        for row in titles_rows:
            rid = row["release_id"]
            if rid not in titles_by_rel:
                titles_by_rel[rid] = []
            titles_by_rel[rid].append(row)

        # 4. Batch fetch subtitles links
        cur.execute("""
            SELECT 
                ars.dubbed_release_id,
                sub_r.id AS sub_release_id,
                sub_r.title AS sub_release_title,
                sub_r.episodes_sub
            FROM anime_release_subtitles ars
            JOIN anime_releases sub_r ON sub_r.id = ars.subbed_release_id;
        """)
        subs_rows = cur.fetchall()
        subs_by_rel = {}
        dub_by_sub = {}
        for row in subs_rows:
            dub_id = row["dubbed_release_id"]
            sub_id = row["sub_release_id"]
            dub_by_sub[sub_id] = dub_id
            if dub_id not in subs_by_rel:
                subs_by_rel[dub_id] = []
            subs_by_rel[dub_id].append({
                "id": sub_id,
                "title": row["sub_release_title"],
                "episodes_sub": row["episodes_sub"]
            })

        # 5. Batch fetch people (for details view)
        cur.execute("""
            SELECT 
                arp.release_id,
                p.id AS person_id,
                p.notion_id,
                p.name,
                p.avatar,
                arp.role,
                arp.extra_info,
                arp.guest_team_id
            FROM anime_release_people arp
            JOIN people p ON p.id = arp.person_id
            ORDER BY arp.role ASC, p.name ASC;
        """)
        people_rows = cur.fetchall()
        people_by_rel = {}
        for row in people_rows:
            rid = row["release_id"]
            if rid not in people_by_rel:
                people_by_rel[rid] = []
            people_by_rel[rid].append(row)

    # Compile records and compute facets
    items = []
    status_counter = {}
    year_counter = {}
    team_counter = {}
    has_subs_count = 0
    only_subs_count = 0

    voice_types = set(VOICE_TYPES)

    for r in releases:
        rid = r["id"]
        rel_teams = teams_by_rel.get(rid, [])
        resolved_teams = []
        for t in rel_teams:
            display_name, display_logo = resolve_team_identity(
                t, r["status"], r["end_date"], r["start_date"]
            )
            resolved_teams.append({
                "id": t["id"],
                "name": t["name"],
                "logo": t["logo"],
                "is_collab": bool(t.get("is_collab")),
                "custom_name": t.get("custom_name"),
                "display_name": display_name,
                "display_logo": display_logo,
            })
            t_name = display_name or t["name"]
            team_counter[t_name] = team_counter.get(t_name, 0) + 1

        rel_titles = titles_by_rel.get(rid, [])
        rel_subs = subs_by_rel.get(rid, [])
        rel_people = people_by_rel.get(rid, [])

        # Torrents count
        t_links = r.get("torrent_links")
        torrents_count = len(t_links) if isinstance(t_links, list) else 0

        # Subtitle detection
        ep_sub = (r.get("episodes_sub") or "").strip()
        sub_info = r.get("sub_info") or []
        has_sub_flag = bool(
            ep_sub
            or (sub_info and sub_info != ["Відсутні"])
            or "(суб)" in r["title"].lower()
            or "(sub)" in r["title"].lower()
            or rel_subs
        )
        if has_sub_flag:
            has_subs_count += 1

        # Only subs detection
        dub_info = set(r.get("dub_info") or [])
        voice_count = len({p["person_id"] for p in rel_people if p.get("role") == "voice"})
        is_only_sub = (
            voice_count == 0
            and (
                (("(суб)" in r["title"].lower() or "(sub)" in r["title"].lower()) and not (dub_info & voice_types))
                or (not (r.get("episodes") or "").strip() and ep_sub and not (dub_info & voice_types))
            )
        )
        if is_only_sub and (rid in dub_by_sub or rid in subs_by_rel):
            is_only_sub = False
        if is_only_sub:
            only_subs_count += 1

        st = (r.get("status") or "Невідомо").strip()
        status_counter[st] = status_counter.get(st, 0) + 1

        # Years from linked titles or start_date
        yr = None
        for at in rel_titles:
            if at.get("year"):
                yr = at["year"]
                break
        if not yr and r.get("start_date"):
            yr = str(r["start_date"])[:4]
        if yr:
            year_counter[yr] = year_counter.get(yr, 0) + 1

        items.append({
            "id": r["id"],
            "notion_id": r["notion_id"],
            "title": r["title"],
            "status": st,
            "poster": r.get("poster"),
            "episodes": r.get("episodes"),
            "episodes_sub": r.get("episodes_sub"),
            "dub_info": r.get("dub_info") or [],
            "voice_count": voice_count,
            "sub_info": r.get("sub_info") or [],
            "were_watch": r.get("were_watch") or [],
            "torrent_links": t_links or [],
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
            "teams": resolved_teams,
            "anime_titles": [{
                "id": at["id"],
                "notion_id": at["notion_id"],
                "title": at["title"],
                "romaji": at.get("romaji"),
                "cover": at.get("cover"),
                "poster": at.get("poster"),
                "hikka_poster": at.get("hikka_poster"),
                "year": at.get("year"),
                "format": at.get("format")
            } for at in rel_titles],
            "torrents_count": torrents_count,
            "is_composite": len(rel_titles) > 1,
            "sub_releases": rel_subs,
            "people": [{
                "person_id": p["person_id"],
                "notion_id": p["notion_id"],
                "name": p["name"],
                "avatar": p.get("avatar"),
                "role": p["role"],
                "extra_info": p.get("extra_info"),
                "guest_team_id": p.get("guest_team_id")
            } for p in rel_people]
        })

    facets = {
        "statuses": [{"name": k, "count": v} for k, v in sorted(status_counter.items(), key=lambda x: x[1], reverse=True)],
        "years": sorted(list(year_counter.keys()), reverse=True),
        "sub_filters": {
            "has_subs": has_subs_count,
            "only_subs": only_subs_count
        },
        "top_teams": [{"name": k, "count": v} for k, v in sorted(team_counter.items(), key=lambda x: x[1], reverse=True)[:50]],
        "total_count": len(items)
    }

    filepath = os.path.join(OUTPUT_DIR, "releases_fallback.json")
    payload = {
        "metadata": {
            "section": "releases",
            "version": "1.0.0",
            "generated_at": datetime.now().isoformat(),
            "total_items": len(items),
            "is_fallback": True
        },
        "facets": facets,
        "items": items
    }
    save_atomic_json(filepath, payload)
    size_mb = os.path.getsize(filepath) / (1024 * 1024)
    print(f"[✓] releases_fallback.json: {len(items)} записів ({size_mb:.2f} МБ)")
    return {"section": "releases", "file_name": "releases_fallback.json", "count": len(items), "size_mb": round(size_mb, 2)}


def build_anime_fallback() -> dict:
    print("[*] Генерація розділу 'anime'...")
    with get_cursor() as cur:
        # Fetch anime titles
        cur.execute("""
            SELECT 
                a.id, a.notion_id, a.title, a.romaji, a.synonyms,
                a.media_type, a.format, a.format_cpr, a.year, a.genre, a.status,
                a.season, a.duration, a.score_mal, a.score_hikka, a.scoredby_mal, a.scoredby_hikka,
                a.anitube, a.uaserial, a.uakino, a.mikai, a.tg_channel, a.episodes,
                a.source, a.mal_id, a.cover, a.poster, a.posters, a.hikka_url, a.hikka_slug,
                a.hikka_poster, a.created_time, a.last_edited,
                COUNT(DISTINCT atr.release_id) AS releases_count
            FROM anime_titles a
            LEFT JOIN anime_title_releases atr ON atr.title_id = a.id
            GROUP BY a.id
            ORDER BY a.id DESC;
        """)
        anime_rows = cur.fetchall()

        # Batch fetch linked releases summaries for detail view
        cur.execute("""
            SELECT 
                atr.title_id,
                r.id, r.notion_id, r.title, r.status, r.poster, r.episodes, r.episodes_sub,
                r.start_date, r.end_date
            FROM anime_releases r
            JOIN anime_title_releases atr ON atr.release_id = r.id
            ORDER BY r.id DESC;
        """)
        rels_by_anime = {}
        for row in cur.fetchall():
            aid = row["title_id"]
            if aid not in rels_by_anime:
                rels_by_anime[aid] = []
            rels_by_anime[aid].append(row)

        # Batch fetch direct anime relations (compact ID + type; details hydrated on client)
        cur.execute("""
            SELECT title_id, related_title_id, relation_type
            FROM anime_title_relations
            ORDER BY title_id ASC, related_title_id ASC;
        """)
        relations_by_anime = {}
        for row in cur.fetchall():
            aid = row["title_id"]
            if aid not in relations_by_anime:
                relations_by_anime[aid] = []
            relations_by_anime[aid].append({
                "id": row["related_title_id"],
                "relation_type": row["relation_type"],
            })

        # Batch fetch franchise membership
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
        franchise_by_anime = {}
        for row in cur.fetchall():
            aid = row["title_id"]
            if aid not in franchise_by_anime:
                franchise_by_anime[aid] = {
                    "id": row["franchise_id"],
                    "name": row["franchise_name"],
                    "titles_count": row["titles_count"],
                    "order_index": row.get("order_index"),
                }

    year_set = set()
    format_set = set()
    status_set = set()
    genre_counter = {}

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
        genres = [g.strip().lower() for g in raw_genres.split(",") if g.strip()]
        for g in genres:
            genre_counter[g] = genre_counter.get(g, 0) + 1

        items.append({
            "id": a["id"],
            "notion_id": a["notion_id"],
            "title": a["title"],
            "romaji": a.get("romaji"),
            "synonyms": a.get("synonyms") or [],
            "media_type": a.get("media_type") or "Аніме",
            "format": a.get("format"),
            "format_cpr": a.get("format_cpr"),
            "year": yr,
            "genre": a.get("genre"),
            "genres_list": genres,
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
            "posters": a.get("posters") or [],
            "hikka_url": a.get("hikka_url"),
            "hikka_slug": a.get("hikka_slug"),
            "hikka_poster": a.get("hikka_poster"),
            "created_time": a.get("created_time"),
            "last_edited": a.get("last_edited"),
            "releases_count": a.get("releases_count") or 0,
            "releases": rels_by_anime.get(aid, []),
            "relations": relations_by_anime.get(aid, []),
            "franchise": franchise_by_anime.get(aid),
        })

    facets = {
        "years": sorted(list(year_set), reverse=True),
        "formats": sorted(list(format_set)),
        "statuses": sorted(list(status_set)),
        "genres": [{"name": k, "count": v} for k, v in sorted(genre_counter.items(), key=lambda x: x[1], reverse=True)],
        "total_count": len(items)
    }

    filepath = os.path.join(OUTPUT_DIR, "anime_fallback.json")
    payload = {
        "metadata": {
            "section": "anime",
            "version": "1.0.0",
            "generated_at": datetime.now().isoformat(),
            "total_items": len(items),
            "is_fallback": True
        },
        "facets": facets,
        "items": items
    }
    save_atomic_json(filepath, payload)
    size_mb = os.path.getsize(filepath) / (1024 * 1024)
    print(f"[✓] anime_fallback.json: {len(items)} записів ({size_mb:.2f} МБ)")
    return {"section": "anime", "file_name": "anime_fallback.json", "count": len(items), "size_mb": round(size_mb, 2)}


def build_teams_fallback() -> dict:
    print("[*] Генерація розділу 'teams'...")
    with get_cursor() as cur:
        # Fetch teams with counts
        cur.execute("""
            SELECT 
                t.id, t.notion_id, t.name, t.altname, t.cover, t.logo,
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

        # Batch fetch team members
        cur.execute("""
            SELECT
                tm.team_id,
                p.id, p.notion_id, p.name, p.real_name, p.avatar, p.roles,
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
            GROUP BY tm.team_id, p.id, p.notion_id, p.name, p.real_name, p.avatar, p.roles, tm.is_current
            ORDER BY tm.team_id ASC, tm.is_current DESC, works_count DESC, p.name ASC;
        """)
        members_by_team = {}
        for row in cur.fetchall():
            tid = row["team_id"]
            if tid not in members_by_team:
                members_by_team[tid] = []
            members_by_team[tid].append({
                "id": row["id"],
                "notion_id": row["notion_id"],
                "name": row["name"],
                "real_name": row.get("real_name"),
                "avatar": row.get("avatar"),
                "roles": row.get("roles") or [],
                "is_current": bool(row.get("is_current", True)),
                "works_count": row.get("works_count") or 0,
            })

        # Batch fetch external collaborators (non-members who worked on team releases)
        cur.execute("""
            SELECT
                rt.team_id,
                p.id, p.notion_id, p.name, p.real_name, p.avatar, p.roles,
                COUNT(DISTINCT arp.release_id) AS works_count,
                COALESCE(
                    (SELECT array_agg(t2.name ORDER BY t2.name)
                     FROM team_members tm2
                     JOIN teams t2 ON t2.id = tm2.team_id
                     WHERE tm2.person_id = p.id AND tm2.is_current IS TRUE),
                    '{}'::text[]
                ) AS current_teams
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
            GROUP BY rt.team_id, p.id, p.notion_id, p.name, p.real_name, p.avatar, p.roles
            ORDER BY rt.team_id ASC, works_count DESC, p.name ASC;
        """)
        collaborators_by_team = {}
        for row in cur.fetchall():
            tid = row["team_id"]
            if tid not in collaborators_by_team:
                collaborators_by_team[tid] = []
            collaborators_by_team[tid].append({
                "id": row["id"],
                "notion_id": row["notion_id"],
                "name": row["name"],
                "real_name": row.get("real_name"),
                "avatar": row.get("avatar"),
                "roles": row.get("roles") or [],
                "works_count": row.get("works_count") or 0,
                "current_teams": row.get("current_teams") or [],
            })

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

        items.append({
            "id": t["id"],
            "notion_id": t["notion_id"],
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
            "releases_count": t.get("releases_count") or 0,
            "members_count": t.get("members_count") or 0,
            "former_names": t.get("former_names") or [],
            "members": members_by_team.get(tid, []),
            "collaborators": collaborators_by_team.get(tid, [])
        })

    facets = {
        "statuses": sorted(list(status_set)),
        "type_teams": sorted(list(type_set)),
        "total_count": len(items)
    }

    filepath = os.path.join(OUTPUT_DIR, "teams_fallback.json")
    payload = {
        "metadata": {
            "section": "teams",
            "version": "1.0.0",
            "generated_at": datetime.now().isoformat(),
            "total_items": len(items),
            "is_fallback": True
        },
        "facets": facets,
        "items": items
    }
    save_atomic_json(filepath, payload)
    size_mb = os.path.getsize(filepath) / (1024 * 1024)
    print(f"[✓] teams_fallback.json: {len(items)} записів ({size_mb:.2f} МБ)")
    return {"section": "teams", "file_name": "teams_fallback.json", "count": len(items), "size_mb": round(size_mb, 2)}


def build_people_fallback() -> dict:
    print("[*] Генерація розділу 'people'...")
    with get_cursor() as cur:
        # Fetch people with releases_count
        cur.execute("""
            SELECT 
                p.id, p.notion_id, p.name, p.real_name, p.synonyms, p.roles,
                p.birth_date, p.avatar, p.cover, p.tg, p.tg_channel, p.youtube,
                p.tiktok, p.instagram, p.service_status, p.fallen_date, p.service_note,
                p.created_time, p.last_edited,
                (SELECT COUNT(DISTINCT arp.release_id) FROM anime_release_people arp WHERE arp.person_id = p.id) AS releases_count,
                COALESCE(
                    (SELECT array_agg(DISTINCT t.name) 
                     FROM team_members tm 
                     JOIN teams t ON t.id = tm.team_id 
                     WHERE tm.person_id = p.id),
                    '{}'::text[]
                ) AS team_names,
                COALESCE(
                    (SELECT json_agg(json_build_object(
                        'id', t.id,
                        'notion_id', t.notion_id,
                        'name', t.name,
                        'logo', t.logo,
                        'is_current', tm.is_current
                    )) FROM team_members tm
                       JOIN teams t ON t.id = tm.team_id
                       WHERE tm.person_id = p.id),
                    '[]'::json
                ) AS teams
            FROM people p
            ORDER BY releases_count DESC, p.name ASC;
        """)
        people_rows = cur.fetchall()

    role_counter = {}
    items = []
    for p in people_rows:
        roles = p.get("roles") or []
        for r in roles:
            if r:
                r_clean = r.strip()
                role_counter[r_clean] = role_counter.get(r_clean, 0) + 1

        items.append({
            "id": p["id"],
            "notion_id": p["notion_id"],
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
            "releases_count": p.get("releases_count") or 0,
            "team_names": p.get("team_names") or [],
            "teams": p.get("teams") or []
        })

    facets = {
        "roles": [{"name": k, "count": v} for k, v in sorted(role_counter.items(), key=lambda x: x[1], reverse=True)],
        "total_count": len(items)
    }

    filepath = os.path.join(OUTPUT_DIR, "people_fallback.json")
    payload = {
        "metadata": {
            "section": "people",
            "version": "1.0.0",
            "generated_at": datetime.now().isoformat(),
            "total_items": len(items),
            "is_fallback": True
        },
        "facets": facets,
        "items": items
    }
    save_atomic_json(filepath, payload)
    size_mb = os.path.getsize(filepath) / (1024 * 1024)
    print(f"[✓] people_fallback.json: {len(items)} записів ({size_mb:.2f} МБ)")
    return {"section": "people", "file_name": "people_fallback.json", "count": len(items), "size_mb": round(size_mb, 2)}


def build_posters_fallback() -> dict:
    print("[*] Генерація розділу 'posters'...")
    with get_cursor() as cur:
        cur.execute("""
            SELECT 
                p.id, p.anime_id, p.release_id, p.hikka_slug, p.category,
                p.author, p.team, p.filename, p.file_path, p.is_main,
                p.is_release_main, p.created_at, p.updated_at,
                a.title AS anime_title,
                r.title AS release_title
            FROM anime_posters p
            LEFT JOIN anime_titles a ON a.id = p.anime_id
            LEFT JOIN anime_releases r ON r.id = p.release_id
            ORDER BY p.id DESC;
        """)
        posters_rows = cur.fetchall()

    category_counter = {}
    author_counter = {}
    team_counter = {}

    items = []
    for p in posters_rows:
        cat = p.get("category") or "Загальні"
        category_counter[cat] = category_counter.get(cat, 0) + 1
        auth = p.get("author")
        if auth:
            author_counter[auth] = author_counter.get(auth, 0) + 1
        tm = p.get("team")
        if tm:
            team_counter[tm] = team_counter.get(tm, 0) + 1

        items.append({
            "id": p["id"],
            "anime_id": p.get("anime_id"),
            "release_id": p.get("release_id"),
            "anime_title": p.get("anime_title"),
            "release_title": p.get("release_title"),
            "hikka_slug": p.get("hikka_slug"),
            "category": cat,
            "author": auth,
            "team": tm,
            "filename": p["filename"],
            "file_path": p["file_path"],
            "is_main": bool(p.get("is_main")),
            "is_release_main": bool(p.get("is_release_main")),
            "created_at": p.get("created_at"),
            "updated_at": p.get("updated_at")
        })

    facets = {
        "categories": [{"name": k, "count": v} for k, v in sorted(category_counter.items(), key=lambda x: x[1], reverse=True)],
        "top_authors": [{"name": k, "count": v} for k, v in sorted(author_counter.items(), key=lambda x: x[1], reverse=True)[:30]],
        "top_teams": [{"name": k, "count": v} for k, v in sorted(team_counter.items(), key=lambda x: x[1], reverse=True)[:30]],
        "total_count": len(items)
    }

    filepath = os.path.join(OUTPUT_DIR, "posters_fallback.json")
    payload = {
        "metadata": {
            "section": "posters",
            "version": "1.0.0",
            "generated_at": datetime.now().isoformat(),
            "total_items": len(items),
            "is_fallback": True
        },
        "facets": facets,
        "items": items
    }
    save_atomic_json(filepath, payload)
    size_mb = os.path.getsize(filepath) / (1024 * 1024)
    print(f"[✓] posters_fallback.json: {len(items)} записів ({size_mb:.2f} МБ)")
    return {"section": "posters", "file_name": "posters_fallback.json", "count": len(items), "size_mb": round(size_mb, 2)}


def build_stats_fallback() -> dict:
    print("[*] Генерація розділу 'stats'...")
    from backend.app.repositories.stats_repo import StatsRepository
    from backend.app.repositories.release_repo import ReleaseRepository
    from backend.app.repositories.anime_repo import AnimeRepository

    stats_summary = StatsRepository.get_stats()
    latest_releases = ReleaseRepository.get_latest_added_releases(limit=12)
    latest_anime = AnimeRepository.get_latest_added_titles(limit=12)
    recent_updates = ReleaseRepository.get_recent_updates(limit=30)
    timeline = ReleaseRepository.get_timeline_releases()

    filepath = os.path.join(OUTPUT_DIR, "stats_fallback.json")
    payload = {
        "metadata": {
            "section": "stats",
            "version": "1.0.0",
            "generated_at": datetime.now().isoformat(),
            "is_fallback": True
        },
        "stats": stats_summary,
        "latest_releases": latest_releases,
        "latest_anime": latest_anime,
        "recent_updates": recent_updates,
        "timeline": timeline
    }
    save_atomic_json(filepath, payload)
    size_kb = os.path.getsize(filepath) / 1024
    print(f"[✓] stats_fallback.json: {size_kb:.1f} КБ")
    return {"section": "stats", "file_name": "stats_fallback.json", "size_kb": round(size_kb, 1)}


def build_search_index_fallback() -> dict:
    print("[*] Генерація розділу 'search_index'...")
    with get_cursor() as cur:
        cur.execute("""
            SELECT a.id, a.notion_id, a.title, a.romaji, a.synonyms, a.format, a.year, a.status,
                   a.poster, a.hikka_poster, a.cover, a.score_mal, a.score_hikka
            FROM anime_titles a
            ORDER BY a.id DESC;
        """)
        anime_rows = cur.fetchall()

        cur.execute("""
            SELECT r.id, r.notion_id, r.title, r.status, r.poster
            FROM anime_releases r
            ORDER BY r.id DESC;
        """)
        release_rows = cur.fetchall()

        cur.execute("""
            SELECT rt.release_id, t.name
            FROM release_teams rt
            JOIN teams t ON t.id = rt.team_id
            ORDER BY rt.is_collab ASC, t.name ASC;
        """)
        rel_teams_map = {}
        for row in cur.fetchall():
            rel_teams_map.setdefault(row["release_id"], []).append(row["name"])

        cur.execute("""
            SELECT t.id, t.notion_id, t.name, t.altname, t.type_team, t.logo, t.status,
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
            SELECT p.id, p.notion_id, p.name, p.real_name, p.synonyms, p.roles, p.avatar,
                   (SELECT t.name FROM team_members tm JOIN teams t ON t.id = tm.team_id WHERE tm.person_id = p.id LIMIT 1) AS team_name,
                   (SELECT COUNT(DISTINCT arp.release_id) FROM anime_release_people arp WHERE arp.person_id = p.id) AS releases_count
            FROM people p
            ORDER BY p.id DESC;
        """)
        people_rows = cur.fetchall()

    anime_idx = [
        {
            "id": a["id"],
            "notion_id": a["notion_id"],
            "title": a["title"],
            "romaji": a.get("romaji"),
            "synonyms": a.get("synonyms") or [],
            "subtitle": " • ".join([x for x in [a.get("format"), str(a.get("year")) if a.get("year") else None] if x]) or None,
            "image": a.get("poster") or a.get("hikka_poster") or a.get("cover"),
            "badge": a.get("status"),
            "score": float(a["score_hikka"] or a["score_mal"]) if (a.get("score_hikka") or a.get("score_mal")) else None,
        }
        for a in anime_rows
    ]
    releases_idx = [
        {
            "id": r["id"],
            "notion_id": r["notion_id"],
            "title": r["title"],
            "teams": rel_teams_map.get(r["id"], []),
            "subtitle": ", ".join(rel_teams_map.get(r["id"], [])) or None,
            "image": r.get("poster"),
            "badge": r.get("status"),
        }
        for r in release_rows
    ]
    teams_idx = [
        {
            "id": t["id"],
            "notion_id": t["notion_id"],
            "name": t["name"],
            "altname": t.get("altname") or [],
            "former_names": t.get("former_names") or [],
            "subtitle": ", ".join(t["type_team"]) if isinstance(t.get("type_team"), list) else (t.get("type_team") or None),
            "image": t.get("logo"),
            "badge": t.get("status"),
        }
        for t in team_rows
    ]
    people_idx = [
        {
            "id": p["id"],
            "notion_id": p["notion_id"],
            "name": p["name"],
            "real_name": p.get("real_name"),
            "synonyms": p.get("synonyms") or [],
            "team_name": p.get("team_name"),
            "roles": p.get("roles") or [],
            "releases_count": p.get("releases_count") or 0,
            "image": p.get("avatar"),
        }
        for p in people_rows
    ]

    total_items = len(anime_idx) + len(releases_idx) + len(teams_idx) + len(people_idx)
    filepath = os.path.join(OUTPUT_DIR, "search_index_fallback.json")
    payload = {
        "metadata": {
            "section": "search_index",
            "version": "1.0.0",
            "generated_at": datetime.now().isoformat(),
            "total_items": total_items,
            "is_fallback": True,
        },
        "anime": anime_idx,
        "releases": releases_idx,
        "teams": teams_idx,
        "people": people_idx,
    }
    save_atomic_json(filepath, payload)
    size_kb = os.path.getsize(filepath) / 1024
    print(f"[✓] search_index_fallback.json: {total_items} записів ({size_kb:.1f} КБ)")
    return {"section": "search_index", "file_name": "search_index_fallback.json", "count": total_items, "size_kb": round(size_kb, 1)}


def build_fallback_json(section: str = "all") -> dict:
    start_time = datetime.now()
    print(f"==================================================")
    print(f"VOC-ALL JSON Fallback Generator")
    print(f"Розділ: {section}")
    print(f"Час старту: {start_time.strftime('%Y-%m-%d %H:%M:%S')}")
    print(f"Цільова папка: {OUTPUT_DIR}")
    print(f"==================================================")

    results = {}
    sections_map = {
        "releases": build_releases_fallback,
        "anime": build_anime_fallback,
        "teams": build_teams_fallback,
        "people": build_people_fallback,
        "posters": build_posters_fallback,
        "stats": build_stats_fallback,
        "search_index": build_search_index_fallback,
    }

    if section == "all":
        for sec_name, builder_fn in sections_map.items():
            results[sec_name] = builder_fn()
    elif section in sections_map:
        results[section] = sections_map[section]()
    else:
        raise ValueError(f"Невідомий розділ '{section}'. Допустимі: {list(sections_map.keys()) + ['all']}")

    elapsed = (datetime.now() - start_time).total_seconds()
    print("--------------------------------------------------")
    print(f"[✓] Генерацію успішно завершено за {elapsed:.2f} сек.")
    print("==================================================")
    return {
        "success": True,
        "section": section,
        "elapsed_seconds": round(elapsed, 2),
        "generated_at": datetime.now().isoformat(),
        "sections": results
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Build VOC-ALL JSON fallback files per section")
    parser.add_argument(
        "--section",
        choices=["all", "releases", "anime", "teams", "people", "posters", "stats", "search_index"],
        default="all",
        help="Цільовий розділ для генерації"
    )
    args = parser.parse_args()
    try:
        build_fallback_json(section=args.section)
    except Exception as e:
        print(f"[ERROR] Помилка генерації фолбеку: {e}", file=sys.stderr)
        import traceback
        traceback.print_exc()
        sys.exit(1)
