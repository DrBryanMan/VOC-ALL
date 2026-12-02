"""
Repository for Global and Categorized Search across anime, releases, and teams.
Uses ILIKE and pg_trgm similarity for fast search.
"""

from typing import List, Dict, Any
from backend.app.db import get_cursor


class SearchRepository:

    @staticmethod
    def search(
        query: str, category: str = "all", limit: int = 5
    ) -> Dict[str, Any]:
        anime_results = []
        release_results = []
        team_results = []
        people_results = []

        clean_query = (query or "").strip()
        norm_query = clean_query.replace("’", "'").replace("ʼ", "'").replace("`", "'")
        pattern = f"%{clean_query}%"
        norm_pattern = f"%{norm_query}%"
        has_apostrophe = any(c in clean_query for c in ("'", "’", "ʼ", "`"))

        cat_limit = limit if category == "all" else 20

        with get_cursor() as cur:
            # 1. Search Anime Titles
            if category in ("all", "anime"):
                anime_conds = [
                    "title ILIKE %s",
                    "romaji ILIKE %s",
                    "array_to_string(synonyms, ' ') ILIKE %s",
                ]
                params = [pattern, pattern, pattern]
                if has_apostrophe:
                    anime_conds.extend([
                        "translate(title, '’ʼ`', '''''') ILIKE %s",
                        "translate(romaji, '’ʼ`', '''''') ILIKE %s",
                        "translate(array_to_string(synonyms, ' '), '’ʼ`', '''''') ILIKE %s",
                    ])
                    params.extend([norm_pattern, norm_pattern, norm_pattern])

                anime_sql = f"""
                    SELECT 
                        id, notion_id, 'anime' AS type, title, romaji,
                        CONCAT_WS(' • ', format, year) AS subtitle,
                        COALESCE(poster, hikka_poster, cover) AS image,
                        status AS badge,
                        COALESCE(score_mal, score_hikka) AS score,
                        episodes,
                        format
                    FROM anime_titles
                    WHERE {' OR '.join(anime_conds)}
                    ORDER BY similarity(title, %s) DESC, title ASC, id DESC
                    LIMIT %s;
                """
                params.extend([clean_query, cat_limit])
                cur.execute(anime_sql, tuple(params))
                anime_results = cur.fetchall()

            # 2. Search Releases
            if category in ("all", "release", "releases"):
                rel_conds = ["r.title ILIKE %s"]
                params = [pattern]
                if has_apostrophe:
                    rel_conds.append("translate(r.title, '’ʼ`', '''''') ILIKE %s")
                    params.append(norm_pattern)

                releases_sql = f"""
                    SELECT 
                        r.id, r.notion_id, 'release' AS type, r.title,
                        a.romaji AS romaji,
                        CONCAT_WS(' • ', (
                            SELECT string_agg(t.name, ', ') 
                            FROM teams t 
                            JOIN release_teams rt ON rt.team_id = t.id 
                            WHERE rt.release_id = r.id
                        ), r.episodes) AS subtitle,
                        COALESCE(r.poster, a.poster, a.hikka_poster, a.cover) AS image,
                        r.status AS badge,
                        COALESCE(a.score_mal, a.score_hikka) AS score
                    FROM anime_releases r
                    LEFT JOIN LATERAL (
                        SELECT a.romaji, a.poster, a.hikka_poster, a.cover, a.score_mal, a.score_hikka
                        FROM anime_title_releases atr
                        JOIN anime_titles a ON a.id = atr.title_id
                        WHERE atr.release_id = r.id
                        ORDER BY a.year ASC NULLS LAST, a.id ASC
                        LIMIT 1
                    ) a ON TRUE
                    WHERE {' OR '.join(rel_conds)}
                    ORDER BY similarity(r.title, %s) DESC, r.title ASC, r.id DESC
                    LIMIT %s;
                """
                params.extend([clean_query, cat_limit])
                cur.execute(releases_sql, tuple(params))
                release_results = cur.fetchall()

                from backend.app.repositories.release_repo import ReleaseRepository
                pseudo_ids = ReleaseRepository.get_pseudo_dropped_release_ids()
                for rel in release_results:
                    if rel["id"] in pseudo_ids:
                        rel["is_pseudo_dropped"] = True
                        rel["badge"] = "Закинуто"

            # 3. Search Teams
            if category in ("all", "team", "teams"):
                team_conds = [
                    "t.name ILIKE %s",
                    "array_to_string(t.altname, ' ') ILIKE %s",
                ]
                params = [pattern, pattern]
                if has_apostrophe:
                    team_conds.extend([
                        "translate(t.name, '’ʼ`', '''''') ILIKE %s",
                        "translate(array_to_string(t.altname, ' '), '’ʼ`', '''''') ILIKE %s",
                        """EXISTS (SELECT 1 FROM team_former_names tfn WHERE tfn.team_id = t.id AND (
                            tfn.name ILIKE %s OR translate(tfn.name, '’ʼ`', '''''') ILIKE %s
                        ))"""
                    ])
                    params.extend([norm_pattern, norm_pattern, pattern, norm_pattern])
                else:
                    team_conds.append("EXISTS (SELECT 1 FROM team_former_names tfn WHERE tfn.team_id = t.id AND tfn.name ILIKE %s)")
                    params.append(pattern)

                teams_sql = f"""
                    SELECT 
                        t.id, t.notion_id, 'team' AS type, t.name AS title,
                        NULL AS romaji,
                        CONCAT_WS(' • ', array_to_string(t.type_team, ', '), (
                            SELECT COUNT(*) || ' релізів' 
                            FROM release_teams rt 
                            WHERE rt.team_id = t.id
                        )) AS subtitle,
                        COALESCE(t.logo, t.cover) AS image,
                        t.status AS badge,
                        NULL AS score
                    FROM teams t
                    WHERE {' OR '.join(team_conds)}
                    ORDER BY similarity(t.name, %s) DESC, t.name ASC, t.id ASC
                    LIMIT %s;
                """
                params.extend([clean_query, cat_limit])
                cur.execute(teams_sql, tuple(params))
                team_results = cur.fetchall()

            # 4. Search People
            if category in ("all", "people", "person"):
                people_conds = [
                    "p.name ILIKE %s",
                    "p.real_name ILIKE %s",
                    "array_to_string(p.synonyms, ' ') ILIKE %s",
                ]
                params = [pattern, pattern, pattern]
                if has_apostrophe:
                    people_conds.extend([
                        "translate(p.name, '’ʼ`', '''''') ILIKE %s",
                        "translate(p.real_name, '’ʼ`', '''''') ILIKE %s",
                        "translate(array_to_string(p.synonyms, ' '), '’ʼ`', '''''') ILIKE %s",
                    ])
                    params.extend([norm_pattern, norm_pattern, norm_pattern])

                people_sql = f"""
                    SELECT 
                        p.id, p.notion_id, 'people' AS type, p.name AS title,
                        p.real_name AS romaji,
                        (
                            SELECT string_agg(t.name, ', ')
                            FROM team_members tm
                            JOIN teams t ON t.id = tm.team_id
                            WHERE tm.person_id = p.id
                        ) AS team_name,
                        p.roles,
                        (
                            SELECT COUNT(DISTINCT arp.release_id)
                            FROM anime_release_people arp
                            WHERE arp.person_id = p.id
                        ) AS releases_count,
                        CONCAT_WS(' • ', (
                            SELECT string_agg(t.name, ', ')
                            FROM team_members tm
                            JOIN teams t ON t.id = tm.team_id
                            WHERE tm.person_id = p.id
                        ), (
                            SELECT COUNT(DISTINCT arp.release_id) || ' робіт'
                            FROM anime_release_people arp
                            WHERE arp.person_id = p.id
                        )) AS subtitle,
                        COALESCE(p.avatar, p.cover) AS image,
                        CASE 
                            WHEN array_length(p.roles, 1) > 0 THEN p.roles[1]
                            ELSE NULL
                        END AS badge,
                        NULL AS score
                    FROM people p
                    WHERE {' OR '.join(people_conds)}
                    ORDER BY similarity(p.name, %s) DESC, p.name ASC, p.id ASC
                    LIMIT %s;
                """
                params.extend([clean_query, cat_limit])
                cur.execute(people_sql, tuple(params))
                people_results = cur.fetchall()

        all_results = anime_results + release_results + team_results + people_results

        return {
            "query": query,
            "category": category,
            "anime": anime_results,
            "releases": release_results,
            "teams": team_results,
            "people": people_results,
            "total": len(all_results),
            "results": all_results,
        }
