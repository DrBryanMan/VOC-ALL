"""
Main FastAPI application for VOC-ALL.
Handles API routes, CORS, database lifecycle, and static file serving for the SPA frontend.
"""

from contextlib import asynccontextmanager
import html
import logging
import re
from pathlib import Path
from typing import Dict, Optional

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.app.config import settings
from backend.app.db import init_db_pool, close_db_pool, is_db_connected
from backend.app.services.aggregator_scheduler import start_aggregator_scheduler, stop_aggregator_scheduler
from backend.app.api.anime import router as anime_router
from backend.app.api.releases import router as releases_router
from backend.app.api.teams import router as teams_router
from backend.app.api.people import router as people_router
from backend.app.api.search import router as search_router
from backend.app.api.admin import router as admin_router
from backend.app.api.admin_mikai import router as admin_mikai_router
from backend.app.api.posters import router as posters_router
from backend.app.api.franchises import router as franchises_router
from backend.app.api.fallback import router as fallback_router




logging.basicConfig(
    level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    logger.info("Starting up VOC-ALL server...")
    db_ok = init_db_pool(raise_on_error=False)
    if db_ok:
        start_aggregator_scheduler()
    else:
        logger.warning("Database is unreachable at startup. Running in JSON Fallback mode.")
    yield
    # Shutdown
    logger.info("Shutting down VOC-ALL server...")
    if is_db_connected():
        stop_aggregator_scheduler()
    close_db_pool()


app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

# Compression middleware for responses >= 1KB
app.add_middleware(GZipMiddleware, minimum_size=1000)

# CORS configuration
cors_allow_all = "*" in settings.CORS_ORIGINS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"] if cors_allow_all else settings.CORS_ORIGINS,
    allow_credentials=not cors_allow_all,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.middleware("http")
async def add_cache_headers(request: Request, call_next):
    response = await call_next(request)
    path = request.url.path
    if path in ["/openapi.json", "/docs", "/redoc"]:
        response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
    elif path.startswith("/images/"):
        response.headers["Cache-Control"] = "public, max-age=604800, immutable"
    elif path.startswith(("/css/", "/js/", "/assets/")):
        response.headers["Cache-Control"] = "public, max-age=86400"
    return response

# API Routers
app.include_router(anime_router, prefix=settings.API_V1_PREFIX)
app.include_router(releases_router, prefix=settings.API_V1_PREFIX)
app.include_router(teams_router, prefix=settings.API_V1_PREFIX)
app.include_router(people_router, prefix=settings.API_V1_PREFIX)
app.include_router(search_router, prefix=settings.API_V1_PREFIX)
app.include_router(posters_router, prefix=settings.API_V1_PREFIX)
app.include_router(franchises_router, prefix=settings.API_V1_PREFIX)
app.include_router(fallback_router, prefix=settings.API_V1_PREFIX)

app.include_router(admin_router, prefix=settings.API_V1_PREFIX, include_in_schema=False)
app.include_router(admin_mikai_router, prefix=settings.API_V1_PREFIX, include_in_schema=False)



# Static Files & SPA frontend routing
frontend_dir = settings.FRONTEND_DIR

# Mount images directory (local posters & logos)
images_dir = Path(__file__).resolve().parent.parent.parent / "images"
if images_dir.exists():
    app.mount("/images", StaticFiles(directory=str(images_dir)), name="images")

# Serve fallback manifest & pre-compressed .json.gz with proper Content-Type
# so GZipMiddleware does not double-compress .gz files and browsers cache compact payloads
fallback_dir = settings.BASE_DIR / "data" / "fallback"


@app.get("/data/fallback/{filename}", include_in_schema=False)
async def serve_fallback_asset(filename: str):
    if "/" in filename or "\\" in filename or ".." in filename:
        return JSONResponse({"detail": "Invalid filename"}, status_code=400)
    target = (fallback_dir / filename).resolve()
    try:
        target.relative_to(fallback_dir.resolve())
    except ValueError:
        return JSONResponse({"detail": "Invalid filename"}, status_code=400)
    if not target.is_file():
        return JSONResponse({"detail": "Not Found"}, status_code=404)

    if filename == "manifest.json":
        return FileResponse(
            target,
            media_type="application/json",
            headers={"Cache-Control": "no-cache"},
        )
    if filename.endswith(".json.gz"):
        return FileResponse(
            target,
            media_type="application/gzip",
            headers={"Cache-Control": "public, max-age=3600"},
        )
    return FileResponse(
        target,
        media_type="application/json",
        headers={"Cache-Control": "no-cache"},
    )


# Mount data directory for static fallback downloads
data_dir = settings.BASE_DIR / "data"
if data_dir.exists():
    app.mount("/data", StaticFiles(directory=str(data_dir)), name="data")

# Mount standalone Mikai aggregator static workspace
mikai_agg_dir = settings.MIKAI_AGGREGATOR_DIR
if mikai_agg_dir.exists():
    app.mount(
        "/mikai-aggregator",
        StaticFiles(directory=str(mikai_agg_dir), html=True),
        name="mikai_aggregator",
    )

if frontend_dir.exists():
    css_dir = frontend_dir / "css"
    js_dir = frontend_dir / "js"
    assets_dir = frontend_dir / "assets"

    if css_dir.exists():
        app.mount("/css", StaticFiles(directory=str(css_dir)), name="css")
    if js_dir.exists():
        app.mount("/js", StaticFiles(directory=str(js_dir)), name="js")
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    def _resolve_og_meta(request: Request, full_path: str = "") -> Optional[Dict[str, str]]:
        """Resolves OpenGraph metadata for shareable entity routes like /anime/123 or /release/123."""
        clean_path = full_path.strip("/")
        if not clean_path or not is_db_connected():
            return None

        match = re.match(r"^(anime|release|team|person|people)/([A-Za-z0-9-]+)$", clean_path)
        if not match:
            return None

        entity_type, entity_id = match.groups()
        base_url = str(request.base_url).rstrip("/")

        def abs_img(raw_img: Optional[str]) -> str:
            if not raw_img:
                return f"{base_url}/assets/icon.svg"
            val = str(raw_img).strip()
            if val.startswith(("http://", "https://")):
                return val
            return f"{base_url}{val if val.startswith('/') else f'/images/{val}'}"

        try:
            if entity_type == "anime":
                from backend.app.repositories.anime_repo import AnimeRepository
                item = AnimeRepository.get_by_id(entity_id)
                if not item:
                    return None
                parts = [p for p in [item.get("format"), str(item.get("year")) if item.get("year") else None, item.get("genre")] if p]
                desc = " • ".join(parts) or "Сторінка аніме у каталозі VOC-ALL"
                return {
                    "title": f"{item.get('title') or 'Аніме'} — VOC-ALL",
                    "description": desc,
                    "image": abs_img(item.get("poster") or item.get("hikka_poster") or item.get("cover")),
                    "url": f"{base_url}/anime/{entity_id}",
                }
            if entity_type == "release":
                from backend.app.repositories.release_repo import ReleaseRepository
                item = ReleaseRepository.get_by_id(entity_id)
                if not item:
                    return None
                teams_str = ", ".join(t.get("display_name") or t.get("name", "") for t in (item.get("teams") or []) if t.get("name"))
                desc = f"{teams_str} • {item.get('status') or ''}".strip(" •") or "Реліз українського фандабу на VOC-ALL"
                return {
                    "title": f"{item.get('title') or 'Реліз'} — VOC-ALL",
                    "description": desc,
                    "image": abs_img(
                        item.get("poster")
                        or (item.get("anime_title") or {}).get("hikka_poster")
                        or (item.get("anime_title") or {}).get("cover")
                        or (item.get("anime_title") or {}).get("poster")
                    ),
                    "url": f"{base_url}/release/{entity_id}",
                }
            if entity_type == "team":
                from backend.app.repositories.team_repo import TeamRepository
                item = TeamRepository.get_by_id(entity_id)
                if not item:
                    return None
                desc = f"Команда • {item.get('status') or 'VOC-ALL'}"
                return {
                    "title": f"{item.get('name') or 'Команда'} — VOC-ALL",
                    "description": desc,
                    "image": abs_img(item.get("logo") or item.get("cover")),
                    "url": f"{base_url}/team/{entity_id}",
                }
            if entity_type in ("person", "people"):
                from backend.app.repositories.people_repo import PeopleRepository
                item = PeopleRepository.get_by_id(entity_id)
                if not item:
                    return None
                roles_str = ", ".join(item.get("roles") or [])
                desc = roles_str or item.get("real_name") or "Учасник фандаб-спільноти на VOC-ALL"
                return {
                    "title": f"{item.get('name') or 'Людина'} — VOC-ALL",
                    "description": desc,
                    "image": abs_img(item.get("avatar") or item.get("cover")),
                    "url": f"{base_url}/person/{entity_id}",
                }
        except Exception as exc:
            logger.debug(f"OG metadata resolution skipped for /{clean_path}: {exc}")
        return None

    def _serve_index_html(request: Request, full_path: str = ""):
        index_file = frontend_dir / "index.html"
        if not index_file.exists():
            return JSONResponse({"detail": "Frontend not found"}, status_code=404)

        og = _resolve_og_meta(request, full_path)
        if not og:
            return FileResponse(index_file)

        raw_html = index_file.read_text(encoding="utf-8")
        safe_title = html.escape(og["title"], quote=True)
        safe_desc = html.escape(og["description"], quote=True)
        safe_img = html.escape(og["image"], quote=True)
        safe_url = html.escape(og["url"], quote=True)

        raw_html = re.sub(r"<title>.*?</title>", f"<title>{safe_title}</title>", raw_html, count=1, flags=re.DOTALL)
        raw_html = re.sub(
            r'<meta\s+name="description"\s+content="[^"]*"\s*/?>',
            f'<meta name="description" content="{safe_desc}">',
            raw_html,
            count=1,
        )
        raw_html = re.sub(
            r'<meta\s+property="og:title"\s+content="[^"]*"\s*/?>',
            f'<meta property="og:title" content="{safe_title}">',
            raw_html,
            count=1,
        )
        raw_html = re.sub(
            r'<meta\s+property="og:description"\s+content="[^"]*"\s*/?>',
            f'<meta property="og:description" content="{safe_desc}">',
            raw_html,
            count=1,
        )
        raw_html = re.sub(
            r'<meta\s+property="og:image"\s+content="[^"]*"\s*/?>',
            f'<meta property="og:image" content="{safe_img}">',
            raw_html,
            count=1,
        )
        raw_html = raw_html.replace(
            '<meta property="og:site_name" content="VOC-ALL">',
            f'<meta property="og:site_name" content="VOC-ALL">\n  <meta property="og:url" content="{safe_url}">',
            1,
        )
        return HTMLResponse(content=raw_html)

    @app.get("/manifest.json", include_in_schema=False)
    async def serve_pwa_manifest():
        manifest_file = frontend_dir / "manifest.json"
        if manifest_file.exists():
            return FileResponse(manifest_file, media_type="application/manifest+json")
        return JSONResponse({"detail": "Not Found"}, status_code=404)

    @app.get("/sw.js", include_in_schema=False)
    async def serve_service_worker():
        sw_file = frontend_dir / "sw.js"
        if sw_file.exists():
            return FileResponse(
                sw_file,
                media_type="application/javascript",
                headers={"Cache-Control": "no-cache", "Service-Worker-Allowed": "/"},
            )
        return JSONResponse({"detail": "Not Found"}, status_code=404)

    @app.get("/")
    async def serve_spa_index(request: Request):
        index_file = frontend_dir / "index.html"
        if index_file.exists():
            return _serve_index_html(request, "")
        return {"message": "VOC-ALL API is running. Frontend index.html not found."}

    # SPA catch-all fallback for client-side routing (excluding /api and /docs)
    @app.get("/{full_path:path}")
    async def serve_spa_catchall(request: Request, full_path: str):
        if full_path == "api" or full_path.startswith(("api/", "docs", "redoc", "openapi.json", "mikai-aggregator")):
            return JSONResponse({"detail": "Not Found"}, status_code=404)
        return _serve_index_html(request, full_path)
