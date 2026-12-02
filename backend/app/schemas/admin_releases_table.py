"""
Schemas for Admin Releases Table (Notion View).
"""

from typing import List, Optional, Any, Dict
from datetime import date, datetime
from uuid import UUID
from pydantic import BaseModel, Field


class ReleaseTableFilterItem(BaseModel):
    field: str
    operator: str
    value: Optional[Any] = None


class ReleaseTableQueryRequest(BaseModel):
    page: Optional[int] = Field(1, ge=1)
    limit: Optional[int] = Field(None, ge=1, le=20000)
    sort_field: str = "id"
    sort_order: str = "desc"  # 'asc' or 'desc'
    search: Optional[str] = None
    filters: List[ReleaseTableFilterItem] = []


class TableTeamItem(BaseModel):
    id: int
    name: str
    logo: Optional[str] = None
    is_collab: bool = False


class TableAnimeTitleItem(BaseModel):
    id: int
    title: str
    episodes: Optional[str] = None
    year: Optional[str] = None


class TablePersonItem(BaseModel):
    id: int
    name: str
    role: Optional[str] = None
    extra_info: Optional[str] = None


class ReleaseTableItem(BaseModel):
    id: int
    notion_id: Optional[UUID] = None
    title: str
    status: Optional[str] = "Невідомо"
    poster: Optional[str] = None
    episodes: Optional[str] = None
    episodes_sub: Optional[str] = None
    total_episodes: Optional[str] = None
    dub_info: List[str] = []
    sub_info: List[str] = []
    voice_count: int = 0
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    dropped_date: Optional[date] = None
    fexlink: Optional[str] = None
    sitelink: Optional[str] = None
    were_watch: List[Any] = []
    problems: List[str] = []
    teams: List[TableTeamItem] = []
    anime_titles: List[TableAnimeTitleItem] = []
    voices: List[TablePersonItem] = []
    translators: List[TablePersonItem] = []
    other_participants: List[TablePersonItem] = []
    torrents_count: int = 0
    were_watch_count: int = 0
    created_time: Optional[datetime] = None
    last_edited: Optional[datetime] = None
    episodes_last_update: Optional[datetime] = None
    torrent_links_last_added: Optional[datetime] = None
    is_composite: bool = False
    # Release versioning fields
    version_name: Optional[str] = None
    is_primary_version: bool = True


class ReleaseTablePaginationMeta(BaseModel):
    page: int = 1
    limit: Optional[int] = None
    total: int
    total_pages: int = 1
    has_next: bool = False
    has_prev: bool = False


class ReleaseTableResponse(BaseModel):
    items: List[ReleaseTableItem]
    meta: ReleaseTablePaginationMeta
    summaries: Dict[str, Any] = {}
