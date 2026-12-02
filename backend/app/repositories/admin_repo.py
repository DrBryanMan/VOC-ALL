"""
Repository for Admin Operations: Creating entities and maintaining relationships.
Composed of AdminReleaseRepository, AdminTeamRepository, and core anime title mutations.
"""

import os
import uuid
import json
import re
from typing import Dict, Any, List, Optional
from backend.app.db import get_cursor
from backend.app.repositories.admin_release_repo import AdminReleaseRepository
from backend.app.repositories.admin_team_repo import AdminTeamRepository
from backend.app.services.hikka_service import HikkaService


class AdminRepository(AdminReleaseRepository, AdminTeamRepository):
    @staticmethod
    def create_anime(data: Dict[str, Any]) -> Dict[str, Any]:
        """Creates a new anime title in the database."""
        notion_id = str(uuid.uuid4())
        
        # Ensure array fields are formatted as lists
        synonyms = data.get("synonyms") or []
        if isinstance(synonyms, str):
            synonyms = [s.strip() for s in synonyms.split(",") if s.strip()]

        posters = data.get("posters") or []
        if isinstance(posters, (list, dict)):
            posters_json = json.dumps(posters)
        else:
            posters_json = "[]"

        hikka_url = data.get("hikka_url")
        hikka_slug = data.get("hikka_slug") or data.get("slug") or (HikkaService.extract_slug(hikka_url) if hikka_url else None)

        sql = """
            INSERT INTO anime_titles (
                notion_id, title, romaji, synonyms, media_type,
                format, format_cpr, year, genre, status, season, duration,
                score_mal, scoredby_mal, score_hikka, scoredby_hikka,
                anitube, uaserial, uakino, mikai, tg_channel, episodes,
                source, mal_id, cover, poster, posters, hikka_url, hikka_poster, hikka_slug
            ) VALUES (
                %s, %s, %s, %s, %s,
                %s, %s, %s, %s, %s, %s, %s,
                %s, %s, %s, %s,
                %s, %s, %s, %s, %s, %s,
                %s, %s, %s, %s, %s, %s, %s, %s
            )
            RETURNING id, notion_id, title, romaji, format, year, genre, status, poster, score_mal, score_hikka, hikka_slug, created_time;
        """

        with get_cursor() as cur:
            cur.execute(
                sql,
                (
                    notion_id,
                    data.get("title"),
                    data.get("romaji"),
                    synonyms,
                    data.get("media_type", "Аніме"),
                    data.get("format"),
                    data.get("format_cpr"),
                    data.get("year"),
                    data.get("genre"),
                    data.get("status", "Невідомо"),
                    data.get("season"),
                    data.get("duration"),
                    data.get("score_mal"),
                    data.get("scoredby_mal"),
                    data.get("score_hikka"),
                    data.get("scoredby_hikka"),
                    data.get("anitube"),
                    data.get("uaserial"),
                    data.get("uakino"),
                    data.get("mikai"),
                    data.get("tg_channel"),
                    str(data.get("episodes", "")) if data.get("episodes") is not None else None,
                    data.get("source"),
                    data.get("mal_id"),
                    data.get("cover"),
                    data.get("poster"),
                    posters_json,
                    hikka_url,
                    data.get("hikka_poster"),
                    hikka_slug,
                ),
            )
            from backend.app.cache import cache
            cache.invalidate("stats")
            cache.invalidate("anime_filters")
            cache.invalidate("titles_with_releases_count")
            return cur.fetchone()

    @staticmethod
    def find_existing_anime(
        slug: Optional[str] = None,
        mal_id: Optional[int] = None,
        title: Optional[str] = None,
        romaji: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        """Checks if an anime title already exists in the catalog by slug/URL, MAL ID, or title."""
        with get_cursor() as cur:
            # 1. Match by Hikka slug in hikka_url
            if slug:
                cur.execute(
                    """
                    SELECT id, notion_id, title, romaji, format, year, status, poster, hikka_url, mal_id
                    FROM anime_titles
                    WHERE hikka_url ILIKE %s
                    LIMIT 1;
                    """,
                    (f"%{slug}%",),
                )
                row = cur.fetchone()
                if row:
                    row["match_reason"] = "Збіг за посиланням / slug Hikka"
                    return row

            # 2. Match by MAL ID
            if mal_id:
                cur.execute(
                    """
                    SELECT id, notion_id, title, romaji, format, year, status, poster, hikka_url, mal_id
                    FROM anime_titles
                    WHERE mal_id = %s
                    LIMIT 1;
                    """,
                    (mal_id,),
                )
                row = cur.fetchone()
                if row:
                    row["match_reason"] = f"Збіг за ID MyAnimeList (#{mal_id})"
                    return row

            # 3. Match by exact title (case-insensitive)
            if title and title.strip():
                cur.execute(
                    """
                    SELECT id, notion_id, title, romaji, format, year, status, poster, hikka_url, mal_id
                    FROM anime_titles
                    WHERE LOWER(TRIM(title)) = LOWER(TRIM(%s))
                    LIMIT 1;
                    """,
                    (title.strip(),),
                )
                row = cur.fetchone()
                if row:
                    row["match_reason"] = f"Точний збіг назви «{row['title']}»"
                    return row

            # 4. Match by exact romaji (case-insensitive)
            if romaji and romaji.strip():
                cur.execute(
                    """
                    SELECT id, notion_id, title, romaji, format, year, status, poster, hikka_url, mal_id
                    FROM anime_titles
                    WHERE LOWER(TRIM(romaji)) = LOWER(TRIM(%s))
                    LIMIT 1;
                    """,
                    (romaji.strip(),),
                )
                row = cur.fetchone()
                if row:
                    row["match_reason"] = f"Збіг за ромаджі / англ. назвою «{row['romaji']}»"
                    return row

        return None

    @staticmethod
    def update_anime(anime_id: int, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Updates fields of an existing anime title."""
        has_synonyms = "synonyms" in data and data.get("synonyms") is not None
        synonyms: Optional[List[str]] = None
        if has_synonyms:
            raw_syn = data.get("synonyms")
            if isinstance(raw_syn, str):
                synonyms = [s.strip() for s in raw_syn.split(",") if s.strip()]
            elif isinstance(raw_syn, list):
                synonyms = [str(s).strip() for s in raw_syn if str(s).strip()]
            else:
                synonyms = []

        has_posters = "posters" in data and data.get("posters") is not None
        posters_json: Optional[str] = None
        if has_posters:
            posters_val = data.get("posters")
            posters_json = json.dumps(posters_val) if isinstance(posters_val, (list, dict)) else "[]"

        hikka_url = data.get("hikka_url")
        hikka_slug = data.get("hikka_slug") or data.get("slug") or (
            HikkaService.extract_slug(hikka_url) if hikka_url else None
        )

        sql = """
            UPDATE anime_titles SET
                title = COALESCE(%s, title),
                romaji = COALESCE(%s, romaji),
                synonyms = CASE WHEN %s THEN %s::text[] ELSE synonyms END,
                media_type = COALESCE(%s, media_type),
                format = COALESCE(%s, format),
                format_cpr = COALESCE(%s, format_cpr),
                year = COALESCE(%s, year),
                genre = COALESCE(%s, genre),
                status = COALESCE(%s, status),
                season = COALESCE(%s, season),
                duration = COALESCE(%s, duration),
                episodes = COALESCE(%s, episodes),
                score_mal = COALESCE(%s, score_mal),
                scoredby_mal = COALESCE(%s, scoredby_mal),
                score_hikka = COALESCE(%s, score_hikka),
                scoredby_hikka = COALESCE(%s, scoredby_hikka),
                mal_id = COALESCE(%s, mal_id),
                source = COALESCE(%s, source),
                poster = COALESCE(%s, poster),
                cover = COALESCE(%s, cover),
                posters = COALESCE(%s::jsonb, posters),
                hikka_url = COALESCE(%s, hikka_url),
                hikka_poster = COALESCE(%s, hikka_poster),
                hikka_slug = COALESCE(%s, hikka_slug),
                anitube = COALESCE(%s, anitube),
                uaserial = COALESCE(%s, uaserial),
                uakino = COALESCE(%s, uakino),
                mikai = COALESCE(%s, mikai),
                tg_channel = COALESCE(%s, tg_channel),
                last_edited = NOW()
            WHERE id = %s
            RETURNING id, notion_id, title, romaji, media_type, format, format_cpr, year, genre, status, season, duration, episodes, poster, score_mal, score_hikka, hikka_slug, last_edited;
        """

        with get_cursor() as cur:
            cur.execute(
                sql,
                (
                    data.get("title"),
                    data.get("romaji"),
                    has_synonyms,
                    synonyms if has_synonyms else [],
                    data.get("media_type"),
                    data.get("format"),
                    data.get("format_cpr"),
                    data.get("year"),
                    data.get("genre"),
                    data.get("status"),
                    data.get("season"),
                    data.get("duration"),
                    str(data.get("episodes", "")) if data.get("episodes") is not None else None,
                    data.get("score_mal"),
                    data.get("scoredby_mal"),
                    data.get("score_hikka"),
                    data.get("scoredby_hikka"),
                    data.get("mal_id"),
                    data.get("source"),
                    data.get("poster"),
                    data.get("cover"),
                    posters_json,
                    hikka_url,
                    data.get("hikka_poster"),
                    hikka_slug,
                    data.get("anitube"),
                    data.get("uaserial"),
                    data.get("uakino"),
                    data.get("mikai"),
                    data.get("tg_channel"),
                    anime_id,
                ),
            )
            row = cur.fetchone()
            if row:
                from backend.app.cache import cache
                cache.invalidate("stats")
                cache.invalidate("anime_filters")
                cache.invalidate("titles_with_releases_count")
            return row

    @staticmethod
    def save_uploaded_image(file_bytes: bytes, original_filename: str, folder: str = "people") -> str:
        """
        Saves uploaded image to the images directory and returns its web-accessible path (/images/...).
        """
        import time
        from pathlib import Path
        from backend.app.config import settings
        from backend.app.security import resolve_safe_path

        clean_folder = folder.strip("/\\") or "people"
        if clean_folder not in ("people", "teams", "avatars", "covers", "logos"):
            clean_folder = "people"

        images_base = Path(settings.BASE_DIR) / "images"
        target_dir = resolve_safe_path(images_base, clean_folder)
        target_dir.mkdir(parents=True, exist_ok=True)

        suffix = Path(original_filename).suffix.lower() or ".jpg"
        stem = Path(original_filename).stem
        safe_stem = re.sub(r"[^\w\-_]", "_", stem)[:40].strip("_") or "image"
        filename = f"{safe_stem}_{int(time.time()*1000)}{suffix}"
        target_path = resolve_safe_path(target_dir, filename)

        with open(target_path, "wb") as f:
            f.write(file_bytes)

        return f"/images/{clean_folder}/{filename}"

    @staticmethod
    def delete_anime(anime_id: int) -> bool:
        """Deletes an anime title and cascading relations."""
        with get_cursor() as cur:
            cur.execute("DELETE FROM anime_titles WHERE id = %s RETURNING id;", (anime_id,))
            deleted = bool(cur.fetchone())
            if deleted:
                from backend.app.cache import cache
                cache.invalidate("stats")
                cache.invalidate("anime_filters")
                cache.invalidate("titles_with_releases_count")
            return deleted

