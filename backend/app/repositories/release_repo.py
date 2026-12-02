"""
Repository for Anime Releases using direct SQL queries.
"""

from datetime import date
import re
from typing import Optional, Dict, Any, List, Tuple, Set
from uuid import UUID
from backend.app.db import get_cursor
from backend.app.dub_constants import (
    LEGACY_VOICE_COUNT_TAGS,
    SERVICE_DUB_TAGS,
    VIRTUAL_DUB_FILTER_MULTI,
    VIRTUAL_DUB_FILTER_SMALL,
    VOICE_TYPES,
)

_ANIME_TITLE_LATERAL_SQL = """
    LEFT JOIN LATERAL (
        SELECT a.id, a.title, a.romaji, a.cover, a.poster, a.hikka_poster, a.format, a.year
        FROM anime_title_releases atr
        JOIN anime_titles a ON a.id = atr.title_id
        WHERE atr.release_id = r.id
        ORDER BY a.year ASC NULLS LAST, a.id ASC
        LIMIT 1
    ) a ON TRUE
"""

_POSTER_FALLBACK_LATERAL_SQL = """
    LEFT JOIN LATERAL (
        SELECT CASE
            WHEN ap.file_path ~ '^(https?://|/)' THEN ap.file_path
            ELSE '/images/' || ap.file_path
        END AS fallback_poster
        FROM anime_posters ap
        WHERE ap.release_id = r.id OR ap.anime_id = a.id
        ORDER BY (ap.release_id = r.id) DESC, ap.is_release_main DESC, ap.is_main DESC, ap.id DESC
        LIMIT 1
    ) ap_fb ON TRUE
"""


def _parse_birth_date_parts(raw: Optional[str]) -> Optional[Tuple[int, int, Optional[int]]]:
    """Parses birth_date in DD/MM, DD.MM, DD.MM.YYYY, DD/MM/YYYY, or YYYY-MM-DD forms into (month, day, year)."""
    if not raw:
        return None
    s = str(raw).strip()
    if not s:
        return None

    m_iso = re.match(r"^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:\D.*)?$", s)
    if m_iso:
        year, month, day = int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3))
    else:
        m_eu = re.match(r"^(\d{1,2})[-./](\d{1,2})(?:[-./](\d{2,4}))?(?:\D.*)?$", s)
        if not m_eu:
            return None
        day, month = int(m_eu.group(1)), int(m_eu.group(2))
        year = int(m_eu.group(3)) if m_eu.group(3) else None

    try:
        date(2024, month, day)
    except ValueError:
        return None
    return month, day, year


