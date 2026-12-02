"""
Admin API: Authentication, Content Creation, and Hikka Parser.
"""

import hmac
import logging
import time
from typing import Optional, List, Dict, Any, Tuple
from pathlib import PurePath
from fastapi import APIRouter, HTTPException, Depends, Query, Request, UploadFile, File, Form
from pydantic import BaseModel, Field

from backend.app.cache import cache
from backend.app.config import settings
from backend.app.db import get_cursor, is_db_connected
from backend.app.repositories.admin_repo import AdminRepository
from backend.app.repositories.admin_release_repo import AdminReleaseRepository
from backend.app.repositories.anime_repo import AnimeRepository
from backend.app.repositories.franchise_repo import FranchiseRepository
from backend.app.services.hikka_service import HikkaService
from backend.app.security import (
    validate_image_bytes,
    generate_admin_token,
    require_admin,
    is_admin_configured,
    check_login_rate_limit,
    record_login_failure,
    clear_login_failures,
)
from backend.app.api.admin_issues import router as issues_router
from backend.app.api.admin_aggregator import router as aggregator_router
from backend.app.schemas.admin_releases_table import (
    ReleaseTableQueryRequest,
    ReleaseTableResponse,
    ReleaseTablePaginationMeta,
)

logger = logging.getLogger("voc.admin")


router = APIRouter(prefix="/admin", tags=["Admin"], include_in_schema=False)
router.include_router(issues_router)
router.include_router(aggregator_router)


# ══════════════════════════════════════════════════════
# SCHEMAS
# ══════════════════════════════════════════════════════
class AdminLoginRequest(BaseModel):
    password: str


class AdminLoginResponse(BaseModel):
    token: str
    message: str = "Успішна авторизація"


class CreateAnimeRequest(BaseModel):
    title: str = Field(..., min_length=1)
    romaji: Optional[str] = None
    synonyms: Optional[List[str]] = None
    media_type: Optional[str] = "Аніме"
    format: Optional[str] = None
    format_cpr: Optional[str] = None
    year: Optional[str] = None
    genre: Optional[str] = None
    status: Optional[str] = "Невідомо"
    season: Optional[str] = None
    duration: Optional[int] = None
    episodes: Optional[str] = None
    score_mal: Optional[float] = None
    scoredby_mal: Optional[int] = None
    score_hikka: Optional[float] = None
    scoredby_hikka: Optional[int] = None
    anitube: Optional[str] = None
    uaserial: Optional[str] = None
    uakino: Optional[str] = None
    mikai: Optional[str] = None
    tg_channel: Optional[str] = None
    source: Optional[str] = None
    mal_id: Optional[int] = None
    cover: Optional[str] = None
    poster: Optional[str] = None
    posters: Optional[List[Dict[str, Any]]] = None
    hikka_url: Optional[str] = None
    hikka_poster: Optional[str] = None


class CreateReleaseRequest(BaseModel):
    title: str = Field(..., min_length=1)
    status: Optional[str] = "В процесі"
    episodes: Optional[str] = None
    episodes_sub: Optional[str] = None
    dub_info: Optional[List[str]] = None
    sub_info: Optional[List[str]] = None
    were_watch: Optional[List[Dict[str, Any]]] = None
    torrent_links: Optional[List[Dict[str, Any]]] = None
    fexlink: Optional[str] = None
    sitelink: Optional[str] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    dropped_date: Optional[str] = None
    problems: Optional[List[str]] = None
    title_id: Optional[int] = None
    title_ids: Optional[List[int]] = None
    team_ids: Optional[List[int]] = None
    collab_team_ids: Optional[List[int]] = None
    is_collab: bool = False
    voice_people_ids: Optional[List[int]] = None
    translate_people_ids: Optional[List[int]] = None
    voice_guest_team_ids: Optional[Dict[str, Optional[int]]] = None
    translate_guest_team_ids: Optional[Dict[str, Optional[int]]] = None
    people_guest_teams: Optional[Dict[str, Optional[int]]] = None
    voice_extra_info: Optional[Dict[str, Optional[str]]] = None
    translate_extra_info: Optional[Dict[str, Optional[str]]] = None
    people_extra_info: Optional[Dict[str, Optional[str]]] = None
    poster: Optional[str] = None
    poster_id: Optional[int] = None
    subtitles_release_id: Optional[int] = None
    absorption_role: Optional[str] = "none"
    absorbed_release_ids: Optional[List[int]] = None
    restored_by_release_id: Optional[int] = None
    absorption_link_type: Optional[str] = "absorption"
    absorption_comment: Optional[str] = None
    version_name: Optional[str] = None
    is_primary_version: bool = True
    team_custom_names: Optional[Dict[str, Optional[str]]] = None
    other_participants: Optional[List[Dict[str, Any]]] = None


class TeamFormerNameItem(BaseModel):
    name: str = Field(..., min_length=1)
    renamed_at: str  # YYYY-MM-DD
    logo: Optional[str] = None


class TeamRelationInputItem(BaseModel):
    id: Optional[int] = None
    related_team_id: int
    relation_type: str = "spin_off"  # spin_off, split, successor, merge
    relation_date: Optional[str] = None  # YYYY-MM-DD
    description: Optional[str] = None


class CreateTeamRequest(BaseModel):
    name: str = Field(..., min_length=1)
    altname: Optional[List[str]] = None
    cover: Optional[str] = None
    logo: Optional[str] = None
    founded: Optional[str] = None
    stopped_at: Optional[str] = None
    type_team: Optional[List[str]] = None
    type_activity: Optional[List[str]] = None
    status: Optional[str] = "Активна"
    site: Optional[str] = None
    anitube: Optional[str] = None
    youtube: Optional[str] = None
    insta: Optional[str] = None
    tiktok: Optional[str] = None
    tg: Optional[str] = None
    tg_video: Optional[str] = None
    member_ids: Optional[List[int]] = None
    former_member_ids: Optional[List[int]] = None
    former_names: Optional[List[TeamFormerNameItem]] = None
    parent_relations: Optional[List[TeamRelationInputItem]] = None
    child_relations: Optional[List[TeamRelationInputItem]] = None


class UpdateTeamRequest(BaseModel):
    name: Optional[str] = None
    altname: Optional[List[str]] = None
    cover: Optional[str] = None
    logo: Optional[str] = None
    founded: Optional[str] = None
    stopped_at: Optional[str] = None
    type_team: Optional[List[str]] = None
    type_activity: Optional[List[str]] = None
    status: Optional[str] = None
    site: Optional[str] = None
    anitube: Optional[str] = None
    youtube: Optional[str] = None
    insta: Optional[str] = None
    tiktok: Optional[str] = None
    tg: Optional[str] = None
    tg_video: Optional[str] = None
    member_ids: Optional[List[int]] = None
    former_member_ids: Optional[List[int]] = None
    former_names: Optional[List[TeamFormerNameItem]] = None
    parent_relations: Optional[List[TeamRelationInputItem]] = None
    child_relations: Optional[List[TeamRelationInputItem]] = None


