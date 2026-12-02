"""
API endpoints for Anime Posters.
"""

from typing import Optional, List, Dict
from pathlib import Path as PurePath
from urllib.parse import urlsplit
import httpx
from fastapi import APIRouter, Query, HTTPException, Path, Depends, UploadFile, File, Form, Response
from backend.app.repositories.posters_repo import PostersRepository
from backend.app.schemas.posters import PosterBrief, PosterUpdate, PosterAttach, PosterAttachRelease, TitleWithPosters
from backend.app.schemas.common import PaginatedResponse, PaginationMeta
from backend.app.api.admin import require_admin
from backend.app.security import validate_image_bytes

router = APIRouter(prefix="/posters", tags=["Posters"])

_ALLOWED_PROXY_HOSTS = frozenset({"cdn.hikka.io"})
_MAX_PROXY_BYTES = 10 * 1024 * 1024


def _validate_poster_proxy_url(raw_url: str) -> str:
    """Validates that the requested external image URL belongs strictly to cdn.hikka.io over HTTPS."""
    url = str(raw_url or "").strip()
    parsed = urlsplit(url)
    host = (parsed.hostname or "").lower()
    if (
        parsed.scheme != "https"
        or host not in _ALLOWED_PROXY_HOSTS
        or parsed.username is not None
        or parsed.password is not None
        or parsed.port not in (None, 443)
        or not parsed.path
    ):
        raise HTTPException(status_code=400, detail="Недозволений URL постера для проксі")
    return url


def _detect_proxy_image_media_type(contents: bytes) -> Optional[str]:
    """Sniffs raster image MIME type from magic bytes so missing CDN headers stay safe."""
    if len(contents) < 12:
        return None
    if contents.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if contents.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if contents.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if contents[:4] == b"RIFF" and contents[8:12] == b"WEBP":
        return "image/webp"
    if b"ftyp" in contents[4:12]:
        return "image/avif"
    return None


@router.get("", response_model=PaginatedResponse[PosterBrief])
def list_posters(
    page: int = Query(1, ge=1, description="Номер сторінки"),
    limit: int = Query(20, ge=1, le=100, description="Кількість на сторінку"),
    search: Optional[str] = Query(None, description="Пошук за назвою, автором, слагом"),
    category: Optional[str] = Query(None, description="Фільтр за категорією"),
    subcategory: Optional[str] = Query(None, description="Фільтр за підкатегорією"),
    sort: Optional[str] = Query("newest", description="Сортування"),
    anime_id: Optional[int] = Query(None, description="Фільтр за тайтлом"),
    release_id: Optional[int] = Query(None, description="Фільтр за релізом"),
    unlinked: Optional[bool] = Query(None, description="Тільки неприв'язані постери"),
    author: Optional[str] = Query(None, description="Фільтр за автором постера"),
    team: Optional[str] = Query(None, description="Фільтр за командою"),
    only_releases: Optional[bool] = Query(None, description="Тільки постери, прив'язані до релізів"),
):
    items, total = PostersRepository.get_posters(
        page=page,
        limit=limit,
        search=search,
        category=category,
        subcategory=subcategory,
        sort=sort,
        anime_id=anime_id,
        release_id=release_id,
        unlinked=unlinked,
        author=author,
        team=team,
        only_releases=only_releases,
    )
    total_pages = (total + limit - 1) // limit if total > 0 else 1

    return PaginatedResponse(
        items=[PosterBrief.model_validate(item) for item in items],
        meta=PaginationMeta(
            page=page,
            limit=limit,
            total=total,
            total_pages=total_pages,
            has_next=page < total_pages,
            has_prev=page > 1,
        ),
    )


@router.get("/titles", response_model=PaginatedResponse[TitleWithPosters])
def list_titles_with_posters(
    page: int = Query(1, ge=1, description="Номер сторінки"),
    limit: int = Query(24, ge=1, le=100, description="Кількість на сторінку"),
    search: Optional[str] = Query(None, description="Пошук за назвою, ромадзі, автором постера"),
    filter_mode: str = Query("all", description="Режим фільтрації: all, without_posters, with_posters"),
    sort: Optional[str] = Query("title_asc", description="Сортування"),
    author: Optional[str] = Query(None, description="Фільтр за автором постера"),
    team: Optional[str] = Query(None, description="Фільтр за командою"),
    only_releases: Optional[bool] = Query(None, description="Тільки тайтли з постерами релізів"),
):
    items, total = PostersRepository.get_titles_with_posters(
        page=page,
        limit=limit,
        search=search,
        filter_mode=filter_mode,
        sort=sort,
        author=author,
        team=team,
        only_releases=only_releases,
    )
    total_pages = (total + limit - 1) // limit if total > 0 else 1

    return PaginatedResponse(
        items=[TitleWithPosters.model_validate(item) for item in items],
        meta=PaginationMeta(
            page=page,
            limit=limit,
            total=total,
            total_pages=total_pages,
            has_next=page < total_pages,
            has_prev=page > 1,
        ),
    )


