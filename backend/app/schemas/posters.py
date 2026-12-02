"""
Schemas for Anime Posters.
"""

from typing import Optional, List
from datetime import datetime
from pydantic import BaseModel, ConfigDict


class PosterBrief(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    anime_id: Optional[int] = None
    release_id: Optional[int] = None
    hikka_slug: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    author: Optional[str] = None
    team: Optional[str] = None
    filename: str
    file_path: str
    is_main: bool = False
    is_release_main: bool = False
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    anime_title: Optional[str] = None
    anime_romaji: Optional[str] = None
    release_title: Optional[str] = None


class PosterUpdate(BaseModel):
    filename: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    author: Optional[str] = None
    team: Optional[str] = None
    hikka_slug: Optional[str] = None
    anime_id: Optional[int] = None
    release_id: Optional[int] = None
    is_main: Optional[bool] = None
    is_release_main: Optional[bool] = None


class PosterAttach(BaseModel):
    anime_id: int
    set_main: bool = False
    release_id: Optional[int] = None


class PosterAttachRelease(BaseModel):
    release_id: int
    set_release_main: bool = False


class PosterThumb(BaseModel):
    id: int
    filename: str
    file_path: str
    author: Optional[str] = None
    team: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    is_main: bool = False
    is_release_main: bool = False


class TitleWithPosters(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    romaji: Optional[str] = None
    year: Optional[str] = None
    format: Optional[str] = None
    hikka_poster: Optional[str] = None
    hikka_url: Optional[str] = None
    poster: Optional[str] = None
    cover: Optional[str] = None
    posters_count: int = 0
    posters: List[PosterThumb] = []

