"""
Admin API: Sites Aggregator endpoints.
Controls external site scraping, fuzzy matching, and linking to anime and releases.
"""

from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from backend.app.repositories.aggregator_repo import AggregatorRepository
from backend.app.services.aggregator_service import scraper_runner, import_legacy_json_files
from backend.app.security import require_admin


router = APIRouter(prefix="/aggregator", tags=["Admin Aggregator"])


# ══════════════════════════════════════════════════════
# SCHEMAS
# ══════════════════════════════════════════════════════

class AggregatorScrapeRequest(BaseModel):
    site: str = "anitube"
    mode: str = "smart_incremental"  # "smart_incremental", "fixed_pages", "full"
    pages: int = 5
    trigger: str = "manual"  # "manual", "scheduled"


class AggregatorUpdateStatusRequest(BaseModel):
    status: str  # "pending", "processed", "ignored"


class AggregatorLinkAnimeRequest(BaseModel):
    anime_id: int
    update_anime_field: bool = True


class AggregatorLinkReleaseRequest(BaseModel):
    release_id: int


# ══════════════════════════════════════════════════════
# ENDPOINTS
# ══════════════════════════════════════════════════════

@router.get("/items")
def get_aggregator_items(
    site: Optional[str] = Query(None, description="Фільтр сайту: all, anitube, uakino, toloka, toloka-sub"),
    status: Optional[str] = Query("pending", description="Статус: pending, processed, ignored, all"),
    deleted_on_site: Optional[bool] = Query(False, description="Тільки видалені на першоджерелі"),
    search: Optional[str] = Query(None, description="Пошуковий запит"),
    page: int = Query(1, ge=1),
    limit: int = Query(24, ge=1, le=100),
    is_admin: bool = Depends(require_admin),
):
    """Returns paginated aggregated titles matching filters plus summary counts."""
    if status == "no_rel":
        data = AggregatorRepository.get_titles_without_releases(
            search=search,
            page=page,
            limit=limit,
        )
    else:
        data = AggregatorRepository.get_items(
            site=site,
            status=status,
            is_deleted_on_site=deleted_on_site,
            search=search,
            page=page,
            limit=limit,
        )
    counts = AggregatorRepository.get_counts()
    data["counts"] = counts
    return data


@router.get("/no-rel")
def get_aggregator_no_rel_titles(
    search: Optional[str] = Query(None, description="Пошуковий запит"),
    page: int = Query(1, ge=1),
    limit: int = Query(24, ge=1, le=100),
    is_admin: bool = Depends(require_admin),
):
    """Returns anime titles from catalog that have external links but 0 releases."""
    data = AggregatorRepository.get_titles_without_releases(
        search=search,
        page=page,
        limit=limit,
    )
    counts = AggregatorRepository.get_counts()
    data["counts"] = counts
    return data


@router.post("/scrape/start")
def start_aggregator_scrape(
    payload: AggregatorScrapeRequest,
    is_admin: bool = Depends(require_admin),
):
    """Starts background scraper for the specified site and mode."""
    started = scraper_runner.start(
        site=payload.site,
        mode=payload.mode,
        pages=payload.pages,
        trigger=payload.trigger,
    )
    if not started:
        raise HTTPException(
            status_code=400,
            detail="Процес парсингу вже виконується. Зачекайте завершення або зупиніть його.",
        )
    return {"success": True, "message": "Парсинг успішно запущено у фоновому режимі", "status": scraper_runner.get_status()}


@router.get("/scrape/status")
def get_aggregator_scrape_status(
    is_admin: bool = Depends(require_admin),
):
    """Returns real-time status of the background scraper."""
    return scraper_runner.get_status()


@router.post("/scrape/stop")
def stop_aggregator_scrape(
    is_admin: bool = Depends(require_admin),
):
    """Requests graceful stop of active scraping process."""
    scraper_runner.stop()
    return {"success": True, "message": "Запит на зупинку надіслано", "status": scraper_runner.get_status()}


@router.post("/import-legacy")
def import_legacy_aggregator_data(
    is_admin: bool = Depends(require_admin),
):
    """Imports historical JSON data files from Ani Sites Agregator/data/ and matches them."""
    result = import_legacy_json_files()
    if "error" in result:
        raise HTTPException(status_code=404, detail=result["error"])
    return result


@router.post("/match-all")
def match_all_aggregator_items(
    is_admin: bool = Depends(require_admin),
):
    """Re-runs matching of all pending aggregated records against the current VOC-ALL database."""
    result = AggregatorRepository.match_all_pending()
    return {
        "success": True,
        "message": f"Зіставлення виконано. Знайдено збігів: {result['total_matched']}",
        "stats": result,
    }


@router.patch("/items/{item_id}")
def update_aggregator_item_status(
    item_id: int,
    payload: AggregatorUpdateStatusRequest,
    is_admin: bool = Depends(require_admin),
):
    """Updates status of an aggregated title item ('pending', 'processed', 'ignored')."""
    item = AggregatorRepository.update_item_status(item_id, payload.status)
    if not item:
        raise HTTPException(status_code=404, detail="Запис не знайдено")
    return {"success": True, "item": item}


@router.post("/items/{item_id}/link-anime")
def link_aggregator_to_anime(
    item_id: int,
    payload: AggregatorLinkAnimeRequest,
    is_admin: bool = Depends(require_admin),
):
    """Links an aggregated item to an existing anime title record and populates its link."""
    item = AggregatorRepository.link_anime_title(
        item_id=item_id,
        anime_id=payload.anime_id,
        update_anime_field=payload.update_anime_field,
    )
    if not item:
        raise HTTPException(status_code=404, detail="Запис або тайтл не знайдено")
    return {"success": True, "message": "Успішно прив'язано до тайтлу", "item": item}


@router.post("/items/{item_id}/link-release")
def link_aggregator_to_release(
    item_id: int,
    payload: AggregatorLinkReleaseRequest,
    is_admin: bool = Depends(require_admin),
):
    """Links an aggregated item to an existing anime release record."""
    item = AggregatorRepository.link_anime_release(
        item_id=item_id,
        release_id=payload.release_id,
    )
    if not item:
        raise HTTPException(status_code=404, detail="Запис або реліз не знайдено")
    return {"success": True, "message": "Успішно прив'язано до релізу", "item": item}


@router.get("/items/{item_id}/candidates")
def get_aggregator_candidates(
    item_id: int,
    is_admin: bool = Depends(require_admin),
):
    """Returns candidate titles from VOC-ALL catalog for matching suggestion."""
    candidates = AggregatorRepository.search_candidates_for_item(item_id)
    return {"candidates": candidates}
