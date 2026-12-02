"""
API endpoints for Global and Categorized Search, and Stats.
"""

from typing import Optional
from fastapi import APIRouter, Query
from backend.app.repositories.search_repo import SearchRepository
from backend.app.repositories.stats_repo import StatsRepository
from backend.app.schemas.search import CategorizedSearchResponse, SearchResultItem
from backend.app.schemas.stats import CatalogStats

router = APIRouter(tags=["Search & Stats"])


@router.get("/search", response_model=CategorizedSearchResponse)
def search_catalog(
    q: str = Query(
        ..., min_length=1, description="Пошуковий запит (назва, ромаджі тощо)"
    ),
    category: str = Query(
        "all", description="Категорія пошуку: all, anime, release, team"
    ),
    limit: int = Query(
        5, ge=1, le=50, description="Ліміт результатів для кожної категорії"
    ),
):
    data = SearchRepository.search(query=q, category=category, limit=limit)
    return CategorizedSearchResponse(
        query=data["query"],
        category=data["category"],
        anime=[SearchResultItem.model_validate(r) for r in data["anime"]],
        releases=[SearchResultItem.model_validate(r) for r in data["releases"]],
        teams=[SearchResultItem.model_validate(r) for r in data["teams"]],
        people=[SearchResultItem.model_validate(r) for r in data["people"]],
        total=data["total"],
        results=[SearchResultItem.model_validate(r) for r in data["results"]],
    )



@router.get("/stats", response_model=CatalogStats)
def get_catalog_stats():
    """Повертає підсумкові статистичні дані каталогу."""
    stats = StatsRepository.get_stats()
    return CatalogStats.model_validate(stats)
