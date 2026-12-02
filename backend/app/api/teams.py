"""
API endpoints for Teams.
"""

from typing import Optional
from fastapi import APIRouter, Query, HTTPException, Path
from backend.app.repositories.team_repo import TeamRepository
from backend.app.schemas.teams import TeamListItem, TeamDetail
from backend.app.schemas.common import PaginatedResponse, PaginationMeta

router = APIRouter(prefix="/teams", tags=["Teams"])


@router.get("", response_model=PaginatedResponse[TeamListItem])
def list_teams(
    page: int = Query(1, ge=1, description="Номер сторінки"),
    limit: int = Query(20, ge=1, le=100, description="Кількість на сторінку"),
    status: Optional[str] = Query(None, description="Фільтр за статусом"),
    type_team: Optional[str] = Query(None, description="Фільтр за типом команди"),
    search: Optional[str] = Query(None, description="Пошук за назвою команди"),
    sort_by: str = Query(
        "releases_desc",
        description="Сортування (releases_desc, name_asc, founded_desc, created_desc)",
    ),
):
    items, total = TeamRepository.get_teams(
        page=page,
        limit=limit,
        status=status,
        type_team=type_team,
        search=search,
        sort_by=sort_by,
    )

    total_pages = (total + limit - 1) // limit if total > 0 else 1

    return PaginatedResponse(
        items=[TeamListItem.model_validate(item) for item in items],
        meta=PaginationMeta(
            page=page,
            limit=limit,
            total=total,
            total_pages=total_pages,
            has_next=page < total_pages,
            has_prev=page > 1,
        ),
    )


@router.get("/{id_or_notion_id}", response_model=TeamDetail)
def get_team(
    id_or_notion_id: str = Path(..., description="Числовий ID або UUID Notion")
):
    team = TeamRepository.get_by_id(id_or_notion_id)
    if not team:
        raise HTTPException(
            status_code=404, detail="Команду не знайдено за вказаним ID"
        )
    return TeamDetail.model_validate(team)
