"""
API endpoints for Anime Releases.
"""

from typing import Optional, List
from fastapi import APIRouter, Query, HTTPException, Path
from backend.app.repositories.release_repo import ReleaseRepository
from backend.app.schemas.releases import (
    ReleaseListItem,
    ReleaseDetail,
    ReleaseUpdatesItem,
)
from backend.app.schemas.common import PaginatedResponse, PaginationMeta

router = APIRouter(prefix="/releases", tags=["Releases"])


@router.get("", response_model=PaginatedResponse[ReleaseListItem])
def list_releases(
    page: int = Query(1, ge=1, description="Номер сторінки"),
    limit: int = Query(20, ge=1, le=100, description="Кількість на сторінку"),
    status: Optional[str] = Query(None, description="Фільтр за статусом (через кому для кількох)"),
    sub_filter: Optional[str] = Query(None, description="Фільтр субтитрів (has_subs, only_subs)"),
    dub_type: Optional[str] = Query(None, description="Фільтр за типом озвучення/тегом dub_info (через кому)"),
    has_torrents: Optional[bool] = Query(None, description="Фільтр: наявність торентів"),
    has_online: Optional[bool] = Query(None, description="Фільтр: наявність онлайн-посилань"),
    team_id: Optional[int] = Query(None, description="Фільтр за ID команди"),
    team_main_only: bool = Query(False, description="Фільтрувати лише за основними командами релізу"),
    team_era: Optional[str] = Query(None, description="Фільтр за конкретною назвою/епохою команди"),
    title_id: Optional[int] = Query(None, description="Фільтр за ID тайтлу"),
    person_id: Optional[int] = Query(None, description="Фільтр за ID людини"),
    person_role: Optional[str] = Query(None, description="Фільтр за роллю людини (voice, translate, other)"),
    search: Optional[str] = Query(None, description="Пошук за назвою"),
    is_composite: Optional[bool] = Query(None, description="Фільтр: тільки збірні релізи (прив'язані до 2+ тайтлів)"),
    sort_by: str = Query(
        "updated_desc",
        description="Сортування (updated_desc, created_desc, episodes_desc, torrents_desc, title_asc)",
    ),
):
    items, total = ReleaseRepository.get_releases(
        page=page,
        limit=limit,
        status=status,
        sub_filter=sub_filter,
        dub_type=dub_type,
        has_torrents=has_torrents,
        has_online=has_online,
        team_id=team_id,
        team_main_only=team_main_only,
        team_era=team_era,
        title_id=title_id,
        person_id=person_id,
        person_role=person_role,
        search=search,
        is_composite=is_composite,
        sort_by=sort_by,
    )

    total_pages = (total + limit - 1) // limit if total > 0 else 1

    return PaginatedResponse(
        items=[ReleaseListItem.model_validate(item) for item in items],
        meta=PaginationMeta(
            page=page,
            limit=limit,
            total=total,
            total_pages=total_pages,
            has_next=page < total_pages,
            has_prev=page > 1,
        ),
    )


@router.get("/filters")
def get_release_filters():
    """Повертає доступні значення фільтрів для каталогу релізів."""
    return ReleaseRepository.get_filters_data()


@router.get("/updates", response_model=List[ReleaseUpdatesItem])
def get_release_updates(
    limit: int = Query(
        30, ge=1, le=100, description="Кількість останніх оновлень"
    )
):
    """Повертає стрічку останніх оновлень релізів (нові серії або нові торенти)."""
    updates = ReleaseRepository.get_recent_updates(limit=limit)
    return [ReleaseUpdatesItem.model_validate(u) for u in updates]


@router.get("/timeline")
def get_release_timeline():
    """Повертає всі релізи з датами виходу для календаря та сезонної статистики (CPRcatalog стиль)."""
    return ReleaseRepository.get_timeline_releases()


@router.get("/on-this-day")
def get_on_this_day(
    month: Optional[int] = Query(None, ge=1, le=12, description="Місяць (1-12)"),
    day: Optional[int] = Query(None, ge=1, le=31, description="День (1-31)"),
):
    """Повертає події (прем'єри та фінали релізів, дні народження, заснування команд), які відбулися в цей день."""
    from datetime import date
    today = date.today()
    target_month = month or today.month
    target_day = day or today.day
    return ReleaseRepository.get_on_this_day(target_month, target_day)


@router.get("/on-this-day/month")
def get_month_events(
    month: Optional[int] = Query(None, ge=1, le=12, description="Місяць (1-12)"),
):
    """Повертає всі події зазначеного місяця для календаря пам'ятних подій."""
    from datetime import date
    today = date.today()
    target_month = month or today.month
    return ReleaseRepository.get_month_events(target_month)


@router.get("/random")
def get_random_release():
    """Повертає випадковий реліз для модального вікна та рекомендацій."""
    rel = ReleaseRepository.get_random_release()
    if not rel:
        raise HTTPException(status_code=404, detail="Реліз не знайдено")
    return rel


@router.get("/latest-added")
def get_latest_added_releases(
    limit: int = Query(8, ge=1, le=30, description="Кількість записів")
):
    """Повертає останні додані на сайт релізи за датою створення."""
    return ReleaseRepository.get_latest_added_releases(limit=limit)


@router.get("/{id_or_notion_id}", response_model=ReleaseDetail)
def get_release(
    id_or_notion_id: str = Path(..., description="Числовий ID або UUID Notion")
):
    release = ReleaseRepository.get_by_id(id_or_notion_id)
    if not release:
        raise HTTPException(
            status_code=404, detail="Реліз не знайдено за вказаним ID"
        )
    return ReleaseDetail.model_validate(release)


@router.get("/{id_or_notion_id}/posters")
def get_release_posters(
    id_or_notion_id: str = Path(..., description="Числовий ID або UUID Notion")
):
    """Повертає список постерів, прив'язаних до цього релізу."""
    release = ReleaseRepository.get_by_id(id_or_notion_id)
    if not release:
        raise HTTPException(status_code=404, detail="Реліз не знайдено")
    from backend.app.repositories.posters_repo import PostersRepository
    return PostersRepository.get_by_release_id(release["id"])

