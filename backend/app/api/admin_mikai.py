"""Admin API routes for the Mikai.me aggregator."""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from backend.app.security import require_admin
from backend.app.services.mikai_aggregator_service import MikaiAggregatorService
from backend.app.services.mikai_client import MikaiApiError

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/admin/mikai", tags=["admin-mikai"])


def _get_service() -> MikaiAggregatorService:
    return MikaiAggregatorService()


class SyncRequest(BaseModel):
    mode: Literal["titles_teams", "incremental", "full_releases", "single_anime"] = "titles_teams"
    anime_mikai_id: Optional[int] = None


class MikaiUrlItem(BaseModel):
    voc_anime_id: int
    mikai_url: str


class ApplyMikaiUrlsRequest(BaseModel):
    items: List[MikaiUrlItem] = Field(..., min_length=1)
    allow_overwrite: bool = False


class QuickImportTitleRequest(BaseModel):
    hikka_slug: str
    mikai_url: str


class IgnoreTitlesRequest(BaseModel):
    mikai_anime_ids: List[int] = Field(..., min_length=1)
    ignored: bool = True


class UpdateTeamMappingRequest(BaseModel):
    mikai_team_id: int
    voc_team_ids: List[int] = Field(default_factory=list)
    status: Literal["confirmed", "review", "ignored"] = "confirmed"
    locked: bool = True


class QuickCreateReleaseRequest(BaseModel):
    title_id: int
    title: Optional[str] = None
    mikai_anime_id: Optional[int] = None
    mikai_release_id: Optional[str] = None
    team_ids: List[int] = Field(default_factory=list)
    is_collab: bool = False
    kind: Literal["voice", "sub"] = "voice"
    status: Optional[str] = None
    episodes: Optional[str] = None
    episodes_sub: Optional[str] = None
    dub_info: List[str] = Field(default_factory=list)
    sub_info: List[str] = Field(default_factory=list)
    version_name: Optional[str] = None


class IgnoreReleasesRequest(BaseModel):
    release_keys: List[str] = Field(..., min_length=1)
    ignored: bool = True


class ApplyBadgesRequest(BaseModel):
    release_ids: List[int] = Field(..., min_length=1)


@router.get("/status")
def get_mikai_status(
    verify_remote: bool = Query(default=False),
    is_admin: bool = Depends(require_admin),
) -> Dict[str, Any]:
    """Returns Mikai API status, JSON cache metadata, and active background sync progress."""
    return _get_service().get_status(verify_remote=verify_remote)


@router.post("/sync")
def trigger_mikai_sync(
    payload: SyncRequest,
    is_admin: bool = Depends(require_admin),
) -> Dict[str, Any]:
    """Starts an asynchronous Mikai sync job (titles/teams, /updates, full releases, or single anime)."""
    try:
        job = _get_service().start_background_sync(
            mode=payload.mode,
            anime_mikai_id=payload.anime_mikai_id,
        )
        return {"ok": True, "job": job}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except MikaiApiError as exc:
        raise HTTPException(status_code=exc.status_code or 502, detail=str(exc)) from exc


@router.get("/report")
def get_mikai_report(is_admin: bool = Depends(require_admin)) -> Dict[str, Any]:
    """Computes live Steps 1–4b comparison report from cached Mikai snapshot and VOC-ALL DB."""
    return _get_service().build_report()


@router.post("/titles/apply-mikai-urls")
def apply_mikai_urls(
    payload: ApplyMikaiUrlsRequest,
    is_admin: bool = Depends(require_admin),
) -> Dict[str, Any]:
    """Populates `anime_titles.mikai` for matched VOC-ALL anime rows."""
    res = _get_service().apply_mikai_urls(
        items=[item.model_dump() for item in payload.items],
        allow_overwrite=payload.allow_overwrite,
    )
    return {"ok": True, **res}


@router.post("/titles/quick-import")
def quick_import_mikai_title(
    payload: QuickImportTitleRequest,
    is_admin: bool = Depends(require_admin),
) -> Dict[str, Any]:
    """Creates a missing anime title via HikkaService and saves its Mikai URL."""
    try:
        res = _get_service().quick_import_title(
            hikka_slug=payload.hikka_slug,
            mikai_url=payload.mikai_url,
        )
        return {"ok": True, **res}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Помилка швидкого імпорту з Hikka (%s)", payload.hikka_slug)
        raise HTTPException(status_code=500, detail=f"Помилка імпорту: {exc}") from exc


@router.post("/titles/ignore")
def toggle_ignore_titles(
    payload: IgnoreTitlesRequest,
    is_admin: bool = Depends(require_admin),
) -> Dict[str, Any]:
    """Marks or unmarks Mikai anime IDs as ignored in `mikai_state.json`."""
    res = _get_service().set_ignored_titles(
        mikai_anime_ids=payload.mikai_anime_ids,
        ignored=payload.ignored,
    )
    return {"ok": True, **res}


@router.put("/teams/mapping")
def update_team_mapping(
    payload: UpdateTeamMappingRequest,
    is_admin: bool = Depends(require_admin),
) -> Dict[str, Any]:
    """Confirms, edits, or ignores a Mikai-to-VOC-ALL team mapping in `team_mappings.json`."""
    try:
        entry = _get_service().update_team_mapping(
            mikai_team_id=payload.mikai_team_id,
            voc_team_ids=payload.voc_team_ids,
            status=payload.status,
            locked=payload.locked,
        )
        return {"ok": True, "mapping": entry}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/teams/recompute")
def recompute_team_mappings(
    reset_unlocked: bool = Query(default=True),
    is_admin: bool = Depends(require_admin),
) -> Dict[str, Any]:
    """Re-runs automatic & fuzzy team matching for unlocked mappings."""
    doc = _get_service().recompute_team_mappings(reset_unlocked=reset_unlocked)
    return {"ok": True, "updated_at": doc.get("updated_at"), "total": len(doc.get("mappings") or {})}


@router.post("/releases/quick-create")
def quick_create_release(
    payload: QuickCreateReleaseRequest,
    is_admin: bool = Depends(require_admin),
) -> Dict[str, Any]:
    """Creates a release in VOC-ALL DB from Mikai metadata with the Mikai watch badge."""
    try:
        release = _get_service().quick_create_release(payload.model_dump())
        return {"ok": True, "release": release}
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Помилка швидкого створення релізу з Mikai")
        raise HTTPException(status_code=500, detail=f"Помилка створення релізу: {exc}") from exc


@router.post("/releases/ignore")
def toggle_ignore_releases(
    payload: IgnoreReleasesRequest,
    is_admin: bool = Depends(require_admin),
) -> Dict[str, Any]:
    """Marks or unmarks Mikai release composite keys (`anime_id:release_id`) as ignored."""
    res = _get_service().set_ignored_releases(
        release_keys=payload.release_keys,
        ignored=payload.ignored,
    )
    return {"ok": True, **res}


@router.post("/badges/apply")
def apply_mikai_badges(
    payload: ApplyBadgesRequest,
    is_admin: bool = Depends(require_admin),
) -> Dict[str, Any]:
    """Appends the `Мікай` watch badge to selected VOC-ALL release rows."""
    res = _get_service().apply_mikai_badges(payload.release_ids)
    return {"ok": True, **res}
