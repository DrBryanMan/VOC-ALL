"""
API endpoints for Anime Titles.
"""

from typing import Optional
from fastapi import APIRouter, Query, HTTPException, Path
from backend.app.repositories.anime_repo import AnimeRepository
from backend.app.schemas.anime import AnimeTitleListItem, AnimeTitleDetail
from backend.app.schemas.common import PaginatedResponse, PaginationMeta

router = APIRouter(prefix="/anime", tags=["Anime Titles"])


@router.get("", response_model=PaginatedResponse[AnimeTitleListItem])
def list_anime_titles(
    page: int = Query(1, ge=1, description="Номер сторінки"),
    limit: int = Query(20, ge=1, le=100, description="Кількість на сторінку"),
    genre: Optional[str] = Query(None, description="Фільтр за жанром (через кому для кількох)"),
    year: Optional[str] = Query(None, description="Фільтр за роком (або списком років через кому)"),
    year_from: Optional[int] = Query(None, ge=1900, le=2100, description="Рік від"),
    year_to: Optional[int] = Query(None, ge=1900, le=2100, description="Рік до"),
    status: Optional[str] = Query(None, description="Фільтр за статусом (через кому для кількох)"),
    format: Optional[str] = Query(None, description="Фільтр за форматом (через кому для кількох)"),
    team_id: Optional[int] = Query(None, ge=1, description="Фільтр за ID команди"),
    search: Optional[str] = Query(None, description="Пошук за назвою"),
    has_releases: Optional[bool] = Query(None, description="Фільтр: тільки тайтли з наявними релізами"),
    sort_by: str = Query(
        "created_desc",
        description="Сортування (updated_desc, created_desc, title_asc, score_desc, year_desc, releases_desc)",
    ),
):
    items, total = AnimeRepository.get_titles(
        page=page,
        limit=limit,
        genre=genre,
        year=year,
        year_from=year_from,
        year_to=year_to,
        status=status,
        format_val=format,
        team_id=team_id,
        search=search,
        has_releases=has_releases,
        sort_by=sort_by,
    )

    total_pages = (total + limit - 1) // limit if total > 0 else 1

    return PaginatedResponse(
        items=[AnimeTitleListItem.model_validate(item) for item in items],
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
def get_anime_filters():
    """Повертає доступні значення для фільтрів каталогу (роки, формати, жанри тощо)."""
    return AnimeRepository.get_filters_data()


@router.get("/random")
def get_random_anime():
    """Повертає випадковий примітний або високооцінений тайтл для рекомендацій."""
    spotlight = AnimeRepository.get_random_spotlight()
    if not spotlight:
        raise HTTPException(status_code=404, detail="Не вдалося знайти рекомендацію")
    return spotlight


@router.get("/latest-added")
def get_latest_added_titles(
    limit: int = Query(8, ge=1, le=30, description="Кількість записів")
):
    """Повертає останні додані на сайт аніме-тайтли за датою створення."""
    return AnimeRepository.get_latest_added_titles(limit=limit)


@router.get("/with-releases/count")
@router.get("/with-releases-count")
def get_anime_with_releases_count():
    """Повертає кількість тайтлів, які мають хоча б один прив'язаний реліз (без пустих тайтлів)."""
    count = AnimeRepository.get_titles_with_releases_count()
    return {
        "count": count,
        "titles_with_releases": count,
        "total": count,
    }


@router.get("/{id_or_notion_id}", response_model=AnimeTitleDetail)
def get_anime_title(
    id_or_notion_id: str = Path(..., description="Числовий ID або UUID Notion")
):
    title = AnimeRepository.get_by_id(id_or_notion_id)
    if not title:
        raise HTTPException(
            status_code=404, detail="Аніме-тайтл не знайдено за вказаним ID"
        )
    return AnimeTitleDetail.model_validate(title)


@router.get("/{id_or_notion_id}/posters")
def get_anime_posters(
    id_or_notion_id: str = Path(..., description="Числовий ID або UUID Notion")
):
    """Повертає список прикріплених постерів для вказаного тайтлу."""
    title = AnimeRepository.get_by_id(id_or_notion_id)
    if not title:
        raise HTTPException(status_code=404, detail="Аніме-тайтл не знайдено")
    from backend.app.repositories.posters_repo import PostersRepository
    return PostersRepository.get_by_anime_id(title["id"])
