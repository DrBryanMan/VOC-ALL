"""
API endpoints for Franchises.
"""

from typing import Optional
from fastapi import APIRouter, Query, HTTPException, Path
from backend.app.repositories.franchise_repo import FranchiseRepository
from backend.app.schemas.franchises import FranchiseListItem, FranchiseDetail
from backend.app.schemas.common import PaginatedResponse, PaginationMeta

router = APIRouter(prefix="/franchises", tags=["Franchises"])


@router.get("", response_model=PaginatedResponse[FranchiseListItem])
def list_franchises(
    page: int = Query(1, ge=1, description="Номер сторінки"),
    limit: int = Query(20, ge=1, le=100, description="Кількість на сторінку"),
    search: Optional[str] = Query(None, description="Пошук за назвою франшизи"),
):
    items, total = FranchiseRepository.get_franchises(
        search=search,
        page=page,
        limit=limit,
    )
    total_pages = (total + limit - 1) // limit if total > 0 else 1

    return PaginatedResponse(
        items=[FranchiseListItem.model_validate(item) for item in items],
        meta=PaginationMeta(
            page=page,
            limit=limit,
            total=total,
            total_pages=total_pages,
            has_next=page < total_pages,
            has_prev=page > 1,
        ),
    )


@router.get("/{franchise_id}", response_model=FranchiseDetail)
def get_franchise(
    franchise_id: int = Path(..., description="ID франшизи"),
):
    franchise = FranchiseRepository.get_by_id(franchise_id)
    if not franchise:
        raise HTTPException(status_code=404, detail="Франшизу не знайдено")
    return FranchiseDetail.model_validate(franchise)