class CreatePersonRequest(BaseModel):
    name: str = Field(..., min_length=1)
    real_name: Optional[str] = None
    synonyms: Optional[List[str]] = None
    roles: Optional[List[str]] = None
    birth_date: Optional[str] = None
    avatar: Optional[str] = None
    cover: Optional[str] = None
    tg: Optional[str] = None
    tg_channel: Optional[str] = None
    youtube: Optional[str] = None
    tiktok: Optional[str] = None
    instagram: Optional[str] = None
    service_status: Optional[str] = None
    fallen_date: Optional[str] = None
    service_note: Optional[str] = None
    team_ids: Optional[List[int]] = None
    former_team_ids: Optional[List[int]] = None


class UpdatePersonRequest(BaseModel):
    name: Optional[str] = None
    real_name: Optional[str] = None
    synonyms: Optional[List[str]] = None
    roles: Optional[List[str]] = None
    birth_date: Optional[str] = None
    avatar: Optional[str] = None
    cover: Optional[str] = None
    tg: Optional[str] = None
    tg_channel: Optional[str] = None
    youtube: Optional[str] = None
    tiktok: Optional[str] = None
    instagram: Optional[str] = None
    service_status: Optional[str] = None
    fallen_date: Optional[str] = None
    service_note: Optional[str] = None
    team_ids: Optional[List[int]] = None
    former_team_ids: Optional[List[int]] = None


class AddRelationRequest(BaseModel):
    related_title_id: int
    relation_type: str = "related"


class SetFranchiseRequest(BaseModel):
    franchise_id: Optional[int] = None


class SyncFranchiseRelationsRequest(BaseModel):
    franchise_id: Optional[int] = None


class AddTitlesToFranchiseRequest(BaseModel):
    title_ids: List[int]


class CreateFranchiseAdminRequest(BaseModel):
    name: str = Field(..., min_length=1)
    altname: Optional[List[str]] = None
    hikka_slug: Optional[str] = None
    description: Optional[str] = None


class UpdateFranchiseAdminRequest(BaseModel):
    name: Optional[str] = None
    altname: Optional[List[str]] = None
    hikka_slug: Optional[str] = None
    description: Optional[str] = None


class MergeFranchisesRequest(BaseModel):
    target_franchise_id: int = Field(..., ge=1)


class ApplyHikkaRelationsRequest(BaseModel):
    matched_title_ids: List[int]
    relation_type: str = "related"
    relations_map: Optional[Dict[str, str]] = None
    franchise_id: Optional[int] = None








# ══════════════════════════════════════════════════════
# ENDPOINTS: AUTHENTICATION
# ══════════════════════════════════════════════════════
@router.post("/login", response_model=AdminLoginResponse)
def admin_login(request: Request, payload: AdminLoginRequest):
    """Verifies password from .env and issues expiring signed admin token."""
    if not is_admin_configured():
        raise HTTPException(
            status_code=503,
            detail="Адмін-доступ не налаштований на сервері",
        )
    client_ip = request.client.host if request.client else "unknown"
    check_login_rate_limit(client_ip)
    if not hmac.compare_digest(payload.password, settings.ADMIN_PASSWORD):
        record_login_failure(client_ip)
        raise HTTPException(
            status_code=401, detail="Невірний пароль адміністратора"
        )
    clear_login_failures(client_ip)
    return AdminLoginResponse(token=generate_admin_token())


@router.get("/verify")
def admin_verify(is_admin: bool = Depends(require_admin)):
    """Verifies whether client-stored token is still valid."""
    return {"valid": True, "message": "Токен адміністратора дійсний"}


# ══════════════════════════════════════════════════════
# ENDPOINTS: HIKKA PARSER
# ══════════════════════════════════════════════════════
@router.get("/parse-hikka")
def parse_hikka_anime(
    url: str = Query(..., min_length=1, description="URL на сторінку аніме на hikka.io або slug"),
    is_admin: bool = Depends(require_admin),
):
    """Fetches metadata from Hikka.io API and returns structured fields for form preview/autofill."""
    slug = HikkaService.extract_slug(url)
    if not slug:
        raise HTTPException(status_code=400, detail="Некоректне посилання або slug Hikka")

    data = HikkaService.fetch_anime_by_slug(slug)
    if not data:
        raise HTTPException(
            status_code=404,
            detail=f"Не вдалося отримати дані з Hikka для тайтлу '{slug}'. Перевірте посилання.",
        )

    # Check if anime already exists in VOC-ALL catalog
    existing_anime = AdminRepository.find_existing_anime(
        slug=slug,
        mal_id=data.get("mal_id"),
        title=data.get("title"),
        romaji=data.get("romaji"),
    )

    data["existing"] = existing_anime
    if url.startswith("http://") or url.startswith("https://"):
        data["hikka_url"] = url
    else:
        data["hikka_url"] = f"https://hikka.io/anime/{slug}"
    if "genre" not in data:
        data["genre"] = None

    return data



# ══════════════════════════════════════════════════════
# ENDPOINTS: CONTENT CREATION & UPDATES
# ══════════════════════════════════════════════════════
@router.post("/anime")
def create_anime_title(
    payload: CreateAnimeRequest,
    is_admin: bool = Depends(require_admin),
):
    """Creates a new anime title record."""
    try:
        result = AdminRepository.create_anime(payload.model_dump())
        return {
            "success": True,
            "message": "Аніме успішно створено",
            "anime": result,
        }
    except Exception:
        logger.exception("Помилка створення аніме")
        raise HTTPException(
            status_code=500, detail="Помилка створення аніме. Деталі записано в лог сервера."
        )


@router.put("/anime/{anime_id}")
def update_anime_title(
    anime_id: int,
    payload: CreateAnimeRequest,
    is_admin: bool = Depends(require_admin),
):
    """Updates an existing anime title record."""
    try:
        result = AdminRepository.update_anime(anime_id, payload.model_dump())
        if not result:
            raise HTTPException(status_code=404, detail="Аніме не знайдено")
        return {
            "success": True,
            "message": "Аніме успішно оновлено",
            "anime": result,
        }
    except HTTPException:
        raise
    except Exception:
        logger.exception("Помилка оновлення аніме #%s", anime_id)
        raise HTTPException(
            status_code=500, detail="Помилка оновлення аніме. Деталі записано в лог сервера."
        )


@router.post("/releases")

