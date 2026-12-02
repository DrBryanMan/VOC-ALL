"""
Schemas for Categorized Search.
"""

from typing import List, Optional
from uuid import UUID
from pydantic import BaseModel


class SearchResultItem(BaseModel):
    id: int
    notion_id: UUID
    type: str  # 'anime', 'release', 'team', 'people'
    title: str
    romaji: Optional[str] = None
    subtitle: Optional[str] = None
    image: Optional[str] = None
    badge: Optional[str] = None
    score: Optional[float] = None
    team_name: Optional[str] = None
    roles: Optional[List[str]] = None
    releases_count: Optional[int] = None
    episodes: Optional[str] = None
    format: Optional[str] = None


class CategorizedSearchResponse(BaseModel):
    query: str
    category: str = "all"
    anime: List[SearchResultItem] = []
    releases: List[SearchResultItem] = []
    teams: List[SearchResultItem] = []
    people: List[SearchResultItem] = []
    total: int = 0
    results: List[SearchResultItem] = []