@router.get("/categories", response_model=List[str])
def list_poster_categories():
    """Повертає список унікальних категорій постерів."""
    return PostersRepository.get_categories()


@router.get("/folders", response_model=Dict[str, List[str]])
def list_poster_folders():
    """Повертає дерево категорій та підпапок з диску."""
    return PostersRepository.get_folders_tree()


@router.get("/authors", response_model=List[str])
def list_poster_authors():
    """Повертає список унікальних авторів постерів."""
    return PostersRepository.get_authors()


@router.get("/teams", response_model=List[str])
def list_poster_teams():
    """Повертає список унікальних команд постерів."""
    return PostersRepository.get_teams()


@router.post("/upload", response_model=PosterBrief, include_in_schema=False)
async def upload_poster(
    file: UploadFile = File(...),
    filename: Optional[str] = Form(None),
    category: str = Form("Локалізовані"),
    subcategory: Optional[str] = Form(None),
    author: Optional[str] = Form(None),
    team: Optional[str] = Form(None),
    anime_id: Optional[int] = Form(None),
    release_id: Optional[int] = Form(None),
    is_main: bool = Form(False),
    is_release_main: bool = Form(False),
    _: bool = Depends(require_admin),
):
    """Завантаження нового постера (потрібна авторизація адміна)."""
    if not file.filename:
        raise HTTPException(status_code=400, detail="Файл не вибрано")

    ext = PurePath(file.filename).suffix.lower()
    if ext not in [".webp", ".png", ".jpg", ".jpeg", ".avif"]:
        raise HTTPException(status_code=400, detail="Непідтримуваний формат файлу. Дозволено: webp, png, jpg, jpeg, avif")

    contents = await file.read()
    if len(contents) > 25 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Розмір файлу перевищує ліміт 25 МБ")

    if not validate_image_bytes(contents, ext):
        raise HTTPException(
            status_code=400,
            detail="Файл пошкоджений або його вміст не відповідає формату зображення",
        )

    clean_category = category.strip() or "Локалізовані"
    clean_sub = subcategory.strip() if subcategory and subcategory.strip() else None
    clean_author = author.strip() if author else None
    clean_team = team.strip() if team else None

    clean_filename = filename.strip() if filename and filename.strip() else file.filename
    if not PurePath(clean_filename).suffix:
        clean_filename = f"{clean_filename}{ext}"

    if clean_author and (clean_author == clean_filename or any(clean_author.lower().endswith(e) for e in [".webp", ".png", ".jpg", ".jpeg", ".avif"])):
        clean_author = None
    if clean_team and (clean_team == clean_filename or any(clean_team.lower().endswith(e) for e in [".webp", ".png", ".jpg", ".jpeg", ".avif"])):
        clean_team = None

    try:
        poster = PostersRepository.create_poster(
            filename=clean_filename,
            category=clean_category,
            file_bytes=contents,
            subcategory=clean_sub,
            author=clean_author,
            team=clean_team,
            anime_id=anime_id,
            release_id=release_id,
            is_main=is_main,
            is_release_main=is_release_main,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return PosterBrief.model_validate(poster)


@router.post("/sync", include_in_schema=False)
def sync_posters(
    clean_orphaned: bool = Query(False, description="Видалити з бази записи про файли, яких немає на диску"),
    _: bool = Depends(require_admin),
):
    """Повне сканування директорії images/Постери та синхронізація з БД."""
    result = PostersRepository.sync_posters(clean_orphaned=clean_orphaned)
    return result


@router.get("/proxy", include_in_schema=False)
async def proxy_hikka_poster(
    url: str = Query(..., min_length=1, max_length=2048, description="HTTPS URL постера з cdn.hikka.io"),
):
    """Проксіює зображення виключно з cdn.hikka.io для клієнтського аналізу кольору без CORS-помилок."""
    target_url = _validate_poster_proxy_url(url)

    chunks = []
    total_bytes = 0
    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(10.0),
            follow_redirects=False,
        ) as client:
            async with client.stream("GET", target_url) as resp:
                if resp.status_code != 200:
                    raise HTTPException(status_code=502, detail="Не вдалося завантажити постер з CDN")
                content_length = resp.headers.get("content-length")
                if content_length and content_length.isdigit() and int(content_length) > _MAX_PROXY_BYTES:
                    raise HTTPException(status_code=413, detail="Розмір постера перевищує ліміт")
                async for chunk in resp.aiter_bytes(chunk_size=65536):
                    total_bytes += len(chunk)
                    if total_bytes > _MAX_PROXY_BYTES:
                        raise HTTPException(status_code=413, detail="Розмір постера перевищує ліміт")
                    chunks.append(chunk)
    except HTTPException:
        raise
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="Помилка з'єднання з CDN постера")

    content = b"".join(chunks)
    media_type = _detect_proxy_image_media_type(content)
    if not media_type:
        raise HTTPException(status_code=415, detail="Непідтримуваний формат зображення")

    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Cache-Control": "public, max-age=86400",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/{poster_id}", response_model=PosterBrief)
