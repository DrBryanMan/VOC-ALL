"""
Repository for People (staff, actors, translators) using direct SQL queries.
"""

from typing import Optional, Dict, Any, List, Tuple
from uuid import UUID
from backend.app.db import get_cursor


class PeopleRepository:

    @staticmethod
    def get_people(
        page: int = 1,
        limit: int = 20,
        role: Optional[str] = None,
        team_id: Optional[int] = None,
        search: Optional[str] = None,
        service_status: Optional[str] = None,
        sort_by: str = "releases_desc",
    ) -> Tuple[List[Dict[str, Any]], int]:
        offset = (page - 1) * limit
        conditions = []
        params = []

        if role:
            conditions.append("%s = ANY(p.roles)")
            params.append(role)

        if team_id:
            conditions.append(
                "EXISTS (SELECT 1 FROM team_members tm WHERE tm.person_id = p.id AND tm.team_id = %s)"
            )
            params.append(team_id)

        if service_status == "any":
            conditions.append("p.service_status IS NOT NULL")
        elif service_status in ("fallen", "serving"):
            conditions.append("p.service_status = %s")
            params.append(service_status)

        if search:
            conditions.append(
                "(p.name ILIKE %s OR p.real_name ILIKE %s OR %s = ANY(p.synonyms))"
            )
            pattern = f"%{search}%"
            params.extend([pattern, pattern, search])

        where_clause = (
            f"WHERE {' AND '.join(conditions)}" if conditions else ""
        )

        sort_sql = {
            "releases_desc": "releases_count DESC, p.name ASC, p.id ASC",
            "releases_asc": "releases_count ASC, p.name ASC, p.id ASC",
            "name_asc": "p.name ASC, p.id ASC",
            "name_desc": "p.name DESC, p.id DESC",
            "created_desc": "p.created_time DESC, p.id DESC",
            "created_asc": "p.created_time ASC, p.id ASC",
        }.get(sort_by, "releases_count DESC, p.name ASC, p.id ASC")

        count_sql = f"SELECT COUNT(*) AS total FROM people p {where_clause};"

        query_sql = f"""
            SELECT 
                p.id, p.notion_id, p.name, p.real_name, p.synonyms, p.roles,
                p.birth_date, p.avatar, p.cover, p.tg, p.tg_channel, p.youtube,
                p.tiktok, p.instagram, p.service_status, p.fallen_date, p.service_note,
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
                ) AS teams,
                (SELECT COUNT(DISTINCT arp.release_id) FROM anime_release_people arp WHERE arp.person_id = p.id) AS releases_count,
                (SELECT COUNT(DISTINCT arp.release_id) FROM anime_release_people arp WHERE arp.person_id = p.id AND arp.role = 'voice') AS voiced_count,
                (SELECT COUNT(DISTINCT arp.release_id) FROM anime_release_people arp WHERE arp.person_id = p.id AND arp.role = 'translate') AS translated_count
            FROM people p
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
    def get_by_id(id_val: str | int) -> Optional[Dict[str, Any]]:
        is_int = False
        try:
            id_int = int(id_val)
            is_int = True
        except ValueError:
            pass

        with get_cursor() as cur:
            if is_int:
                cur.execute("SELECT * FROM people WHERE id = %s;", (id_int,))
            else:
                try:
                    normalized_uuid = str(UUID(str(id_val)))
                except (ValueError, AttributeError):
                    return None
                cur.execute(
                    "SELECT * FROM people WHERE notion_id = %s;",
                    (normalized_uuid,),
                )
            person = cur.fetchone()
            if not person:
                return None

            person_id = person["id"]

            # Teams
            teams_sql = """
                SELECT t.id, t.notion_id, t.name, t.logo, tm.is_current
                FROM teams t
                JOIN team_members tm ON tm.team_id = t.id
                WHERE tm.person_id = %s
                ORDER BY tm.is_current DESC, t.name ASC;
            """
            cur.execute(teams_sql, (person_id,))
            person["teams"] = cur.fetchall()

            # Releases
            releases_sql = """
                SELECT r.id, r.notion_id, r.title, r.status, arp.role, r.episodes, r.episodes_sub, arp.extra_info,
                       (
                           SELECT a.episodes
                           FROM anime_title_releases atr
                           JOIN anime_titles a ON a.id = atr.title_id
                           WHERE atr.release_id = r.id
                           ORDER BY a.year ASC NULLS LAST, a.id ASC
                           LIMIT 1
                       ) AS anime_episodes
                FROM anime_releases r
                JOIN anime_release_people arp ON arp.release_id = r.id
                WHERE arp.person_id = %s
                ORDER BY r.created_time DESC;
            """
            cur.execute(releases_sql, (person_id,))
            all_releases = cur.fetchall()

            voiced = []
            translated = []
            other = []
            seen_release_ids = set()
            status_counts: Dict[str, int] = {}

            for r in all_releases:
                r_dict = dict(r)
                if r_dict.get("anime_episodes"):
                    r_dict["anime_title"] = {"episodes": r_dict["anime_episodes"]}
                else:
                    r_dict["anime_title"] = None
                rid = r_dict["id"]
                if rid not in seen_release_ids:
                    seen_release_ids.add(rid)
                    st = (r_dict.get("status") or "").strip() or "Невідомо"
                    status_counts[st] = status_counts.get(st, 0) + 1
                role = r_dict["role"]
                if role == "voice":
                    voiced.append(r_dict)
                elif role == "translate":
                    translated.append(r_dict)
                else:
                    other.append(r_dict)

            person["voiced_releases"] = voiced
            person["translated_releases"] = translated
            person["other_releases"] = other
            person["voiced_count"] = len(voiced)
            person["translated_count"] = len(translated)
            person["releases_count"] = len(all_releases)
            person["status_stats"] = dict(
                sorted(status_counts.items(), key=lambda kv: kv[1], reverse=True)
            )

            # Release Teams (main teams of releases where this person participated)
            release_teams_sql = """
                SELECT t.id, t.notion_id, t.name, t.logo, COUNT(DISTINCT r.id) AS count
                FROM teams t
                JOIN release_teams rt ON rt.team_id = t.id
                JOIN anime_releases r ON r.id = rt.release_id
                JOIN anime_release_people arp ON arp.release_id = r.id
                WHERE arp.person_id = %s
                  AND (rt.is_collab IS FALSE OR rt.is_collab IS NULL)
                GROUP BY t.id, t.notion_id, t.name, t.logo
                ORDER BY count DESC, t.name ASC;
            """
            cur.execute(release_teams_sql, (person_id,))
            person["release_teams"] = cur.fetchall()

            return person

    @staticmethod
    def get_filters() -> Dict[str, Any]:
        with get_cursor() as cur:
            cur.execute("""
                SELECT DISTINCT unnest(roles) AS role 
                FROM people 
                WHERE array_length(roles, 1) > 0 
                ORDER BY role;
            """)
            roles = [r["role"] for r in cur.fetchall()]

            cur.execute("""
                SELECT DISTINCT t.id, t.name 
                FROM teams t 
                JOIN team_members tm ON tm.team_id = t.id 
                ORDER BY t.name ASC;
            """)
            teams = cur.fetchall()

        return {
            "roles": roles,
            "teams": [{"id": str(t["id"]), "name": t["name"]} for t in teams],
        }

    @staticmethod
    def get_search_options() -> List[Dict[str, Any]]:
        with get_cursor() as cur:
            cur.execute("""
                SELECT 
                    p.id, p.name, p.real_name, p.synonyms, p.avatar, p.roles,
                    tm_agg.team_name,
                    COALESCE(rc.cnt, 0) AS releases_count
                FROM people p
                LEFT JOIN (
                    SELECT tm.person_id, string_agg(t.name, ', ') AS team_name
                    FROM team_members tm
                    JOIN teams t ON t.id = tm.team_id
                    GROUP BY tm.person_id
                ) tm_agg ON tm_agg.person_id = p.id
                LEFT JOIN (
                    SELECT arp.person_id, COUNT(DISTINCT arp.release_id) AS cnt
                    FROM anime_release_people arp
                    GROUP BY arp.person_id
                ) rc ON rc.person_id = p.id
                ORDER BY p.name ASC;
            """)
            return cur.fetchall()

    @staticmethod
    def get_recent(limit: int = 10) -> List[Dict[str, Any]]:
        with get_cursor() as cur:
            cur.execute("""
                SELECT 
                    p.id, p.name, p.real_name, p.avatar, p.roles,
                    tm_agg.team_name,
                    COALESCE(rc.cnt, 0) AS releases_count
                FROM people p
                LEFT JOIN (
                    SELECT tm.person_id, string_agg(t.name, ', ') AS team_name
                    FROM team_members tm
                    JOIN teams t ON t.id = tm.team_id
                    GROUP BY tm.person_id
                ) tm_agg ON tm_agg.person_id = p.id
                LEFT JOIN (
                    SELECT arp.person_id, COUNT(DISTINCT arp.release_id) AS cnt
                    FROM anime_release_people arp
                    GROUP BY arp.person_id
                ) rc ON rc.person_id = p.id
                ORDER BY p.id DESC
                LIMIT %s;
            """, (limit,))
            return cur.fetchall()

    @staticmethod
    def get_honor_alley() -> Dict[str, List[Dict[str, Any]]]:
        """Повертає списки людей для блоку 'Алея слави': Вічна пошана (fallen) та Слава Героям України (serving)."""
        from backend.app.cache import cache

        cached = cache.get("honor_alley")
        if cached is not None:
            return cached

        sql = """
            SELECT
                p.id, p.notion_id, p.name, p.real_name,
                COALESCE(p.synonyms, '{}'::text[]) AS synonyms,
                COALESCE(p.roles, '{}'::text[]) AS roles,
                p.avatar, p.service_status, p.fallen_date, p.service_note,
                COALESCE(
                    (SELECT json_agg(json_build_object(
                        'id', t.id,
                        'notion_id', t.notion_id,
                        'name', t.name,
                        'logo', t.logo,
                        'is_current', tm.is_current
                    ) ORDER BY tm.is_current DESC, t.name ASC)
                    FROM team_members tm
                    JOIN teams t ON t.id = tm.team_id
                    WHERE tm.person_id = p.id),
                    '[]'::json
                ) AS teams,
                (SELECT COUNT(DISTINCT arp.release_id)
                 FROM anime_release_people arp
                 WHERE arp.person_id = p.id) AS releases_count
            FROM people p
            WHERE p.service_status IN ('fallen', 'serving')
            ORDER BY
                CASE WHEN p.service_status = 'fallen' THEN 0 ELSE 1 END,
                releases_count DESC,
                p.name ASC,
                p.id ASC;
        """
        with get_cursor() as cur:
            cur.execute(sql)
            rows = cur.fetchall()

        fallen: List[Dict[str, Any]] = []
        serving: List[Dict[str, Any]] = []
        for row in rows:
            item = dict(row)
            if item.get("service_status") == "fallen":
                fallen.append(item)
            elif item.get("service_status") == "serving":
                serving.append(item)

        result = {"fallen": fallen, "serving": serving}
        cache.set("honor_alley", result, ttl_seconds=300)
        return result
