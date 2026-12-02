"""
Fallback Service for VOC-ALL.
Handles status inspection, JSON backup generation per section,
and in-memory fallback datasets when the primary database is unreachable.
"""

import os
import sys
import json
import logging
import subprocess
from datetime import datetime
from pathlib import Path
from typing import Dict, Any, Optional

from backend.app.config import settings
from backend.app.db import is_db_connected, get_cursor

logger = logging.getLogger(__name__)

FALLBACK_DIR = settings.BASE_DIR / "data" / "fallback"
SCRIPT_PATH = settings.BASE_DIR / "backend" / "app" / "services" / "fallback_builder.py"

SECTIONS_FILES = {
    "releases": "releases_fallback.json",
    "anime": "anime_fallback.json",
    "teams": "teams_fallback.json",
    "people": "people_fallback.json",
    "posters": "posters_fallback.json",
    "stats": "stats_fallback.json",
    "search_index": "search_index_fallback.json",
}

# In-memory cached fallback data: section -> { mtime, data }
_fallback_cache: Dict[str, Dict[str, Any]] = {}


def get_file_info(file_path: Path) -> Dict[str, Any]:
    if not file_path.exists():
        return {
            "exists": False,
            "size_mb": 0.0,
            "size_kb": 0.0,
            "updated_at": None,
            "count": 0,
        }

    stat = file_path.stat()
    size_mb = round(stat.st_size / (1024 * 1024), 2)
    size_kb = round(stat.st_size / 1024, 1)
    updated_at = datetime.fromtimestamp(stat.st_mtime).strftime("%Y-%m-%d %H:%M:%S")

    count = 0
    try:
        with open(file_path, "r", encoding="utf-8") as f:
            data = json.load(f)
            if "metadata" in data and "total_items" in data["metadata"]:
                count = data["metadata"]["total_items"]
            elif "items" in data:
                count = len(data["items"])
    except Exception as e:
        logger.warning(f"Failed to read item count from {file_path.name}: {e}")

    return {
        "exists": True,
        "size_mb": size_mb,
        "size_kb": size_kb,
        "updated_at": updated_at,
        "count": count,
    }


def get_fallback_status() -> Dict[str, Any]:
    """Returns status of all section fallback files and DB connection."""
    FALLBACK_DIR.mkdir(parents=True, exist_ok=True)
    db_connected = is_db_connected()

    db_counts = {}
    if db_connected:
        try:
            with get_cursor() as cur:
                cur.execute("SELECT COUNT(*) AS c FROM anime_releases;")
                db_counts["releases"] = cur.fetchone()["c"]
                cur.execute("SELECT COUNT(*) AS c FROM anime_titles;")
                db_counts["anime"] = cur.fetchone()["c"]
                cur.execute("SELECT COUNT(*) AS c FROM teams;")
                db_counts["teams"] = cur.fetchone()["c"]
                cur.execute("SELECT COUNT(*) AS c FROM people;")
                db_counts["people"] = cur.fetchone()["c"]
                cur.execute("SELECT COUNT(*) AS c FROM anime_posters;")
                db_counts["posters"] = cur.fetchone()["c"]
        except Exception as e:
            logger.warning(f"Could not read DB counts: {e}")
            db_connected = False

    sections_info = {}
    all_exist = True
    any_exist = False

    for section_name, filename in SECTIONS_FILES.items():
        filepath = FALLBACK_DIR / filename
        info = get_file_info(filepath)
        info["file_name"] = filename
        info["path"] = f"data/fallback/{filename}"
        info["db_count"] = db_counts.get(section_name)

        if not info["exists"]:
            all_exist = False
        else:
            any_exist = True

        sections_info[section_name] = info

    return {
        "db_connected": db_connected,
        "all_exist": all_exist,
        "any_exist": any_exist,
        "sections": sections_info,
        "fallback_dir": "data/fallback",
    }


def generate_fallback(section: str = "all") -> Dict[str, Any]:
    """Runs fallback_builder.py in a subprocess and returns the result."""
    if section not in list(SECTIONS_FILES.keys()) + ["all"]:
        section = "all"

    if not SCRIPT_PATH.exists():
        raise FileNotFoundError(f"Script {SCRIPT_PATH} not found!")

    logger.info(f"Running fallback generator for section: {section}")
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    ret = subprocess.run(
        [sys.executable, str(SCRIPT_PATH), "--section", section],
        cwd=str(settings.BASE_DIR),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
        check=False,
    )

    success = ret.returncode == 0
    if success:
        if section == "all":
            _fallback_cache.clear()
        else:
            _fallback_cache.pop(section, None)
    status = get_fallback_status()

    return {
        "success": success,
        "section": section,
        "output": ret.stdout if success else (ret.stdout + "\n" + ret.stderr),
        "status": status,
    }


def load_section_fallback(section: str) -> Optional[Dict[str, Any]]:
    """Loads and caches the fallback JSON file for a given section."""
    filename = SECTIONS_FILES.get(section)
    if not filename:
        return None

    filepath = FALLBACK_DIR / filename
    if not filepath.exists():
        return None

    stat = filepath.stat()
    cached = _fallback_cache.get(section)
    if cached and cached.get("mtime") == stat.st_mtime:
        return cached["data"]

    try:
        with open(filepath, "r", encoding="utf-8") as f:
            data = json.load(f)
            _fallback_cache[section] = {
                "mtime": stat.st_mtime,
                "data": data,
            }
            return data
    except Exception as e:
        logger.error(f"Error loading fallback for {section}: {e}")
        return None
