"""
API endpoints for People (staff, actors, translators).
"""

from typing import Optional
from fastapi import APIRouter, Query, HTTPException, Path
from backend.app.repositories.people_repo import PeopleRepository
from backend.app.schemas.people import (
    PersonListItem,
    PersonDetail,
    PeopleFiltersResponse,
    HonorAlleyResponse,
)
from backend.app.schemas.common import PaginatedResponse, PaginationMeta

router = APIRouter(prefix="/people", tags=["People"])


@router.get("", response_model=PaginatedResponse[PersonListItem])
def list_people(
    page: int = Query(1, ge=1, description="Номер сторінки"),
    limit: int = Query(20, ge=1, le=100, description="Кількість на сторінку"),
    role: Optional[str] = Query(None, description="Фільтр за роллю (рід занять)"),
    team_id: Optional[int] = Query(None, description="Фільтр за ID команди"),
    service_status: Optional[str] = Query(None, description="Статус служби (serving, fallen, any)"),
    search: Optional[str] = Query(None, description="Пошук за іменем або псевдонімом"),
    sort_by: str = Query(
        "releases_desc",
        description="Сортування (releases_desc, name_asc, created_desc)",
    ),
):
    items, total = PeopleRepository.get_people(
        page=page,
        limit=limit,
        role=role,
        team_id=team_id,
        search=search,
        service_status=service_status,
        sort_by=sort_by,
    )

    total_pages = (total + limit - 1) // limit if total > 0 else 1

    return PaginatedResponse(
        items=[PersonListItem.model_validate(item) for item in items],
        meta=PaginationMeta(
            page=page,
            limit=limit,
            total=total,
            total_pages=total_pages,
            has_next=page < total_pages,
            has_prev=page > 1,
        ),
    )


@router.get("/filters", response_model=PeopleFiltersResponse)
def get_people_filters():
    return PeopleRepository.get_filters()


@router.get("/search-options")
def get_people_search_options():
    """Компактний список усіх людей для швидкого клієнтського індексу."""
    return PeopleRepository.get_search_options()


@router.get("/recent")
def get_recent_people(
    limit: int = Query(10, ge=1, le=50, description="Кількість останніх доданих людей")
):
    """Останні додані до бази люди."""
    return PeopleRepository.get_recent(limit=limit)


@router.get("/honor-alley", response_model=HonorAlleyResponse)
def get_honor_alley():
    """Списки для блоку 'Алея слави': Вічна пошана та Слава Героям України."""
    return PeopleRepository.get_honor_alley()


@router.get("/{id_or_notion_id}", response_model=PersonDetail)
def get_person(
    id_or_notion_id: str = Path(..., description="Числовий ID або UUID Notion")
):
    person = PeopleRepository.get_by_id(id_or_notion_id)
    if not person:
        raise HTTPException(
            status_code=404, detail="Людину не знайдено за вказаним ID"
        )
    return PersonDetail.model_validate(person)
