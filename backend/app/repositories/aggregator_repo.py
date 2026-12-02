"""
Repository for interacting with external_aggregated_titles table.
Provides methods for querying, filtering, upserting, matching, and linking aggregated titles.
"""

from typing import Dict, Any, List, Optional
import math
import re
import json
from backend.app.db import get_cursor


class AggregatorRepository:

    @staticmethod
    def get_items(
        site: Optional[str] = None,
        status: Optional[str] = None,
        is_live: Optional[bool] = None,
        is_deleted_on_site: Optional[bool] = None,
        search: Optional[str] = None,
        page: int = 1,
        limit: int = 24,
    ) -> Dict[str, Any]:
        """
        Retrieves paginated aggregated titles with optional filters and joined metadata.
        """
        conditions = []
        params = []

        if site and site != "all":
            conditions.append("eat.site = %s")
            params.append(site)

        if status and status != "all":
            conditions.append("eat.status = %s")
            params.append(status)

        if is_live is not None:
            conditions.append("eat.is_live_on_site = %s")
            params.append(is_live)

        if is_deleted_on_site:
            conditions.append("eat.is_in_legacy_json = TRUE AND eat.is_live_on_site = FALSE")

        if search and search.strip():
            clean_search = search.strip()
            conditions.append("(eat.title ILIKE %s OR eat.clean_title ILIKE %s OR eat.romaji_title ILIKE %s OR eat.external_id = %s)")
            pattern = f"%{clean_search}%"
            params.extend([pattern, pattern, pattern, clean_search])

        where_clause = ("WHERE " + " AND ".join(conditions)) if conditions else ""

        count_query = f"SELECT COUNT(*) as total FROM external_aggregated_titles eat {where_clause}"

        offset = max(0, (page - 1) * limit)

        select_query = f"""
            SELECT 
                eat.*,
                t.title AS matched_anime_title,
                t.poster AS matched_anime_poster,
                t.year AS matched_anime_year,
                t.status AS matched_anime_status,
                r.title AS matched_release_title,
                r.status AS matched_release_status
            FROM external_aggregated_titles eat
            LEFT JOIN anime_titles t ON eat.matched_anime_id = t.id
            LEFT JOIN anime_releases r ON eat.matched_release_id = r.id
            {where_clause}
            ORDER BY 
                CASE WHEN eat.status = 'pending' THEN 0 ELSE 1 END,
                eat.id DESC
            LIMIT %s OFFSET %s
        """

        with get_cursor() as cur:
            cur.execute(count_query, params)
            total = cur.fetchone()["total"]

            cur.execute(select_query, params + [limit, offset])
            rows = cur.fetchall()

        total_pages = math.ceil(total / limit) if limit > 0 else 1

        return {
            "items": [dict(r) for r in rows],
            "total": total,
            "page": page,
            "limit": limit,
            "pages": total_pages,
        }

    @staticmethod
    def get_counts() -> Dict[str, Any]:
        """
        Returns summary counts for badges in tabs and filter pills.
        """
        query = """
            SELECT 
                site,
                status,
                is_live_on_site,
                is_in_legacy_json,
                COUNT(*) as count
            FROM external_aggregated_titles
            GROUP BY site, status, is_live_on_site, is_in_legacy_json
        """

        with get_cursor() as cur:
            cur.execute(query)
            rows = cur.fetchall()

        total = 0
        pending = 0
        processed = 0
        ignored = 0
        deleted_on_site = 0

        by_site = {
            "anitube": {"total": 0, "pending": 0, "processed": 0, "ignored": 0, "deleted": 0},
            "uakino": {"total": 0, "pending": 0, "processed": 0, "ignored": 0, "deleted": 0},
            "toloka": {"total": 0, "pending": 0, "processed": 0, "ignored": 0, "deleted": 0},
            "toloka-sub": {"total": 0, "pending": 0, "processed": 0, "ignored": 0, "deleted": 0},
        }

        for r in rows:
            site = r["site"]
            status = r["status"]
            cnt = r["count"]
            is_live = r["is_live_on_site"]
            is_legacy = r["is_in_legacy_json"]

            total += cnt
            if status == "pending":
                pending += cnt
            elif status == "processed":
                processed += cnt
            elif status == "ignored":
                ignored += cnt

            if is_legacy and not is_live:
                deleted_on_site += cnt

            if site in by_site:
                by_site[site]["total"] += cnt
                if status == "pending":
                    by_site[site]["pending"] += cnt
                elif status == "processed":
                    by_site[site]["processed"] += cnt
                elif status == "ignored":
                    by_site[site]["ignored"] += cnt
                if is_legacy and not is_live:
                    by_site[site]["deleted"] += cnt

        # Count catalog titles that have external links but 0 releases (noRel)
        norel_count = 0
        try:
            with get_cursor() as cur:
                cur.execute("""
                    SELECT COUNT(*) as norel_count
                    FROM anime_titles t
                    WHERE ((t.anitube IS NOT NULL AND t.anitube != '') OR
                           (t.uakino IS NOT NULL AND t.uakino != '') OR
                           (t.uaserial IS NOT NULL AND t.uaserial != ''))
                      AND NOT EXISTS (
                          SELECT 1 FROM anime_title_releases atr WHERE atr.title_id = t.id
                      )
                """)
                row = cur.fetchone()
                if row:
                    norel_count = row["norel_count"]
        except Exception:
            pass

        return {
            "total": total,
            "pending": pending,
            "processed": processed,
            "ignored": ignored,
            "deleted_on_site": deleted_on_site,
            "no_rel": norel_count,
            "by_site": by_site,
        }

    @staticmethod
    def upsert_item(item: Dict[str, Any]) -> Dict[str, Any]:
        """
        Inserts or updates an aggregated title by url.
        Preserves existing status if already processed or ignored.
        """
        query = """
            INSERT INTO external_aggregated_titles (
                site, external_id, url, title, clean_title, romaji_title,
                poster_url, hikka_url, hikka_slug, status,
                is_in_legacy_json, is_live_on_site, last_seen_on_site, metadata
            ) VALUES (
                %(site)s, %(external_id)s, %(url)s, %(title)s, %(clean_title)s, %(romaji_title)s,
                %(poster_url)s, %(hikka_url)s, %(hikka_slug)s, %(status)s,
                %(is_in_legacy_json)s, %(is_live_on_site)s, CURRENT_TIMESTAMP, %(metadata)s::jsonb
            )
            ON CONFLICT (url) DO UPDATE SET
                title = EXCLUDED.title,
                clean_title = COALESCE(EXCLUDED.clean_title, external_aggregated_titles.clean_title),
                romaji_title = COALESCE(EXCLUDED.romaji_title, external_aggregated_titles.romaji_title),
                poster_url = COALESCE(EXCLUDED.poster_url, external_aggregated_titles.poster_url),
                external_id = COALESCE(EXCLUDED.external_id, external_aggregated_titles.external_id),
                hikka_url = COALESCE(EXCLUDED.hikka_url, external_aggregated_titles.hikka_url),
                is_live_on_site = EXCLUDED.is_live_on_site,
                last_seen_on_site = CURRENT_TIMESTAMP,
                last_checked_at = CURRENT_TIMESTAMP
            RETURNING *, (xmax = 0) AS is_new_entry;
        """
        params = {
            "site": item["site"],
            "external_id": item.get("external_id"),
            "url": item["url"],
            "title": item["title"],
            "clean_title": item.get("clean_title") or item["title"],
            "romaji_title": item.get("romaji_title"),
            "poster_url": item.get("poster_url"),
            "hikka_url": item.get("hikka_url"),
            "hikka_slug": item.get("hikka_slug"),
            "status": item.get("status", "pending"),
            "is_in_legacy_json": item.get("is_in_legacy_json", False),
            "is_live_on_site": item.get("is_live_on_site", True),
            "metadata": json.dumps(item.get("metadata") or {}),
        }

        with get_cursor() as cur:
            cur.execute(query, params)
            row = cur.fetchone()
            res = dict(row)

            # If this is a newly inserted entry, immediately check if it's already in catalog
            if res.get("is_new_entry"):
                matched_anime_id = None
                matched_release_id = None
                site = res["site"]
                url = res["url"]
                ext_id = res.get("external_id")

                if site == "anitube":
                    cur.execute("""
                        SELECT id FROM anime_titles 
                        WHERE anitube = %s OR (%s IS NOT NULL AND %s != '' AND anitube ILIKE ('%%/' || %s || '-%%'))
                        LIMIT 1
                    """, (url, ext_id, ext_id, ext_id))
                    m = cur.fetchone()
                    if m:
                        matched_anime_id = m["id"]
                elif site == "uakino":
                    cur.execute("""
                        SELECT id FROM anime_titles 
                        WHERE uakino = %s OR (%s IS NOT NULL AND %s != '' AND uakino ILIKE ('%%/' || %s || '-%%'))
                        LIMIT 1
                    """, (url, ext_id, ext_id, ext_id))
                    m = cur.fetchone()
                    if m:
                        matched_anime_id = m["id"]
                elif site in ("toloka", "toloka-sub") and ext_id:
                    import re
                    safe_ext_id = re.escape(str(ext_id).strip())
                    cur.execute("""
                        SELECT r.id AS release_id, atr.title_id AS anime_id
                        FROM anime_releases r
                        LEFT JOIN anime_title_releases atr ON atr.release_id = r.id
                        WHERE EXISTS (
                            SELECT 1
                            FROM jsonb_array_elements(
                                CASE WHEN jsonb_typeof(r.torrent_links) = 'array' THEN r.torrent_links ELSE '[]'::jsonb END
                            ) elem
                            WHERE elem->>'url' ~ ('([=/]t?)' || %s || '([^0-9]|$)')
                        )
                        LIMIT 1
                    """, (safe_ext_id,))
                    m = cur.fetchone()
                    if m:
                        matched_release_id = m["release_id"]
                        matched_anime_id = m["anime_id"]

                if matched_anime_id or matched_release_id:
                    cur.execute("""
                        UPDATE external_aggregated_titles
                        SET matched_anime_id = %s,
                            matched_release_id = %s,
                            status = 'processed',
                            last_checked_at = CURRENT_TIMESTAMP
                        WHERE id = %s
                        RETURNING *;
                    """, (matched_anime_id, matched_release_id, res["id"]))
                    updated_row = cur.fetchone()
                    if updated_row:
                        res = dict(updated_row)
                        res["is_new_entry"] = True

            res["is_new_for_processing"] = bool(res.get("is_new_entry")) and (res.get("status") == "pending")
            return res

    @staticmethod
    def get_poster_by_url(
        url: str,
        external_id: Optional[str] = None,
        site: Optional[str] = None,
    ) -> Optional[str]:
        """
        Quick check if an aggregated title already has a valid poster in the database.
        """
        with get_cursor() as cur:
            cur.execute("""
                SELECT poster_url FROM external_aggregated_titles
                WHERE (
                    url = %s
                    OR (
                        external_id IS NOT NULL
                        AND %s IS NOT NULL
                        AND external_id = %s
                        AND (%s IS NULL OR site = %s)
                    )
                )
                  AND poster_url IS NOT NULL AND poster_url != ''
                LIMIT 1
            """, (url, external_id, external_id, site, site))
            row = cur.fetchone()
            if row and row["poster_url"]:
                return row["poster_url"]
        return None

    @staticmethod
    def sync_catalog_links() -> Dict[str, int]:
        """
        Synchronizes existing anime_titles external links into external_aggregated_titles
        so they are recognized as 'processed'.
        """
        anitube_synced = 0
        uakino_synced = 0
        with get_cursor() as cur:
            cur.execute("""
                INSERT INTO external_aggregated_titles (
                    site, url, title, clean_title, status, matched_anime_id, is_live_on_site, last_seen_on_site, metadata
                )
                SELECT DISTINCT ON (anitube)
                    'anitube', anitube, title, title, 'processed', id, true, CURRENT_TIMESTAMP, '{}'::jsonb
                FROM anime_titles
                WHERE anitube IS NOT NULL AND anitube != ''
                ORDER BY anitube, id DESC
                ON CONFLICT (url) DO UPDATE SET matched_anime_id = EXCLUDED.matched_anime_id, status = 'processed';
            """)
            anitube_synced = cur.rowcount

            cur.execute("""
                INSERT INTO external_aggregated_titles (
                    site, url, title, clean_title, status, matched_anime_id, is_live_on_site, last_seen_on_site, metadata
                )
                SELECT DISTINCT ON (uakino)
                    'uakino', uakino, title, title, 'processed', id, true, CURRENT_TIMESTAMP, '{}'::jsonb
                FROM anime_titles
                WHERE uakino IS NOT NULL AND uakino != ''
                ORDER BY uakino, id DESC
                ON CONFLICT (url) DO UPDATE SET matched_anime_id = EXCLUDED.matched_anime_id, status = 'processed';
            """)
            uakino_synced = cur.rowcount

        return {"anitube_synced": anitube_synced, "uakino_synced": uakino_synced}

    @staticmethod
    def update_item_status(item_id: int, status: str) -> Optional[Dict[str, Any]]:
        """
        Updates the status of an aggregated title ('pending', 'processed', 'ignored').
        """
        query = """
            UPDATE external_aggregated_titles
            SET status = %s, last_checked_at = CURRENT_TIMESTAMP
            WHERE id = %s
            RETURNING *;
        """
        with get_cursor() as cur:
            cur.execute(query, (status, item_id))
            row = cur.fetchone()
            return dict(row) if row else None

    @staticmethod
    def link_anime_title(item_id: int, anime_id: int, update_anime_field: bool = True) -> Optional[Dict[str, Any]]:
        """
        Links an aggregated title to an anime_titles record, optionally setting anitube/uakino URL on anime.
        """
        with get_cursor() as cur:
            # 1. Fetch item
            cur.execute("SELECT * FROM external_aggregated_titles WHERE id = %s", (item_id,))
            item = cur.fetchone()
            if not item:
                return None

            # 2. Update aggregated record
            cur.execute("""
                UPDATE external_aggregated_titles
                SET matched_anime_id = %s, status = 'processed', last_checked_at = CURRENT_TIMESTAMP
                WHERE id = %s
                RETURNING *;
            """, (anime_id, item_id))
            updated_item = cur.fetchone()

            # 3. If update_anime_field is True, populate anitube/uakino on anime_titles if empty
            if update_anime_field:
                site = item["site"]
                url = item["url"]
                if site == "anitube":
                    cur.execute("""
                        UPDATE anime_titles
                        SET anitube = COALESCE(NULLIF(anitube, ''), %s), last_edited = CURRENT_TIMESTAMP
                        WHERE id = %s;
                    """, (url, anime_id))
                elif site == "uakino":
                    cur.execute("""
                        UPDATE anime_titles
                        SET uakino = COALESCE(NULLIF(uakino, ''), %s), last_edited = CURRENT_TIMESTAMP
                        WHERE id = %s;
                    """, (url, anime_id))

            return dict(updated_item)

    @staticmethod
    def link_anime_release(item_id: int, release_id: int) -> Optional[Dict[str, Any]]:
        """
        Links an aggregated title to an anime_releases record and updates its parent anime relation if known.
        """
        with get_cursor() as cur:
            # 1. Find parent anime_id for this release if exists
            cur.execute("""
                SELECT title_id FROM anime_title_releases WHERE release_id = %s LIMIT 1;
            """, (release_id,))
            parent = cur.fetchone()
            parent_anime_id = parent["title_id"] if parent else None

            # 2. Update aggregated record
            cur.execute("""
                UPDATE external_aggregated_titles
                SET 
                    matched_release_id = %s,
                    matched_anime_id = COALESCE(matched_anime_id, %s),
                    status = 'processed',
                    last_checked_at = CURRENT_TIMESTAMP
                WHERE id = %s
                RETURNING *;
            """, (release_id, parent_anime_id, item_id))
            row = cur.fetchone()
            return dict(row) if row else None

    @staticmethod
    def match_all_pending() -> Dict[str, int]:
        """
        Auto-matches all 'pending' aggregated records against VOC-ALL catalog.
        1. Exact URL / numeric ID match in anime_titles (anitube, uakino)
        2. Exact URL match in anime_releases (torrent_links, were_watch)
        3. Exact title match (title, romaji, synonyms)
        """
        matched_by_url = 0
        matched_by_release = 0
        matched_by_title = 0

        with get_cursor() as cur:
            # 1. Match AniTube & UaKino titles by URL
            cur.execute("""
                UPDATE external_aggregated_titles eat
                SET matched_anime_id = t.id, status = 'processed', last_checked_at = CURRENT_TIMESTAMP
                FROM anime_titles t
                WHERE eat.status = 'pending'
                  AND (
                    (eat.site = 'anitube' AND (t.anitube = eat.url OR t.anitube ILIKE ('%' || eat.external_id || '-%')))
                    OR
                    (eat.site = 'uakino' AND (t.uakino = eat.url OR t.uakino ILIKE ('%' || eat.external_id || '-%')))
                  );
            """)
            matched_by_url = cur.rowcount

            # 2. Match Toloka by exact external_id extracted from torrent_links
            cur.execute("""
                WITH toloka_releases AS (
                    SELECT DISTINCT ON (substring(elem->>'href' FROM '/(t[0-9]+)'))
                           r.id AS release_id,
                           substring(elem->>'href' FROM '/(t[0-9]+)') AS toloka_id
                    FROM anime_releases r,
                         jsonb_array_elements(r.torrent_links) elem
                    WHERE r.torrent_links IS NOT NULL
                      AND jsonb_typeof(r.torrent_links) = 'array'
                      AND elem->>'href' ~ '/t[0-9]+'
                )
                UPDATE external_aggregated_titles eat
                SET 
                    matched_release_id = tr.release_id,
                    matched_anime_id = (SELECT atr.title_id FROM anime_title_releases atr WHERE atr.release_id = tr.release_id LIMIT 1),
                    status = 'processed',
                    last_checked_at = CURRENT_TIMESTAMP
                FROM toloka_releases tr
                WHERE eat.status = 'pending'
                  AND eat.site IN ('toloka', 'toloka-sub')
                  AND eat.external_id = tr.toloka_id;
            """)
            matched_by_release = cur.rowcount

            # 3. Match by exact normalized title match against anime_titles (using functional indexes)
            # 3a. Match clean_title to Ukrainian title
            cur.execute("""
                UPDATE external_aggregated_titles eat
                SET matched_anime_id = t.id, status = 'processed', last_checked_at = CURRENT_TIMESTAMP
                FROM anime_titles t
                WHERE eat.status = 'pending'
                  AND eat.clean_title IS NOT NULL
                  AND length(eat.clean_title) >= 3
                  AND lower(eat.clean_title) = lower(t.title);
            """)
            m3a = cur.rowcount

            # 3b. Match clean_title to romaji
            cur.execute("""
                UPDATE external_aggregated_titles eat
                SET matched_anime_id = t.id, status = 'processed', last_checked_at = CURRENT_TIMESTAMP
                FROM anime_titles t
                WHERE eat.status = 'pending'
                  AND eat.clean_title IS NOT NULL
                  AND length(eat.clean_title) >= 3
                  AND t.romaji IS NOT NULL
                  AND lower(eat.clean_title) = lower(t.romaji);
            """)
            m3b = cur.rowcount

            # 3c. Match romaji_title to romaji
            cur.execute("""
                UPDATE external_aggregated_titles eat
                SET matched_anime_id = t.id, status = 'processed', last_checked_at = CURRENT_TIMESTAMP
                FROM anime_titles t
                WHERE eat.status = 'pending'
                  AND eat.romaji_title IS NOT NULL
                  AND length(eat.romaji_title) >= 3
                  AND t.romaji IS NOT NULL
                  AND lower(eat.romaji_title) = lower(t.romaji);
            """)
            m3c = cur.rowcount

            # 3d. Match romaji_title to Ukrainian title
            cur.execute("""
                UPDATE external_aggregated_titles eat
                SET matched_anime_id = t.id, status = 'processed', last_checked_at = CURRENT_TIMESTAMP
                FROM anime_titles t
                WHERE eat.status = 'pending'
                  AND eat.romaji_title IS NOT NULL
                  AND length(eat.romaji_title) >= 3
                  AND lower(eat.romaji_title) = lower(t.title);
            """)
            m3d = cur.rowcount

            matched_by_title = m3a + m3b + m3c + m3d

        return {
            "matched_by_url": matched_by_url,
            "matched_by_release": matched_by_release,
            "matched_by_title": matched_by_title,
            "total_matched": matched_by_url + matched_by_release + matched_by_title,
        }

    @staticmethod
    def search_candidates_for_item(item_id: int) -> List[Dict[str, Any]]:
        """
        Finds suggested matches in VOC-ALL catalog for a specific aggregated item.
        Uses pg_trgm similarity and text matching.
        """
        with get_cursor() as cur:
            cur.execute("SELECT * FROM external_aggregated_titles WHERE id = %s", (item_id,))
            item = cur.fetchone()
            if not item:
                return []

            clean_term = item["clean_title"] or item["title"]
            romaji_term = item["romaji_title"] or clean_term
            clean_like = f"%{clean_term[:20]}%"
            romaji_like = f"%{romaji_term[:20]}%"

            query = """
                SELECT 
                    id, title, romaji, year, format, status, anitube, uakino,
                    COALESCE(poster, hikka_poster, cover) AS image,
                    GREATEST(
                        similarity(title, %s),
                        similarity(COALESCE(romaji, ''), %s),
                        similarity(title, %s),
                        similarity(COALESCE(romaji, ''), %s)
                    ) AS score
                FROM anime_titles
                WHERE 
                    title %% %s OR COALESCE(romaji, '') %% %s
                    OR title %% %s OR COALESCE(romaji, '') %% %s
                    OR title ILIKE %s OR COALESCE(romaji, '') ILIKE %s
                ORDER BY score DESC
                LIMIT 8;
            """

            cur.execute(query, (
                clean_term, clean_term, romaji_term, romaji_term,
                clean_term, clean_term, romaji_term, romaji_term,
                clean_like, romaji_like
            ))
            return [dict(r) for r in cur.fetchall()]

    @staticmethod
    def get_titles_without_releases(
        search: Optional[str] = None,
        page: int = 1,
        limit: int = 24,
    ) -> Dict[str, Any]:
        """
        Retrieves anime titles from the catalog that have external site links
        (anitube, uakino, or uaserial) but 0 linked releases in anime_title_releases.
        """
        conditions = [
            """((t.anitube IS NOT NULL AND t.anitube != '') OR
                (t.uakino IS NOT NULL AND t.uakino != '') OR
                (t.uaserial IS NOT NULL AND t.uaserial != ''))""",
            """NOT EXISTS (
                SELECT 1 FROM anime_title_releases atr WHERE atr.title_id = t.id
            )"""
        ]
        params = []

        if search and search.strip():
            clean_search = f"%{search.strip()}%"
            conditions.append("(t.title ILIKE %s OR COALESCE(t.romaji, '') ILIKE %s)")
            params.extend([clean_search, clean_search])

        where_clause = "WHERE " + " AND ".join(conditions)

        count_query = f"SELECT COUNT(*) as total FROM anime_titles t {where_clause}"

        offset = max(0, (page - 1) * limit)

        select_query = f"""
            SELECT 
                t.id,
                t.title,
                t.romaji,
                t.year,
                t.status,
                t.poster,
                t.hikka_poster,
                t.hikka_url,
                t.anitube,
                t.uakino,
                t.uaserial
            FROM anime_titles t
            {where_clause}
            ORDER BY t.id DESC
            LIMIT %s OFFSET %s
        """

        with get_cursor() as cur:
            cur.execute(count_query, params)
            total = cur.fetchone()["total"]

            cur.execute(select_query, params + [limit, offset])
            rows = cur.fetchall()

        total_pages = math.ceil(total / limit) if limit > 0 else 1

        items = []
        for r in rows:
            poster = r["hikka_poster"] or r["poster"] or ""
            items.append({
                "id": r["id"],
                "title": r["title"],
                "romaji": r["romaji"],
                "year": r["year"],
                "status": r["status"],
                "poster_url": poster,
                "hikka_url": r["hikka_url"],
                "anitube": r["anitube"],
                "uakino": r["uakino"],
                "uaserial": r["uaserial"],
            })

        return {
            "items": items,
            "total": total,
            "page": page,
            "limit": limit,
            "pages": total_pages,
        }
