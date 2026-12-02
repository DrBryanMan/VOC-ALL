"""
Repository for Franchises and Franchise-Title associations.
"""

from typing import List, Dict, Any, Optional, Tuple
from backend.app.db import get_cursor


class FranchiseRepository:

    @staticmethod
    def get_franchises(
        search: Optional[str] = None,
        page: int = 1,
        limit: int = 20,
    ) -> Tuple[List[Dict[str, Any]], int]:
        offset = (page - 1) * limit
        where_clauses = []
        params: List[Any] = []

        if search and search.strip():
            s = f"%{search.strip()}%"
            where_clauses.append("(f.name ILIKE %s OR %s = ANY(f.altname))")
            params.extend([s, search.strip()])

        where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""

        count_sql = f"SELECT COUNT(*) AS total FROM franchises f {where_sql};"

        query_sql = f"""
            SELECT 
                f.id, f.notion_id, f.name, f.altname, f.hikka_slug, f.created_time,
                (SELECT COUNT(*) FROM anime_franchises af WHERE af.franchise_id = f.id) AS titles_count
            FROM franchises f
            {where_sql}
            ORDER BY f.name ASC, f.id ASC
            LIMIT %s OFFSET %s;
        """

        with get_cursor() as cur:
            cur.execute(count_sql, tuple(params))
            total = cur.fetchone()["total"]

            cur.execute(query_sql, tuple(params) + (limit, offset))
            items = cur.fetchall()

        return items, total

    @staticmethod
    def get_by_id(franchise_id: int) -> Optional[Dict[str, Any]]:
        query_sql = """
            WITH root_title AS (
                SELECT a.id
                FROM anime_franchises af
                JOIN anime_titles a ON a.id = af.title_id
                WHERE af.franchise_id = %s
                ORDER BY (CASE WHEN a.format IN ('ТБ', 'TV') THEN 0 ELSE 1 END) ASC,
                         a.year ASC NULLS LAST,
                         af.order_index ASC,
                         a.id ASC
                LIMIT 1
            ),
            franchise_titles_data AS (
                SELECT 
                    a.id,
                    a.notion_id,
                    a.title,
                    a.romaji,
                    a.format,
                    a.year,
                    COALESCE(
                        (
                            SELECT CASE 
                                WHEN STARTS_WITH(ap.file_path, 'http') OR STARTS_WITH(ap.file_path, '/') THEN ap.file_path 
                                ELSE '/images/' || ap.file_path 
                            END 
                            FROM anime_posters ap 
                            WHERE ap.anime_id = a.id 
                            ORDER BY ap.is_main DESC, ap.id ASC 
                            LIMIT 1
                        ),
                        CASE 
                            WHEN a.poster IS NOT NULL AND (STARTS_WITH(a.poster, 'http') OR STARTS_WITH(a.poster, '/')) THEN a.poster
                            WHEN a.poster IS NOT NULL THEN '/images/' || a.poster
                            WHEN a.hikka_poster IS NOT NULL THEN a.hikka_poster
                            ELSE a.cover
                        END
                    ) AS poster,
                    a.hikka_poster,
                    a.cover,
                    a.status,
                    a.episodes,
                    af.order_index,
                    COALESCE(
                        (
                            SELECT r.relation_type
                            FROM anime_title_relations r
                            JOIN root_title rt ON rt.id = r.title_id
                            WHERE r.related_title_id = a.id
                            LIMIT 1
                        ),
                        CASE WHEN a.id = (SELECT id FROM root_title) THEN 'parent_story' ELSE 'related' END
                    ) AS relation_type,
                    COUNT(atr.release_id) AS releases_count
                FROM anime_franchises af
                JOIN anime_titles a ON a.id = af.title_id
                LEFT JOIN anime_title_releases atr ON atr.title_id = a.id
                WHERE af.franchise_id = %s
                GROUP BY a.id, a.notion_id, a.title, a.romaji, a.format, a.year, a.poster, a.hikka_poster, a.cover, a.status, a.episodes, af.order_index
                ORDER BY a.year ASC NULLS LAST, af.order_index ASC, a.id ASC
            )
            SELECT 
                f.id, f.notion_id, f.name, f.altname, f.hikka_slug, f.description,
                f.created_time, f.last_edited,
                COALESCE(
                    (
                        SELECT json_agg(json_build_object(
                            'id', ftd.id,
                            'notion_id', ftd.notion_id,
                            'title', ftd.title,
                            'romaji', ftd.romaji,
                            'format', ftd.format,
                            'year', ftd.year,
                            'poster', ftd.poster,
                            'hikka_poster', ftd.hikka_poster,
                            'cover', ftd.cover,
                            'status', ftd.status,
                            'episodes', ftd.episodes,
                            'order_index', ftd.order_index,
                            'relation_type', ftd.relation_type,
                            'releases_count', ftd.releases_count
                        ) ORDER BY ftd.year ASC NULLS LAST, ftd.order_index ASC, ftd.id ASC)
                        FROM franchise_titles_data ftd
                    ),
                    '[]'::json
                ) AS titles
            FROM franchises f
            WHERE f.id = %s;
        """

        with get_cursor() as cur:
            cur.execute(query_sql, (franchise_id, franchise_id, franchise_id))
            return cur.fetchone()

    @staticmethod
    def create_franchise(data: Dict[str, Any]) -> Dict[str, Any]:
        sql = """
            INSERT INTO franchises (name, altname, hikka_slug, description)
            VALUES (%s, %s, %s, %s)
            RETURNING id, notion_id, name, altname, hikka_slug, description, created_time, last_edited;
        """
        altname = data.get("altname") or []
        with get_cursor() as cur:
            cur.execute(sql, (
                data["name"].strip(),
                altname,
                data.get("hikka_slug"),
                data.get("description"),
            ))
            row = cur.fetchone()
            row["titles_count"] = 0
            row["titles"] = []
            return row

    @staticmethod
    def update_franchise(franchise_id: int, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        fields = []
        params = []
        for key in ["name", "altname", "hikka_slug", "description"]:
            if key in data and data[key] is not None:
                fields.append(f"{key} = %s")
                params.append(data[key])

        if not fields:
            return FranchiseRepository.get_by_id(franchise_id)

        fields.append("last_edited = CURRENT_TIMESTAMP")
        params.append(franchise_id)

        sql = f"""
            UPDATE franchises
            SET {', '.join(fields)}
            WHERE id = %s
            RETURNING id, notion_id, name, altname, hikka_slug, description, created_time, last_edited;
        """
        with get_cursor() as cur:
            cur.execute(sql, tuple(params))
            row = cur.fetchone()
            if not row:
                return None
            return FranchiseRepository.get_by_id(franchise_id)

    @staticmethod
    def delete_franchise(franchise_id: int) -> bool:
        with get_cursor() as cur:
            cur.execute("DELETE FROM franchises WHERE id = %s RETURNING id;", (franchise_id,))
            return cur.fetchone() is not None

    @staticmethod
    def merge_franchises(source_id: int, target_id: int) -> Optional[Dict[str, Any]]:
        """Merges all title associations from source_id into target_id and deletes source_id."""
        if source_id == target_id:
            raise ValueError("Не можна об'єднати франшизу сама з собою")
        with get_cursor() as cur:
            cur.execute("SELECT id, name FROM franchises WHERE id IN (%s, %s);", (source_id, target_id))
            found = {row["id"]: row for row in cur.fetchall()}
            if source_id not in found or target_id not in found:
                return None

            cur.execute(
                """
                INSERT INTO anime_franchises (franchise_id, title_id, order_index)
                SELECT %s, title_id, order_index
                FROM anime_franchises
                WHERE franchise_id = %s
                ON CONFLICT (franchise_id, title_id) DO NOTHING;
                """,
                (target_id, source_id),
            )
            cur.execute(
                "UPDATE franchises SET last_edited = CURRENT_TIMESTAMP WHERE id = %s;",
                (target_id,),
            )
            cur.execute("DELETE FROM franchises WHERE id = %s;", (source_id,))
        return FranchiseRepository.get_by_id(target_id)

    @staticmethod
    def set_title_franchise(title_id: int, franchise_id: Optional[int], order_index: int = 0) -> None:
        """Sets or removes the franchise association for a title."""
        with get_cursor() as cur:
            # First remove any current franchise for this title
            cur.execute("DELETE FROM anime_franchises WHERE title_id = %s;", (title_id,))
            if franchise_id:
                cur.execute("""
                    INSERT INTO anime_franchises (franchise_id, title_id, order_index)
                    VALUES (%s, %s, %s)
                    ON CONFLICT (franchise_id, title_id) DO UPDATE SET order_index = EXCLUDED.order_index;
                """, (franchise_id, title_id, order_index))

    @staticmethod
    def get_title_franchise(title_id: int) -> Optional[Dict[str, Any]]:
        sql = """
            SELECT 
                f.id, f.name,
                (SELECT COUNT(*) FROM anime_franchises af2 WHERE af2.franchise_id = f.id) AS titles_count
            FROM anime_franchises af
            JOIN franchises f ON f.id = af.franchise_id
            WHERE af.title_id = %s
            LIMIT 1;
        """
        with get_cursor() as cur:
            cur.execute(sql, (title_id,))
            return cur.fetchone()

    @staticmethod
    def add_titles_to_franchise(franchise_id: int, title_ids: List[int]) -> int:
        """Adds a list of title IDs to the specified franchise."""
        clean_ids = list({int(x) for x in title_ids if x is not None})
        if not clean_ids:
            return 0
        with get_cursor() as cur:
            cur.execute("DELETE FROM anime_franchises WHERE title_id = ANY(%s);", (clean_ids,))
            cur.execute("""
                INSERT INTO anime_franchises (franchise_id, title_id, order_index)
                SELECT %s, unnest(%s::bigint[]), 0
                ON CONFLICT (franchise_id, title_id) DO NOTHING;
            """, (franchise_id, clean_ids))
            return len(clean_ids)

    @staticmethod
    def link_anime_relations_to_franchise(anime_id: int, franchise_id: Optional[int] = None) -> List[int]:
        """
        Discovers all titles connected to anime_id (direct relations and connected cluster)
        and adds them to franchise_id (or anime_id's currently assigned franchise).
        Returns the list of title IDs that were linked.
        """
        with get_cursor() as cur:
            if not franchise_id:
                cur.execute("SELECT franchise_id FROM anime_franchises WHERE title_id = %s LIMIT 1;", (anime_id,))
                row = cur.fetchone()
                if not row or not row["franchise_id"]:
                    return []
                franchise_id = row["franchise_id"]

        from backend.app.repositories.anime_repo import AnimeRepository
        cluster_ids = AnimeRepository.link_connected_cluster([anime_id])
        if cluster_ids and franchise_id:
            FranchiseRepository.add_titles_to_franchise(franchise_id, cluster_ids)
        return cluster_ids
