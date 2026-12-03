"""
Repository for Teams using direct SQL queries.
"""

from typing import Optional, Dict, Any, List, Tuple, Set
from uuid import UUID
from backend.app.db import get_cursor


class TeamRepository:

    @staticmethod
    def get_teams(
        page: int = 1,
        limit: int = 20,
        status: Optional[str] = None,
        type_team: Optional[str] = None,
        search: Optional[str] = None,
        sort_by: str = "releases_desc",
    ) -> Tuple[List[Dict[str, Any]], int]:
        offset = (page - 1) * limit
        conditions = []
        params = []

        if status:
            conditions.append("t.status = %s")
            params.append(status)

        if type_team:
            conditions.append("%s = ANY(t.type_team)")
            params.append(type_team)

        if search:
            conditions.append(
                """(
                    t.name ILIKE %s 
                    OR %s = ANY(t.altname)
                    OR EXISTS (SELECT 1 FROM team_former_names tfn WHERE tfn.team_id = t.id AND tfn.name ILIKE %s)
                )"""
            )
            params.extend([f"%{search}%", search, f"%{search}%"])

        where_clause = (
            f"WHERE {' AND '.join(conditions)}" if conditions else ""
        )

        sort_sql = {
            "releases_desc": "releases_count DESC, t.name ASC, t.id ASC",
            "releases_asc": "releases_count ASC, t.name ASC, t.id ASC",
            "titles_desc": "unique_titles_count DESC, releases_count DESC, t.name ASC, t.id ASC",
            "titles_asc": "unique_titles_count ASC, releases_count ASC, t.name ASC, t.id ASC",
            "name_asc": "t.name ASC, t.id ASC",
            "name_desc": "t.name DESC, t.id DESC",
            "founded_desc": "t.founded DESC NULLS LAST, t.id DESC",
            "founded_asc": "t.founded ASC NULLS LAST, t.id ASC",
            "created_desc": "t.created_time DESC, t.id DESC",
            "created_asc": "t.created_time ASC, t.id ASC",
        }.get(sort_by, "releases_count DESC, t.name ASC, t.id ASC")

        count_sql = f"SELECT COUNT(*) AS total FROM teams t {where_clause};"

        query_sql = f"""
            SELECT 
                t.id, t.notion_id, t.name, t.altname, t.cover, t.logo,
                t.founded, t.stopped_at, t.type_team, t.type_activity, t.status,
                t.site, t.anitube, t.youtube, t.insta, t.tiktok, t.tg,
                COUNT(DISTINCT rt.release_id) AS releases_count,
                COUNT(DISTINCT atr.title_id) AS unique_titles_count,
                COALESCE(
                    (SELECT json_agg(json_build_object('id', tfn.id, 'name', tfn.name, 'renamed_at', tfn.renamed_at, 'logo', tfn.logo) ORDER BY tfn.renamed_at ASC)
                     FROM team_former_names tfn WHERE tfn.team_id = t.id),
                    '[]'::json
                ) AS former_names
            FROM teams t
            LEFT JOIN release_teams rt ON rt.team_id = t.id
                AND NOT EXISTS (SELECT 1 FROM anime_release_absorptions ara WHERE ara.child_release_id = rt.release_id)
            LEFT JOIN anime_title_releases atr ON atr.release_id = rt.release_id
            {where_clause}
            GROUP BY t.id
            ORDER BY {sort_sql}
            LIMIT %s OFFSET %s;
        """

        with get_cursor() as cur:
            cur.execute(count_sql, tuple(params))
            total = cur.fetchone()["total"]

            cur.execute(query_sql, tuple(params) + (limit, offset))
            items = cur.fetchall()

            team_ids = [item["id"] for item in items]
            if team_ids:
                rel_sql = """
                    SELECT 
                        ranked.team_id,
                        r.id,
                        r.title,
                        r.status,
                        r.episodes,
                        r.episodes_sub,
                        (
                            SELECT a.episodes
                            FROM anime_title_releases atr
                            JOIN anime_titles a ON a.id = atr.title_id
                            WHERE atr.release_id = r.id
                            ORDER BY a.year ASC NULLS LAST, a.id ASC
                            LIMIT 1
                        ) AS anime_episodes,
                        COALESCE(
                            r.poster,
                            (
                                SELECT COALESCE(a.poster, a.hikka_poster, a.cover)
                                FROM anime_title_releases atr
                                JOIN anime_titles a ON a.id = atr.title_id
                                WHERE atr.release_id = r.id
                                ORDER BY a.year ASC NULLS LAST, a.id ASC
                                LIMIT 1
                            )
                        ) AS poster
                    FROM (
                        SELECT 
                            rt.team_id,
                            rt.release_id,
                            ROW_NUMBER() OVER (
                                PARTITION BY rt.team_id 
                                ORDER BY r2.created_time DESC, r2.id DESC
                            ) as rn
                        FROM release_teams rt
                        JOIN anime_releases r2 ON r2.id = rt.release_id
                        WHERE rt.team_id = ANY(%s)
                          AND NOT EXISTS (SELECT 1 FROM anime_release_absorptions ara WHERE ara.child_release_id = rt.release_id)
                    ) ranked
                    JOIN anime_releases r ON r.id = ranked.release_id
                    WHERE ranked.rn <= 3
                    ORDER BY ranked.team_id, ranked.rn;
                """
                cur.execute(rel_sql, (team_ids,))
                rel_rows = cur.fetchall()

                team_releases_map = {}
                for rel in rel_rows:
                    tid = rel["team_id"]
                    if tid not in team_releases_map:
                        team_releases_map[tid] = []
                    if len(team_releases_map[tid]) < 3 and not any(item["id"] == rel["id"] for item in team_releases_map[tid]):
                        team_releases_map[tid].append({
                            "id": rel["id"],
                            "title": rel["title"],
                            "status": rel["status"],
                            "episodes": rel["episodes"],
                            "episodes_sub": rel.get("episodes_sub"),
                            "anime_episodes": rel.get("anime_episodes"),
                            "anime_title": {"episodes": rel["anime_episodes"]} if rel.get("anime_episodes") else None,
                            "poster": rel["poster"]
                        })

                from backend.app.repositories.release_repo import ReleaseRepository
                pseudo_ids = ReleaseRepository.get_pseudo_dropped_release_ids()
                for item in items:
                    latest = team_releases_map.get(item["id"], [])
                    for lr in latest:
                        is_pseudo = lr["id"] in pseudo_ids
                        lr["is_pseudo_dropped"] = is_pseudo
                        lr["pseudo_status"] = "Закинуто" if is_pseudo else None
                    item["latest_releases"] = latest
            else:
                for item in items:
                    item["latest_releases"] = []

        return items, total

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
                cur.execute("SELECT * FROM teams WHERE id = %s;", (id_int,))
            else:
                try:
                    normalized_uuid = str(UUID(str(id_val)))
                except (ValueError, AttributeError):
                    return None
                cur.execute(
                    "SELECT * FROM teams WHERE notion_id = %s;",
                    (normalized_uuid,),
                )
            team = cur.fetchone()
            if not team:
                return None

            team_id = team["id"]

            # Former names history
            former_names_sql = """
                SELECT id, name, renamed_at, logo
                FROM team_former_names
                WHERE team_id = %s
                ORDER BY renamed_at ASC;
            """
            cur.execute(former_names_sql, (team_id,))
            fn_rows = cur.fetchall()
            team["former_names"] = []
            for fn in fn_rows:
                team["former_names"].append({
                    "id": fn["id"],
                    "name": fn["name"],
                    "renamed_at": str(fn["renamed_at"]) if fn.get("renamed_at") else None,
                    "logo": fn.get("logo"),
                })

            from backend.app.repositories.release_repo import resolve_team_identity

            releases_sql = """
                SELECT r.id, r.notion_id, r.title, r.status, r.episodes, r.episodes_sub,
                       r.start_date, r.end_date, r.created_time,
                       rt.custom_name, rt.is_collab,
                       (
                           SELECT a.episodes
                           FROM anime_title_releases atr
                           JOIN anime_titles a ON a.id = atr.title_id
                           WHERE atr.release_id = r.id
                           ORDER BY a.year ASC NULLS LAST, a.id ASC
                           LIMIT 1
                       ) AS anime_episodes
                FROM anime_releases r
                JOIN release_teams rt ON rt.release_id = r.id
                WHERE rt.team_id = %s
                  AND NOT EXISTS (SELECT 1 FROM anime_release_absorptions ara WHERE ara.child_release_id = r.id)
                ORDER BY r.created_time DESC;
            """
            cur.execute(releases_sql, (team_id,))
            raw_releases = cur.fetchall()
            resolved_releases = []
            for r in raw_releases:
                r_dict = dict(r)
                disp_name, disp_logo = resolve_team_identity(
                    {"name": team["name"], "logo": team.get("logo"), "former_names": team["former_names"], "custom_name": r_dict.get("custom_name")},
                    r_dict.get("status"),
                    r_dict.get("end_date"),
                    r_dict.get("start_date")
                )
                r_dict["release_team_name"] = disp_name
                r_dict["release_team_logo"] = disp_logo
                r_dict["anime_title"] = {"episodes": r_dict["anime_episodes"]} if r_dict.get("anime_episodes") else None
                resolved_releases.append(r_dict)

            from backend.app.repositories.release_repo import ReleaseRepository
            pseudo_ids = ReleaseRepository.get_pseudo_dropped_release_ids()
            for r_dict in resolved_releases:
                is_pseudo = r_dict["id"] in pseudo_ids
                r_dict["is_pseudo_dropped"] = is_pseudo
                r_dict["pseudo_status"] = "Закинуто" if is_pseudo else None

            team["releases"] = resolved_releases
            team["releases_count"] = len(resolved_releases)

            # Unique titles count across all releases of the team
            cur.execute("""
                SELECT COUNT(DISTINCT atr.title_id) AS unique_titles_count
                FROM release_teams rt
                JOIN anime_title_releases atr ON atr.release_id = rt.release_id
                WHERE rt.team_id = %s
                  AND NOT EXISTS (SELECT 1 FROM anime_release_absorptions ara WHERE ara.child_release_id = rt.release_id);
            """, (team_id,))
            ut_row = cur.fetchone()
            team["unique_titles_count"] = ut_row["unique_titles_count"] if ut_row else 0

            # First work date (from release start_date or created_time)
            cur.execute("""
                SELECT MIN(LEAST(r.start_date, r.created_time::date)) AS first_work_date
                FROM anime_releases r
                JOIN release_teams rt ON rt.release_id = r.id
                WHERE rt.team_id = %s
                  AND NOT EXISTS (SELECT 1 FROM anime_release_absorptions ara WHERE ara.child_release_id = r.id);
            """, (team_id,))
            fwd_row = cur.fetchone()
            team["first_work_date"] = fwd_row["first_work_date"] if fwd_row else None

            # Status statistics
            cur.execute("""
                SELECT 
                    COALESCE(NULLIF(TRIM(r.status), ''), 'Невідомо') AS status,
                    COUNT(*) AS count
                FROM anime_releases r
                JOIN release_teams rt ON rt.release_id = r.id
                WHERE rt.team_id = %s
                  AND NOT EXISTS (SELECT 1 FROM anime_release_absorptions ara WHERE ara.child_release_id = r.id)
                GROUP BY 1
                ORDER BY count DESC;
            """, (team_id,))
            status_rows = cur.fetchall()
            team["status_stats"] = {row["status"]: row["count"] for row in status_rows}

            # Team members
            members_sql = """
                SELECT
                    p.id, p.notion_id, p.name, p.real_name, p.roles, p.avatar,
                    tm.is_current,
                    COUNT(DISTINCT rt.release_id) AS works_count,
                    COALESCE(
                        (SELECT array_agg(t2.name ORDER BY t2.name)
                         FROM team_members tm2
                         JOIN teams t2 ON t2.id = tm2.team_id
                         WHERE tm2.person_id = p.id
                           AND tm2.is_current IS TRUE
                           AND tm2.team_id <> tm.team_id),
                        '{}'::text[]
                    ) AS current_teams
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
                WHERE tm.team_id = %s
                GROUP BY p.id, p.notion_id, p.name, p.real_name, p.roles, p.avatar, tm.is_current, tm.team_id
                ORDER BY tm.is_current DESC, works_count DESC, p.name ASC;
            """
            cur.execute(members_sql, (team_id,))
            team["members"] = cur.fetchall()

            # External collaborators (non-members who worked on this team's releases)
            collaborators_sql = """
                SELECT
                    p.id, p.notion_id, p.name, p.real_name, p.roles, p.avatar,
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
                WHERE rt.team_id = %s
                  AND (rt.is_collab IS FALSE OR rt.is_collab IS NULL)
                  AND NOT EXISTS (
                      SELECT 1 FROM team_members tm
                      WHERE tm.team_id = %s AND tm.person_id = p.id
                  )
                  AND NOT EXISTS (
                      SELECT 1 FROM anime_release_absorptions ara
                      WHERE ara.child_release_id = arp.release_id
                  )
                GROUP BY p.id, p.notion_id, p.name, p.real_name, p.roles, p.avatar
                ORDER BY works_count DESC, p.name ASC;
            """
            cur.execute(collaborators_sql, (team_id, team_id))
            team["collaborators"] = cur.fetchall()

            # Team relations (Lineage: parent and child teams in a single optimized query)
            combined_rel_sql = """
                SELECT tr.id, tr.parent_team_id, tr.child_team_id, tr.relation_type, tr.relation_date, tr.description,
                       CASE WHEN tr.child_team_id = %s THEN 'parent' ELSE 'child' END AS rel_direction,
                       t.id AS related_team_id, t.name AS related_team_name, t.logo AS related_team_logo
                FROM team_relations tr
                JOIN teams t ON t.id = (CASE WHEN tr.child_team_id = %s THEN tr.parent_team_id ELSE tr.child_team_id END)
                WHERE tr.child_team_id = %s OR tr.parent_team_id = %s
                ORDER BY tr.relation_date ASC NULLS LAST, t.name ASC;
            """
            cur.execute(combined_rel_sql, (team_id, team_id, team_id, team_id))
            all_rels = cur.fetchall() or []
            team["parent_relations"] = [r for r in all_rels if r["rel_direction"] == "parent"]
            team["child_relations"] = [r for r in all_rels if r["rel_direction"] == "child"]

            return team

    @staticmethod
    def get_inactive_team_ids() -> Set[int]:
        """Returns set of team IDs that are inactive (either explicit status or inactive > 1 year). Uses in-memory TTL cache."""
        from backend.app.cache import cache
        cached = cache.get("inactive_team_ids")
        if cached is not None:
            return cached

        sql = """
            WITH team_last_activity AS (
                SELECT 
                    t.id,
                    t.status,
                    t.stopped_at,
                    CASE
                        -- 1. Explicit stopped_at has highest priority
                        WHEN t.stopped_at IS NOT NULL THEN t.stopped_at
                        -- 2. Latest content date (start_date, end_date) across releases
                        WHEN MAX(
                            CASE 
                                WHEN r.start_date IS NOT NULL AND r.end_date IS NOT NULL THEN GREATEST(r.start_date, r.end_date)
                                ELSE COALESCE(r.end_date, r.start_date)
                            END
                        ) IS NOT NULL THEN MAX(
                            CASE 
                                WHEN r.start_date IS NOT NULL AND r.end_date IS NOT NULL THEN GREATEST(r.start_date, r.end_date)
                                ELSE COALESCE(r.end_date, r.start_date)
                            END
                        )
                        -- 3. Fallback: latest release update date
                        WHEN MAX(
                            COALESCE(r.episodes_last_update::date, r.torrent_links_last_added::date, r.last_edited::date, r.created_time::date)
                        ) IS NOT NULL THEN MAX(
                            COALESCE(r.episodes_last_update::date, r.torrent_links_last_added::date, r.last_edited::date, r.created_time::date)
                        )
                        -- 4. Fallback: team founded or creation date
                        ELSE COALESCE(t.founded, t.created_time::date)
                    END AS effective_last_activity
                FROM teams t
                LEFT JOIN release_teams rt ON rt.team_id = t.id
                LEFT JOIN anime_releases r ON r.id = rt.release_id
                GROUP BY t.id, t.status, t.stopped_at, t.founded, t.created_time
            )
            SELECT id
            FROM team_last_activity
            WHERE status IN ('Неактивна', 'Розформована', 'Припинено')
               OR effective_last_activity < CURRENT_DATE - INTERVAL '1 year'
               OR effective_last_activity IS NULL;
        """
        with get_cursor() as cur:
            cur.execute(sql)
            inactive_ids = set(row["id"] for row in cur.fetchall())

        cache.set("inactive_team_ids", inactive_ids, ttl_seconds=300)
        return inactive_ids

    @staticmethod
    def get_inactive_teams_summary() -> Dict[str, int]:
        """Returns counts summary for inactive teams monitoring badge."""
        sql = """
            WITH team_dates AS (
                SELECT 
                    rt.team_id,
                    MAX(
                        CASE 
                            WHEN r.start_date IS NOT NULL AND r.end_date IS NOT NULL THEN GREATEST(r.start_date, r.end_date)
                            ELSE COALESCE(r.end_date, r.start_date)
                        END
                    ) AS max_content_date,
                    MAX(
                        COALESCE(r.episodes_last_update::date, r.torrent_links_last_added::date, r.last_edited::date, r.created_time::date)
                    ) AS max_update_date,
                    COUNT(r.id) FILTER (WHERE r.status IN ('В процесі', 'Відкладено')) AS unfinished_count
                FROM release_teams rt
                JOIN anime_releases r ON r.id = rt.release_id
                GROUP BY rt.team_id
            ),
            team_summary AS (
                SELECT 
                    t.id,
                    t.status,
                    COALESCE(td.unfinished_count, 0) AS unfinished_count,
                    CASE
                        WHEN t.status IN ('Неактивна', 'Розформована', 'Припинено') THEN TRUE
                        ELSE FALSE
                    END AS is_explicit_inactive,
                    CASE
                        WHEN t.status NOT IN ('Неактивна', 'Розформована', 'Припинено')
                             AND (
                                 t.stopped_at IS NOT NULL AND t.stopped_at < CURRENT_DATE - INTERVAL '1 year'
                                 OR (t.stopped_at IS NULL AND td.max_content_date IS NOT NULL AND td.max_content_date < CURRENT_DATE - INTERVAL '1 year')
                                 OR (t.stopped_at IS NULL AND td.max_content_date IS NULL AND td.max_update_date IS NOT NULL AND td.max_update_date < CURRENT_DATE - INTERVAL '1 year')
                                 OR (t.stopped_at IS NULL AND td.max_content_date IS NULL AND td.max_update_date IS NULL AND COALESCE(t.founded, t.created_time::date) < CURRENT_DATE - INTERVAL '1 year')
                                 OR (t.stopped_at IS NULL AND td.max_content_date IS NULL AND td.max_update_date IS NULL AND t.founded IS NULL AND t.created_time IS NULL)
                             ) THEN TRUE
                        ELSE FALSE
                    END AS is_auto_inactive
                FROM teams t
                LEFT JOIN team_dates td ON td.team_id = t.id
            )
            SELECT 
                COUNT(*) AS total_inactive,
                COUNT(*) FILTER (WHERE is_auto_inactive = TRUE) AS total_auto_inactive,
                COUNT(*) FILTER (WHERE is_explicit_inactive = TRUE) AS total_explicit_inactive,
                COUNT(*) FILTER (WHERE unfinished_count > 0) AS total_with_unfinished,
                COUNT(*) FILTER (WHERE is_auto_inactive = TRUE AND unfinished_count > 0) AS auto_with_unfinished,
                COUNT(*) FILTER (WHERE is_explicit_inactive = TRUE AND unfinished_count > 0) AS explicit_with_unfinished
            FROM team_summary
            WHERE is_explicit_inactive = TRUE OR is_auto_inactive = TRUE;
        """
        with get_cursor() as cur:
            cur.execute(sql)
            row = cur.fetchone()
            total_auto = row["total_auto_inactive"] if row else 0
            total_explicit = row["total_explicit_inactive"] if row else 0
            auto_unf = row["auto_with_unfinished"] if row else 0
            explicit_unf = row["explicit_with_unfinished"] if row else 0
            total_unf = row["total_with_unfinished"] if row else 0
            total_problematic = total_auto + explicit_unf

            return {
                "auto_inactive": total_auto,
                "explicit_inactive": total_explicit,
                "auto_inactive_with_unfinished": auto_unf,
                "explicit_inactive_with_unfinished": explicit_unf,
                "total_problematic": total_problematic,
                "total_inactive": row["total_inactive"] if row else 0,
                "total_auto_inactive": total_auto,
                "total_explicit_inactive": total_explicit,
                "total_with_unfinished": total_unf,
                "auto_with_unfinished": auto_unf,
                "explicit_with_unfinished": explicit_unf,
            }

    @staticmethod
    def get_inactive_teams_monitoring(
        sub_type: Optional[str] = "all",
        has_unfinished: Optional[bool] = None,
        search: Optional[str] = None,
        page: int = 1,
        limit: int = 20,
    ) -> Dict[str, Any]:
        """Returns paginated inactive teams list for admin monitoring."""
        offset = (page - 1) * limit
        conditions = ["(is_explicit_inactive = TRUE OR is_auto_inactive = TRUE)"]
        params = []

        if sub_type == "auto_inactive":
            conditions.append("is_auto_inactive = TRUE")
        elif sub_type == "explicit_inactive":
            conditions.append("is_explicit_inactive = TRUE")

        if has_unfinished is True:
            conditions.append("unfinished_count > 0")

        if search:
            conditions.append("name ILIKE %s")
            params.append(f"%{search}%")

        where_clause = f"WHERE {' AND '.join(conditions)}"

        base_cte = """
            WITH team_dates AS (
                SELECT 
                    rt.team_id,
                    MAX(
                        CASE 
                            WHEN r.start_date IS NOT NULL AND r.end_date IS NOT NULL THEN GREATEST(r.start_date, r.end_date)
                            ELSE COALESCE(r.end_date, r.start_date)
                        END
                    ) AS max_content_date,
                    MAX(
                        COALESCE(r.episodes_last_update::date, r.torrent_links_last_added::date, r.last_edited::date, r.created_time::date)
                    ) AS max_update_date,
                    COUNT(r.id) AS total_releases,
                    COUNT(r.id) FILTER (WHERE r.status IN ('В процесі', 'Відкладено')) AS unfinished_count,
                    COALESCE(
                        json_agg(
                            json_build_object('id', r.id, 'title', r.title, 'status', r.status)
                        ) FILTER (WHERE r.status IN ('В процесі', 'Відкладено')),
                        '[]'::json
                    ) AS unfinished_releases
                FROM release_teams rt
                JOIN anime_releases r ON r.id = rt.release_id
                GROUP BY rt.team_id
            ),
            team_summary AS (
                SELECT 
                    t.id,
                    t.notion_id,
                    t.name,
                    t.logo,
                    t.status,
                    t.founded,
                    t.stopped_at,
                    COALESCE(td.total_releases, 0) AS total_releases,
                    COALESCE(td.total_releases, 0) AS total_releases_count,
                    COALESCE(td.unfinished_count, 0) AS unfinished_count,
                    COALESCE(td.unfinished_count, 0) AS unfinished_releases_count,
                    COALESCE(td.unfinished_releases, '[]'::json) AS unfinished_releases,
                    CASE
                        WHEN t.stopped_at IS NOT NULL THEN t.stopped_at
                        WHEN td.max_content_date IS NOT NULL THEN td.max_content_date
                        WHEN td.max_update_date IS NOT NULL THEN td.max_update_date
                        ELSE COALESCE(t.founded, t.created_time::date)
                    END AS effective_last_activity,
                    CASE
                        WHEN t.stopped_at IS NOT NULL THEN t.stopped_at
                        WHEN td.max_content_date IS NOT NULL THEN td.max_content_date
                        WHEN td.max_update_date IS NOT NULL THEN td.max_update_date
                        ELSE COALESCE(t.founded, t.created_time::date)
                    END AS last_activity_date,
                    CASE
                        WHEN t.stopped_at IS NOT NULL THEN 'вказана дата припинення'
                        WHEN td.max_content_date IS NOT NULL THEN 'останній реліз'
                        WHEN td.max_update_date IS NOT NULL THEN 'оновлення релізів'
                        WHEN t.founded IS NOT NULL THEN 'заснування'
                        ELSE 'створення запису'
                    END AS activity_reason,
                    CASE
                        WHEN t.stopped_at IS NOT NULL THEN 'stopped_at'
                        WHEN td.max_content_date IS NOT NULL THEN 'content_date'
                        WHEN td.max_update_date IS NOT NULL THEN 'update_date'
                        WHEN t.founded IS NOT NULL THEN 'founded'
                        ELSE 'created'
                    END AS activity_source,
                    CASE
                        WHEN t.status IN ('Неактивна', 'Розформована', 'Припинено') THEN TRUE
                        ELSE FALSE
                    END AS is_explicit_inactive,
                    CASE
                        WHEN t.status NOT IN ('Неактивна', 'Розформована', 'Припинено')
                             AND (
                                 t.stopped_at IS NOT NULL AND t.stopped_at < CURRENT_DATE - INTERVAL '1 year'
                                 OR (t.stopped_at IS NULL AND td.max_content_date IS NOT NULL AND td.max_content_date < CURRENT_DATE - INTERVAL '1 year')
                                 OR (t.stopped_at IS NULL AND td.max_content_date IS NULL AND td.max_update_date IS NOT NULL AND td.max_update_date < CURRENT_DATE - INTERVAL '1 year')
                                 OR (t.stopped_at IS NULL AND td.max_content_date IS NULL AND td.max_update_date IS NULL AND COALESCE(t.founded, t.created_time::date) < CURRENT_DATE - INTERVAL '1 year')
                                 OR (t.stopped_at IS NULL AND td.max_content_date IS NULL AND td.max_update_date IS NULL AND t.founded IS NULL AND t.created_time IS NULL)
                             ) THEN TRUE
                        ELSE FALSE
                    END AS is_auto_inactive
                FROM teams t
                LEFT JOIN team_dates td ON td.team_id = t.id
            )
        """

        count_sql = f"{base_cte} SELECT COUNT(*) AS total FROM team_summary {where_clause};"
        data_sql = f"""
            {base_cte}
            SELECT * FROM team_summary
            {where_clause}
            ORDER BY unfinished_count DESC, effective_last_activity ASC NULLS FIRST, name ASC
            LIMIT %s OFFSET %s;
        """

        with get_cursor() as cur:
            cur.execute(count_sql, tuple(params))
            total = cur.fetchone()["total"]

            cur.execute(data_sql, tuple(params) + (limit, offset))
            items = cur.fetchall()

        total_pages = (total + limit - 1) // limit if total > 0 else 1

        return {
            "items": items,
            "meta": {
                "page": page,
                "limit": limit,
                "total": total,
                "total_items": total,
                "total_pages": total_pages,
                "has_next": page < total_pages,
                "has_prev": page > 1,
            }
        }


