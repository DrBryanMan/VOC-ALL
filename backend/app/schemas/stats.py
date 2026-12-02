"""
Schemas for catalog statistics.
"""

from pydantic import BaseModel


class CatalogStats(BaseModel):
    total_titles: int
    titles_with_releases: int = 0
    total_releases: int
    total_teams: int
    total_people: int = 0
    active_teams: int
    completed_releases: int

