"""
Admin API: Problem Tracking (Issues) endpoints.
Detects missing translations, voice actors, posters, and external URLs across the catalog.
"""

from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, Query, HTTPException
from pydantic import BaseModel

from backend.app.db import get_cursor
from backend.app.security import require_admin
from backend.app.repositories.team_repo import TeamRepository
from backend.app.cache import cache


router = APIRouter(prefix="/issues", tags=["Admin Issues"])


class ChangeTeamStatusRequest(BaseModel):
    status: str
    stopped_at: Optional[str] = None
    drop_unfinished: bool = False
    drop_unfinished_releases: bool = False


@router.get("/summary")
def get_issues_summary(
    is_admin: bool = Depends(require_admin),
):
    """Повертає підсумок за кількістю виявлених проблем для бейджів та статистики."""
    with get_cursor() as cur:
        # Релізи: підсумок
        is_sub_expr = """(
            r.title ILIKE '%(суб)%'
            OR r.title ILIKE '%(sub)%'
            OR r.status IN ('Субтитровано', 'Субтитри')
            OR (
                (r.dub_info IS NULL OR cardinality(r.dub_info) = 0)
                AND NOT EXISTS (SELECT 1 FROM anime_release_people arp_v WHERE arp_v.release_id = r.id AND arp_v.role = 'voice')
                AND (r.episodes IS NULL OR trim(r.episodes) = '')
            )
        )"""
        cur.execute(f"""
            SELECT 
                COUNT(*) AS total_problem_releases,
                COUNT(*) FILTER (
                    WHERE {is_sub_expr}
                    AND NOT EXISTS (SELECT 1 FROM anime_release_people arp WHERE arp.release_id = r.id AND arp.role = 'translate')
                ) AS sub_no_trans,
                COUNT(*) FILTER (
                    WHERE NOT {is_sub_expr}
                    AND NOT EXISTS (SELECT 1 FROM anime_release_people arp WHERE arp.release_id = r.id AND arp.role = 'voice')
                ) AS dub_no_voice,
                COUNT(*) FILTER (
                    WHERE NOT EXISTS (SELECT 1 FROM anime_release_people arp WHERE arp.release_id = r.id)
                ) AS zero_people
            FROM anime_releases r
            WHERE 
                (
                    {is_sub_expr}
                    AND NOT EXISTS (SELECT 1 FROM anime_release_people arp WHERE arp.release_id = r.id AND arp.role = 'translate')
                )
                OR
                (
                    NOT {is_sub_expr}
                    AND NOT EXISTS (SELECT 1 FROM anime_release_people arp WHERE arp.release_id = r.id AND arp.role = 'voice')
                );
        """)
        rel_row = cur.fetchone()

        # Тайтли: підсумок
        cur.execute("""
            SELECT 
                COUNT(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM anime_title_releases atr WHERE atr.title_id = a.id)) AS no_releases,
                COUNT(*) FILTER (WHERE poster IS NULL AND hikka_poster IS NULL AND cover IS NULL) AS no_poster,
                COUNT(*) FILTER (WHERE hikka_url IS NULL OR hikka_url = '') AS no_hikka
            FROM anime_titles a;
        """)
        title_row = cur.fetchone()

        # Зв'язки релізів однієї команди: підсумок
        cur.execute("""
            SELECT 
                COUNT(*) AS total_same_team_pairs,
                COUNT(*) FILTER (
                    WHERE (
                        SELECT array_agg(rt1.team_id ORDER BY rt1.team_id) 
                        FROM release_teams rt1 WHERE rt1.release_id = ars.dubbed_release_id
                    ) = (
                        SELECT array_agg(rt2.team_id ORDER BY rt2.team_id) 
                        FROM release_teams rt2 WHERE rt2.release_id = ars.subbed_release_id
                    )
                ) AS exact_team_pairs,
                COUNT(*) FILTER (
                    WHERE (
                        SELECT array_agg(rt1.team_id ORDER BY rt1.team_id) 
                        FROM release_teams rt1 WHERE rt1.release_id = ars.dubbed_release_id
                    ) != (
                        SELECT array_agg(rt2.team_id ORDER BY rt2.team_id) 
                        FROM release_teams rt2 WHERE rt2.release_id = ars.subbed_release_id
                    )
                ) AS collab_shared_pairs
            FROM anime_release_subtitles ars
            WHERE EXISTS (
                SELECT 1 
                FROM release_teams rt1
                JOIN release_teams rt2 ON rt1.team_id = rt2.team_id
                WHERE rt1.release_id = ars.dubbed_release_id 
                  AND rt2.release_id = ars.subbed_release_id
            );
        """)
        same_team_row = cur.fetchone()

        cur.execute("""
            SELECT COUNT(*) AS unlinked_same_title_pairs
            FROM (
                SELECT DISTINCT
                    at_rel.id AS title_id,
                    LEAST(r1.id, r2.id) AS release_a_id,
                    GREATEST(r1.id, r2.id) AS release_b_id
                FROM anime_title_releases atr1
                JOIN anime_title_releases atr2 ON atr1.title_id = atr2.title_id AND atr1.release_id < atr2.release_id
                JOIN anime_titles at_rel ON at_rel.id = atr1.title_id
                JOIN anime_releases r1 ON r1.id = atr1.release_id
                JOIN anime_releases r2 ON r2.id = atr2.release_id
                JOIN release_teams rt1 ON rt1.release_id = r1.id
                JOIN release_teams rt2 ON rt2.release_id = r2.id AND rt2.team_id = rt1.team_id
                WHERE NOT EXISTS (
                    SELECT 1 FROM anime_release_subtitles ars 
                    WHERE (ars.dubbed_release_id = r1.id AND ars.subbed_release_id = r2.id)
                       OR (ars.dubbed_release_id = r2.id AND ars.subbed_release_id = r1.id)
                )
                AND NOT EXISTS (
                    SELECT 1 FROM anime_release_absorptions ara
                    WHERE (ara.parent_release_id = r1.id AND ara.child_release_id = r2.id)
                       OR (ara.parent_release_id = r2.id AND ara.child_release_id = r1.id)
                )
                AND (
                    (r1.title ILIKE '%%(суб)%%' AND NOT r2.title ILIKE '%%(суб)%%')
                    OR (r2.title ILIKE '%%(суб)%%' AND NOT r1.title ILIKE '%%(суб)%%')
                )
            ) u;
        """)
        unlinked_row = cur.fetchone()

    teams_summary = TeamRepository.get_inactive_teams_summary()

    return {
        "releases": rel_row,
        "titles": title_row,
        "teams": teams_summary,
        "same_team_relations": {
            "total": (same_team_row["total_same_team_pairs"] or 0) + (unlinked_row["unlinked_same_title_pairs"] or 0),
            "linked_total": same_team_row["total_same_team_pairs"] or 0,
            "exact_team": same_team_row["exact_team_pairs"] or 0,
            "collab_shared": same_team_row["collab_shared_pairs"] or 0,
            "unlinked_same_title": unlinked_row["unlinked_same_title_pairs"] or 0,
        },
    }