def create_anime_release(
    payload: CreateReleaseRequest,
    is_admin: bool = Depends(require_admin),
):
    """Creates a new release and establishes relations with title and teams."""
    try:
        data = payload.model_dump()
        title_id = data.pop("title_id", None)
        title_ids = data.pop("title_ids", None)
        team_ids = data.pop("team_ids", None)
        collab_team_ids = data.pop("collab_team_ids", None)
        is_collab = data.pop("is_collab", False)
        voice_people_ids = data.pop("voice_people_ids", None)
        translate_people_ids = data.pop("translate_people_ids", None)
        voice_guest_team_ids = data.pop("voice_guest_team_ids", None)
        translate_guest_team_ids = data.pop("translate_guest_team_ids", None)
        people_guest_teams = data.pop("people_guest_teams", None)
        voice_extra_info = data.pop("voice_extra_info", None)
        translate_extra_info = data.pop("translate_extra_info", None)
        people_extra_info = data.pop("people_extra_info", None)
        team_custom_names = data.pop("team_custom_names", None)
        subtitles_release_id = data.pop("subtitles_release_id", None)
        absorption_role = data.pop("absorption_role", None)
        absorbed_release_ids = data.pop("absorbed_release_ids", None)
        restored_by_release_id = data.pop("restored_by_release_id", None)
        absorption_link_type = data.pop("absorption_link_type", "absorption")
        absorption_comment = data.pop("absorption_comment", None)
        other_participants = data.pop("other_participants", None)

        result = AdminRepository.create_release(
            data=data,
            title_id=title_id,
            title_ids=title_ids,
            team_ids=team_ids,
            collab_team_ids=collab_team_ids,
            is_collab=is_collab,
            voice_people_ids=voice_people_ids,
            translate_people_ids=translate_people_ids,
            voice_guest_team_ids=voice_guest_team_ids,
            translate_guest_team_ids=translate_guest_team_ids,
            people_guest_teams=people_guest_teams,
            voice_extra_info=voice_extra_info,
            translate_extra_info=translate_extra_info,
            people_extra_info=people_extra_info,
            team_custom_names=team_custom_names,
            subtitles_release_id=subtitles_release_id,
            absorption_role=absorption_role,
            absorbed_release_ids=absorbed_release_ids,
            restored_by_release_id=restored_by_release_id,
            absorption_link_type=absorption_link_type,
            absorption_comment=absorption_comment,
            other_participants=other_participants,
        )
        return {
            "success": True,
            "message": "Реліз успішно створено",
            "release": result,
        }
    except Exception:
        logger.exception("Помилка створення релізу")
        raise HTTPException(
            status_code=500, detail="Помилка створення релізу. Деталі записано в лог сервера."
        )


@router.put("/releases/{release_id}")
def update_anime_release(
    release_id: int,
    payload: CreateReleaseRequest,
    is_admin: bool = Depends(require_admin),
):
    """Updates an existing release record and its relations."""
    try:
        data = payload.model_dump()
        title_id = data.pop("title_id", None)
        title_ids = data.pop("title_ids", None)
        team_ids = data.pop("team_ids", None)
        collab_team_ids = data.pop("collab_team_ids", None)
        is_collab = data.pop("is_collab", False)
        voice_people_ids = data.pop("voice_people_ids", None)
        translate_people_ids = data.pop("translate_people_ids", None)
        voice_guest_team_ids = data.pop("voice_guest_team_ids", None)
        translate_guest_team_ids = data.pop("translate_guest_team_ids", None)
        people_guest_teams = data.pop("people_guest_teams", None)
        voice_extra_info = data.pop("voice_extra_info", None)
        translate_extra_info = data.pop("translate_extra_info", None)
        people_extra_info = data.pop("people_extra_info", None)
        team_custom_names = data.pop("team_custom_names", None)
        subtitles_release_id = data.pop("subtitles_release_id", None)
        absorption_role = data.pop("absorption_role", None)
        absorbed_release_ids = data.pop("absorbed_release_ids", None)
        restored_by_release_id = data.pop("restored_by_release_id", None)
        absorption_link_type = data.pop("absorption_link_type", "absorption")
        absorption_comment = data.pop("absorption_comment", None)
        other_participants = data.pop("other_participants", None)

        result = AdminRepository.update_release(
            release_id=release_id,
            data=data,
            title_id=title_id,
            title_ids=title_ids,
            team_ids=team_ids,
            collab_team_ids=collab_team_ids,
            is_collab=is_collab,
            voice_people_ids=voice_people_ids,
            translate_people_ids=translate_people_ids,
            voice_guest_team_ids=voice_guest_team_ids,
            translate_guest_team_ids=translate_guest_team_ids,
            people_guest_teams=people_guest_teams,
            voice_extra_info=voice_extra_info,
            translate_extra_info=translate_extra_info,
            people_extra_info=people_extra_info,
            team_custom_names=team_custom_names,
            subtitles_release_id=subtitles_release_id,
            absorption_role=absorption_role,
            absorbed_release_ids=absorbed_release_ids,
            restored_by_release_id=restored_by_release_id,
            absorption_link_type=absorption_link_type,
            absorption_comment=absorption_comment,
            other_participants=other_participants,
        )
        if not result:
            raise HTTPException(status_code=404, detail="Реліз не знайдено")
        return {
            "success": True,
            "message": "Реліз успішно оновлено",
            "release": result,
        }
    except HTTPException:
        raise
    except Exception:
        logger.exception("Помилка оновлення релізу #%s", release_id)
        raise HTTPException(
            status_code=500, detail="Помилка оновлення релізу. Деталі записано в лог сервера."
        )


class IncrementEpisodeRequest(BaseModel):
    field: Optional[str] = Field(None, pattern="^(episodes|episodes_sub)$")


