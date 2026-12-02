"""
Schemas for Anime Releases.
"""

from typing import List, Optional, Any, Dict
from datetime import date, datetime
from uuid import UUID
from pydantic import BaseModel, ConfigDict


class ReleaseTeamInfo(BaseModel):
    id: int
    name: str
    logo: Optional[str] = None
    is_collab: bool = False


class ReleaseTitleBrief(BaseModel):
    id: int
    notion_id: UUID
    title: str
    romaji: Optional[str] = None
    cover: Optional[str] = None
    poster: Optional[str] = None
    hikka_poster: Optional[str] = None
    episodes: Optional[str] = None
    year: Optional[str] = None
    format: Optional[str] = None


class ReleaseListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    notion_id: UUID
    title: str
    status: str
    poster: Optional[str] = None
    episodes: Optional[str] = None
    episodes_sub: Optional[str] = None
    dub_info: List[str] = []
    sub_info: List[str] = []
    voice_count: int = 0
    were_watch: List[Dict[str, Any]] = []
    torrent_links: List[Dict[str, Any]] = []
    fexlink: Optional[str] = None
    sitelink: Optional[str] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    dropped_date: Optional[date] = None
    episodes_last_update: Optional[datetime] = None
    torrent_links_last_added: Optional[datetime] = None
    created_time: Optional[datetime] = None
    last_edited: Optional[datetime] = None
    teams: List[ReleaseTeamInfo] = []
    anime_title: Optional[ReleaseTitleBrief] = None
    anime_titles: List[ReleaseTitleBrief] = []
    is_pseudo_dropped: bool = False
    pseudo_status: Optional[str] = None
    # Release versioning fields
    version_name: Optional[str] = None
    is_primary_version: bool = True


class ReleasePersonBrief(BaseModel):
    id: int
    notion_id: UUID
    name: str
    real_name: Optional[str] = None
    role: str
    avatar: Optional[str] = None
    teams: List[Dict[str, Any]] = []
    guest_team_id: Optional[int] = None
    guest_team: Optional[Dict[str, Any]] = None
    extra_info: Optional[str] = None


class LinkedReleaseItem(BaseModel):
    id: int
    notion_id: UUID
    title: str
    status: str
    is_pseudo_dropped: bool = False
    pseudo_status: Optional[str] = None
    episodes: Optional[str] = None
    episodes_sub: Optional[str] = None
    teams: List[ReleaseTeamInfo] = []
    translators: List[ReleasePersonBrief] = []
    voices: List[ReleasePersonBrief] = []
    # Versioning: type of link from absorptions table
    link_type: Optional[str] = None
    version_name: Optional[str] = None
    is_primary_version: bool = True


class RelatedReleaseTitleInfo(BaseModel):
    id: int
    title: str
    romaji: Optional[str] = None
    year: Optional[str] = None
    format: Optional[str] = None


class RelatedReleaseItem(BaseModel):
    id: int
    notion_id: Optional[UUID] = None
    title: str
    status: Optional[str] = None
    is_pseudo_dropped: bool = False
    pseudo_status: Optional[str] = None
    version_name: Optional[str] = None
    is_primary_version: bool = True
    episodes: Optional[str] = None
    episodes_sub: Optional[str] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    poster: Optional[str] = None
    relation_type: str = "related"
    related_title: Optional[RelatedReleaseTitleInfo] = None
    teams: List[ReleaseTeamInfo] = []


class ReleaseDetail(ReleaseListItem):
    problems: List[str] = []
    last_edited: Optional[datetime] = None
    people: List[ReleasePersonBrief] = []
    posters: List[Dict[str, Any]] = []
    subtitles_releases: List[LinkedReleaseItem] = []
    dubbed_releases: List[LinkedReleaseItem] = []
    absorbed_releases: List[LinkedReleaseItem] = []
    restored_by_releases: List[LinkedReleaseItem] = []
    related_releases: List[RelatedReleaseItem] = []
    sub_teams: List[ReleaseTeamInfo] = []
    sub_translators: List[ReleasePersonBrief] = []
    dub_teams: List[ReleaseTeamInfo] = []
    team_lineage: List[Dict[str, Any]] = []



class ReleaseUpdatesItem(BaseModel):
    id: int
    notion_id: UUID
    title: str
    status: str
    poster: Optional[str] = None
    episodes: Optional[str] = None
    update_type: str  # 'episodes' або 'torrent'
    update_time: datetime
    teams: List[ReleaseTeamInfo] = []
    anime_title: Optional[ReleaseTitleBrief] = None

