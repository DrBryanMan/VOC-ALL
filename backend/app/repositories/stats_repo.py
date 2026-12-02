"""
Repository for general statistics of the catalog.
"""

from typing import Dict, Any
from backend.app.db import get_cursor
from backend.app.cache import cache


class StatsRepository:

    @staticmethod
    def get_stats() -> Dict[str, Any]:
        cached = cache.get("stats")
        if cached is not None:
            return cached

        with get_cursor() as cur:
            cur.execute("""
                SELECT 
                    (SELECT COUNT(*) FROM anime_titles) AS total_titles,
                    (SELECT COUNT(*) FROM anime_titles a WHERE EXISTS (SELECT 1 FROM anime_title_releases atr WHERE atr.title_id = a.id)) AS titles_with_releases,
                    (SELECT COUNT(*) FROM anime_releases) AS total_releases,
                    (SELECT COUNT(*) FROM teams) AS total_teams,
                    (SELECT COUNT(*) FROM teams WHERE status = 'Активна') AS active_teams,
                    (SELECT COUNT(*) FROM anime_releases WHERE status = 'Завершено') AS completed_releases,
                    (SELECT COUNT(*) FROM people) AS total_people;
            """)
            row = cur.fetchone()

        result = {
            "total_titles": row["total_titles"],
            "titles_with_releases": row["titles_with_releases"],
            "total_releases": row["total_releases"],
            "total_teams": row["total_teams"],
            "total_people": row["total_people"],
            "active_teams": row["active_teams"],
            "completed_releases": row["completed_releases"],
        }
        cache.set("stats", result, ttl_seconds=60)
        return result