def _collect_birthdays_for_date(
    cur, month: int, day: int, upcoming_limit: int = 4
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Returns exact birthdays matching (month, day) and nearest upcoming birthdays if none today."""
    cur.execute(
        """
        SELECT id, name, real_name, birth_date, avatar, roles, service_status, fallen_date
        FROM people
        WHERE birth_date IS NOT NULL
        ORDER BY name ASC;
        """
    )
    rows = cur.fetchall()
    today_ref = date(2024, month, day)
    exact: List[Dict[str, Any]] = []
    upcoming_candidates: List[Tuple[int, Dict[str, Any]]] = []

    for row in rows:
        parsed = _parse_birth_date_parts(row.get("birth_date"))
        if not parsed:
            continue
        b_month, b_day, b_year = parsed
        item = dict(row)
        item["birth_month"] = b_month
        item["birth_day"] = b_day
        item["birth_year"] = b_year

        if b_month == month and b_day == day:
            exact.append(item)
        else:
            b_ref = date(2024, b_month, b_day)
            delta = (b_ref - today_ref).days
            if delta <= 0:
                delta += 366
            item["days_until"] = delta
            upcoming_candidates.append((delta, item))

    upcoming_candidates.sort(key=lambda pair: (pair[0], pair[1]["name"]))
    upcoming = [pair[1] for pair in upcoming_candidates[:upcoming_limit]]
    return exact, upcoming


def _attach_release_teams(cur, items: List[Dict[str, Any]]) -> None:
    """Attaches team objects onto release rows in place."""
    if not items:
        return
    rel_ids = [item["id"] for item in items]
    cur.execute(
        """
        SELECT rt.release_id, t.id, t.name, t.logo, rt.is_collab
        FROM teams t
        JOIN release_teams rt ON rt.team_id = t.id
        WHERE rt.release_id = ANY(%s)
        ORDER BY rt.is_collab ASC, t.name ASC;
        """,
        (rel_ids,),
    )
    teams_by_rel: Dict[int, List[Dict[str, Any]]] = {}
    for t in cur.fetchall():
        teams_by_rel.setdefault(t["release_id"], []).append(
            {"id": t["id"], "name": t["name"], "logo": t["logo"], "is_collab": t["is_collab"]}
        )
    for item in items:
        item["teams"] = teams_by_rel.get(item["id"], [])


def resolve_team_identity(
    team: Dict[str, Any],
    release_status: Optional[str],
    release_end_date: Any,
    release_start_date: Any = None,
) -> Tuple[str, Optional[str]]:
    """
    Computes the historical (display_name, display_logo) of a team for a release based on:
    1. custom_name (if explicitly overridden):
       - If custom_name matches a former name and that former name has a logo, uses that logo.
       - Else uses team's current logo.
    2. former_names history:
       - If status != 'Завершено' or end_date is None: default to former name if rebranding occurred.
       - If status == 'Завершено' and end_date is present:
         - if end_date > max(renamed_at): current team name & current logo
         - else: match against renamed_at intervals
    """
    current_name = team.get("name", "")
    current_logo = team.get("logo")
    custom_name = team.get("custom_name")
    former_names = team.get("former_names") or []

    if custom_name and str(custom_name).strip():
        c_name = str(custom_name).strip()
        for fn in former_names:
            if fn.get("name") == c_name:
                return c_name, (fn.get("logo") or current_logo)
        return c_name, current_logo

    if not former_names:
        return current_name, current_logo

    # Sort former_names chronologically by renamed_at ASC
    fn_sorted = sorted(former_names, key=lambda x: str(x.get("renamed_at") or ""))

    def to_date_str(val):
        if not val:
            return None
        return str(val)[:10]

    end_d = to_date_str(release_end_date)
    start_d = to_date_str(release_start_date)
    status = (release_status or "").strip()

    # If completed and has end_date:
    if status == "Завершено" and end_d:
        last_renamed_at = to_date_str(fn_sorted[-1].get("renamed_at"))
        if last_renamed_at and end_d > last_renamed_at:
            return current_name, current_logo
        for fn in fn_sorted:
            r_at = to_date_str(fn.get("renamed_at"))
            if r_at and end_d <= r_at:
                return fn.get("name", ""), (fn.get("logo") or current_logo)
        return current_name, current_logo

    # If status is not "Завершено" or end_date is missing:
    # Check start_date if available: if started after latest rename, it started as new name!
    last_renamed_at = to_date_str(fn_sorted[-1].get("renamed_at"))
    if start_d and last_renamed_at and start_d > last_renamed_at:
        return current_name, current_logo

    if start_d:
        for fn in fn_sorted:
            r_at = to_date_str(fn.get("renamed_at"))
            if r_at and start_d <= r_at:
                return fn.get("name", ""), (fn.get("logo") or current_logo)

    # Default to former name immediately prior to current name
    latest_fn = fn_sorted[-1]
    return latest_fn.get("name", ""), (latest_fn.get("logo") or current_logo)


def resolve_team_display_name(
    team: Dict[str, Any],
    release_status: Optional[str],
    release_end_date: Any,
    release_start_date: Any = None,
) -> str:
    name, _ = resolve_team_identity(team, release_status, release_end_date, release_start_date)
    return name


def apply_pseudo_status_to_releases(releases_list: List[Dict[str, Any]], pseudo_ids: Set[int]) -> None:
    for item in releases_list:
        is_pseudo = item.get("id") in pseudo_ids
        item["is_pseudo_dropped"] = is_pseudo
        item["pseudo_status"] = "Закинуто" if is_pseudo else None


class ReleaseRepository:

    @staticmethod
    def get_pseudo_dropped_release_ids() -> Set[int]:
        """Returns set of release IDs that are considered pseudo-dropped (unfinished releases where ALL teams are inactive)."""
        from backend.app.cache import cache
        cached = cache.get("pseudo_dropped_release_ids")
        if cached is not None:
            return cached

        from backend.app.repositories.team_repo import TeamRepository
        inactive_team_ids = TeamRepository.get_inactive_team_ids()
        if not inactive_team_ids:
            cache.set("pseudo_dropped_release_ids", set(), ttl_seconds=300)
            return set()

        sql = """
            SELECT r.id, array_agg(rt.team_id) AS team_ids
            FROM anime_releases r
            JOIN release_teams rt ON rt.release_id = r.id
            WHERE r.status IN ('В процесі', 'Відкладено')
            GROUP BY r.id;
        """
        pseudo_ids = set()
        with get_cursor() as cur:
            cur.execute(sql)
            rows = cur.fetchall()
            for r in rows:
                tids = r["team_ids"]
                if tids and all(tid in inactive_team_ids for tid in tids):
                    pseudo_ids.add(r["id"])

        cache.set("pseudo_dropped_release_ids", pseudo_ids, ttl_seconds=300)
        return pseudo_ids

    @staticmethod
    def get_filters_data() -> Dict[str, Any]:
        """Повертає доступні значення фільтрів для каталогу релізів."""
        from backend.app.cache import cache
        cached = cache.get("release_filters")
        if cached is not None:
            return cached

        with get_cursor() as cur:
            cur.execute(
                """
                SELECT DISTINCT status
                FROM anime_releases
                WHERE status IS NOT NULL AND trim(status) != ''
                ORDER BY status ASC;
                """
            )
            statuses = [row["status"] for row in cur.fetchall()]

            excluded_dub_tags = list(SERVICE_DUB_TAGS | LEGACY_VOICE_COUNT_TAGS)
            cur.execute(
                """
                SELECT tag, COUNT(*) AS cnt
                FROM anime_releases, LATERAL unnest(COALESCE(dub_info, '{}'::text[])) AS tag
                WHERE trim(tag) != '' AND NOT (tag = ANY(%s))
                GROUP BY tag
                ORDER BY cnt DESC, tag ASC;
                """,
                (excluded_dub_tags,),
            )
            dub_types = [row["tag"] for row in cur.fetchall()]

            cur.execute(
                """
                SELECT
                    EXISTS (
                        SELECT 1 FROM (
                            SELECT COUNT(DISTINCT person_id) AS cnt
                            FROM anime_release_people
                            WHERE role = 'voice'
                            GROUP BY release_id
                        ) vc WHERE vc.cnt BETWEEN 1 AND 4
                    ) AS has_small,
                    EXISTS (
                        SELECT 1 FROM (
                            SELECT COUNT(DISTINCT person_id) AS cnt
                            FROM anime_release_people
                            WHERE role = 'voice'
                            GROUP BY release_id
                        ) vc WHERE vc.cnt >= 5
                    ) AS has_multi;
                """
            )
            vc_row = cur.fetchone()
            virtual_dubs = []
            if vc_row and vc_row["has_small"]:
                virtual_dubs.append(VIRTUAL_DUB_FILTER_SMALL)
            if vc_row and vc_row["has_multi"]:
                virtual_dubs.append(VIRTUAL_DUB_FILTER_MULTI)
            dub_types = virtual_dubs + dub_types

            cur.execute(
                """
                SELECT t.id, t.name, COUNT(DISTINCT rt.release_id) AS releases_count
                FROM teams t
                JOIN release_teams rt ON rt.team_id = t.id
                GROUP BY t.id, t.name
                ORDER BY releases_count DESC, t.name ASC;
                """
            )
            teams = [{"id": row["id"], "name": row["name"]} for row in cur.fetchall()]

        result = {
            "statuses": statuses,
            "dub_types": dub_types,
            "teams": teams,
        }
        cache.set("release_filters", result, ttl_seconds=120)
        return result

    @staticmethod
    def get_releases(
        page: int = 1,
        limit: int = 20,
        status: Optional[str] = None,
        sub_filter: Optional[str] = None,
        dub_type: Optional[str] = None,
        has_torrents: Optional[bool] = None,
        has_online: Optional[bool] = None,
        team_id: Optional[int] = None,
        team_main_only: bool = False,
        team_era: Optional[str] = None,
        title_id: Optional[int] = None,
        person_id: Optional[int] = None,
        person_role: Optional[str] = None,
        search: Optional[str] = None,
        is_composite: Optional[bool] = None,
        sort_by: str = "updated_desc",
    ) -> Tuple[List[Dict[str, Any]], int]:
        offset = (page - 1) * limit
        conditions = []
        params = []

        join_teams = ""
        if team_id:
            if team_main_only:
                join_teams = "JOIN release_teams rt_filter ON rt_filter.release_id = r.id AND rt_filter.team_id = %s AND (rt_filter.is_collab IS FALSE OR rt_filter.is_collab IS NULL)"
            else:
                join_teams = "JOIN release_teams rt_filter ON rt_filter.release_id = r.id AND rt_filter.team_id = %s"
            params.append(team_id)
            conditions.append(
                "NOT EXISTS (SELECT 1 FROM anime_release_absorptions ara WHERE ara.child_release_id = r.id)"
            )

            if team_era:
                with get_cursor() as cur:
                    cur.execute("SELECT name FROM teams WHERE id = %s;", (team_id,))
                    t_row = cur.fetchone()
                    cur.execute("SELECT name, renamed_at FROM team_former_names WHERE team_id = %s ORDER BY renamed_at ASC;", (team_id,))
                    fn_rows = cur.fetchall()

                cur_team_name = t_row["name"] if t_row else None
                era_norm = team_era.strip().lower()
                if cur_team_name and era_norm == cur_team_name.strip().lower():
                    if fn_rows:
                        max_renamed = str(fn_rows[-1]["renamed_at"])[:10]
                        conditions.append("""(
                            LOWER(rt_filter.custom_name) = LOWER(%s)
                            OR (rt_filter.custom_name IS NULL AND r.status = 'Завершено' AND r.end_date > %s)
                            OR (rt_filter.custom_name IS NULL AND r.start_date > %s)
                        )""")
                        params.extend([team_era, max_renamed, max_renamed])
                    else:
                        conditions.append("(LOWER(rt_filter.custom_name) = LOWER(%s) OR rt_filter.custom_name IS NULL)")
                        params.append(team_era)
                else:
                    fn_match_idx = next((i for i, fn in enumerate(fn_rows) if fn["name"].strip().lower() == era_norm), None)
                    if fn_match_idx is not None:
                        curr_fn = fn_rows[fn_match_idx]
                        upper_d = str(curr_fn["renamed_at"])[:10]
                        prev_d = str(fn_rows[fn_match_idx - 1]["renamed_at"])[:10] if fn_match_idx > 0 else None
                        is_last = 1 if fn_match_idx == len(fn_rows) - 1 else 0
                        if prev_d:
                            conditions.append("""(
                                LOWER(rt_filter.custom_name) = LOWER(%s)
                                OR (rt_filter.custom_name IS NULL AND (
                                    (r.status = 'Завершено' AND r.end_date IS NOT NULL AND r.end_date <= %s AND r.end_date > %s)
                                    OR ((r.status != 'Завершено' OR r.end_date IS NULL) AND (
                                        (r.start_date IS NOT NULL AND r.start_date <= %s AND r.start_date > %s)
                                        OR (r.start_date IS NULL AND %s = 1)
                                    ))
                                ))
                            )""")
                            params.extend([team_era, upper_d, prev_d, upper_d, prev_d, is_last])
                        else:
                            conditions.append("""(
                                LOWER(rt_filter.custom_name) = LOWER(%s)
                                OR (rt_filter.custom_name IS NULL AND (
                                    (r.status = 'Завершено' AND r.end_date IS NOT NULL AND r.end_date <= %s)
                                    OR ((r.status != 'Завершено' OR r.end_date IS NULL) AND (
                                        (r.start_date IS NOT NULL AND r.start_date <= %s)
                                        OR (r.start_date IS NULL AND %s = 1)
                                    ))
                                ))
                            )""")
                            params.extend([team_era, upper_d, upper_d, is_last])
                    else:
                        conditions.append("LOWER(rt_filter.custom_name) = LOWER(%s)")
                        params.append(team_era)

        join_titles = ""
        if title_id:
            join_titles = "JOIN anime_title_releases atr_filter ON atr_filter.release_id = r.id AND atr_filter.title_id = %s"
            params.append(title_id)

        if person_id:
            if person_role == "other":
                conditions.append(
                    "EXISTS (SELECT 1 FROM anime_release_people arp_filter WHERE arp_filter.release_id = r.id AND arp_filter.person_id = %s AND arp_filter.role NOT IN ('voice', 'translate'))"
                )
                params.append(person_id)
            elif person_role:
                conditions.append(
                    "EXISTS (SELECT 1 FROM anime_release_people arp_filter WHERE arp_filter.release_id = r.id AND arp_filter.person_id = %s AND arp_filter.role = %s)"
                )
                params.extend([person_id, person_role])
            else:
                conditions.append(
                    "EXISTS (SELECT 1 FROM anime_release_people arp_filter WHERE arp_filter.release_id = r.id AND arp_filter.person_id = %s)"
                )
                params.append(person_id)

        if status:
            statuses = [s.strip() for s in status.split(",") if s.strip()]
            if statuses:
                needs_pseudo = any(s in ("Закинуто", "В процесі", "Відкладено") for s in statuses)
                pseudo_ids = ReleaseRepository.get_pseudo_dropped_release_ids() if needs_pseudo else set()
                status_clauses = []
                for s in statuses:
                    if s == "Закинуто":
                        if pseudo_ids:
                            status_clauses.append("(r.status = 'Закинуто' OR r.id = ANY(%s))")
                            params.append(list(pseudo_ids))
                        else:
                            status_clauses.append("r.status = 'Закинуто'")
                    elif s in ("В процесі", "Відкладено"):
                        if pseudo_ids:
                            status_clauses.append("(r.status = %s AND NOT (r.id = ANY(%s)))")
                            params.extend([s, list(pseudo_ids)])
                        else:
                            status_clauses.append("r.status = %s")
                            params.append(s)
                    else:
                        status_clauses.append("r.status = %s")
                        params.append(s)
                if len(status_clauses) == 1:
                    conditions.append(status_clauses[0])
                else:
                    conditions.append(f"({' OR '.join(status_clauses)})")

        if dub_type:
            dub_tags = [d.strip() for d in dub_type.split(",") if d.strip()]
            if dub_tags:
                dub_clauses = []
                regular_dub_tags = []
                for tag in dub_tags:
                    if tag == VIRTUAL_DUB_FILTER_SMALL:
                        dub_clauses.append(
                            "(SELECT COUNT(DISTINCT arp_vc.person_id) FROM anime_release_people arp_vc WHERE arp_vc.release_id = r.id AND arp_vc.role = 'voice') BETWEEN 1 AND 4"
                        )
                    elif tag == VIRTUAL_DUB_FILTER_MULTI:
                        dub_clauses.append(
                            "(SELECT COUNT(DISTINCT arp_vc.person_id) FROM anime_release_people arp_vc WHERE arp_vc.release_id = r.id AND arp_vc.role = 'voice') >= 5"
                        )
                    else:
                        regular_dub_tags.append(tag)
                if regular_dub_tags:
                    dub_clauses.append("(r.dub_info IS NOT NULL AND r.dub_info && %s::text[])")
                    params.append(regular_dub_tags)
                if len(dub_clauses) == 1:
                    conditions.append(dub_clauses[0])
                elif dub_clauses:
                    conditions.append(f"({' OR '.join(dub_clauses)})")

        if has_torrents is not None:
            torrent_expr = "(r.torrent_links IS NOT NULL AND jsonb_typeof(r.torrent_links) = 'array' AND jsonb_array_length(r.torrent_links) > 0)"
            conditions.append(torrent_expr if has_torrents else f"NOT {torrent_expr}")

        if has_online is not None:
            online_expr = (
                "((r.fexlink IS NOT NULL AND trim(r.fexlink) != '') "
                "OR (r.sitelink IS NOT NULL AND trim(r.sitelink) != '') "
                "OR (r.were_watch IS NOT NULL AND jsonb_typeof(r.were_watch) = 'array' AND jsonb_array_length(r.were_watch) > 0))"
            )
            conditions.append(online_expr if has_online else f"NOT {online_expr}")

        if sub_filter == "has_subs":
            conditions.append("""(
                (r.episodes_sub IS NOT NULL AND trim(r.episodes_sub) != '')
                OR (r.sub_info IS NOT NULL AND cardinality(r.sub_info) > 0 AND r.sub_info != ARRAY['Відсутні']::text[])
                OR r.title ILIKE %s
                OR r.title ILIKE %s
                OR (r.dub_info IS NOT NULL AND (r.dub_info && %s))
                OR EXISTS (SELECT 1 FROM anime_release_subtitles ars WHERE ars.dubbed_release_id = r.id)
            )""")
            params.extend(['%(суб)%', '%(sub)%', ['+ субтитри', 'Субтитри']])
        elif sub_filter == "only_subs":
            conditions.append("""(
                (
                    (
                        (r.title ILIKE %s OR r.title ILIKE %s)
                        AND (
                            r.dub_info IS NULL 
                            OR cardinality(r.dub_info) = 0 
                            OR NOT (r.dub_info && %s)
                        )
                    )
                    OR (
                        (r.episodes IS NULL OR trim(r.episodes) = '')
                        AND (r.episodes_sub IS NOT NULL AND trim(r.episodes_sub) != '')
                        AND (
                            r.dub_info IS NULL 
                            OR cardinality(r.dub_info) = 0 
                            OR NOT (r.dub_info && %s)
                        )
                    )
                )
                AND NOT EXISTS (
                    SELECT 1 FROM anime_release_people arp_v
                    WHERE arp_v.release_id = r.id AND arp_v.role = 'voice'
                )
                AND NOT EXISTS (
                    SELECT 1 FROM anime_release_subtitles ars 
                    WHERE ars.subbed_release_id = r.id OR ars.dubbed_release_id = r.id
                )
            )""")
            params.extend(['%(суб)%', '%(sub)%', VOICE_TYPES, VOICE_TYPES])

        if search:
            conditions.append("r.title ILIKE %s")
            params.append(f"%{search}%")

        if is_composite is not None:
            if is_composite:
                conditions.append(
                    "(SELECT COUNT(*) FROM anime_title_releases atr_comp WHERE atr_comp.release_id = r.id) > 1"
                )
            else:
                conditions.append(
                    "(SELECT COUNT(*) FROM anime_title_releases atr_comp WHERE atr_comp.release_id = r.id) <= 1"
                )

        where_clause = (
            f"WHERE {' AND '.join(conditions)}" if conditions else ""
        )

        sort_sql = {
            "title_asc": "r.title ASC, r.id ASC",
            "title_desc": "r.title DESC, r.id DESC",
            "torrents_desc": "r.torrent_links_last_added DESC NULLS LAST, r.id DESC",
            "torrents_asc": "r.torrent_links_last_added ASC NULLS LAST, r.id ASC",
            "torrents_updated_desc": "r.torrent_links_last_added DESC NULLS LAST, r.id DESC",
            "torrents_updated_asc": "r.torrent_links_last_added ASC NULLS LAST, r.id ASC",
            "created_desc": "r.created_time DESC NULLS LAST, r.id DESC",
            "created_asc": "r.created_time ASC NULLS LAST, r.id ASC",
            "updated_desc": "COALESCE(r.last_edited, r.created_time) DESC NULLS LAST, r.id DESC",
            "updated_asc": "COALESCE(r.last_edited, r.created_time) ASC NULLS LAST, r.id ASC",
            "episodes_desc": "r.episodes_last_update DESC NULLS LAST, r.id DESC",
            "episodes_asc": "r.episodes_last_update ASC NULLS LAST, r.id ASC",
            "episodes_updated_desc": "r.episodes_last_update DESC NULLS LAST, r.id DESC",
            "episodes_updated_asc": "r.episodes_last_update ASC NULLS LAST, r.id ASC",
        }.get(sort_by, "COALESCE(r.last_edited, r.created_time) DESC NULLS LAST, r.id DESC")

        count_sql = f"""
            SELECT COUNT(DISTINCT r.id) AS total 
            FROM anime_releases r
            {join_teams}
            {join_titles}
            {where_clause};
        """

        query_sql = f"""
            SELECT 
                r.id, r.notion_id, r.title, r.status, r.poster, r.episodes, r.episodes_sub,
                r.dub_info, r.sub_info, r.were_watch, r.torrent_links,
                r.fexlink, r.sitelink, r.start_date, r.end_date, r.dropped_date,
                r.episodes_last_update, r.torrent_links_last_added, r.created_time, r.last_edited
            FROM anime_releases r
            {join_teams}
            {join_titles}
            {where_clause}
            ORDER BY {sort_sql}
            LIMIT %s OFFSET %s;
        """

        with get_cursor() as cur:
            cur.execute(count_sql, tuple(params))
            total = cur.fetchone()["total"]

            cur.execute(query_sql, tuple(params) + (limit, offset))
            items = cur.fetchall()

            # Batch fetch teams and titles to eliminate N+1 queries
            rel_ids = [item["id"] for item in items]
            teams_by_rel = {rid: [] for rid in rel_ids}
            titles_by_rel = {rid: [] for rid in rel_ids}
            voice_counts = {}

            if rel_ids:
                # 1. Batch fetch teams with former_names
                batch_teams_sql = """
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
                    WHERE rt.release_id = ANY(%s)
                    ORDER BY rt.is_collab ASC, t.name ASC;
                """
                cur.execute(batch_teams_sql, (rel_ids,))
                for t_row in cur.fetchall():
                    rid = t_row["release_id"]
                    teams_by_rel[rid].append(t_row)

                # 2. Batch fetch anime titles
                batch_titles_sql = """
                    SELECT 
                        atr.release_id,
                        a.id, a.notion_id, a.title, a.romaji, a.cover, a.poster, a.hikka_poster, a.episodes, a.year, a.format
                    FROM anime_titles a
                    JOIN anime_title_releases atr ON atr.title_id = a.id
                    WHERE atr.release_id = ANY(%s)
                    ORDER BY a.year ASC NULLS LAST, a.id ASC;
                """
                cur.execute(batch_titles_sql, (rel_ids,))
                for a_row in cur.fetchall():
                    rid = a_row["release_id"]
                    titles_by_rel[rid].append(a_row)

                # 3. Batch fetch distinct voice actor counts
                cur.execute(
                    """
                    SELECT release_id, COUNT(DISTINCT person_id) AS cnt
                    FROM anime_release_people
                    WHERE role = 'voice' AND release_id = ANY(%s)
                    GROUP BY release_id;
                    """,
                    (rel_ids,),
                )
                for vc_row in cur.fetchall():
                    voice_counts[vc_row["release_id"]] = vc_row["cnt"]

            for item in items:
                rid = item["id"]
                item["voice_count"] = voice_counts.get(rid, 0)
                raw_teams = teams_by_rel.get(rid, [])
                resolved_teams = []
                for t in raw_teams:
                    t_copy = dict(t)
                    t_copy.pop("release_id", None)
                    disp_name, disp_logo = resolve_team_identity(t_copy, item.get("status"), item.get("end_date"), item.get("start_date"))
                    t_copy["current_name"] = t_copy["name"]
                    t_copy["display_name"] = disp_name
                    t_copy["name"] = disp_name
                    t_copy["current_logo"] = t_copy.get("logo")
                    t_copy["display_logo"] = disp_logo
                    t_copy["logo"] = disp_logo
                    resolved_teams.append(t_copy)
                item["teams"] = resolved_teams

                all_titles = titles_by_rel.get(rid, [])
                for a in all_titles:
                    a.pop("release_id", None)
                item["anime_titles"] = all_titles
                item["anime_title"] = all_titles[0] if all_titles else None

            pseudo_ids = ReleaseRepository.get_pseudo_dropped_release_ids()
            for item in items:
                is_pseudo = item["id"] in pseudo_ids
                item["is_pseudo_dropped"] = is_pseudo
                item["pseudo_status"] = "Закинуто" if is_pseudo else None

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
                cur.execute(
                    "SELECT * FROM anime_releases WHERE id = %s;", (id_int,)
                )
            else:
                try:
                    normalized_uuid = str(UUID(str(id_val)))
                except (ValueError, AttributeError):
                    return None
                cur.execute(
                    "SELECT * FROM anime_releases WHERE notion_id = %s;",
                    (normalized_uuid,),
                )
            release = cur.fetchone()
            if not release:
                return None

            rel_id = release["id"]

            # Teams
            teams_sql = """
                SELECT 
                    t.id, t.name, t.logo, rt.is_collab, rt.custom_name,
                    COALESCE(
                        (SELECT json_agg(json_build_object('name', tfn.name, 'renamed_at', tfn.renamed_at, 'logo', tfn.logo) ORDER BY tfn.renamed_at ASC)
                         FROM team_former_names tfn WHERE tfn.team_id = t.id),
                        '[]'::json
                    ) AS former_names
                FROM teams t
                JOIN release_teams rt ON rt.team_id = t.id
                WHERE rt.release_id = %s
                ORDER BY rt.is_collab ASC, t.name ASC;
            """
            cur.execute(teams_sql, (rel_id,))
            raw_teams = cur.fetchall()
            resolved_teams = []
            for t in raw_teams:
                t_copy = dict(t)
                disp_name, disp_logo = resolve_team_identity(t_copy, release.get("status"), release.get("end_date"), release.get("start_date"))
                t_copy["current_name"] = t_copy["name"]
                t_copy["display_name"] = disp_name
                t_copy["name"] = disp_name
                t_copy["current_logo"] = t_copy.get("logo")
                t_copy["display_logo"] = disp_logo
                t_copy["logo"] = disp_logo
                resolved_teams.append(t_copy)
            release["teams"] = resolved_teams

            # Fetch team lineage (child relations of the release's main teams)
            main_team_ids = [t["id"] for t in resolved_teams if not t.get("is_collab")]
            if main_team_ids:
                cur.execute("""
                    SELECT tr.id, tr.parent_team_id, tr.child_team_id, tr.relation_type, tr.relation_date, tr.description
                    FROM team_relations tr
                    WHERE tr.parent_team_id = ANY(%s);
                """, (main_team_ids,))
                lineage_rows = cur.fetchall() or []
                release["team_lineage"] = [
                    {
                        "id": row["id"],
                        "parent_team_id": row["parent_team_id"],
                        "child_team_id": row["child_team_id"],
                        "relation_type": row["relation_type"],
                        "relation_date": str(row["relation_date"]) if row.get("relation_date") else None,
                        "description": row.get("description"),
                    }
                    for row in lineage_rows
                ]
            else:
                release["team_lineage"] = []

            # Anime titles (all linked titles)
            titles_sql = """
                SELECT a.id, a.notion_id, a.title, a.romaji, a.cover, a.poster, a.hikka_poster, a.episodes, a.year, a.format
                FROM anime_titles a
                JOIN anime_title_releases atr ON atr.title_id = a.id
                WHERE atr.release_id = %s
                ORDER BY a.year ASC NULLS LAST, a.id ASC;
            """
            cur.execute(titles_sql, (rel_id,))
            all_titles = cur.fetchall()
            release["anime_titles"] = all_titles
            release["anime_title"] = all_titles[0] if all_titles else None

            # People (translate, voice, other)
            people_sql = """
                SELECT p.id, p.notion_id, p.name, p.real_name, arp.role, p.avatar,
                       arp.guest_team_id,
                       arp.extra_info,
                       CASE 
                           WHEN gt.id IS NOT NULL THEN json_build_object('id', gt.id, 'name', gt.name, 'logo', gt.logo)
                           ELSE NULL 
                       END AS guest_team,
                       COALESCE(
                           (SELECT json_agg(json_build_object(
                               'id', t.id,
                               'name', t.name,
                               'logo', t.logo,
                               'is_current', tm.is_current
                           ) ORDER BY tm.is_current DESC, t.name ASC) FROM team_members tm
                              JOIN teams t ON t.id = tm.team_id
                              WHERE tm.person_id = p.id),
                           '[]'::json
                       ) AS teams
                FROM people p
                JOIN anime_release_people arp ON arp.person_id = p.id
                LEFT JOIN teams gt ON gt.id = arp.guest_team_id
                WHERE arp.release_id = %s
                ORDER BY 
                    CASE 
                        WHEN arp.role = 'translate' THEN 1 
                        WHEN arp.role = 'voice' THEN 2 
                        ELSE 3 
                    END,
                    p.name ASC;
            """
            cur.execute(people_sql, (rel_id,))
            release["people"] = cur.fetchall()
            release["voice_count"] = len({p["id"] for p in release["people"] if p.get("role") == "voice"})

            # Posters attached to this release
            posters_sql = """
                SELECT id, anime_id, release_id, category, author, team, filename, file_path, is_main, is_release_main, created_at, updated_at
                FROM anime_posters
                WHERE release_id = %s
                ORDER BY is_release_main DESC, id ASC;
            """
            cur.execute(posters_sql, (rel_id,))
            release["posters"] = cur.fetchall()

            # Unified query for all related releases (subtitles, dubbed, absorbed, restored_by)
            related_sql = """
                WITH rel_links AS (
                    SELECT 'subtitles' AS rel_type, ars.subbed_release_id AS target_release_id, NULL::varchar AS link_type, NULL::text AS comment
                    FROM anime_release_subtitles ars
                    WHERE ars.dubbed_release_id = %(rel_id)s
                    UNION ALL
                    SELECT 'dubbed' AS rel_type, ars.dubbed_release_id AS target_release_id, NULL::varchar AS link_type, NULL::text AS comment
                    FROM anime_release_subtitles ars
                    WHERE ars.subbed_release_id = %(rel_id)s
                    UNION ALL
                    SELECT 'absorbed' AS rel_type, ara.child_release_id AS target_release_id, ara.link_type, ara.comment
                    FROM anime_release_absorptions ara
                    WHERE ara.parent_release_id = %(rel_id)s
                    UNION ALL
                    SELECT 'restored_by' AS rel_type, ara.parent_release_id AS target_release_id, ara.link_type, ara.comment
                    FROM anime_release_absorptions ara
                    WHERE ara.child_release_id = %(rel_id)s
                )
                SELECT 
                    l.rel_type,
                    l.link_type,
                    l.comment,
                    r.id, r.notion_id, r.title, r.status, r.episodes, r.episodes_sub,
                    r.version_name, r.is_primary_version,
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
                            'id', p.id,
                            'notion_id', p.notion_id,
                            'name', p.name,
                            'real_name', p.real_name,
                            'role', arp.role,
                            'extra_info', arp.extra_info,
                            'avatar', p.avatar,
                            'teams', COALESCE(
                                (SELECT json_agg(json_build_object('id', t2.id, 'name', t2.name, 'logo', t2.logo))
                                 FROM team_members tm2 JOIN teams t2 ON t2.id = tm2.team_id WHERE tm2.person_id = p.id),
                                '[]'::json
                            )
                        ) ORDER BY p.name ASC)
                        FROM anime_release_people arp
                        JOIN people p ON p.id = arp.person_id
                        WHERE arp.release_id = r.id AND arp.role = 'translate'),
                        '[]'::json
                    ) AS translators,
                    COALESCE(
                        (SELECT json_agg(json_build_object(
                            'id', p.id,
                            'notion_id', p.notion_id,
                            'name', p.name,
                            'real_name', p.real_name,
                            'role', arp.role,
                            'extra_info', arp.extra_info,
                            'avatar', p.avatar,
                            'teams', COALESCE(
                                (SELECT json_agg(json_build_object('id', t2.id, 'name', t2.name, 'logo', t2.logo))
                                 FROM team_members tm2 JOIN teams t2 ON t2.id = tm2.team_id WHERE tm2.person_id = p.id),
                                '[]'::json
                            )
                        ) ORDER BY p.name ASC)
                        FROM anime_release_people arp
                        JOIN people p ON p.id = arp.person_id
                        WHERE arp.release_id = r.id AND arp.role = 'voice'),
                        '[]'::json
                    ) AS voices
                FROM rel_links l
                JOIN anime_releases r ON r.id = l.target_release_id
                ORDER BY l.rel_type, r.title ASC;
            """
            cur.execute(related_sql, {"rel_id": rel_id})
            related_rows = cur.fetchall()

            subtitles_releases = []
            dubbed_releases = []
            absorbed_releases = []
            restored_by_releases = []

            for row in related_rows:
                rel_type = row.pop("rel_type")
                if rel_type == "subtitles":
                    subtitles_releases.append(row)
                elif rel_type == "dubbed":
                    dubbed_releases.append(row)
                elif rel_type == "absorbed":
                    absorbed_releases.append(row)
                elif rel_type == "restored_by":
                    restored_by_releases.append(row)

            # Aggregate rollups
            sub_teams = []
            seen_sub_teams = set()
            sub_translators = []
            seen_sub_trans = set()

            for s in subtitles_releases:
                for t in s.get("teams", []):
                    if t["id"] not in seen_sub_teams:
                        seen_sub_teams.add(t["id"])
                        sub_teams.append(t)
                for tr in s.get("translators", []):
                    if tr["id"] not in seen_sub_trans:
                        seen_sub_trans.add(tr["id"])
                        sub_translators.append(tr)

            dub_teams = []
            seen_dub_teams = set()
            for d in dubbed_releases:
                for t in d.get("teams", []):
                    if t["id"] not in seen_dub_teams:
                        seen_dub_teams.add(t["id"])
                        dub_teams.append(t)

            release["subtitles_releases"] = subtitles_releases
            release["dubbed_releases"] = dubbed_releases
            release["absorbed_releases"] = absorbed_releases
            release["restored_by_releases"] = restored_by_releases
            release["sub_teams"] = sub_teams
            release["sub_translators"] = sub_translators
            release["dub_teams"] = dub_teams

            # Related releases (releases from related titles by current release's team)
            target_team_ids = [t["id"] for t in resolved_teams if not t.get("is_collab")]
            if not target_team_ids:
                target_team_ids = [t["id"] for t in resolved_teams]

            related_releases = []
            if target_team_ids:
                related_releases_sql = """
                    WITH current_titles AS (
                        SELECT title_id FROM anime_title_releases WHERE release_id = %(rel_id)s
                    ),
                    connected_titles AS (
                        SELECT 
                            atr.title_id AS source_title_id,
                            atr.related_title_id AS title_id,
                            atr.relation_type,
                            t.title,
                            t.romaji,
                            t.year,
                            t.format,
                            COALESCE(
                                (SELECT CASE WHEN STARTS_WITH(ap.file_path, 'http') OR STARTS_WITH(ap.file_path, '/') THEN ap.file_path ELSE '/images/' || ap.file_path END 
                                 FROM anime_posters ap WHERE ap.anime_id = t.id ORDER BY ap.is_main DESC, ap.id ASC LIMIT 1),
                                CASE 
                                    WHEN t.poster IS NOT NULL AND (STARTS_WITH(t.poster, 'http') OR STARTS_WITH(t.poster, '/')) THEN t.poster
                                    WHEN t.poster IS NOT NULL THEN '/images/' || t.poster
                                    WHEN t.hikka_poster IS NOT NULL THEN t.hikka_poster
                                    ELSE t.cover
                                END
                            ) AS poster
                        FROM anime_title_relations atr
                        JOIN anime_titles t ON t.id = atr.related_title_id
                        WHERE atr.title_id IN (SELECT title_id FROM current_titles)
                    ),
                    candidates AS (
                        SELECT 
                            r.id,
                            r.notion_id,
                            r.title,
                            r.status,
                            r.version_name,
                            r.is_primary_version,
                            r.episodes,
                            r.episodes_sub,
                            r.start_date,
                            r.end_date,
                            ct.title_id AS related_title_id,
                            ct.title AS related_title_name,
                            ct.romaji AS related_title_romaji,
                            ct.year AS related_title_year,
                            ct.format AS related_title_format,
                            ct.relation_type,
                            COALESCE(
                                (SELECT CASE WHEN STARTS_WITH(ap.file_path, 'http') OR STARTS_WITH(ap.file_path, '/') THEN ap.file_path ELSE '/images/' || ap.file_path END 
                                 FROM anime_posters ap WHERE ap.release_id = r.id ORDER BY ap.is_release_main DESC, ap.id ASC LIMIT 1),
                                CASE 
                                    WHEN r.poster IS NOT NULL AND (STARTS_WITH(r.poster, 'http') OR STARTS_WITH(r.poster, '/')) THEN r.poster
                                    WHEN r.poster IS NOT NULL THEN '/images/' || r.poster
                                    ELSE ct.poster
                                END
                            ) AS poster,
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
                            ROW_NUMBER() OVER(
                                PARTITION BY r.id 
                                ORDER BY ct.year ASC NULLS LAST, ct.title_id ASC
                            ) AS rn
                        FROM connected_titles ct
                        JOIN anime_title_releases atr ON atr.title_id = ct.title_id
                        JOIN anime_releases r ON r.id = atr.release_id
                        JOIN release_teams rt ON rt.release_id = r.id
                        WHERE r.id <> %(rel_id)s
                          AND rt.team_id = ANY(%(team_ids)s)
                    )
                    SELECT 
                        id, notion_id, title, status, version_name, is_primary_version,
                        episodes, episodes_sub, start_date, end_date,
                        relation_type, poster, teams,
                        json_build_object(
                            'id', related_title_id,
                            'title', related_title_name,
                            'romaji', related_title_romaji,
                            'year', related_title_year,
                            'format', related_title_format
                        ) AS related_title
                    FROM candidates
                    WHERE rn = 1
                    ORDER BY 
                        related_title_year ASC NULLS LAST,
                        start_date ASC NULLS LAST,
                        is_primary_version DESC,
                        id ASC;
                """
                cur.execute(related_releases_sql, {"rel_id": rel_id, "team_ids": target_team_ids})
                related_releases = cur.fetchall() or []

            release["related_releases"] = related_releases

            pseudo_ids = ReleaseRepository.get_pseudo_dropped_release_ids()
            is_pseudo = rel_id in pseudo_ids
            release["is_pseudo_dropped"] = is_pseudo
            release["pseudo_status"] = "Закинуто" if is_pseudo else None

            apply_pseudo_status_to_releases(release.get("subtitles_releases", []), pseudo_ids)
            apply_pseudo_status_to_releases(release.get("dubbed_releases", []), pseudo_ids)
            apply_pseudo_status_to_releases(release.get("absorbed_releases", []), pseudo_ids)
            apply_pseudo_status_to_releases(release.get("restored_by_releases", []), pseudo_ids)
            apply_pseudo_status_to_releases(release.get("related_releases", []), pseudo_ids)

            return release


    @staticmethod
    def get_recent_updates(limit: int = 30) -> List[Dict[str, Any]]:
        sql = """
            SELECT 
                r.id, r.notion_id, r.title, r.status, r.poster, r.episodes,
                CASE 
                    WHEN r.torrent_links_last_added IS NOT NULL AND (r.episodes_last_update IS NULL OR r.torrent_links_last_added > r.episodes_last_update)
                    THEN 'torrent'
                    ELSE 'episodes'
                END AS update_type,
                COALESCE(r.episodes_last_update, r.torrent_links_last_added, r.created_time) AS update_time
            FROM anime_releases r
            WHERE r.episodes_last_update IS NOT NULL OR r.torrent_links_last_added IS NOT NULL
            ORDER BY update_time DESC
            LIMIT %s;
        """
        with get_cursor() as cur:
            cur.execute(sql, (limit,))
            updates = cur.fetchall()

            if not updates:
                return []

            rel_ids = [item["id"] for item in updates]

            # Batch fetch teams
            cur.execute(
                """
                SELECT rt.release_id, t.id, t.name, t.logo, rt.is_collab
                FROM teams t
                JOIN release_teams rt ON rt.team_id = t.id
                WHERE rt.release_id = ANY(%s)
                ORDER BY rt.is_collab ASC, t.name ASC;
                """,
                (rel_ids,),
            )
            teams_rows = cur.fetchall()
            teams_by_rel = {}
            for t in teams_rows:
                teams_by_rel.setdefault(t["release_id"], []).append(
                    {"id": t["id"], "name": t["name"], "logo": t["logo"], "is_collab": t["is_collab"]}
                )

            # Batch fetch anime titles
            cur.execute(
                """
                SELECT atr.release_id, a.id, a.notion_id, a.title, a.romaji, a.cover, a.poster, a.hikka_poster, a.episodes
                FROM anime_titles a
                JOIN anime_title_releases atr ON atr.title_id = a.id
                WHERE atr.release_id = ANY(%s);
                """,
                (rel_ids,),
            )
            titles_rows = cur.fetchall()
            titles_by_rel = {row["release_id"]: row for row in titles_rows}

            for item in updates:
                rel_id = item["id"]
                item["teams"] = teams_by_rel.get(rel_id, [])
                item["anime_title"] = titles_by_rel.get(rel_id)

        return updates

    @staticmethod
    def get_timeline_releases() -> List[Dict[str, Any]]:
        """Повертає всі релізи з датами (start_date/end_date) для календаря подій у стилі CPRcatalog."""
        sql = """
            SELECT 
                r.id, r.notion_id, r.title, r.status, r.poster, r.episodes,
                r.start_date, r.end_date,
                a.id AS anime_id, a.notion_id AS anime_notion_id, a.title AS anime_title,
                a.romaji AS anime_romaji, a.cover AS anime_cover, a.poster AS anime_poster,
                a.hikka_poster AS anime_hikka_poster, a.format AS anime_format,
                a.year AS anime_year, a.season AS anime_season, a.episodes AS anime_episodes_total
            FROM anime_releases r
            LEFT JOIN LATERAL (
                SELECT a.id, a.notion_id, a.title, a.romaji, a.cover, a.poster,
                       a.hikka_poster, a.format, a.year, a.season, a.episodes
                FROM anime_title_releases atr
                JOIN anime_titles a ON a.id = atr.title_id
                WHERE atr.release_id = r.id
                ORDER BY a.year ASC NULLS LAST, a.id ASC
                LIMIT 1
            ) a ON TRUE
            WHERE r.start_date IS NOT NULL OR r.end_date IS NOT NULL
            ORDER BY COALESCE(r.start_date, r.end_date) DESC, r.title ASC;
        """
        with get_cursor() as cur:
            cur.execute(sql)
            raw_releases = cur.fetchall()

            if not raw_releases:
                return []

            rel_ids = [item["id"] for item in raw_releases]

            # Batch fetch teams
            cur.execute(
                """
                SELECT rt.release_id, t.id, t.name, t.logo, rt.is_collab
                FROM teams t
                JOIN release_teams rt ON rt.team_id = t.id
                WHERE rt.release_id = ANY(%s)
                ORDER BY rt.is_collab ASC, t.name ASC;
                """,
                (rel_ids,),
            )
            teams_rows = cur.fetchall()
            teams_by_rel = {}
            for t in teams_rows:
                teams_by_rel.setdefault(t["release_id"], []).append(
                    {"id": t["id"], "name": t["name"], "logo": t["logo"], "is_collab": t["is_collab"]}
                )

            releases = []
            for item in raw_releases:
                rel_id = item["id"]
                anime_data = None
                if item["anime_id"]:
                    anime_data = {
                        "id": item["anime_id"],
                        "notion_id": str(item["anime_notion_id"]) if item["anime_notion_id"] else None,
                        "title": item["anime_title"],
                        "romaji": item["anime_romaji"],
                        "cover": item["anime_cover"],
                        "poster": item["anime_poster"],
                        "hikka_poster": item["anime_hikka_poster"],
                        "format": item["anime_format"],
                        "year": item["anime_year"],
                        "season": item["anime_season"],
                        "episodes": item["anime_episodes_total"],
                    }

                releases.append({
                    "id": item["id"],
                    "notion_id": str(item["notion_id"]) if item["notion_id"] else None,
                    "title": item["title"],
                    "status": item["status"],
                    "episodes": item["episodes"],
                    "start_date": item["start_date"].isoformat() if item["start_date"] else None,
                    "end_date": item["end_date"].isoformat() if item["end_date"] else None,
                    "animeData": anime_data,
                    "teams": teams_by_rel.get(rel_id, []),
                })

            return releases
    @staticmethod
    def get_on_this_day(month: int, day: int) -> Dict[str, Any]:
        """Повертає пам'ятні події фандабу для зазначеного дня/місяця: дні народження (пріоритет), команди та релізи."""
        current_year = date.today().year
        with get_cursor() as cur:
            # 1. People birthdays on this day (+ closest upcoming fallback)
            birthdays, upcoming_birthdays = _collect_birthdays_for_date(cur, month, day, upcoming_limit=4)

            # 2. Teams founded on this day
            cur.execute(
                """
                SELECT id, name, logo, founded, status
                FROM teams
                WHERE founded IS NOT NULL 
                  AND EXTRACT(MONTH FROM founded) = %s 
                  AND EXTRACT(DAY FROM founded) = %s
                ORDER BY name ASC;
                """,
                (month, day),
            )
            teams_founded = cur.fetchall()
            for t in teams_founded:
                if t["founded"]:
                    t["founded"] = t["founded"].isoformat()

            # 3. Historical releases on this exact day (prior years only)
            exact_sql = f"""
                SELECT 
                    r.id, r.title, r.status, r.poster, r.episodes, r.start_date, r.end_date,
                    a.id AS anime_id, a.title AS anime_title, a.cover AS anime_cover, 
                    COALESCE(NULLIF(a.poster, ''), ap_fb.fallback_poster) AS anime_poster,
                    a.hikka_poster AS anime_hikka_poster, 
                    a.year AS anime_year,
                    CASE 
                        WHEN EXTRACT(MONTH FROM r.start_date) = %s AND EXTRACT(DAY FROM r.start_date) = %s AND EXTRACT(YEAR FROM r.start_date) < %s
                         AND EXTRACT(MONTH FROM r.end_date) = %s AND EXTRACT(DAY FROM r.end_date) = %s AND EXTRACT(YEAR FROM r.end_date) < %s THEN 'instant'
                        WHEN EXTRACT(MONTH FROM r.start_date) = %s AND EXTRACT(DAY FROM r.start_date) = %s AND EXTRACT(YEAR FROM r.start_date) < %s THEN 'start'
                        ELSE 'end'
                    END AS event_type,
                    CASE 
                        WHEN EXTRACT(MONTH FROM r.start_date) = %s AND EXTRACT(DAY FROM r.start_date) = %s AND EXTRACT(YEAR FROM r.start_date) < %s THEN r.start_date
                        ELSE r.end_date
                    END AS event_date
                FROM anime_releases r
                {_ANIME_TITLE_LATERAL_SQL}
                {_POSTER_FALLBACK_LATERAL_SQL}
                WHERE (
                    EXTRACT(MONTH FROM r.start_date) = %s
                    AND EXTRACT(DAY FROM r.start_date) = %s
                    AND EXTRACT(YEAR FROM r.start_date) < %s
                )
                   OR (
                    EXTRACT(MONTH FROM r.end_date) = %s
                    AND EXTRACT(DAY FROM r.end_date) = %s
                    AND EXTRACT(YEAR FROM r.end_date) < %s
                )
                ORDER BY event_date DESC;
            """
            cur.execute(
                exact_sql,
                (
                    month, day, current_year,
                    month, day, current_year,
                    month, day, current_year,
                    month, day, current_year,
                    month, day, current_year,
                    month, day, current_year,
                ),
            )
            items = cur.fetchall()

            is_fallback = not items and not birthdays and not teams_founded
            releases_is_fallback = False
            # If no exact historical releases on this day, fetch closest historical releases in this month
            if not items:
                releases_is_fallback = True
                month_sql = f"""
                    SELECT 
                        r.id, r.title, r.status, r.poster, r.episodes, r.start_date, r.end_date,
                        a.id AS anime_id, a.title AS anime_title, a.cover AS anime_cover, 
                        COALESCE(NULLIF(a.poster, ''), ap_fb.fallback_poster) AS anime_poster,
                        a.hikka_poster AS anime_hikka_poster, 
                        a.year AS anime_year,
                        CASE 
                            WHEN r.start_date IS NOT NULL AND EXTRACT(MONTH FROM r.start_date) = %s AND EXTRACT(YEAR FROM r.start_date) < %s THEN 'start'
                            ELSE 'end'
                        END AS event_type,
                        CASE 
                            WHEN r.start_date IS NOT NULL AND EXTRACT(MONTH FROM r.start_date) = %s AND EXTRACT(YEAR FROM r.start_date) < %s THEN r.start_date
                            ELSE r.end_date
                        END AS event_date
                    FROM anime_releases r
                    {_ANIME_TITLE_LATERAL_SQL}
                    {_POSTER_FALLBACK_LATERAL_SQL}
                    WHERE (EXTRACT(MONTH FROM r.start_date) = %s AND EXTRACT(YEAR FROM r.start_date) < %s)
                       OR (EXTRACT(MONTH FROM r.end_date) = %s AND EXTRACT(YEAR FROM r.end_date) < %s)
                    ORDER BY ABS(EXTRACT(DAY FROM COALESCE(r.start_date, r.end_date)) - %s) ASC, r.id DESC
                    LIMIT 4;
                """
                cur.execute(
                    month_sql,
                    (month, current_year, month, current_year, month, current_year, month, current_year, day),
                )
                items = cur.fetchall()

            if items:
                _attach_release_teams(cur, items)
                for item in items:
                    ev_dt = item.get("event_date")
                    if ev_dt and hasattr(ev_dt, "year") and 1990 <= ev_dt.year < current_year:
                        item["years_ago"] = current_year - ev_dt.year
                    if item["start_date"]:
                        item["start_date"] = item["start_date"].isoformat()
                    if item["end_date"]:
                        item["end_date"] = item["end_date"].isoformat()
                    if item["event_date"]:
                        item["event_date"] = item["event_date"].isoformat()

            return {
                "is_fallback": is_fallback,
                "releases_is_fallback": releases_is_fallback,
                "month": month,
                "day": day,
                "birthdays": birthdays,
                "upcoming_birthdays": upcoming_birthdays if not birthdays else [],
                "teams_founded": teams_founded,
                "releases": items,
                "events": items,  # backwards compatibility
            }

    @staticmethod
    def get_month_events(month: int) -> Dict[str, Any]:
        """Повертає всі події зазначеного місяця: дні народження, заснування команд та релізи."""
        with get_cursor() as cur:
            # 1. Birthdays in this month (all date formats)
            cur.execute(
                """
                SELECT id, name, real_name, birth_date, avatar, roles, service_status, fallen_date
                FROM people
                WHERE birth_date IS NOT NULL
                ORDER BY name ASC;
                """
            )
            birthdays_with_day: List[Tuple[int, Dict[str, Any]]] = []
            for row in cur.fetchall():
                parsed = _parse_birth_date_parts(row.get("birth_date"))
                if parsed and parsed[0] == month:
                    item = dict(row)
                    item["birth_day"] = parsed[1]
                    birthdays_with_day.append((parsed[1], item))
            birthdays_with_day.sort(key=lambda pair: (pair[0], pair[1]["name"]))
            birthdays = [pair[1] for pair in birthdays_with_day]

            # 2. Teams founded in this month
            cur.execute(
                """
                SELECT id, name, logo, founded, status
                FROM teams
                WHERE founded IS NOT NULL AND EXTRACT(MONTH FROM founded) = %s
                ORDER BY EXTRACT(DAY FROM founded) ASC, name ASC;
                """,
                (month,),
            )
            teams_founded = cur.fetchall()
            for t in teams_founded:
                if t["founded"]:
                    t["founded"] = t["founded"].isoformat()

            # 3. Releases in this month
            cur.execute(
                f"""
                SELECT 
                    r.id, r.title, r.status, r.poster, r.episodes, r.start_date, r.end_date,
                    a.id AS anime_id, a.title AS anime_title, a.cover AS anime_cover, 
                    COALESCE(NULLIF(a.poster, ''), ap_fb.fallback_poster) AS anime_poster,
                    a.hikka_poster AS anime_hikka_poster, 
                    a.year AS anime_year,
                    CASE 
                        WHEN r.start_date IS NOT NULL AND EXTRACT(MONTH FROM r.start_date) = %s THEN r.start_date
                        ELSE r.end_date
                    END AS event_date,
                    CASE 
                        WHEN r.start_date IS NOT NULL AND EXTRACT(MONTH FROM r.start_date) = %s AND r.end_date IS NOT NULL AND EXTRACT(MONTH FROM r.end_date) = %s AND r.start_date = r.end_date THEN 'instant'
                        WHEN r.start_date IS NOT NULL AND EXTRACT(MONTH FROM r.start_date) = %s THEN 'start'
                        ELSE 'end'
                    END AS event_type
                FROM anime_releases r
                {_ANIME_TITLE_LATERAL_SQL}
                {_POSTER_FALLBACK_LATERAL_SQL}
                WHERE EXTRACT(MONTH FROM r.start_date) = %s OR EXTRACT(MONTH FROM r.end_date) = %s
                ORDER BY event_date ASC, r.title ASC;
                """,
                (month, month, month, month, month, month),
            )
            releases = cur.fetchall()

            if releases:
                _attach_release_teams(cur, releases)
                for item in releases:
                    if item["start_date"]:
                        item["start_date"] = item["start_date"].isoformat()
                    if item["end_date"]:
                        item["end_date"] = item["end_date"].isoformat()
                    if item["event_date"]:
                        item["event_date"] = item["event_date"].isoformat()

            return {
                "month": month,
                "birthdays": birthdays,
                "teams_founded": teams_founded,
                "releases": releases,
            }

    @staticmethod
    def get_random_release() -> Optional[Dict[str, Any]]:
        """Повертає випадковий реліз із повною інформацією для модального вікна та блоку рекомендацій."""
        with get_cursor() as cur:
            sql = """
                SELECT r.id, r.notion_id, r.title, r.status, r.poster, r.episodes, r.episodes_sub,
                       r.dub_info, r.sub_info, r.were_watch, r.torrent_links, r.fexlink, r.sitelink,
                       r.start_date, r.end_date, r.dropped_date,
                       a.id as anime_id, a.title as anime_title, a.romaji as anime_romaji,
                       a.cover as anime_cover, a.poster as anime_poster, a.hikka_poster as anime_hikka_poster,
                       a.format as anime_format, a.year as anime_year, a.score_mal as anime_score
                FROM anime_releases r
                LEFT JOIN anime_title_releases atr ON atr.release_id = r.id
                LEFT JOIN anime_titles a ON a.id = atr.title_id
                WHERE r.title IS NOT NULL
                ORDER BY RANDOM()
                LIMIT 1;
            """
            cur.execute(sql)
            rel = cur.fetchone()
            if not rel:
                return None

            rel = dict(rel)
            if rel["start_date"]:
                rel["start_date"] = rel["start_date"].isoformat()
            if rel["end_date"]:
                rel["end_date"] = rel["end_date"].isoformat()
            if rel.get("dropped_date"):
                rel["dropped_date"] = rel["dropped_date"].isoformat()
            if rel.get("anime_score"):
                rel["anime_score"] = float(rel["anime_score"])
            if rel.get("notion_id"):
                rel["notion_id"] = str(rel["notion_id"])

            # Fetch teams
            cur.execute(
                """
                SELECT t.id, t.name, t.logo, rt.is_collab
                FROM teams t
                JOIN release_teams rt ON rt.team_id = t.id
                WHERE rt.release_id = %s
                ORDER BY rt.is_collab ASC, t.name ASC;
                """,
                (rel["id"],),
            )
            rel["teams"] = cur.fetchall()

            pseudo_ids = ReleaseRepository.get_pseudo_dropped_release_ids()
            is_pseudo = rel["id"] in pseudo_ids
            rel["is_pseudo_dropped"] = is_pseudo
            rel["pseudo_status"] = "Закинуто" if is_pseudo else None

            return rel

    @staticmethod
    def get_latest_added_releases(limit: int = 8) -> List[Dict[str, Any]]:
        """Повертає останні додані на сайт релізи за датою створення."""
        sql = f"""
            SELECT r.id, r.notion_id, r.title, r.status, r.poster, r.episodes, r.episodes_sub,
                   r.created_time,
                   a.id as anime_id, a.title as anime_title, a.romaji as anime_romaji,
                   a.cover as anime_cover,
                   COALESCE(NULLIF(a.poster, ''), ap_fb.fallback_poster) as anime_poster,
                   a.hikka_poster as anime_hikka_poster,
                   a.format as anime_format, a.year as anime_year
            FROM anime_releases r
            {_ANIME_TITLE_LATERAL_SQL}
            {_POSTER_FALLBACK_LATERAL_SQL}
            ORDER BY r.created_time DESC, r.id DESC
            LIMIT %s;
        """
        with get_cursor() as cur:
            cur.execute(sql, (limit,))
            releases = cur.fetchall()
            if not releases:
                return []

            _attach_release_teams(cur, releases)

            pseudo_ids = ReleaseRepository.get_pseudo_dropped_release_ids()
            for item in releases:
                is_pseudo = item["id"] in pseudo_ids
                item["is_pseudo_dropped"] = is_pseudo
                item["pseudo_status"] = "Закинуто" if is_pseudo else None
                if item["created_time"]:
                    item["created_time"] = item["created_time"].isoformat()

            return releases