@router.post("/releases/{release_id}/increment-episode")
def increment_release_episode(
    release_id: int,
    payload: IncrementEpisodeRequest = IncrementEpisodeRequest(),
    is_admin: bool = Depends(require_admin),
):
    """Increments release episodes (or episodes_sub) by +1 and auto-completes status when reaching title total."""
    try:
        result = AdminReleaseRepository.increment_release_episode(
            release_id=release_id,
            target_field=payload.field,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception:
        logger.exception("Помилка швидкого інкременту епізоду релізу #%s", release_id)
        raise HTTPException(
            status_code=500,
            detail="Помилка оновлення епізоду релізу. Деталі записано в лог сервера.",
        )

    if not result:
        raise HTTPException(status_code=404, detail="Реліз не знайдено")

    return {
        "success": True,
        **result,
    }


@router.post("/releases/table", response_model=ReleaseTableResponse)
def get_releases_table_endpoint(
    payload: ReleaseTableQueryRequest,
    is_admin: bool = Depends(require_admin),
):
    """Returns paginated and dynamically filtered releases for the Notion-like admin table view."""
    try:
        filters_list = [f.model_dump() for f in payload.filters]
        items, total, summaries = AdminReleaseRepository.get_releases_table(
            page=payload.page,
            limit=payload.limit,
            sort_field=payload.sort_field,
            sort_order=payload.sort_order,
            search=payload.search,
            filters=filters_list,
        )
        if payload.limit and payload.limit > 0:
            total_pages = (total + payload.limit - 1) // payload.limit if total > 0 else 1
            has_next = (payload.page or 1) < total_pages
            has_prev = (payload.page or 1) > 1
        else:
            total_pages = 1
            has_next = False
            has_prev = False

        return ReleaseTableResponse(
            items=items,
            meta=ReleaseTablePaginationMeta(
                page=payload.page or 1,
                limit=payload.limit,
                total=total,
                total_pages=total_pages,
                has_next=has_next,
                has_prev=has_prev,
            ),
            summaries=summaries,
        )
    except Exception:
        logger.exception("Помилка завантаження таблиці релізів")
        raise HTTPException(
            status_code=500, detail="Помилка завантаження таблиці релізів. Деталі записано в лог сервера."
        )


@router.get("/releases/table/meta")
def get_releases_table_meta_endpoint(
    is_admin: bool = Depends(require_admin),
):
    """Returns available teams, tags, and statuses for filter dropdowns."""
    try:
        return AdminReleaseRepository.get_table_meta()
    except Exception:
        logger.exception("Помилка завантаження метаданих таблиці")
        raise HTTPException(
            status_code=500, detail="Помилка завантаження метаданих таблиці. Деталі записано в лог сервера."
        )


@router.post("/teams")
def create_team_record(
    payload: CreateTeamRequest,
    is_admin: bool = Depends(require_admin),
):
    """Creates a new team record."""
    try:
        result = AdminRepository.create_team(payload.model_dump())
        return {
            "success": True,
            "message": "Команду успішно створено",
            "team": result,
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        logger.exception("Помилка створення команди")
        raise HTTPException(
            status_code=500, detail="Помилка створення команди. Деталі записано в лог сервера."
        )


@router.put("/teams/{team_id}")
def update_team_record(
    team_id: int,
    payload: UpdateTeamRequest,
    is_admin: bool = Depends(require_admin),
):
    """Updates an existing team record."""
    try:
        result = AdminRepository.update_team(team_id, payload.model_dump(exclude_unset=True))
        if not result:
            raise HTTPException(status_code=404, detail="Команду не знайдено")
        return {
            "success": True,
            "message": "Дані команди успішно оновлено",
            "team": result,
        }
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        logger.exception("Помилка оновлення команди #%s", team_id)
        raise HTTPException(
            status_code=500, detail="Помилка оновлення команди. Деталі записано в лог сервера."
        )


@router.post("/people")
def create_person_record(
    payload: CreatePersonRequest,
    is_admin: bool = Depends(require_admin),
):
    """Creates a new person record."""
    try:
        result = AdminRepository.create_person(payload.model_dump())
        return {
            "success": True,
            "message": "Людину успішно додано",
            "person": result,
        }
    except Exception:
        logger.exception("Помилка створення людини")
        raise HTTPException(
            status_code=500, detail="Помилка створення людини. Деталі записано в лог сервера."
        )


@router.put("/people/{person_id}")
def update_person_record(
    person_id: int,
    payload: UpdatePersonRequest,
    is_admin: bool = Depends(require_admin),
):
    """Updates an existing person record."""
    try:
        result = AdminRepository.update_person(person_id, payload.model_dump(exclude_unset=True))
        if not result:
            raise HTTPException(status_code=404, detail="Людину не знайдено")
        return {
            "success": True,
            "message": "Дані людини успішно оновлено",
            "person": result,
        }
    except HTTPException:
        raise
    except Exception:
        logger.exception("Помилка оновлення даних людини #%s", person_id)
        raise HTTPException(
            status_code=500, detail="Помилка оновлення даних людини. Деталі записано в лог сервера."
        )


@router.post("/upload-image")
async def upload_admin_image(
    file: UploadFile = File(...),
    folder: str = Form("people"),
    is_admin: bool = Depends(require_admin),
):
    """Завантаження зображення для людини або команди."""
    if not file.filename:
        raise HTTPException(status_code=400, detail="Файл не вибрано")

    ext = PurePath(file.filename).suffix.lower()
    if ext not in [".webp", ".png", ".jpg", ".jpeg", ".avif"]:
        raise HTTPException(
            status_code=400,
            detail="Непідтримуваний формат файлу. Дозволено: webp, png, jpg, jpeg, avif",
        )

    contents = await file.read()
    if len(contents) > 25 * 1024 * 1024:
        raise HTTPException(
            status_code=400, detail="Розмір файлу перевищує ліміт 25 МБ"
        )

    if not validate_image_bytes(contents, ext):
        raise HTTPException(
            status_code=400,
            detail="Файл пошкоджений або його вміст не відповідає формату зображення",
        )

    url = AdminRepository.save_uploaded_image(contents, file.filename, folder=folder)
    return {
        "success": True,
        "url": url,
        "filename": PurePath(url).name,
    }


# ══════════════════════════════════════════════════════
# ENDPOINTS: HIKKA SYNC & SEASONAL PARSER
# ══════════════════════════════════════════════════════

@router.get("/anime/active-titles")
def get_active_anime_titles(
    is_admin: bool = Depends(require_admin),
):
    """Повертає всі тайтли зі статусом ongoing або announced для пакетної синхронізації."""
    sql = """
        SELECT 
            id, notion_id, title, romaji, format, year, status,
            episodes, score_hikka, score_mal, hikka_url,
            COALESCE(poster, hikka_poster, cover) AS image,
            last_edited
        FROM anime_titles
        WHERE status IN ('ongoing', 'announced')
        ORDER BY 
            CASE status WHEN 'ongoing' THEN 1 WHEN 'announced' THEN 2 ELSE 3 END,
            title ASC;
    """
    with get_cursor() as cur:
        cur.execute(sql)
        items = cur.fetchall()
    return {"items": items, "total": len(items)}


@router.post("/anime/{anime_id}/sync-hikka")
def sync_single_anime_hikka(
    anime_id: int,
    is_admin: bool = Depends(require_admin),
):
    """Синхронізує окремий тайтл з Hikka API, оновлює БД та повертає зміни (диф)."""
    with get_cursor() as cur:
        cur.execute("SELECT * FROM anime_titles WHERE id = %s;", (anime_id,))
        current = cur.fetchone()

    if not current:
        raise HTTPException(status_code=404, detail="Аніме-тайтл не знайдено")

    hikka_url = current.get("hikka_url")
    if not hikka_url:
        raise HTTPException(status_code=400, detail="У цього тайтлу не вказано Hikka URL або slug")

    parsed = HikkaService.fetch_anime_by_slug(hikka_url)
    if not parsed:
        raise HTTPException(status_code=502, detail=f"Не вдалося отримати дані з Hikka API для '{hikka_url}'")

    merged_payload, changes = HikkaService.merge_and_diff(dict(current), parsed)
    updated = AdminRepository.update_anime(anime_id, merged_payload)

    return {
        "success": True,
        "anime": updated,
        "changes": changes,
        "message": f"Тайтл «{updated.get('title')}» успішно синхронізовано з Hikka"
    }


@router.get("/hikka/season")
def get_hikka_season_anime(
    year: int = Query(..., ge=1960, le=2035, description="Рік сезону"),
    season: str = Query(..., description="Сезон: winter, spring, summer, fall"),
    page: int = Query(1, ge=1),
    size: int = Query(100, ge=1, le=100),
    is_admin: bool = Depends(require_admin),
):
    """Отримує тайтли за рік і сезон з Hikka та зіставляє їх з базою VOC-ALL."""
    result = HikkaService.fetch_seasonal_anime(year=year, season=season, page=page, size=size)
    items = result.get("items") or []

    for it in items:
        existing = AdminRepository.find_existing_anime(
            slug=it.get("slug"),
            mal_id=it.get("mal_id"),
            title=it.get("title"),
            romaji=it.get("romaji"),
        )
        it["existing"] = existing

    return {
        "items": items,
        "total": len(items),
        "page": page,
        "pages": result.get("pages", 1),
        "year": year,
        "season": season,
    }


class BatchImportAnimeItem(BaseModel):
    title: str
    romaji: Optional[str] = None
    synonyms: Optional[List[str]] = None
    format: Optional[str] = None
    year: Optional[str] = None
    status: Optional[str] = "announced"
    season: Optional[str] = None
    source: Optional[str] = None
    duration: Optional[int] = None
    episodes: Optional[str] = None
    score_mal: Optional[float] = None
    score_hikka: Optional[float] = None
    mal_id: Optional[int] = None
    poster: Optional[str] = None
    hikka_poster: Optional[str] = None
    hikka_url: Optional[str] = None
    slug: Optional[str] = None


class BatchImportRequest(BaseModel):
    items: List[BatchImportAnimeItem]


@router.post("/hikka/batch-import")
def batch_import_hikka_anime(
    payload: BatchImportRequest,
    is_admin: bool = Depends(require_admin),
):
    """Пакетний імпорт нових сезонних тайтлів у базу даних."""
    created = []
    skipped = []

    for item in payload.items:
        data = item.model_dump()
        existing = AdminRepository.find_existing_anime(
            slug=data.get("slug"),
            mal_id=data.get("mal_id"),
            title=data.get("title"),
            romaji=data.get("romaji"),
        )
        if existing:
            skipped.append({"title": data.get("title"), "reason": f"Вже існує: ID #{existing['id']}"})
            continue

        try:
            res = AdminRepository.create_anime(data)
            created.append(res)
        except Exception:
            logger.exception("Помилка пакетного імпорту тайтлу %s", data.get("title"))
            skipped.append({"title": data.get("title"), "reason": "Помилка збереження у базу даних"})

    return {
        "success": True,
        "created_count": len(created),
        "skipped_count": len(skipped),
        "created": created,
        "skipped": skipped,
    }


class QuickParseHikkaRequest(BaseModel):
    slug: str
    parent_anime_id: Optional[int] = None
    relation_type: Optional[str] = "related"


@router.post("/hikka/quick-parse")
def quick_parse_hikka_anime(
    payload: QuickParseHikkaRequest,
    is_admin: bool = Depends(require_admin),
):
    """Швидкий парс та створення тайтлу з Hikka у базу даних із зв'язуванням з батьківським тайтлом."""
    clean_slug = HikkaService.extract_slug(payload.slug)
    if not clean_slug:
        raise HTTPException(status_code=400, detail="Некоректний slug або URL Hikka")

    # Перевіряємо, чи тайтл уже є в базі VOC-ALL
    existing = AdminRepository.find_existing_anime(slug=clean_slug)
    if existing:
        created_anime = existing
    else:
        hikka_data = HikkaService.fetch_anime_by_slug(clean_slug)
        if not hikka_data:
            raise HTTPException(
                status_code=404,
                detail=f"Не вдалося отримати дані з Hikka API для '{clean_slug}'",
            )
        existing_by_meta = AdminRepository.find_existing_anime(
            slug=clean_slug,
            mal_id=hikka_data.get("mal_id"),
            title=hikka_data.get("title"),
            romaji=hikka_data.get("romaji"),
        )
        if existing_by_meta:
            created_anime = existing_by_meta
        else:
            try:
                created_anime = AdminRepository.create_anime(hikka_data)
            except Exception:
                logger.exception("Помилка швидкого імпорту тайтлу з Hikka (%s)", clean_slug)
                raise HTTPException(
                    status_code=500,
                    detail="Помилка створення тайтлу в базі. Деталі записано в лог сервера.",
                )

    new_id = created_anime["id"]

    # Зв'язуємо з батьківським тайтлом і його франшизою
    if payload.parent_anime_id and payload.parent_anime_id != new_id:
        parent = AnimeRepository.get_by_id(payload.parent_anime_id)
        if parent:
            rel_type = payload.relation_type or "related"
            AnimeRepository.add_relation(
                payload.parent_anime_id,
                new_id,
                relation_type=rel_type,
                auto_link_cluster=True,
            )

            cluster_ids = AnimeRepository.link_connected_cluster([payload.parent_anime_id, new_id])

            # Upgrade any generic 'related' transitive cluster edges using Hikka's franchise graph
            seed_slug_for_graph = clean_slug or (
                parent.get("hikka_slug")
                or (HikkaService.extract_slug(parent["hikka_url"]) if parent.get("hikka_url") else None)
            )
            _upgrade_cluster_relation_types_from_hikka(cluster_ids, seed_slug_for_graph)

            parent_f = parent.get("franchise")
            franchise_id_to_use = parent_f.get("id") if parent_f else None

            if not franchise_id_to_use:
                for cid in cluster_ids:
                    cf = FranchiseRepository.get_title_franchise(cid)
                    if cf and cf.get("id"):
                        franchise_id_to_use = cf["id"]
                        break

            if franchise_id_to_use:
                FranchiseRepository.set_title_franchise(new_id, franchise_id_to_use)

    return {
        "success": True,
        "anime": created_anime,
        "message": f"Тайтл '{created_anime.get('title')}' успішно додано до каталогу",
    }


# ══════════════════════════════════════════════════════
# ENDPOINTS: ANIME RELATIONS & FRANCHISES
# ══════════════════════════════════════════════════════

@router.post("/anime/{anime_id}/relations")
def add_anime_relation(
    anime_id: int,
    payload: AddRelationRequest,
    is_admin: bool = Depends(require_admin),
):
    """Adds a direct relation between two anime titles."""
    if anime_id == payload.related_title_id:
        raise HTTPException(status_code=400, detail="Тайтл не може бути пов'язаний сам із собою")

    title = AnimeRepository.get_by_id(anime_id)
    if not title:
        raise HTTPException(status_code=404, detail="Тайтл не знайдено")

    related_title = AnimeRepository.get_by_id(payload.related_title_id)
    if not related_title:
        raise HTTPException(status_code=404, detail="Пов'язаний тайтл не знайдено")

    AnimeRepository.add_relation(anime_id, payload.related_title_id, payload.relation_type)

    updated_title = AnimeRepository.get_by_id(anime_id)
    return {
        "success": True,
        "message": f"Зв'язок '{payload.relation_type}' успішно збережено",
        "relations": updated_title.get("relations", []),
    }


@router.delete("/anime/{anime_id}/relations/{related_title_id}")
def remove_anime_relation(
    anime_id: int,
    related_title_id: int,
    is_admin: bool = Depends(require_admin),
):
    """Removes a direct relation between two anime titles."""
    AnimeRepository.remove_relation(anime_id, related_title_id)
    updated_title = AnimeRepository.get_by_id(anime_id)
    return {
        "success": True,
        "message": "Зв'язок успішно видалено",
        "relations": updated_title.get("relations", []) if updated_title else [],
    }


@router.post("/anime/{anime_id}/releases/{release_id}")
def link_release_to_anime(
    anime_id: int,
    release_id: int,
    is_admin: bool = Depends(require_admin),
):
    """Links an existing release to an anime title."""
    try:
        AdminRepository.link_release_to_title(anime_id, release_id)
        return {
            "success": True,
            "message": "Реліз успішно прив'язано до тайтлу",
        }
    except Exception:
        logger.exception("Помилка прив'язки релізу #%s до аніме #%s", release_id, anime_id)
        raise HTTPException(
            status_code=500, detail="Помилка прив'язки релізу. Деталі записано в лог сервера."
        )


@router.delete("/anime/{anime_id}/releases/{release_id}")
def unlink_release_from_anime(
    anime_id: int,
    release_id: int,
    is_admin: bool = Depends(require_admin),
):
    """Unlinks a release from an anime title."""
    try:
        AdminRepository.unlink_release_from_title(anime_id, release_id)
        return {
            "success": True,
            "message": "Реліз успішно відв'язано від тайтлу",
        }
    except Exception:
        logger.exception("Помилка відв'язки релізу #%s від аніме #%s", release_id, anime_id)
        raise HTTPException(
            status_code=500, detail="Помилка відв'язки релізу. Деталі записано в лог сервера."
        )


@router.put("/anime/{anime_id}/franchise")
def set_anime_franchise(
    anime_id: int,
    payload: SetFranchiseRequest,
    is_admin: bool = Depends(require_admin),
):
    """Links or unlinks an anime title to a franchise."""
    title = AnimeRepository.get_by_id(anime_id)
    if not title:
        raise HTTPException(status_code=404, detail="Тайтл не знайдено")

    if payload.franchise_id is not None:
        franchise = FranchiseRepository.get_by_id(payload.franchise_id)
        if not franchise:
            raise HTTPException(status_code=404, detail="Франшизу не знайдено")

    FranchiseRepository.set_title_franchise(anime_id, payload.franchise_id)
    updated_title = AnimeRepository.get_by_id(anime_id)
    return {
        "success": True,
        "message": "Франшизу тайтлу оновлено",
        "franchise": updated_title.get("franchise"),
    }


@router.post("/franchises")
def create_franchise(
    payload: CreateFranchiseAdminRequest,
    is_admin: bool = Depends(require_admin),
):
    """Creates a new franchise."""
    try:
        created = FranchiseRepository.create_franchise(payload.model_dump())
        return {
            "success": True,
            "message": "Франшизу успішно створено",
            "franchise": created,
        }
    except Exception:
        logger.exception("Помилка створення франшизи")
        raise HTTPException(
            status_code=500,
            detail="Помилка створення франшизи. Деталі записано в лог сервера.",
        )


@router.put("/franchises/{franchise_id}")
def update_franchise(
    franchise_id: int,
    payload: UpdateFranchiseAdminRequest,
    is_admin: bool = Depends(require_admin),
):
    """Updates an existing franchise."""
    updated = FranchiseRepository.update_franchise(
        franchise_id, payload.model_dump(exclude_unset=True)
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Франшизу не знайдено")
    return {
        "success": True,
        "message": "Франшизу успішно оновлено",
        "franchise": updated,
    }


@router.delete("/franchises/{franchise_id}")
def delete_franchise(
    franchise_id: int,
    is_admin: bool = Depends(require_admin),
):
    """Deletes a franchise (does not delete associated titles)."""
    success = FranchiseRepository.delete_franchise(franchise_id)
    if not success:
        raise HTTPException(status_code=404, detail="Франшизу не знайдено")
    return {
        "success": True,
        "message": "Франшизу успішно видалено",
    }


@router.post("/franchises/{franchise_id}/merge")
def merge_franchises(
    franchise_id: int,
    payload: MergeFranchisesRequest,
    is_admin: bool = Depends(require_admin),
):
    """Merges source franchise_id into target_franchise_id and removes source."""
    try:
        merged = FranchiseRepository.merge_franchises(franchise_id, payload.target_franchise_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not merged:
        raise HTTPException(status_code=404, detail="Одну або обидві франшизи не знайдено")
    return {
        "success": True,
        "message": f"Франшизу об'єднано з «{merged['name']}»",
        "franchise": merged,
    }


@router.post("/anime/{anime_id}/franchise/sync-relations")
def sync_anime_franchise_relations(
    anime_id: int,
    payload: SyncFranchiseRelationsRequest = SyncFranchiseRelationsRequest(),
    is_admin: bool = Depends(require_admin),
):
    """Adds all relations connected to anime_id to its franchise (or payload.franchise_id)."""
    title = AnimeRepository.get_by_id(anime_id)
    if not title:
        raise HTTPException(status_code=404, detail="Тайтл не знайдено")

    target_franchise_id = payload.franchise_id
    if not target_franchise_id:
        f = title.get("franchise")
        if f:
            target_franchise_id = f["id"]
        else:
            raise HTTPException(status_code=400, detail="Тайтл не має прив'язаної франшизи")

    # Ensure anime itself is linked
    FranchiseRepository.set_title_franchise(anime_id, target_franchise_id)
    linked_ids = FranchiseRepository.link_anime_relations_to_franchise(anime_id, target_franchise_id)
    updated_title = AnimeRepository.get_by_id(anime_id)
    franchise_data = FranchiseRepository.get_by_id(target_franchise_id)

    return {
        "success": True,
        "message": f"Успішно прив'язано {len(linked_ids)} тайтлів до франшизи",
        "franchise_id": target_franchise_id,
        "linked_title_ids": linked_ids,
        "franchise": franchise_data,
        "title_franchise": updated_title.get("franchise"),
    }


@router.post("/franchises/{franchise_id}/add-titles")
def add_titles_to_franchise(
    franchise_id: int,
    payload: AddTitlesToFranchiseRequest,
    is_admin: bool = Depends(require_admin),
):
    """Adds arbitrary titles by ID to the specified franchise."""
    franchise = FranchiseRepository.get_by_id(franchise_id)
    if not franchise:
        raise HTTPException(status_code=404, detail="Франшизу не знайдено")

    count = FranchiseRepository.add_titles_to_franchise(franchise_id, payload.title_ids)
    franchise_data = FranchiseRepository.get_by_id(franchise_id)
    return {
        "success": True,
        "message": f"Додано {count} тайтлів до франшизи",
        "franchise": franchise_data,
    }


def _resolve_title_hikka_slug(title: Dict[str, Any]) -> Optional[str]:
    slug = title.get("hikka_slug")
    if not slug and title.get("hikka_url"):
        slug = HikkaService.extract_slug(title["hikka_url"])
    return slug


def _upgrade_cluster_relation_types_from_hikka(
    cluster_ids: List[int],
    seed_slug: Optional[str],
) -> Tuple[int, Dict[Tuple[int, int], str]]:
    """
    Resolves pairwise relation types for cluster_ids using Hikka's franchise graph
    and upgrades existing generic 'related' edges in anime_title_relations.
    Returns (updated_count, resolved_edge_types).
    """
    if not seed_slug or len(cluster_ids) < 2:
        return 0, {}

    graph = HikkaService.fetch_anime_franchise_graph(seed_slug)
    if not graph or not graph.get("pair_types"):
        return 0, {}

    raw_data = graph.get("raw") or {}
    pair_types = graph["pair_types"]
    brief_rows = AnimeRepository.get_brief_rows_by_ids(cluster_ids)
    id_to_slug = HikkaService.match_titles_to_franchise_graph(brief_rows, raw_data)

    edge_types: Dict[Tuple[int, int], str] = {}
    for u_id, u_slug in id_to_slug.items():
        for v_id, v_slug in id_to_slug.items():
            if u_id == v_id:
                continue
            rtype = pair_types.get((u_slug, v_slug))
            if rtype and rtype != "related":
                edge_types[(u_id, v_id)] = rtype

    updated = AnimeRepository.upgrade_related_edge_types(edge_types)
    return updated, edge_types


@router.get("/anime/{anime_id}/hikka-relations")
def preview_hikka_relations(
    anime_id: int,
    slug: Optional[str] = Query(None, max_length=255),
    is_admin: bool = Depends(require_admin),
):
    """Fetches relations from Hikka API for a title, matches against local DB, and returns preview."""
    title = AnimeRepository.get_by_id(anime_id)
    if not title:
        raise HTTPException(status_code=404, detail="Тайтл не знайдено")

    resolved_slug = title.get("hikka_slug")
    if not resolved_slug and title.get("hikka_url"):
        resolved_slug = HikkaService.extract_slug(title["hikka_url"])
    if not resolved_slug and slug:
        resolved_slug = HikkaService.extract_slug(slug)

    if not resolved_slug:
        raise HTTPException(
            status_code=400,
            detail=f"Тайтл '{title['title']}' не має Hikka URL чи слага для пошуку франшизи",
        )

    franchise_items = HikkaService.fetch_anime_franchise(resolved_slug)
    if franchise_items is None:
        raise HTTPException(
            status_code=502,
            detail="Не вдалося отримати дані франшизи з Hikka API (таймаут або сервіс недоступний)",
        )

    # Existing relations and franchise for this title
    existing_rels_map = {r["id"]: (r.get("relation_type") or "related") for r in (title.get("relations") or [])}
    existing_rel_ids = set(existing_rels_map.keys())
    current_franchise = title.get("franchise")
    current_f_id = current_franchise["id"] if current_franchise else None

    # Search local DB for all items in franchise in batched queries (avoiding N+1)
    results = []
    slugs = [it.get("slug") for it in franchise_items if it.get("slug")]
    mal_ids = [int(it["mal_id"]) for it in franchise_items if it.get("mal_id") is not None]
    lower_names = list({
        name.strip().lower()
        for it in franchise_items
        for name in (it.get("title"), it.get("romaji"))
        if isinstance(name, str) and name.strip()
    })

    by_slug: Dict[str, Dict[str, Any]] = {}
    by_mal_id: Dict[int, Dict[str, Any]] = {}
    by_lower_name: Dict[str, Dict[str, Any]] = {}
    franchise_by_title_id: Dict[int, int] = {}

    with get_cursor() as cur:
        cols = "id, title, romaji, year, format, poster, hikka_poster, mal_id, hikka_slug"
        if slugs:
            cur.execute(
                f"SELECT {cols} FROM anime_titles WHERE hikka_slug = ANY(%s);",
                (slugs,),
            )
            for row in cur.fetchall():
                if row.get("hikka_slug"):
                    by_slug[row["hikka_slug"]] = row

        if mal_ids:
            cur.execute(
                f"SELECT {cols} FROM anime_titles WHERE mal_id = ANY(%s);",
                (mal_ids,),
            )
            for row in cur.fetchall():
                if row.get("mal_id") is not None:
                    by_mal_id[int(row["mal_id"])] = row

        if lower_names:
            cur.execute(
                f"""
                SELECT {cols}
                FROM anime_titles
                WHERE LOWER(title) = ANY(%s) OR LOWER(romaji) = ANY(%s);
                """,
                (lower_names, lower_names),
            )
            for row in cur.fetchall():
                if row.get("title"):
                    by_lower_name.setdefault(row["title"].strip().lower(), row)
                if row.get("romaji"):
                    by_lower_name.setdefault(row["romaji"].strip().lower(), row)

        matched_ids = list({
            row["id"]
            for row in list(by_slug.values()) + list(by_mal_id.values()) + list(by_lower_name.values())
        })
        if matched_ids:
            cur.execute(
                "SELECT title_id, franchise_id FROM anime_franchises WHERE title_id = ANY(%s);",
                (matched_ids,),
            )
            for row in cur.fetchall():
                franchise_by_title_id.setdefault(row["title_id"], row["franchise_id"])

    for item in franchise_items:
        i_slug = item.get("slug")
        i_mal_id = item.get("mal_id")
        i_title = item.get("title")
        i_romaji = item.get("romaji")

        db_match = None
        if i_slug and i_slug in by_slug:
            db_match = by_slug[i_slug]
        if not db_match and i_mal_id is not None and int(i_mal_id) in by_mal_id:
            db_match = by_mal_id[int(i_mal_id)]
        if not db_match and i_title:
            db_match = by_lower_name.get(i_title.strip().lower())
            if not db_match and i_romaji:
                db_match = by_lower_name.get(i_romaji.strip().lower())
        if not db_match and i_slug and resolved_slug and i_slug == resolved_slug:
            db_match = {
                "id": title["id"],
                "title": title["title"],
                "romaji": title.get("romaji"),
                "year": title.get("year"),
                "format": title.get("format"),
                "poster": title.get("poster"),
                "hikka_poster": title.get("hikka_poster"),
                "mal_id": title.get("mal_id"),
                "hikka_slug": resolved_slug,
            }

        hikka_rel_type = item.get("relation_type") or "related"
        resolved_rel_type = hikka_rel_type
        existing_type = existing_rels_map.get(db_match["id"]) if db_match else None
        if existing_type and existing_type != "related":
            resolved_rel_type = existing_type
        needs_type_update = bool(existing_type == "related" and resolved_rel_type != "related")

        if db_match:
            p_url = db_match.get("poster") or db_match.get("hikka_poster") or item.get("poster")
            if p_url and not p_url.startswith("http") and not p_url.startswith("/"):
                p_url = f"/images/{p_url}"

            matched_f_id = franchise_by_title_id.get(db_match["id"])

            results.append({
                "is_in_db": True,
                "db_id": db_match["id"],
                "title": db_match["title"],
                "romaji": db_match["romaji"],
                "year": db_match["year"] or item.get("year"),
                "format": db_match["format"] or item.get("format"),
                "poster": p_url,
                "slug": i_slug,
                "hikka_url": item.get("hikka_url") or (f"https://hikka.io/anime/{i_slug}" if i_slug else None),
                "is_current": db_match["id"] == anime_id,
                "is_already_related": db_match["id"] in existing_rel_ids,
                "existing_relation_type": existing_type,
                "needs_type_update": needs_type_update,
                "relation_type": resolved_rel_type,
                "franchise_id": matched_f_id,
                "is_in_same_franchise": (current_f_id is not None and matched_f_id == current_f_id),
            })
        else:
            results.append({
                "is_in_db": False,
                "db_id": None,
                "title": item.get("title"),
                "romaji": item.get("romaji"),
                "year": item.get("year"),
                "format": item.get("format"),
                "status": item.get("status"),
                "episodes": item.get("episodes"),
                "score_mal": item.get("score_mal"),
                "score_hikka": item.get("score_hikka"),
                "poster": item.get("poster"),
                "slug": i_slug,
                "hikka_url": item.get("hikka_url") or (f"https://hikka.io/anime/{i_slug}" if i_slug else None),
                "is_current": False,
                "is_already_related": False,
                "existing_relation_type": None,
                "needs_type_update": False,
                "relation_type": resolved_rel_type,
                "franchise_id": None,
                "is_in_same_franchise": False,
            })

    return {
        "title_id": anime_id,
        "title": title["title"],
        "slug": resolved_slug,
        "hikka_slug": resolved_slug,
        "total_hikka_items": len(franchise_items),
        "total_in_db": sum(1 for r in results if r["is_in_db"]),
        "current_franchise": current_franchise,
        "items": results,
    }


@router.post("/anime/{anime_id}/apply-hikka-relations")
def apply_hikka_relations(
    anime_id: int,
    payload: ApplyHikkaRelationsRequest,
    is_admin: bool = Depends(require_admin),
):
    """Applies selected Hikka matched titles as direct relations and optionally links them to franchise."""
    title = AnimeRepository.get_by_id(anime_id)
    if not title:
        raise HTTPException(status_code=404, detail="Тайтл не знайдено")

    seed_ids = list(set([anime_id] + payload.matched_title_ids))
    existing_rels_map = {r["id"]: (r.get("relation_type") or "related") for r in (title.get("relations") or [])}

    # Pre-resolve Hikka graph types for seed_ids (uses cached graph when called right after preview)
    seed_slug = _resolve_title_hikka_slug(title)
    _, hikka_edge_types = _upgrade_cluster_relation_types_from_hikka(seed_ids, seed_slug)

    explicit_map: Dict[int, str] = {}
    if payload.relations_map:
        for t_id_str, rel_type in payload.relations_map.items():
            try:
                t_id = int(t_id_str)
                if rel_type:
                    explicit_map[t_id] = rel_type
            except (ValueError, TypeError):
                continue

    targets_to_link = [tid for tid in set(payload.matched_title_ids) | set(explicit_map.keys()) if tid != anime_id]
    for target_id in targets_to_link:
        explicit_type = explicit_map.get(target_id)
        hikka_type = hikka_edge_types.get((anime_id, target_id))
        if explicit_type and explicit_type != "related":
            chosen_type = explicit_type
        elif hikka_type and hikka_type != "related":
            chosen_type = hikka_type
        else:
            chosen_type = explicit_type or payload.relation_type or "related"

        existing_type = existing_rels_map.get(target_id)
        if existing_type and existing_type != "related" and chosen_type == "related":
            continue

        AnimeRepository.add_relation(
            anime_id,
            target_id,
            relation_type=chosen_type,
            auto_link_cluster=False,
        )

    cluster_ids = AnimeRepository.link_connected_cluster(seed_ids, default_relation_type=payload.relation_type)

    # Ensure transitive / sibling edges in the whole connected cluster are also upgraded from 'related'
    _upgrade_cluster_relation_types_from_hikka(cluster_ids, seed_slug)

    if payload.franchise_id:
        for t_id in cluster_ids:
            FranchiseRepository.set_title_franchise(t_id, payload.franchise_id)

    updated_title = AnimeRepository.get_by_id(anime_id)
    return {
        "success": True,
        "message": f"Успішно зв'язано {len(cluster_ids)} тайтлів серії",
        "relations": updated_title.get("relations", []),
        "franchise": updated_title.get("franchise"),
    }


@router.get("/health")
def get_admin_system_health(_: bool = Depends(require_admin)):
    """Повертає зведений технічний стан системи для панелі адміністратора."""
    t0 = time.perf_counter()
    db_ok = False
    try:
        db_ok = bool(is_db_connected())
    except Exception:
        db_ok = False
    db_latency_ms = round((time.perf_counter() - t0) * 1000, 1)

    fallback_info: Dict[str, Any] = {"sections_ready": 0, "sections_total": 0}
    try:
        from backend.app.services.fallback_service import get_fallback_status
        fb = get_fallback_status() or {}
        sections = fb.get("sections") or {}
        fallback_info = {
            "sections_ready": sum(1 for item in sections.values() if item.get("exists")),
            "sections_total": len(sections),
            "total_size_mb": round(sum(float(item.get("size_mb") or 0) for item in sections.values()), 2),
        }
    except Exception as exc:
        fallback_info["error"] = str(exc)

    scheduler_info: Dict[str, Any] = {"is_active": False}
    try:
        from backend.app.services.aggregator_scheduler import get_scheduler_info
        scheduler_info = get_scheduler_info()
    except Exception as exc:
        scheduler_info["error"] = str(exc)

    return {
        "db": {
            "connected": db_ok,
            "latency_ms": db_latency_ms,
        },
        "cache": cache.stats(),
        "fallback": fallback_info,
        "scheduler": scheduler_info,
    }


@router.post("/cache/invalidate")
def invalidate_admin_cache(
    prefix: Optional[str] = Query(None, max_length=64),
    _: bool = Depends(require_admin),
):
    """Очищує серверний кеш метаданих (весь або за префіксом)."""
    clean_prefix = prefix.strip() if prefix and prefix.strip() else None
    removed = cache.invalidate(prefix=clean_prefix)
    return {
        "success": True,
        "removed": removed,
        "prefix": clean_prefix,
        "cache": cache.stats(),
        "message": f"Очищено записів кешу: {removed}",
    }
