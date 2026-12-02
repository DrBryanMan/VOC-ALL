"""
Configuration settings for VOC-ALL backend.
"""

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent
load_dotenv(BASE_DIR / ".env")


class Settings:
    PROJECT_NAME: str = "VOC-ALL Catalog API"
    VERSION: str = "1.0.0"
    API_V1_PREFIX: str = "/api/v1"
    BASE_DIR: Path = BASE_DIR

    # Database
    DB_HOST: str = os.getenv("DB_HOST", "localhost")
    DB_PORT: int = int(os.getenv("DB_PORT", 5432))
    DB_USER: str = os.getenv("DB_USER", "postgres")
    DB_PASSWORD: str = os.getenv("DB_PASSWORD", "")
    DB_NAME: str = os.getenv("DB_NAME", "voc_all")
    DB_MIN_CONN: int = int(os.getenv("DB_MIN_CONN", 2))
    DB_MAX_CONN: int = int(os.getenv("DB_MAX_CONN", 15))

    # App
    APP_ENV: str = os.getenv("APP_ENV", "development")
    APP_HOST: str = os.getenv("APP_HOST", "127.0.0.1")
    APP_PORT: int = int(os.getenv("APP_PORT", 8080))

    # Admin
    ADMIN_PASSWORD: str = os.getenv("ADMIN_PASSWORD", "")
    ADMIN_TOKEN_SECRET: str = os.getenv("ADMIN_TOKEN_SECRET", "")
    ADMIN_TOKEN_TTL_SECONDS: int = int(os.getenv("ADMIN_TOKEN_TTL_SECONDS", 604800))

    # CORS
    CORS_ORIGINS: list[str] = [
        o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:8080,http://127.0.0.1:8080").split(",") if o.strip()
    ]

    # External Aggregator Paths (optional)
    LEGACY_AGGREGATOR_DIR: str = os.getenv("LEGACY_AGGREGATOR_DIR", "")
    AGGREGATOR_NOINCLUDE_PATH: str = os.getenv("AGGREGATOR_NOINCLUDE_PATH", "")

    # Mikai.me Public API & Standalone Aggregator
    MIKAI_USERNAME: str = os.getenv("MIKAI_USERNAME", "")
    MIKAI_API_KEY: str = os.getenv("MIKAI_API_KEY", "")
    MIKAI_AGGREGATOR_DIR: Path = BASE_DIR / "mikai-aggregator"
    MIKAI_DATA_DIR: Path = MIKAI_AGGREGATOR_DIR / "data"

    FRONTEND_DIR: Path = BASE_DIR / "frontend"


settings = Settings()
