"""
Common schemas for pagination and standard responses.
"""

from typing import Generic, TypeVar, List
from pydantic import BaseModel, Field

T = TypeVar("T")


class PaginationMeta(BaseModel):
    page: int = Field(..., description="Поточна сторінка (1-indexed)")
    limit: int = Field(..., description="Кількість записів на сторінку")
    total: int = Field(..., description="Загальна кількість записів")
    total_pages: int = Field(..., description="Загальна кількість сторінок")
    has_next: bool = Field(..., description="Чи є наступна сторінка")
    has_prev: bool = Field(..., description="Чи є попередня сторінка")


class PaginatedResponse(BaseModel, Generic[T]):
    items: List[T]
    meta: PaginationMeta
