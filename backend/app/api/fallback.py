"""
API endpoints for JSON Database Fallback tool.
"""

from pathlib import Path
from typing import Optional
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse

from backend.app.security import require_admin
from backend.app.services.fallback_service import (
    get_fallback_status,
    generate_fallback,
    SECTIONS_FILES,
    FALLBACK_DIR,
)

router = APIRouter(prefix="/fallback", tags=["Database Fallback"])


class GenerateFallbackRequest(BaseModel):
    section: Optional[str] = "all"


@router.get("/status")
def get_status():
    """Повертає поточний статус файлів фолбеку по розділах та зв'язок з БД."""
    try:
        return get_fallback_status()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/generate")
def run_generation(
    req: GenerateFallbackRequest,
    _: bool = Depends(require_admin),
):
    """Запускає процес генерації JSON фолбеку для вибраного розділу або всіх разом."""
    try:
        result = generate_fallback(section=req.section or "all")
        if not result["success"]:
            raise HTTPException(status_code=500, detail=result.get("output", "Помилка генерації"))
        return result
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/download/{section}")
def download_section_file(section: str):
    """Дозволяє завантажити JSON файл резервної копії для вказаного розділу."""
    filename = SECTIONS_FILES.get(section)
    if not filename:
        raise HTTPException(status_code=400, detail=f"Невідомий розділ '{section}'")

    file_path = FALLBACK_DIR / filename
    if not file_path.exists():
        raise HTTPException(status_code=404, detail=f"Файл {filename} ще не згенеровано")

    return FileResponse(
        path=file_path,
        filename=filename,
        media_type="application/json",
    )
