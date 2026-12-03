"""
API endpoints for JSON Database Fallback tool.
"""

from typing import Optional
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response

from backend.app.security import require_admin
from backend.app.services.fallback_service import (
    get_fallback_status,
    generate_fallback,
    read_section_json_bytes,
    SECTIONS_FILES,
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
    """Дозволяє завантажити розпакований JSON файл резервної копії для вказаного розділу."""
    if section not in SECTIONS_FILES:
        raise HTTPException(status_code=400, detail=f"Невідомий розділ '{section}'")

    json_bytes = read_section_json_bytes(section)
    if json_bytes is None:
        raise HTTPException(status_code=404, detail=f"Файл розділу '{section}' ще не згенеровано")

    download_name = "hikka_tiny.json" if section == "hikka_tiny" else f"{section}_fallback.json"
    return Response(
        content=json_bytes,
        media_type="application/json; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{download_name}"',
            "Cache-Control": "no-cache",
        },
    )