def get_poster(poster_id: int = Path(..., ge=1)):
    poster = PostersRepository.get_by_id(poster_id)
    if not poster:
        raise HTTPException(status_code=404, detail="Постер не знайдено")
    return PosterBrief.model_validate(poster)


@router.put("/{poster_id}", response_model=PosterBrief, include_in_schema=False)
def update_poster(
    poster_id: int = Path(..., ge=1),
    payload: PosterUpdate = ...,
    _: bool = Depends(require_admin),
):
    """Оновлення метаданих постера (потрібна авторизація адміна)."""
    try:
        poster = PostersRepository.update_poster(poster_id, payload.model_dump(exclude_unset=True))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not poster:
        raise HTTPException(status_code=404, detail="Постер не знайдено")
    return PosterBrief.model_validate(poster)


@router.post("/{poster_id}/attach", response_model=PosterBrief, include_in_schema=False)
def attach_poster_to_anime(
    poster_id: int = Path(..., ge=1),
    payload: PosterAttach = ...,
    _: bool = Depends(require_admin),
):
    """Прив'язка постера до тайтлу (потрібна авторизація адміна)."""
    poster = PostersRepository.attach_poster(poster_id, payload.anime_id, payload.set_main, payload.release_id)
    if not poster:
        raise HTTPException(status_code=404, detail="Постер не знайдено")
    return PosterBrief.model_validate(poster)


@router.post("/{poster_id}/detach", response_model=PosterBrief, include_in_schema=False)
def detach_poster_from_anime(
    poster_id: int = Path(..., ge=1),
    _: bool = Depends(require_admin),
):
    """Відкріплення постера від тайтлу (потрібна авторизація адміна)."""
    poster = PostersRepository.detach_poster(poster_id)
    if not poster:
        raise HTTPException(status_code=404, detail="Постер не знайдено")
    return PosterBrief.model_validate(poster)


@router.post("/{poster_id}/set-main", response_model=PosterBrief, include_in_schema=False)
def set_poster_as_main(
    poster_id: int = Path(..., ge=1),
    anime_id: int = Query(..., ge=1),
    _: bool = Depends(require_admin),
):
    """Призначення постера основним для тайтлу (потрібна авторизація адміна)."""
    poster = PostersRepository.set_main_poster(poster_id, anime_id)
    if not poster:
        raise HTTPException(status_code=404, detail="Постер або тайтл не знайдено")
    return PosterBrief.model_validate(poster)


@router.post("/{poster_id}/attach-release", response_model=PosterBrief, include_in_schema=False)
def attach_poster_to_release(
    poster_id: int = Path(..., ge=1),
    payload: PosterAttachRelease = ...,
    _: bool = Depends(require_admin),
):
    """Прив'язка постера до релізу (потрібна авторизація адміна)."""
    poster = PostersRepository.attach_release(poster_id, payload.release_id, payload.set_release_main)
    if not poster:
        raise HTTPException(status_code=404, detail="Постер або реліз не знайдено")
    return PosterBrief.model_validate(poster)


@router.post("/{poster_id}/detach-release", response_model=PosterBrief, include_in_schema=False)
def detach_poster_from_release(
    poster_id: int = Path(..., ge=1),
    _: bool = Depends(require_admin),
):
    """Відкріплення постера від релізу (потрібна авторизація адміна)."""
    poster = PostersRepository.detach_release(poster_id)
    if not poster:
        raise HTTPException(status_code=404, detail="Постер не знайдено")
    return PosterBrief.model_validate(poster)


@router.post("/{poster_id}/set-release-main", response_model=PosterBrief, include_in_schema=False)
def set_poster_as_release_main(
    poster_id: int = Path(..., ge=1),
    anime_id: int = Query(..., ge=1),
    _: bool = Depends(require_admin),
):
    """Призначення постера релізу як фолбек-основного для тайтлу (потрібна авторизація адміна)."""
    poster = PostersRepository.set_release_main(poster_id, anime_id)
    if not poster:
        raise HTTPException(status_code=404, detail="Постер або тайтл не знайдено")
    return PosterBrief.model_validate(poster)


@router.delete("/{poster_id}", include_in_schema=False)
def delete_poster(
    poster_id: int = Path(..., ge=1),
    delete_file: bool = Query(False, description="Видалити також фізичний файл з диска"),
    _: bool = Depends(require_admin),
):
    """Видалення постера з БД або разом із файлом на диску (потрібна авторизація адміна)."""
    result = PostersRepository.delete_poster(poster_id, delete_file=delete_file)
    if not result:
        raise HTTPException(status_code=404, detail="Постер не знайдено")
    return result
