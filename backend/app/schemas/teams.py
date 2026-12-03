"""
Schemas for Teams.
"""

from typing import List, Optional, Any, Dict
from datetime import date, datetime
from uuid import UUID
from pydantic import BaseModel, ConfigDict


class TeamReleaseBrief(BaseModel):
    id: int
    notion_id: Optional[UUID] = None
    title: str
    status: Optional[str] = None
    episodes: Optional[str] = None
    episodes_sub: Optional[str] = None
    anime_episodes: Optional[str] = None
    anime_title: Optional[Dict[str, Any]] = None
    poster: Optional[str] = None
    release_team_name: Optional[str] = None
    release_team_logo: Optional[str] = None


class TeamListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    notion_id: UUID
    name: str
    altname: List[str] = []
    cover: Optional[str] = None
    logo: Optional[str] = None
    founded: Optional[date] = None
    stopped_at: Optional[date] = None
    type_team: List[str] = []
    type_activity: List[str] = []
    status: str
    site: Optional[str] = None
    anitube: Optional[str] = None
    youtube: Optional[str] = None
    insta: Optional[str] = None
    tiktok: Optional[str] = None
    tg: Optional[str] = None
    releases_count: int = 0
    unique_titles_count: int = 0
    latest_releases: List[TeamReleaseBrief] = []
    former_names: List[Dict[str, Any]] = []


class TeamMemberBrief(BaseModel):
    id: int
    notion_id: UUID
    name: str
    real_name: Optional[str] = None
    roles: List[str] = []
    avatar: Optional[str] = None
    works_count: int = 0
    is_current: bool = True
    current_teams: List[str] = []


class TeamCollaboratorBrief(BaseModel):
    id: int
    notion_id: UUID
    name: str
    real_name: Optional[str] = None
    roles: List[str] = []
    avatar: Optional[str] = None
    works_count: int = 0
    current_teams: List[str] = []


class TeamRelationItem(BaseModel):
    id: Optional[int] = None
    parent_team_id: int
    child_team_id: int
    related_team_id: int
    related_team_name: str
    related_team_logo: Optional[str] = None
    relation_type: str = "spin_off"
    relation_date: Optional[date] = None
    description: Optional[str] = None


class TeamDetail(TeamListItem):
    created_time: Optional[datetime] = None
    last_edited: Optional[datetime] = None
    first_work_date: Optional[date] = None
    unique_titles_count: int = 0
    status_stats: Dict[str, int] = {}
    releases: List[TeamReleaseBrief] = []
    members: List[TeamMemberBrief] = []
    collaborators: List[TeamCollaboratorBrief] = []
    former_names: List[Dict[str, Any]] = []
    parent_relations: List[TeamRelationItem] = []
    child_relations: List[TeamRelationItem] = []

