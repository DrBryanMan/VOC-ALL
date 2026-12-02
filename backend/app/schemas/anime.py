"""
Schemas for Anime Titles.
"""

from typing import List, Optional, Any, Dict
from datetime import datetime
from uuid import UUID
from decimal import Decimal
from pydantic import BaseModel, ConfigDict


class AnimeTeamBrief(BaseModel):
    id: int
    name: str
    logo: Optional[str] = None
    is_collab: Optional[bool] = False


class AnimeReleaseBrief(BaseModel):
    id: int
    notion_id: UUID
    title: str
    status: str
    episodes: Optional[str] = None
    episodes_sub: Optional[str] = None
    dub_info: List[str] = []
    sub_info: List[str] = []
    voice_count: int = 0
    were_watch: List[Dict[str, Any]] = []
    torrent_links: List[Dict[str, Any]] = []
    fexlink: Optional[str] = None
    sitelink: Optional[str] = None
    teams: List[AnimeTeamBrief] = []
    sub_teams: List[AnimeTeamBrief] = []
    titles_count: int = 1
    linked_titles: List[Dict[str, Any]] = []
    is_pseudo_dropped: bool = False
    pseudo_status: Optional[str] = None
    version_name: Optional[str] = None
    is_primary_version: bool = True
    is_absorbed: bool = False
    absorption_link_type: Optional[str] = None
    parent_release_id: Optional[int] = None
    absorbed_releases: List[Dict[str, Any]] = []


class AnimeTitleListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    notion_id: Optional[UUID] = None
    title: str
    romaji: Optional[str] = None
    synonyms: List[str] = []
    media_type: Optional[str] = "Аніме"
    format: Optional[str] = None
    format_cpr: Optional[str] = None
    year: Optional[str] = None
    genre: Optional[str] = None
    status: Optional[str] = None
    season: Optional[str] = None
    duration: Optional[int] = None
    score_mal: Optional[Decimal] = None
    scoredby_mal: Optional[int] = None
    score_hikka: Optional[Decimal] = None
    scoredby_hikka: Optional[int] = None
    episodes: Optional[str] = None
    cover: Optional[str] = None
    poster: Optional[str] = None
    hikka_url: Optional[str] = None
    hikka_slug: Optional[str] = None
    hikka_poster: Optional[str] = None
    releases_count: int = 0
    created_time: Optional[datetime] = None


class AnimeRelationItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    romaji: Optional[str] = None
    format: Optional[str] = None
    year: Optional[str] = None
    poster: Optional[str] = None
    relation_type: str = "related"
    franchise_id: Optional[int] = None
    releases_count: int = 0
    episodes: Optional[str] = None


class AnimeFranchiseBrief(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    titles_count: int = 0


class AnimeTitleDetail(AnimeTitleListItem):
    anitube: Optional[str] = None
    uaserial: Optional[str] = None
    uakino: Optional[str] = None
    mikai: Optional[str] = None
    tg_channel: Optional[str] = None
    source: Optional[str] = None
    mal_id: Optional[int] = None
    posters: List[Any] = []
    last_edited: Optional[datetime] = None
    releases: List[AnimeReleaseBrief] = []
    teams: List[AnimeTeamBrief] = []
    relations: List[AnimeRelationItem] = []
    franchise: Optional[AnimeFranchiseBrief] = None

