"""
VOC-ALL Server Entry Point
Run this script to start the FastAPI server with auto-reload:
    python server.py
"""

import sys
import uvicorn
from backend.app.config import settings

if __name__ == "__main__":
    if sys.platform == "win32":
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
            sys.stderr.reconfigure(encoding="utf-8", errors="replace")
        except AttributeError:
            pass

    print(
        f"🚀 Запуск сервера VOC-ALL на http://{settings.APP_HOST}:{settings.APP_PORT}"
    )
    print(f"📖 Документація API: http://{settings.APP_HOST}:{settings.APP_PORT}/docs")
    uvicorn.run(
        "backend.app.main:app",
        host=settings.APP_HOST,
        port=settings.APP_PORT,
        reload=True,
        reload_dirs=[
            str(settings.BASE_DIR / "backend"),
            str(settings.FRONTEND_DIR),
        ],
    )