@router.get("/linked-releases")
def get_linked_releases_issues(
    sub_type: Optional[str] = Query("all", description="all, exact_team, collab_shared, unlinked_same_title"),
    search: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    is_admin: bool = Depends(require_admin),
):
    """Повертає релізи однієї команди, що мають зв'язок (або дублікати суб/даб на тайтлі) з пагінацією та пошуком."""
    offset = (page - 1) * limit
    params = []

    if sub_type == "unlinked_same_title":
        where_conditions = [
            """NOT EXISTS (
                SELECT 1 FROM anime_release_subtitles ars 
                WHERE (ars.dubbed_release_id = r1.id AND ars.subbed_release_id = r2.id)
                   OR (ars.dubbed_release_id = r2.id AND ars.subbed_release_id = r1.id)
            )""",
            """NOT EXISTS (
                SELECT 1 FROM anime_release_absorptions ara
                WHERE (ara.parent_release_id = r1.id AND ara.child_release_id = r2.id)
                   OR (ara.parent_release_id = r2.id AND ara.child_release_id = r1.id)
            )""",
            """(
                (r1.title ILIKE '%%(суб)%%' AND NOT r2.title ILIKE '%%(суб)%%')
                OR (r2.title ILIKE '%%(суб)%%' AND NOT r1.title ILIKE '%%(суб)%%')
            )"""
        ]

        if search:
            where_conditions.append("""(
                r1.title ILIKE %s OR r2.title ILIKE %s OR at.title ILIKE %s OR t.name ILIKE %s
            )""")
            params.extend([f"%{search}%", f"%{search}%", f"%{search}%", f"%{search}%"])

        where_clause = "WHERE " + " AND ".join(where_conditions)

        count_sql = f"""
            SELECT COUNT(*) AS total
            FROM (
                SELECT DISTINCT
                    at.id AS title_id,
                    LEAST(r1.id, r2.id) AS release_a_id,
                    GREATEST(r1.id, r2.id) AS release_b_id
                FROM anime_title_releases atr1
                JOIN anime_title_releases atr2 ON atr1.title_id = atr2.title_id AND atr1.release_id < atr2.release_id
                JOIN anime_titles at ON at.id = atr1.title_id
                JOIN anime_releases r1 ON r1.id = atr1.release_id
                JOIN anime_releases r2 ON r2.id = atr2.release_id
                JOIN release_teams rt1 ON rt1.release_id = r1.id
                JOIN release_teams rt2 ON rt2.release_id = r2.id AND rt2.team_id = rt1.team_id
                JOIN teams t ON t.id = rt1.team_id
                {where_clause}
            ) u;
        """

        data_sql = f"""
            SELECT 
                CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r2.id ELSE r1.id END AS dub_id,
                CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r2.title ELSE r1.title END AS dub_title,
                CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r2.status ELSE r1.status END AS dub_status,
                CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r2.episodes ELSE r1.episodes END AS dub_episodes,
                CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r2.episodes_sub ELSE r1.episodes_sub END AS dub_episodes_sub,
                CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r2.dub_info ELSE r1.dub_info END AS dub_dub_info,
                CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r2.sub_info ELSE r1.sub_info END AS dub_sub_info,
                (SELECT COUNT(*) FROM anime_release_people arp WHERE arp.release_id = (CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r2.id ELSE r1.id END)) AS dub_people_count,
                (SELECT COUNT(*) FROM anime_release_people arp WHERE arp.release_id = (CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r2.id ELSE r1.id END) AND arp.role = 'voice') AS dub_voice_count,

                CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r1.id ELSE r2.id END AS sub_id,
                CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r1.title ELSE r2.title END AS sub_title,
                CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r1.status ELSE r2.status END AS sub_status,
                CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r1.episodes ELSE r2.episodes END AS sub_episodes,
                CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r1.episodes_sub ELSE r2.episodes_sub END AS sub_episodes_sub,
                CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r1.dub_info ELSE r2.dub_info END AS sub_dub_info,
                CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r1.sub_info ELSE r2.sub_info END AS sub_sub_info,
                (SELECT COUNT(*) FROM anime_release_people arp WHERE arp.release_id = (CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r1.id ELSE r2.id END)) AS sub_people_count,
                (SELECT COUNT(*) FROM anime_release_people arp WHERE arp.release_id = (CASE WHEN r1.title ILIKE '%%(суб)%%' THEN r1.id ELSE r2.id END) AND arp.role = 'translate') AS sub_trans_count,

                'unlinked_same_title' AS relation_type,
                jsonb_agg(DISTINCT jsonb_build_object('id', t.id, 'name', t.name, 'logo', t.logo)) AS shared_teams,
                jsonb_build_array(jsonb_build_object('id', at.id, 'title', at.title, 'year', at.year, 'format', at.format, 'poster', COALESCE(at.poster, at.hikka_poster, at.cover))) AS titles,
                TRUE AS is_exact_same_teams
            FROM anime_title_releases atr1
            JOIN anime_title_releases atr2 ON atr1.title_id = atr2.title_id AND atr1.release_id < atr2.release_id
            JOIN anime_titles at ON at.id = atr1.title_id
            JOIN anime_releases r1 ON r1.id = atr1.release_id
            JOIN anime_releases r2 ON r2.id = atr2.release_id
            JOIN release_teams rt1 ON rt1.release_id = r1.id
            JOIN release_teams rt2 ON rt2.release_id = r2.id AND rt2.team_id = rt1.team_id
            JOIN teams t ON t.id = rt1.team_id
            {where_clause}
            GROUP BY
                at.id, at.title, at.year, at.format, at.poster, at.hikka_poster, at.cover,
                r1.id, r1.title, r1.status, r1.episodes, r1.episodes_sub, r1.dub_info, r1.sub_info,
                r2.id, r2.title, r2.status, r2.episodes, r2.episodes_sub, r2.dub_info, r2.sub_info
            ORDER BY at.id DESC, r1.id ASC, r2.id ASC
            LIMIT %s OFFSET %s;
        """
    else:
        conditions = [
            """EXISTS (
                SELECT 1 
                FROM release_teams rt1
                JOIN release_teams rt2 ON rt1.team_id = rt2.team_id
                WHERE rt1.release_id = ars.dubbed_release_id 
                  AND rt2.release_id = ars.subbed_release_id
            )"""
        ]

        if sub_type == "exact_team":
            conditions.append("""(
                (SELECT array_agg(rt1.team_id ORDER BY rt1.team_id) FROM release_teams rt1 WHERE rt1.release_id = ars.dubbed_release_id)
                =
                (SELECT array_agg(rt2.team_id ORDER BY rt2.team_id) FROM release_teams rt2 WHERE rt2.release_id = ars.subbed_release_id)
            )""")
        elif sub_type == "collab_shared":
            conditions.append("""(
                (SELECT array_agg(rt1.team_id ORDER BY rt1.team_id) FROM release_teams rt1 WHERE rt1.release_id = ars.dubbed_release_id)
                !=
                (SELECT array_agg(rt2.team_id ORDER BY rt2.team_id) FROM release_teams rt2 WHERE rt2.release_id = ars.subbed_release_id)
            )""")

        if search:
            conditions.append("""(
                r_dub.title ILIKE %s 
                OR r_sub.title ILIKE %s 
                OR EXISTS (
                    SELECT 1 FROM release_teams rt JOIN teams t ON t.id = rt.team_id 
                    WHERE (rt.release_id = ars.dubbed_release_id OR rt.release_id = ars.subbed_release_id)
                      AND (t.name ILIKE %s OR %s = ANY(t.altname))
                )
                OR EXISTS (
                    SELECT 1 FROM anime_title_releases atr JOIN anime_titles a ON a.id = atr.title_id
                    WHERE (atr.release_id = ars.dubbed_release_id OR atr.release_id = ars.subbed_release_id)
                      AND (a.title ILIKE %s OR a.romaji ILIKE %s)
                )
            )""")
            params.extend([f"%{search}%", f"%{search}%", f"%{search}%", search, f"%{search}%", f"%{search}%"])

        where_clause = "WHERE " + " AND ".join(conditions)

        count_sql = f"""
            SELECT COUNT(*) AS total
            FROM anime_release_subtitles ars
            JOIN anime_releases r_dub ON r_dub.id = ars.dubbed_release_id
            JOIN anime_releases r_sub ON r_sub.id = ars.subbed_release_id
            {where_clause};
        """

        data_sql = f"""
            SELECT 
                ars.dubbed_release_id,
                ars.subbed_release_id,
                'subtitles' AS relation_type,
                r_dub.id AS dub_id,
                r_dub.title AS dub_title,
                r_dub.status AS dub_status,
                r_dub.episodes AS dub_episodes,
                r_dub.episodes_sub AS dub_episodes_sub,
                r_dub.dub_info AS dub_dub_info,
                r_dub.sub_info AS dub_sub_info,
                (SELECT COUNT(*) FROM anime_release_people arp WHERE arp.release_id = r_dub.id) AS dub_people_count,
                (SELECT COUNT(*) FROM anime_release_people arp WHERE arp.release_id = r_dub.id AND arp.role = 'voice') AS dub_voice_count,
                r_sub.id AS sub_id,
                r_sub.title AS sub_title,
                r_sub.status AS sub_status,
                r_sub.episodes AS sub_episodes,
                r_sub.episodes_sub AS sub_episodes_sub,
                r_sub.dub_info AS sub_dub_info,
                r_sub.sub_info AS sub_sub_info,
                (SELECT COUNT(*) FROM anime_release_people arp WHERE arp.release_id = r_sub.id) AS sub_people_count,
                (SELECT COUNT(*) FROM anime_release_people arp WHERE arp.release_id = r_sub.id AND arp.role = 'translate') AS sub_trans_count,
                (
                    SELECT json_agg(DISTINCT jsonb_build_object('id', t.id, 'name', t.name, 'logo', t.logo))
                    FROM release_teams rt1
                    JOIN release_teams rt2 ON rt1.team_id = rt2.team_id
                    JOIN teams t ON t.id = rt1.team_id
                    WHERE rt1.release_id = ars.dubbed_release_id AND rt2.release_id = ars.subbed_release_id
                ) AS shared_teams,
                (
                    SELECT json_agg(DISTINCT jsonb_build_object(
                        'id', a.id, 
                        'title', a.title, 
                        'year', a.year, 
                        'format', a.format, 
                        'poster', COALESCE(a.poster, a.hikka_poster, a.cover)
                    ))
                    FROM anime_title_releases atr
                    JOIN anime_titles a ON a.id = atr.title_id
                    WHERE atr.release_id IN (ars.dubbed_release_id, ars.subbed_release_id)
                ) AS titles,
                (
                    (SELECT array_agg(rt1.team_id ORDER BY rt1.team_id) FROM release_teams rt1 WHERE rt1.release_id = ars.dubbed_release_id)
                    =
                    (SELECT array_agg(rt2.team_id ORDER BY rt2.team_id) FROM release_teams rt2 WHERE rt2.release_id = ars.subbed_release_id)
                ) AS is_exact_same_teams
            FROM anime_release_subtitles ars
            JOIN anime_releases r_dub ON r_dub.id = ars.dubbed_release_id
            JOIN anime_releases r_sub ON r_sub.id = ars.subbed_release_id
            {where_clause}
            ORDER BY r_dub.id DESC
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
            "total_pages": total_pages,
            "has_next": page < total_pages,
            "has_prev": page > 1,
        }
    }


@router.get("/releases")
def get_releases_issues(
    sub_type: Optional[str] = Query(None, description="all, sub_no_trans, dub_no_voice, zero_people"),
    search: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    is_admin: bool = Depends(require_admin),
):
    """Повертає релізи з проблемами учасників із пагінацією та пошуком."""
    offset = (page - 1) * limit
    conditions = []
    params = []

    is_sub_expr = """(
        r.title ILIKE '%%(суб)%%'
        OR r.title ILIKE '%%(sub)%%'
        OR r.status IN ('Субтитровано', 'Субтитри')
        OR (
            (r.dub_info IS NULL OR cardinality(r.dub_info) = 0)
            AND NOT EXISTS (SELECT 1 FROM anime_release_people arp_v WHERE arp_v.release_id = r.id AND arp_v.role = 'voice')
            AND (r.episodes IS NULL OR trim(r.episodes) = '')
        )
    )"""

    if sub_type == "sub_no_trans":
        conditions.append(f"""
            {is_sub_expr}
            AND NOT EXISTS (SELECT 1 FROM anime_release_people arp WHERE arp.release_id = r.id AND arp.role = 'translate')
        """)
    elif sub_type == "dub_no_voice":
        conditions.append(f"""
            NOT {is_sub_expr}
            AND NOT EXISTS (SELECT 1 FROM anime_release_people arp WHERE arp.release_id = r.id AND arp.role = 'voice')
        """)
    elif sub_type == "zero_people":
        conditions.append("""
            NOT EXISTS (SELECT 1 FROM anime_release_people arp WHERE arp.release_id = r.id)
        """)
    else:
        conditions.append(f"""
            (
                {is_sub_expr}
                AND NOT EXISTS (SELECT 1 FROM anime_release_people arp WHERE arp.release_id = r.id AND arp.role = 'translate')
            )
            OR
            (
                NOT {is_sub_expr}
                AND NOT EXISTS (SELECT 1 FROM anime_release_people arp WHERE arp.release_id = r.id AND arp.role = 'voice')
            )
        """)

    if search:
        conditions.append("r.title ILIKE %s")
        params.append(f"%{search}%")

    where_clause = f"WHERE {' AND '.join(conditions)}"

    count_sql = f"SELECT COUNT(*) AS total FROM anime_releases r {where_clause};"

    data_sql = f"""
        SELECT 
            r.id, r.notion_id, r.title, r.dub_info, r.sub_info, r.status, r.episodes,
            {is_sub_expr} AS is_sub_release,
            (SELECT string_agg(t.name, ', ') FROM release_teams rt JOIN teams t ON t.id = rt.team_id WHERE rt.release_id = r.id) AS teams_names,
            (SELECT COUNT(*) FROM anime_release_people arp WHERE arp.release_id = r.id) AS total_people,
            (SELECT COUNT(*) FROM anime_release_people arp WHERE arp.release_id = r.id AND arp.role = 'voice') AS voice_count,
            (SELECT COUNT(*) FROM anime_release_people arp WHERE arp.release_id = r.id AND arp.role = 'translate') AS trans_count
        FROM anime_releases r
        {where_clause}
        ORDER BY r.id DESC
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
            "total_pages": total_pages,
            "has_next": page < total_pages,
            "has_prev": page > 1,
        }
    }


