"""
Repository for Anime Titles using direct SQL queries.
"""

from typing import Optional, Dict, Any, List, Tuple
from uuid import UUID
from backend.app.db import get_cursor
from backend.app.cache import cache


class AnimeRepository:

    @staticmethod
    def get_titles(
        page: int = 1,
        limit: int = 20,
        genre: Optional[str] = None,
        year: Optional[str] = None,
        year_from: Optional[int] = None,
        year_to: Optional[int] = None,
        status: Optional[str] = None,
        format_val: Optional[str] = None,
        team_id: Optional[int] = None,
        search: Optional[str] = None,
        has_releases: Optional[bool] = None,
        sort_by: str = "created_desc",
    ) -> Tuple[List[Dict[str, Any]], int]:
        offset = (page - 1) * limit
        conditions = []
        params = []

        if genre:
            genres = [g.strip() for g in genre.split(",") if g.strip()]
            for g in genres:
                conditions.append("a.genre ILIKE %s")
                params.append(f"%{g}%")
        if year:
            years = [y.strip() for y in year.split(",") if y.strip()]
            if len(years) == 1:
                conditions.append("a.year = %s")
                params.append(years[0])
            elif len(years) > 1:
                conditions.append("a.year = ANY(%s)")
                params.append(years)
        if year_from is not None:
            conditions.append("a.year ~ '^[0-9]{4}$' AND CAST(a.year AS INTEGER) >= %s")
            params.append(year_from)
        if year_to is not None:
            conditions.append("a.year ~ '^[0-9]{4}$' AND CAST(a.year AS INTEGER) <= %s")
            params.append(year_to)
        if status:
            statuses = [s.strip() for s in status.split(",") if s.strip()]
            if len(statuses) == 1:
                conditions.append("a.status = %s")
                params.append(statuses[0])
            elif len(statuses) > 1:
                conditions.append("a.status = ANY(%s)")
                params.append(statuses)
        if format_val:
            formats = [f.strip() for f in format_val.split(",") if f.strip()]
            if len(formats) == 1:
                conditions.append("a.format = %s")
                params.append(formats[0])
            elif len(formats) > 1:
                conditions.append("a.format = ANY(%s)")
                params.append(formats)
        if team_id:
            conditions.append(
                """EXISTS (
                    SELECT 1 FROM anime_title_releases atr_tm
                    JOIN release_teams rt_tm ON rt_tm.release_id = atr_tm.release_id
                    WHERE atr_tm.title_id = a.id AND rt_tm.team_id = %s
                )"""
            )
            params.append(team_id)
        if has_releases is not None:
            if has_releases:
                conditions.append("EXISTS (SELECT 1 FROM anime_title_releases atr_rel WHERE atr_rel.title_id = a.id)")
            else:
                conditions.append("NOT EXISTS (SELECT 1 FROM anime_title_releases atr_rel WHERE atr_rel.title_id = a.id)")
        if search:
            search_clean = search.strip()
            norm_search = search_clean.replace("’", "'").replace("ʼ", "'").replace("`", "'")
            term = f"%{search_clean}%"
            norm_term = f"%{norm_search}%"

            search_conds = [
                "a.title ILIKE %s",
                "a.romaji ILIKE %s",
                "array_to_string(a.synonyms, ' ') ILIKE %s",
            ]
            search_params = [term, term, term]

            if any(c in search_clean for c in ("'", "’", "ʼ", "`")):
                search_conds.extend([
                    "REPLACE(REPLACE(REPLACE(a.title, '’', ''''), 'ʼ', ''''), '`', '''') ILIKE %s",
                    "REPLACE(REPLACE(REPLACE(a.romaji, '’', ''''), 'ʼ', ''''), '`', '''') ILIKE %s",
                    "REPLACE(REPLACE(REPLACE(array_to_string(a.synonyms, ' '), '’', ''''), 'ʼ', ''''), '`', '''') ILIKE %s",
                ])
                search_params.extend([norm_term, norm_term, norm_term])

            conditions.append(f"({' OR '.join(search_conds)})")
            params.extend(search_params)

        where_clause = (
            f"WHERE {' AND '.join(conditions)}" if conditions else ""
        )

        sort_sql = {
            "created_desc": "a.created_time DESC, a.id DESC",
            "created_asc": "a.created_time ASC, a.id ASC",
            "updated_desc": "COALESCE(a.last_edited, a.created_time) DESC NULLS LAST, a.id DESC",
            "updated_asc": "COALESCE(a.last_edited, a.created_time) ASC NULLS LAST, a.id ASC",
            "last_edited_desc": "a.last_edited DESC NULLS LAST, a.created_time DESC, a.id DESC",
            "title_asc": "a.title ASC, a.id ASC",
            "title_desc": "a.title DESC, a.id DESC",
            "score_desc": "a.score_mal DESC NULLS LAST, a.id DESC",
            "score_asc": "a.score_mal ASC NULLS LAST, a.id ASC",
            "year_desc": "a.year DESC NULLS LAST, a.id DESC",
            "year_asc": "a.year ASC NULLS LAST, a.id ASC",
            "releases_desc": "releases_count DESC, a.score_mal DESC NULLS LAST, a.id DESC",
        }.get(sort_by, "a.created_time DESC, a.id DESC")

        count_sql = f"SELECT COUNT(*) AS total FROM anime_titles a {where_clause};"

        query_sql = f"""
            SELECT 
                a.id, a.notion_id, a.title, a.romaji, 
                COALESCE(a.synonyms, '{{}}') AS synonyms, 
                a.media_type,
                a.format, a.format_cpr, a.year, a.genre, a.status, a.season,
                a.duration, a.score_mal, a.scoredby_mal, a.score_hikka, a.scoredby_hikka,
                a.episodes, a.cover, a.poster, a.hikka_url, a.hikka_poster,
                a.created_time,
                (SELECT COUNT(*) FROM anime_title_releases atr WHERE atr.title_id = a.id) AS releases_count
            FROM anime_titles a
            {where_clause}
            ORDER BY {sort_sql}
            LIMIT %s OFFSET %s;
        """

        with get_cursor() as cur:
            cur.execute(count_sql, tuple(params))
            total = cur.fetchone()["total"]

            cur.execute(query_sql, tuple(params) + (limit, offset))
            items = cur.fetchall()

        return items, total

    @staticmethod
    def get_titles_with_releases_count() -> int:
        """Повертає загальну кількість тайтлів, які мають хоча б один прив'язаний реліз."""
        cached = cache.get("titles_with_releases_count")
        if cached is not None:
            return cached

        sql = """
            SELECT COUNT(*) AS total
            FROM anime_titles a
            WHERE EXISTS (
                SELECT 1 FROM anime_title_releases atr WHERE atr.title_id = a.id
            );
        """
        with get_cursor() as cur:
            cur.execute(sql)
            count = cur.fetchone()["total"]

        cache.set("titles_with_releases_count", count, ttl_seconds=60)
        return count

    @staticmethod
    def get_by_id(id_val: str | int) -> Optional[Dict[str, Any]]:
        is_int = False
        try:
            id_int = int(id_val)
            is_int = True
        except ValueError:
            pass

        with get_cursor() as cur:
            if is_int:
                cur.execute(
                    "SELECT * FROM anime_titles WHERE id = %s;", (id_int,)
                )
            else:
                try:
                    normalized_uuid = str(UUID(str(id_val)))
                except (ValueError, AttributeError):
                    return None
                cur.execute(
                    "SELECT * FROM anime_titles WHERE notion_id = %s;",
                    (normalized_uuid,),
                )
            title = cur.fetchone()
            if not title:
                return None

            title_id = title["id"]

            # Releases for this anime (single optimized query with json_agg for teams and sub_teams)
            releases_sql = """
                SELECT 
                    r.id, r.notion_id, r.title, r.status, r.episodes, r.episodes_sub,
                    r.dub_info, r.sub_info, r.were_watch, r.torrent_links,
                    COALESCE(
                        (SELECT COUNT(DISTINCT arp.person_id)
                         FROM anime_release_people arp
                         WHERE arp.release_id = r.id AND arp.role = 'voice'),
                        0
                    ) AS voice_count,
                    r.fexlink, r.sitelink,
                    r.version_name, r.is_primary_version,
                    EXISTS (SELECT 1 FROM anime_release_absorptions ara WHERE ara.child_release_id = r.id) AS is_absorbed,
                    (SELECT ara.link_type FROM anime_release_absorptions ara WHERE ara.child_release_id = r.id LIMIT 1) AS absorption_link_type,
                    (SELECT ara.parent_release_id FROM anime_release_absorptions ara WHERE ara.child_release_id = r.id LIMIT 1) AS parent_release_id,
                    COALESCE(
                        (SELECT json_agg(json_build_object(
                            'id', r_child.id,
                            'title', r_child.title,
                            'status', r_child.status,
                            'episodes', r_child.episodes,
                            'episodes_sub', r_child.episodes_sub,
                            'link_type', ara2.link_type,
                            'comment', ara2.comment
                        ) ORDER BY r_child.id ASC)
                        FROM anime_release_absorptions ara2
                        JOIN anime_releases r_child ON r_child.id = ara2.child_release_id
                        WHERE ara2.parent_release_id = r.id),
                        '[]'::json
                    ) AS absorbed_releases,
                    COALESCE(
                        (SELECT json_agg(json_build_object(
                            'id', t.id,
                            'name', t.name,
                            'logo', t.logo,
                            'is_collab', rt.is_collab
                        ) ORDER BY rt.is_collab ASC, t.name ASC)
                        FROM release_teams rt
                        JOIN teams t ON t.id = rt.team_id
                        WHERE rt.release_id = r.id),
                        '[]'::json
                    ) AS teams,
                    COALESCE(
                        (SELECT json_agg(json_build_object(
                            'id', t.id,
                            'name', t.name,
                            'logo', t.logo,
                            'is_collab', rt.is_collab
                        ) ORDER BY rt.is_collab ASC, t.name ASC)
                        FROM anime_release_subtitles ars
                        JOIN release_teams rt ON rt.release_id = ars.subbed_release_id
                        JOIN teams t ON t.id = rt.team_id
                        WHERE ars.dubbed_release_id = r.id),
                        '[]'::json
                    ) AS sub_teams,
                    COALESCE(
                        (SELECT COUNT(*) FROM anime_title_releases atr2 WHERE atr2.release_id = r.id),
                        1
                    ) AS titles_count,
                    COALESCE(
                        (SELECT json_agg(json_build_object(
                            'id', at2.id,
                            'title', at2.title,
                            'year', at2.year
                        ) ORDER BY at2.year ASC NULLS LAST, at2.id ASC)
                        FROM anime_title_releases atr2
                        JOIN anime_titles at2 ON at2.id = atr2.title_id
                        WHERE atr2.release_id = r.id),
                        '[]'::json
                    ) AS linked_titles
                FROM anime_releases r
                JOIN anime_title_releases atr ON atr.release_id = r.id
                WHERE atr.title_id = %s
                ORDER BY r.created_time DESC;
            """
            cur.execute(releases_sql, (title_id,))
            releases = cur.fetchall()

            from backend.app.repositories.release_repo import ReleaseRepository
            pseudo_ids = ReleaseRepository.get_pseudo_dropped_release_ids()
            for r in releases:
                is_pseudo = r["id"] in pseudo_ids
                r["is_pseudo_dropped"] = is_pseudo
                r["pseudo_status"] = "Закинуто" if is_pseudo else None

            title["releases"] = releases

            # Unique teams involved in any release of this anime
            unique_teams = {}
            for r in releases:
                for t in r["teams"]:
                    unique_teams[t["id"]] = {
                        "id": t["id"],
                        "name": t["name"],
                        "logo": t["logo"],
                    }
            title["teams"] = list(unique_teams.values())
            title["releases_count"] = len(releases)

            # Load connected posters from anime_posters
            posters_sql = """
                SELECT id, category, author, team, filename, file_path, is_main
                FROM anime_posters
                WHERE anime_id = %s
                ORDER BY is_main DESC, id ASC;
            """
            cur.execute(posters_sql, (title_id,))
            posters = cur.fetchall()
            title["posters"] = posters

            if posters and any(p["is_main"] for p in posters):
                main_p = next(p for p in posters if p["is_main"])
                title["poster"] = f"/images/{main_p['file_path']}"
            elif posters:
                title["poster"] = f"/images/{posters[0]['file_path']}"

            # Load direct relations
            relations_sql = """
                SELECT 
                    t.id, t.title, t.romaji, t.format, t.year, t.episodes,
                    COALESCE(
                        (SELECT CASE WHEN STARTS_WITH(ap.file_path, 'http') OR STARTS_WITH(ap.file_path, '/') THEN ap.file_path ELSE '/images/' || ap.file_path END FROM anime_posters ap WHERE ap.anime_id = t.id ORDER BY ap.is_main DESC, ap.id ASC LIMIT 1),
                        CASE 
                            WHEN t.poster IS NOT NULL AND (STARTS_WITH(t.poster, 'http') OR STARTS_WITH(t.poster, '/')) THEN t.poster
                            WHEN t.poster IS NOT NULL THEN '/images/' || t.poster
                            WHEN t.hikka_poster IS NOT NULL THEN t.hikka_poster
                            ELSE t.cover
                        END
                    ) AS poster,
                    t.hikka_poster,
                    atr.relation_type,
                    (SELECT af.franchise_id FROM anime_franchises af WHERE af.title_id = t.id LIMIT 1) AS franchise_id,
                    COUNT(rel.release_id) AS releases_count
                FROM anime_title_relations atr
                JOIN anime_titles t ON t.id = atr.related_title_id
                LEFT JOIN anime_title_releases rel ON rel.title_id = t.id
                WHERE atr.title_id = %s
                GROUP BY t.id, t.title, t.romaji, t.format, t.year, t.episodes, t.poster, t.hikka_poster, t.cover, atr.relation_type
                ORDER BY t.year ASC NULLS LAST, t.id ASC;
            """
            cur.execute(relations_sql, (title_id,))
            rel_rows = cur.fetchall()
            for r in rel_rows:
                if not r.get("poster") and r.get("hikka_poster"):
                    r["poster"] = r["hikka_poster"]
                elif r.get("poster") and not r["poster"].startswith("http") and not r["poster"].startswith("/"):
                    r["poster"] = f"/images/{r['poster']}"
            title["relations"] = rel_rows

            # Load franchise info
            franchise_sql = """
                SELECT f.id, f.name,
                    (SELECT COUNT(*) FROM anime_franchises af2 WHERE af2.franchise_id = f.id) AS titles_count
                FROM anime_franchises af
                JOIN franchises f ON f.id = af.franchise_id
                WHERE af.title_id = %s
                LIMIT 1;
            """
            cur.execute(franchise_sql, (title_id,))
            title["franchise"] = cur.fetchone()

            return title

    @staticmethod
    def link_connected_cluster(seed_title_ids: List[int], default_relation_type: str = "related") -> List[int]:
        """
        Recursively discovers all titles transitively connected to seed_title_ids
        and ensures complete clique connectivity.
        Existing specific relation types (e.g. sequel/prequel) are preserved,
        while missing edges are populated with default_relation_type.
        Returns the list of all title IDs in the completed cluster.
        """
        clean_seed_ids = list({int(x) for x in seed_title_ids if x is not None})
        if not clean_seed_ids:
            return []

        with get_cursor() as cur:
            find_cluster_sql = """
                WITH RECURSIVE cluster AS (
                    SELECT id FROM anime_titles WHERE id = ANY(%s::bigint[])
                    UNION
                    SELECT atr.related_title_id
                    FROM anime_title_relations atr
                    JOIN cluster c ON atr.title_id = c.id
                )
                SELECT DISTINCT id FROM cluster ORDER BY id ASC;
            """
            cur.execute(find_cluster_sql, (clean_seed_ids,))
            cluster_rows = cur.fetchall()
            all_cluster_ids = [r["id"] for r in cluster_rows]

            if len(all_cluster_ids) < 2:
                return all_cluster_ids

            insert_pairs_sql = """
                WITH cluster_ids AS (
                    SELECT unnest(%s::bigint[]) AS id
                ),
                needed_pairs AS (
                    SELECT a.id AS title_id, b.id AS related_title_id
                    FROM cluster_ids a
                    CROSS JOIN cluster_ids b
                    WHERE a.id <> b.id
                )
                INSERT INTO anime_title_relations (title_id, related_title_id, relation_type)
                SELECT title_id, related_title_id, %s
                FROM needed_pairs
                ON CONFLICT (title_id, related_title_id) DO NOTHING;
            """
            cur.execute(insert_pairs_sql, (all_cluster_ids, default_relation_type))

            return all_cluster_ids

    @staticmethod
    def add_relation(title_id: int, related_title_id: int, relation_type: str = "related", auto_link_cluster: bool = True) -> None:
        """Adds a direct relation and its inverse symmetric relation, then ensures cluster connectivity."""
        inverse_map = {
            "sequel": "prequel",
            "prequel": "sequel",
            "parent_story": "side_story",
            "side_story": "parent_story",
            "spin_off": "parent_story",
            "summary": "full_story",
            "full_story": "summary",
            "alternative_version": "alternative_version",
            "related": "related",
        }
        inv_type = inverse_map.get(relation_type, "related")
        with get_cursor() as cur:
            cur.execute("""
                INSERT INTO anime_title_relations (title_id, related_title_id, relation_type)
                VALUES (%s, %s, %s)
                ON CONFLICT (title_id, related_title_id) DO UPDATE SET relation_type = EXCLUDED.relation_type;
            """, (title_id, related_title_id, relation_type))

            cur.execute("""
                INSERT INTO anime_title_relations (title_id, related_title_id, relation_type)
                VALUES (%s, %s, %s)
                ON CONFLICT (title_id, related_title_id) DO UPDATE SET relation_type = EXCLUDED.relation_type;
            """, (related_title_id, title_id, inv_type))

        if auto_link_cluster:
            AnimeRepository.link_connected_cluster([title_id, related_title_id])

    @staticmethod
    def get_brief_rows_by_ids(title_ids: List[int]) -> List[Dict[str, Any]]:
        """Fetches lightweight title identity fields for relation resolution."""
        clean_ids = list({int(x) for x in title_ids if x is not None})
        if not clean_ids:
            return []
        with get_cursor() as cur:
            cur.execute(
                """
                SELECT id, title, romaji, mal_id, hikka_slug, hikka_url
                FROM anime_titles
                WHERE id = ANY(%s::bigint[]);
                """,
                (clean_ids,),
            )
            return [dict(r) for r in cur.fetchall()]

    @staticmethod
    def upgrade_related_edge_types(edge_types: Dict[Tuple[int, int], str]) -> int:
        """
        Upgrades existing generic 'related' edges in anime_title_relations to specific
        relation types without overwriting manually set specific types.
        """
        u_ids: List[int] = []
        v_ids: List[int] = []
        r_types: List[str] = []
        for (u_id, v_id), rtype in edge_types.items():
            if u_id and v_id and u_id != v_id and rtype and rtype != "related":
                u_ids.append(int(u_id))
                v_ids.append(int(v_id))
                r_types.append(rtype)

        if not u_ids:
            return 0

        with get_cursor() as cur:
            cur.execute(
                """
                UPDATE anime_title_relations atr
                SET relation_type = v.rel_type
                FROM (
                    SELECT
                        unnest(%s::bigint[]) AS title_id,
                        unnest(%s::bigint[]) AS related_title_id,
                        unnest(%s::text[]) AS rel_type
                ) v
                WHERE atr.title_id = v.title_id
                  AND atr.related_title_id = v.related_title_id
                  AND atr.relation_type = 'related';
                """,
                (u_ids, v_ids, r_types),
            )
            return cur.rowcount

    @staticmethod
    def remove_relation(title_id: int, related_title_id: int) -> None:
        """Removes relation in both directions."""
        with get_cursor() as cur:
            cur.execute("""
                DELETE FROM anime_title_relations
                WHERE (title_id = %s AND related_title_id = %s)
                   OR (title_id = %s AND related_title_id = %s);
            """, (title_id, related_title_id, related_title_id, title_id))


    @staticmethod
    def get_filters_data() -> Dict[str, List[Any]]:
        cached = cache.get("anime_filters")
        if cached is not None:
            return cached

        with get_cursor() as cur:
            cur.execute(
                "SELECT DISTINCT year FROM anime_titles WHERE year IS NOT NULL AND year != '' ORDER BY year DESC;"
            )
            years = [row["year"] for row in cur.fetchall()]

            cur.execute(
                "SELECT DISTINCT format FROM anime_titles WHERE format IS NOT NULL AND format != '' ORDER BY format ASC;"
            )
            formats = [row["format"] for row in cur.fetchall()]

            cur.execute(
                "SELECT DISTINCT status FROM anime_titles WHERE status IS NOT NULL AND status != '' ORDER BY status ASC;"
            )
            statuses = [row["status"] for row in cur.fetchall()]

            cur.execute(
                """
                SELECT DISTINCT trim(g) AS genre
                FROM anime_titles,
                LATERAL unnest(string_to_array(genre, ',')) AS g
                WHERE genre IS NOT NULL AND genre != '' AND trim(g) != ''
                ORDER BY genre ASC;
                """
            )
            genres = [row["genre"] for row in cur.fetchall()]

            cur.execute(
                """
                SELECT DISTINCT t.id, t.name
                FROM teams t
                JOIN release_teams rt ON rt.team_id = t.id
                JOIN anime_title_releases atr ON atr.release_id = rt.release_id
                ORDER BY t.name ASC;
                """
            )
            teams = [{"id": row["id"], "name": row["name"]} for row in cur.fetchall()]

        result = {
            "years": years,
            "formats": formats,
            "statuses": statuses,
            "genres": genres,
            "teams": teams,
        }
        cache.set("anime_filters", result, ttl_seconds=120)
        return result

    @staticmethod
    def get_random_spotlight() -> Optional[Dict[str, Any]]:
        """Повертає випадковий високооцінений або примітний тайтл для картки рекомендації."""
        with get_cursor() as cur:
            sql = """
                SELECT a.id, a.notion_id, a.title, a.romaji, a.cover, a.poster, a.hikka_poster,
                       a.format, a.year, a.season, a.genre, a.status,
                       a.score_mal, a.score_hikka, a.episodes
                FROM anime_titles a
                JOIN anime_title_releases atr ON atr.title_id = a.id
                WHERE (a.poster IS NOT NULL OR a.hikka_poster IS NOT NULL OR a.cover IS NOT NULL)
                  AND (a.score_mal >= 7.2 OR a.score_hikka >= 7.2 OR a.score_mal IS NULL)
                ORDER BY RANDOM()
                LIMIT 1;
            """
            cur.execute(sql)
            anime = cur.fetchone()
            if not anime:
                return None

            anime = dict(anime)
            # Format types
            if anime.get("score_mal"):
                anime["score_mal"] = float(anime["score_mal"])
            if anime.get("score_hikka"):
                anime["score_hikka"] = float(anime["score_hikka"])
            if anime.get("notion_id"):
                anime["notion_id"] = str(anime["notion_id"])

            # Check if there is an attached poster in anime_posters
            cur.execute(
                """
                SELECT file_path, is_main
                FROM anime_posters
                WHERE anime_id = %s
                ORDER BY is_main DESC, id ASC
                LIMIT 1;
                """,
                (anime["id"],),
            )
            attached_poster = cur.fetchone()
            if attached_poster and attached_poster.get("file_path"):
                anime["poster"] = f"/images/{attached_poster['file_path']}"

            # Fetch teams for this anime
            cur.execute(
                """
                SELECT DISTINCT t.id, t.name, t.logo
                FROM anime_title_releases atr
                JOIN release_teams rt ON rt.release_id = atr.release_id
                JOIN teams t ON t.id = rt.team_id
                WHERE atr.title_id = %s
                ORDER BY t.name ASC
                LIMIT 6;
                """,
                (anime["id"],),
            )
            anime["teams"] = cur.fetchall()

            return anime

    @staticmethod
    def get_latest_added_titles(limit: int = 8) -> List[Dict[str, Any]]:
        """Повертає останні додані на сайт аніме-тайтли за датою створення."""
        sql = """
            SELECT a.id, a.notion_id, a.title, a.romaji, a.poster, a.hikka_poster, a.cover,
                   a.format, a.year, a.season, a.status, a.score_mal, a.score_hikka,
                   a.created_time
            FROM anime_titles a
            ORDER BY a.created_time DESC, a.id DESC
            LIMIT %s;
        """
        with get_cursor() as cur:
            cur.execute(sql, (limit,))
            titles = cur.fetchall()
            if not titles:
                return []

            title_ids = [t["id"] for t in titles]

            # Batch fetch attached posters
            cur.execute(
                """
                SELECT anime_id, file_path, is_main
                FROM anime_posters
                WHERE anime_id = ANY(%s)
                ORDER BY is_main DESC, id ASC;
                """,
                (title_ids,),
            )
            posters_rows = cur.fetchall()
            posters_by_anime = {}
            for p in posters_rows:
                if p["anime_id"] not in posters_by_anime:
                    posters_by_anime[p["anime_id"]] = p["file_path"]

            # Batch fetch teams
            cur.execute(
                """
                SELECT atr.title_id, t.id, t.name, t.logo
                FROM anime_title_releases atr
                JOIN release_teams rt ON rt.release_id = atr.release_id
                JOIN teams t ON t.id = rt.team_id
                WHERE atr.title_id = ANY(%s)
                ORDER BY t.name ASC;
                """,
                (title_ids,),
            )
            teams_rows = cur.fetchall()
            teams_by_title = {}
            for t in teams_rows:
                teams_by_title.setdefault(t["title_id"], []).append(
                    {"id": t["id"], "name": t["name"], "logo": t["logo"]}
                )

            for t in titles:
                if t["id"] in posters_by_anime:
                    t["poster"] = f"/images/{posters_by_anime[t['id']]}"
                t["teams"] = teams_by_title.get(t["id"], [])
                if t["created_time"]:
                    t["created_time"] = t["created_time"].isoformat()
                if t.get("score_mal"):
                    t["score_mal"] = float(t["score_mal"])
                if t.get("score_hikka"):
                    t["score_hikka"] = float(t["score_hikka"])
                if t.get("notion_id"):
                    t["notion_id"] = str(t["notion_id"])

            return titles
