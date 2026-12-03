"""
Schemas for People (actors, dubbers, translators, sound engineers, etc.).
"""

from typing import Any, Dict, List, Optional
from datetime import datetime
from uuid import UUID
from pydantic import BaseModel, ConfigDict


class PersonTeamBrief(BaseModel):
    id: int
    notion_id: UUID
    name: str
    logo: Optional[str] = None
    is_current: bool = True


class PersonReleaseTeamBrief(BaseModel):
    id: int
    notion_id: UUID
    name: str
    logo: Optional[str] = None
    count: int = 0


class PersonReleaseBrief(BaseModel):
    id: int
    notion_id: UUID
    title: str
    status: str
    role: str
    episodes: Optional[str] = None
    episodes_sub: Optional[str] = None
    anime_episodes: Optional[str] = None
    anime_title: Optional[Dict[str, Any]] = None
    extra_info: Optional[str] = None


class PersonListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    notion_id: UUID
    name: str
    real_name: Optional[str] = None
    synonyms: List[str] = []
    roles: List[str] = []
    birth_date: Optional[str] = None
    avatar: Optional[str] = None
    cover: Optional[str] = None
    tg: Optional[str] = None
    tg_channel: Optional[str] = None
    youtube: Optional[str] = None
    tiktok: Optional[str] = None
    instagram: Optional[str] = None
    service_status: Optional[str] = None
    fallen_date: Optional[str] = None
    service_note: Optional[str] = None
    teams: List[PersonTeamBrief] = []
    releases_count: int = 0
    voiced_count: int = 0
    translated_count: int = 0


class PersonDetail(PersonListItem):
    created_time: Optional[datetime] = None
    last_edited: Optional[datetime] = None
    voiced_releases: List[PersonReleaseBrief] = []
    translated_releases: List[PersonReleaseBrief] = []
    other_releases: List[PersonReleaseBrief] = []
    release_teams: List[PersonReleaseTeamBrief] = []
    status_stats: Dict[str, int] = {}


class HonorAlleyPersonItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    notion_id: UUID
    name: str
    real_name: Optional[str] = None
    synonyms: List[str] = []
    roles: List[str] = []
    avatar: Optional[str] = None
    service_status: str
    fallen_date: Optional[str] = None
    service_note: Optional[str] = None
    teams: List[PersonTeamBrief] = []
    releases_count: int = 0


class HonorAlleyResponse(BaseModel):
    fallen: List[HonorAlleyPersonItem] = []
    serving: List[HonorAlleyPersonItem] = []


class FilterOption(BaseModel):
    id: str
    name: str


class PeopleFiltersResponse(BaseModel):
    roles: List[str]
    teams: List[FilterOption]