@router.get("/titles")
def get_titles_issues(
    problem_type: str = Query("no_releases", description="no_releases, no_poster, no_hikka"),
    search: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    is_admin: bool = Depends(require_admin),
):
    """Повертає тайтли з проблемами з пагінацією та пошуком."""
    offset = (page - 1) * limit
    conditions = []
    params = []

    if problem_type == "no_poster":
        conditions.append("(a.poster IS NULL AND a.hikka_poster IS NULL AND a.cover IS NULL)")
    elif problem_type == "no_hikka":
        conditions.append("(a.hikka_url IS NULL OR a.hikka_url = '')")
    else:  # no_releases
        conditions.append("NOT EXISTS (SELECT 1 FROM anime_title_releases atr WHERE atr.title_id = a.id)")

    if search:
        conditions.append("(a.title ILIKE %s OR a.romaji ILIKE %s)")
        params.extend([f"%{search}%", f"%{search}%"])

    where_clause = f"WHERE {' AND '.join(conditions)}"

    count_sql = f"SELECT COUNT(*) AS total FROM anime_titles a {where_clause};"

    data_sql = f"""
        SELECT 
            a.id, a.notion_id, a.title, a.romaji, a.year, a.format, a.status,
            COALESCE(a.poster, a.hikka_poster, a.cover) AS image,
            a.hikka_url,
            (SELECT COUNT(*) FROM anime_title_releases atr WHERE atr.title_id = a.id) AS releases_count
        FROM anime_titles a
        {where_clause}
        ORDER BY a.id DESC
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
            "total_pages": total_pages,
            "has_next": page < total_pages,
            "has_prev": page > 1,
        }
    }


@router.get("/teams")
def get_teams_issues(
    sub_type: Optional[str] = Query(None, description="all, auto_inactive, explicit_inactive"),
    category: Optional[str] = Query(None, description="alias for sub_type: all, auto_inactive, explicit_inactive"),
    has_unfinished: Optional[bool] = Query(None),
    search: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    is_admin: bool = Depends(require_admin),
):
    """Повертає список неактивних команд із фільтрами та пагінацією."""
    effective_sub_type = category or sub_type or "all"
    return TeamRepository.get_inactive_teams_monitoring(
        sub_type=effective_sub_type,
        has_unfinished=has_unfinished,
        search=search,
        page=page,
        limit=limit,
    )


@router.patch("/teams/{team_id}/status")
def change_team_status_issue(
    team_id: int,
    payload: ChangeTeamStatusRequest,
    is_admin: bool = Depends(require_admin),
):
    """Оновлює статус команди та опціонально переводить незавершені релізи у 'Закинуто'."""
    import re
    from datetime import date

    stopped_at_val = None
    if payload.stopped_at is not None:
        s_str = str(payload.stopped_at).strip()
        if re.match(r"^\d{4}$", s_str):
            stopped_at_val = f"{s_str}-01-01"
        elif s_str:
            try:
                date.fromisoformat(s_str)
            except ValueError:
                raise HTTPException(
                    status_code=400,
                    detail="Некоректний формат дати припинення (очікується YYYY або YYYY-MM-DD)",
                )
            stopped_at_val = s_str

    with get_cursor() as cur:
        cur.execute("SELECT id, name, status, stopped_at FROM teams WHERE id = %s;", (team_id,))
        team = cur.fetchone()
        if not team:
            raise HTTPException(status_code=404, detail="Команду не знайдено")

        if stopped_at_val is not None:
            cur.execute(
                "UPDATE teams SET status = %s, stopped_at = %s, last_edited = NOW() WHERE id = %s;",
                (payload.status, stopped_at_val, team_id),
            )
        else:
            cur.execute(
                "UPDATE teams SET status = %s, last_edited = NOW() WHERE id = %s;",
                (payload.status, team_id),
            )

        dropped_count = 0
        should_drop = payload.drop_unfinished or payload.drop_unfinished_releases
        if should_drop:
            cur.execute(
                """
                UPDATE anime_releases
                SET status = 'Закинуто',
                    dropped_date = COALESCE(dropped_date, CURRENT_DATE),
                    last_edited = NOW()
                WHERE id IN (
                    SELECT rt.release_id 
                    FROM release_teams rt 
                    WHERE rt.team_id = %s
                )
                AND status IN ('В процесі', 'Відкладено');
                """,
                (team_id,),
            )
            dropped_count = cur.rowcount

    cache.invalidate("inactive_team_ids")
    cache.invalidate("pseudo_dropped_release_ids")

    return {
        "success": True,
        "message": f"Статус команди «{team['name']}» оновлено на «{payload.status}»",
        "dropped_releases_count": dropped_count,
        "dropped_count": dropped_count,
    }


@router.post("/teams/{team_id}/drop-releases")
def drop_team_unfinished_releases_issue(
    team_id: int,
    is_admin: bool = Depends(require_admin),
):
    """Масово переводить всі незавершені релізи команди ('В процесі', 'Відкладено') у статус 'Закинуто'."""
    with get_cursor() as cur:
        cur.execute("SELECT id, name FROM teams WHERE id = %s;", (team_id,))
        team = cur.fetchone()
        if not team:
            raise HTTPException(status_code=404, detail="Команду не знайдено")

        cur.execute(
            """
            UPDATE anime_releases
            SET status = 'Закинуто',
                dropped_date = COALESCE(dropped_date, CURRENT_DATE),
                last_edited = NOW()
            WHERE id IN (
                SELECT rt.release_id 
                FROM release_teams rt 
                WHERE rt.team_id = %s
            )
            AND status IN ('В процесі', 'Відкладено');
            """,
            (team_id,),
        )
        dropped_count = cur.rowcount

    cache.invalidate("inactive_team_ids")
    cache.invalidate("pseudo_dropped_release_ids")

    return {
        "success": True,
        "message": f"Переведено у статус «Закинуто» релізів: {dropped_count}",
        "dropped_releases_count": dropped_count,
        "dropped_count": dropped_count,
    }
