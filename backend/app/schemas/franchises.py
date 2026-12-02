"""
Schemas for Franchises and Franchise Titles.
"""

from typing import List, Optional
from datetime import datetime
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field


class FranchiseTitleBrief(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    notion_id: Optional[UUID] = None
    title: str
    romaji: Optional[str] = None
    format: Optional[str] = None
    year: Optional[str] = None
    poster: Optional[str] = None
    hikka_poster: Optional[str] = None
    cover: Optional[str] = None
    status: Optional[str] = None
    episodes: Optional[str] = None
    releases_count: int = 0
    order_index: int = 0


class FranchiseListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    notion_id: Optional[UUID] = None
    name: str
    altname: List[str] = []
    hikka_slug: Optional[str] = None
    titles_count: int = 0
    created_time: Optional[datetime] = None


class FranchiseDetail(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    notion_id: Optional[UUID] = None
    name: str
    altname: List[str] = []
    hikka_slug: Optional[str] = None
    description: Optional[str] = None
    created_time: Optional[datetime] = None
    last_edited: Optional[datetime] = None
    titles: List[FranchiseTitleBrief] = []


class CreateFranchiseRequest(BaseModel):
    name: str = Field(..., min_length=1)
    altname: Optional[List[str]] = None
    hikka_slug: Optional[str] = None
    description: Optional[str] = None


class UpdateFranchiseRequest(BaseModel):
    name: Optional[str] = None
    altname: Optional[List[str]] = None
    hikka_slug: Optional[str] = None
    description: Optional[str] = None


class SetAnimeFranchiseRequest(BaseModel):
    franchise_id: Optional[int] = None


class SyncFranchiseRelationsRequest(BaseModel):
    franchise_id: Optional[int] = None


class AddTitlesToFranchiseRequest(BaseModel):
    title_ids: List[int]
