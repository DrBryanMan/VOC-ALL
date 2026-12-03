"""
Fallback Service for VOC-ALL.
Handles status inspection (fast manifest-backed metadata), gzipped JSON backup
generation per section, and decompressed downloads / in-memory fallback datasets.
"""

import os
import sys
import gzip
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
MANIFEST_FILE = FALLBACK_DIR / "manifest.json"
SCRIPT_PATH = settings.BASE_DIR / "backend" / "app" / "services" / "fallback_builder.py"

SECTIONS_FILES = {
    "releases": "releases_fallback.json.gz",
    "anime": "anime_fallback.json.gz",
    "teams": "teams_fallback.json.gz",
    "people": "people_fallback.json.gz",
    "posters": "posters_fallback.json.gz",
    "stats": "stats_fallback.json.gz",
    "search_index": "search_index_fallback.json.gz",
    "hikka_tiny": "hikka_tiny.json",
}

# In-memory cached fallback data: section -> { mtime, data }
_fallback_cache: Dict[str, Dict[str, Any]] = {}
# Lightweight metadata cache: str(path) -> { mtime, size, count }
_file_count_cache: Dict[str, Dict[str, Any]] = {}


def _read_manifest() -> Dict[str, Any]:
    if not MANIFEST_FILE.exists():
        return {}
    try:
        with open(MANIFEST_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except Exception as e:
        logger.warning(f"Failed to read fallback manifest.json: {e}")
        return {}


def _resolve_section_path(section: str) -> Optional[Path]:
    """Resolves primary section file path, falling back to legacy .json for .json.gz sections."""
    filename = SECTIONS_FILES.get(section)
    if not filename:
        return None
    primary_path = FALLBACK_DIR / filename
    if primary_path.exists():
        return primary_path
    if filename.endswith(".gz"):
        legacy_path = FALLBACK_DIR / f"{section}_fallback.json"
        if legacy_path.exists():
            return legacy_path
    return primary_path


def _extract_item_count(file_path: Path) -> int:
    stat = file_path.stat()
    cache_key = str(file_path)
    cached = _file_count_cache.get(cache_key)
    if cached and cached["mtime"] == stat.st_mtime and cached["size"] == stat.st_size:
        return cached["count"]

    count = 0
    try:
        if file_path.suffix == ".gz":
            with gzip.open(file_path, "rt", encoding="utf-8") as f:
                data = json.load(f)
        else:
            with open(file_path, "r", encoding="utf-8") as f:
                data = json.load(f)

        if isinstance(data, dict):
            meta = data.get("metadata")
            if isinstance(meta, dict) and "total_items" in meta:
                count = int(meta["total_items"] or 0)
            elif isinstance(data.get("items"), list):
                count = len(data["items"])
            elif isinstance(data.get("anime"), dict):
                count = len(data["anime"])
            elif isinstance(data.get("timeline"), list):
                count = len(data["timeline"])
    except Exception as e:
        logger.warning(f"Failed to read item count from {file_path.name}: {e}")

    _file_count_cache[cache_key] = {
        "mtime": stat.st_mtime,
        "size": stat.st_size,
        "count": count,
    }
    return count


def get_file_info(file_path: Path, manifest_entry: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    if not file_path.exists():
        return {
            "exists": False,
            "size_mb": 0.0,
            "size_kb": 0.0,
            "raw_size_kb": 0.0,
            "updated_at": None,
            "count": 0,
            "sha256": None,
        }

    stat = file_path.stat()
    size_mb = round(stat.st_size / (1024 * 1024), 2)
    size_kb = round(stat.st_size / 1024, 1)
    updated_at = datetime.fromtimestamp(stat.st_mtime).strftime("%Y-%m-%d %H:%M:%S")

    if (
        isinstance(manifest_entry, dict)
        and manifest_entry.get("file") == file_path.name
        and manifest_entry.get("size_bytes") == stat.st_size
        and manifest_entry.get("count") is not None
    ):
        count = int(manifest_entry["count"])
        raw_kb = round((manifest_entry.get("raw_bytes") or 0) / 1024, 1)
        sha256 = manifest_entry.get("sha256")
        if manifest_entry.get("updated_at"):
            updated_at = manifest_entry["updated_at"]
    else:
        count = _extract_item_count(file_path)
        raw_kb = 0.0
        sha256 = None

    return {
        "exists": True,
        "size_mb": size_mb,
        "size_kb": size_kb,
        "raw_size_kb": raw_kb,
        "updated_at": updated_at,
        "count": count,
        "sha256": sha256,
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

    manifest = _read_manifest()
    manifest_sections = manifest.get("sections") if isinstance(manifest.get("sections"), dict) else {}

    sections_info = {}
    all_exist = True
    any_exist = False

    for section_name in SECTIONS_FILES:
        filepath = _resolve_section_path(section_name)
        info = get_file_info(filepath, manifest_sections.get(section_name))
        info["file_name"] = filepath.name
        info["path"] = f"data/fallback/{filepath.name}"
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
        "version": manifest.get("version"),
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
            _file_count_cache.clear()
        else:
            _fallback_cache.pop(section, None)
            _file_count_cache.clear()
    status = get_fallback_status()

    return {
        "success": success,
        "section": section,
        "output": ret.stdout if success else (ret.stdout + "\n" + ret.stderr),
        "status": status,
    }


def read_section_json_bytes(section: str) -> Optional[bytes]:
    """Returns uncompressed UTF-8 JSON bytes for a section (for clean .json download)."""
    filepath = _resolve_section_path(section)
    if not filepath or not filepath.exists():
        return None
    if filepath.suffix == ".gz":
        return gzip.decompress(filepath.read_bytes())
    return filepath.read_bytes()


def load_section_fallback(section: str) -> Optional[Dict[str, Any]]:
    """Loads and caches the fallback JSON file for a given section."""
    filepath = _resolve_section_path(section)
    if not filepath or not filepath.exists():
        return None

    stat = filepath.stat()
    cached = _fallback_cache.get(section)
    if cached and cached.get("mtime") == stat.st_mtime:
        return cached["data"]

    try:
        if filepath.suffix == ".gz":
            with gzip.open(filepath, "rt", encoding="utf-8") as f:
                data = json.load(f)
        else:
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
