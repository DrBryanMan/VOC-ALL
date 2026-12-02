"""Service layer for Mikai.me catalog aggregation, matching, and VOC-ALL DB synchronization."""

from __future__ import annotations

import difflib
import json
import logging
import os
import re
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional, Set, Tuple
from urllib.parse import urlparse

from backend.app.cache import cache
from backend.app.config import settings
from backend.app.db import get_cursor
from backend.app.repositories.admin_release_repo import AdminReleaseRepository
from backend.app.repositories.admin_repo import AdminRepository
from backend.app.services.hikka_service import HikkaService
from backend.app.services.mikai_client import MikaiApiError, MikaiClient

logger = logging.getLogger(__name__)

MIKAI_BADGE = {"name": "Мікай", "color": "blue"}
SUPPORTED_SYNC_MODES = {"titles_teams", "incremental", "full_releases", "single_anime"}


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def normalize_telegram_handle(raw: Optional[str]) -> str:
    """Normalizes Telegram links or handles into a lowercase username without invite links."""
    val = (raw or "").strip()
    if not val:
        return ""
    lower = val.lower()
    if lower.startswith("@"):
        handle = lower[1:].split("?")[0].split("/")[0].strip()
        return handle if re.fullmatch(r"[a-z0-9_]{3,64}", handle) else ""

    if not lower.startswith(("http://", "https://")) and any(d in lower for d in ("t.me/", "telegram.me/", "telegram.dog/")):
        lower = f"https://{lower}"

    if lower.startswith(("http://", "https://")):
        parsed = urlparse(lower)
        host = parsed.netloc.removeprefix("www.")
        if host not in {"t.me", "telegram.me", "telegram.dog"}:
            return ""
        parts = [p for p in parsed.path.split("/") if p]
        if not parts:
            return ""
        if parts[0] == "s" and len(parts) >= 2:
            candidate = parts[1]
        else:
            candidate = parts[0]
        if candidate.startswith("+") or candidate == "joinchat":
            return ""
        return candidate if re.fullmatch(r"[a-z0-9_]{3,64}", candidate) else ""

    return ""


def normalize_social_url(raw: Optional[str]) -> str:
    """Normalizes YouTube / TikTok / website URLs for fuzzy team hint matching."""
    val = (raw or "").strip().lower()
    if not val:
        return ""
    if not val.startswith(("http://", "https://")):
        val = f"https://{val}"
    parsed = urlparse(val)
    host = parsed.netloc.removeprefix("www.").removeprefix("m.")
    path = parsed.path.rstrip("/")
    return f"{host}{path}" if host else ""


def normalize_team_name(raw: Optional[str]) -> Tuple[str, str]:
    """Returns `(whitespace_normalized_lower, alnum_compact_lower)` for team name matching."""
    cleaned = re.sub(r"\s+", " ", (raw or "").strip().lower())
    compact = re.sub(r"[^0-9a-zа-яіїєґ]+", "", cleaned)
    return cleaned, compact


def build_mikai_anime_url(mikai_id: int | str, slug: str) -> str:
    """Constructs the canonical mikai.me anime URL matching VOC-ALL conventions."""
    clean_slug = (slug or "").strip().strip("/")
    if clean_slug:
        return f"https://mikai.me/anime/{mikai_id}-{clean_slug}"
    return f"https://mikai.me/anime/{mikai_id}"


def make_release_key(mikai_anime_id: int | str, mikai_release_id: str) -> str:
    """Creates a globally unique composite key for a Mikai release within an anime."""
    return f"{mikai_anime_id}:{mikai_release_id}"


def has_mikai_badge(were_watch: Any) -> bool:
    """Checks case-insensitively whether `were_watch` JSONB already contains the Mikai badge."""
    if not isinstance(were_watch, list):
        return False
    for entry in were_watch:
        if isinstance(entry, dict):
            name = str(entry.get("name") or "").strip().lower()
        elif isinstance(entry, str):
            name = entry.strip().lower()
        else:
            continue
        if name in {"мікай", "mikai", "mikai.me"}:
            return True
    return False


def classify_voc_release_kind(release_row: Dict[str, Any]) -> Tuple[bool, bool, bool]:
    """Returns `(has_dub, has_sub, is_sub_only)` consistent with VOC-ALL metadata rules."""
    dub_list = [str(x).strip() for x in (release_row.get("dub_info") or []) if str(x).strip()]
    sub_list = [
        str(x).strip()
        for x in (release_row.get("sub_info") or [])
        if str(x).strip() and str(x).strip() != "Відсутні"
    ]
    episodes_dub = str(release_row.get("episodes") or "").strip()
    episodes_sub = str(release_row.get("episodes_sub") or "").strip()
    status = str(release_row.get("status") or "").strip()

    has_dub = bool(dub_list) or bool(episodes_dub) or (status != "Субтитровано" and not (sub_list or episodes_sub))
    has_sub = bool(sub_list) or bool(episodes_sub) or status == "Субтитровано"
    is_sub_only = (status == "Субтитровано") or (has_sub and not dub_list and not episodes_dub)
    return has_dub, has_sub, is_sub_only


def _similarity_score(a_raw: str, b_raw: str) -> float:
    """Computes hybrid sequence + token similarity score between two team names."""
    a_clean, a_comp = normalize_team_name(a_raw)
    b_clean, b_comp = normalize_team_name(b_raw)
    if not a_clean or not b_clean:
        return 0.0
    if a_comp and a_comp == b_comp:
        return 1.0

    seq_clean = difflib.SequenceMatcher(None, a_clean, b_clean).ratio()
    seq_comp = difflib.SequenceMatcher(None, a_comp, b_comp).ratio() if (a_comp and b_comp) else 0.0

    tokens_a = {t for t in re.split(r"[^0-9a-zа-яіїєґ]+", a_clean) if len(t) >= 2}
    tokens_b = {t for t in re.split(r"[^0-9a-zа-яіїєґ]+", b_clean) if len(t) >= 2}
    token_overlap = (len(tokens_a & tokens_b) / max(len(tokens_a | tokens_b), 1)) if (tokens_a and tokens_b) else 0.0

    contain_bonus = 0.0
    if a_comp and b_comp and len(min(a_comp, b_comp, key=len)) >= 4:
        if a_comp in b_comp or b_comp in a_comp:
            contain_bonus = 0.12

    return min(1.0, max(seq_clean, seq_comp) * 0.78 + token_overlap * 0.22 + contain_bonus)


class JsonFileStore:
    """Thread-safe atomic JSON persistence inside `mikai-aggregator/data/`."""

    def __init__(self, data_dir: Optional[Path] = None):
        self.data_dir = Path(data_dir) if data_dir else settings.MIKAI_DATA_DIR
        self._lock = threading.Lock()
        self.snapshot_path = self.data_dir / "mikai_snapshot.json"
        self.mappings_path = self.data_dir / "team_mappings.json"
        self.state_path = self.data_dir / "mikai_state.json"

    def ensure_initialized(self) -> None:
        """Creates data directory and default JSON skeletons if absent."""
        with self._lock:
            self.data_dir.mkdir(parents=True, exist_ok=True)
            if not self.snapshot_path.exists():
                self._write_unlocked(self.snapshot_path, self.default_snapshot())
            if not self.mappings_path.exists():
                self._write_unlocked(self.mappings_path, self.default_mappings())
            if not self.state_path.exists():
                self._write_unlocked(self.state_path, self.default_state())

    @staticmethod
    def default_snapshot() -> Dict[str, Any]:
        return {
            "meta": {
                "last_teams_scan_at": None,
                "last_titles_scan_at": None,
                "last_full_scan_at": None,
                "last_updates_cursor": None,
                "total_teams": 0,
                "total_anime": 0,
                "total_releases_cached": 0,
            },
            "teams": {},
            "anime": {},
            "anime_releases": {},
            "release_etags": {},
        }

    @staticmethod
    def default_mappings() -> Dict[str, Any]:
        return {
            "updated_at": None,
            "mappings": {},
        }

    @staticmethod
    def default_state() -> Dict[str, Any]:
        return {
            "ignored_mikai_anime_ids": [],
            "ignored_mikai_release_ids": [],
            "last_sync_log": {},
        }

    def read_json(self, path: Path, default_factory: Callable[[], Dict[str, Any]]) -> Dict[str, Any]:
        self.ensure_initialized()
        with self._lock:
            try:
                raw = path.read_text(encoding="utf-8")
                data = json.loads(raw)
                return data if isinstance(data, dict) else default_factory()
            except Exception:
                logger.warning("Не вдалося прочитати %s; використано шаблон за замовчуванням", path)
                return default_factory()

    def write_json(self, path: Path, payload: Dict[str, Any]) -> None:
        self.ensure_initialized()
        with self._lock:
            self._write_unlocked(path, payload)

    def _write_unlocked(self, path: Path, payload: Dict[str, Any]) -> None:
        tmp_path = path.with_suffix(f".{uuid.uuid4().hex[:8]}.tmp")
        tmp_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp_path, path)


class MikaiAggregatorService:
    """Orchestrates Mikai API syncing, DB comparison, team mapping, and write operations."""

    def __init__(
        self,
        data_dir: Optional[Path] = None,
        client: Optional[MikaiClient] = None,
    ):
        self.store = JsonFileStore(data_dir=data_dir)
        self.store.ensure_initialized()
        self.client = client or MikaiClient()

    # ------------------------------------------------------------------
    # Background job tracking (shared across API polling)
    # ------------------------------------------------------------------
    _job_lock = threading.Lock()
    _job_state: Dict[str, Any] = {
        "running": False,
        "mode": None,
        "phase": "idle",
        "message": "Очікування запуску",
        "processed": 0,
        "total": 0,
        "started_at": None,
        "finished_at": None,
        "error": None,
    }

    @classmethod
    def get_sync_progress(cls) -> Dict[str, Any]:
        with cls._job_lock:
            return dict(cls._job_state)

    @classmethod
    def _update_sync_progress(cls, **kwargs: Any) -> None:
        with cls._job_lock:
            cls._job_state.update(kwargs)

    def start_background_sync(
        self,
        mode: str = "titles_teams",
        anime_mikai_id: Optional[int] = None,
    ) -> Dict[str, Any]:
        if mode not in SUPPORTED_SYNC_MODES:
            raise ValueError(f"Невідомий режим синхронізації: {mode}")

        with self._job_lock:
            if self._job_state["running"]:
                return dict(self._job_state)
            self._job_state.update(
                {
                    "running": True,
                    "mode": mode,
                    "phase": "starting",
                    "message": "Ініціалізація сканування Mikai...",
                    "processed": 0,
                    "total": 0,
                    "started_at": _utc_now_iso(),
                    "finished_at": None,
                    "error": None,
                }
            )

        def _worker() -> None:
            try:
                summary = self.sync(
                    mode=mode,
                    anime_mikai_id=anime_mikai_id,
                    progress_cb=lambda phase, msg, proc, tot: self._update_sync_progress(
                        phase=phase,
                        message=msg,
                        processed=proc,
                        total=tot,
                    ),
                )
                self._update_sync_progress(
                    running=False,
                    phase="done",
                    message=summary.get("message", "Сканування завершено"),
                    finished_at=_utc_now_iso(),
                )
            except Exception as exc:
                logger.exception("Помилка фонового сканування Mikai (%s)", mode)
                self._update_sync_progress(
                    running=False,
                    phase="error",
                    message=f"Помилка: {exc}",
                    error=str(exc),
                    finished_at=_utc_now_iso(),
                )

        threading.Thread(target=_worker, daemon=True, name=f"mikai-sync-{mode}").start()
        return self.get_sync_progress()

    # ------------------------------------------------------------------
    # Status & Sync orchestration
    # ------------------------------------------------------------------
    def get_status(self, verify_remote: bool = False) -> Dict[str, Any]:
        snapshot = self.store.read_json(self.store.snapshot_path, self.store.default_snapshot)
        state = self.store.read_json(self.store.state_path, self.store.default_state)
        mappings = self.store.read_json(self.store.mappings_path, self.store.default_mappings)

        api_me: Optional[Dict[str, Any]] = None
        api_error: Optional[str] = None
        if verify_remote and settings.MIKAI_API_KEY:
            try:
                api_me = self.client.get_me()
            except MikaiApiError as exc:
                api_error = str(exc)

        return {
            "api_configured": bool(settings.MIKAI_API_KEY.strip()),
            "username": settings.MIKAI_USERNAME or None,
            "api_me": api_me,
            "api_error": api_error,
            "snapshot_meta": snapshot.get("meta") or {},
            "cached_counts": {
                "teams": len(snapshot.get("teams") or {}),
                "anime": len(snapshot.get("anime") or {}),
                "anime_with_releases": len(snapshot.get("anime_releases") or {}),
                "team_mappings": len((mappings.get("mappings") or {})),
                "ignored_titles": len(state.get("ignored_mikai_anime_ids") or []),
                "ignored_releases": len(state.get("ignored_mikai_release_ids") or []),
            },
            "last_sync_log": state.get("last_sync_log") or {},
            "sync_job": self.get_sync_progress(),
        }

    def sync(
        self,
        mode: str = "titles_teams",
        anime_mikai_id: Optional[int] = None,
        progress_cb: Optional[Callable[[str, str, int, int], None]] = None,
    ) -> Dict[str, Any]:
        """Runs Mikai catalog / updates synchronization and updates local JSON files."""
        if mode not in SUPPORTED_SYNC_MODES:
            raise ValueError(f"Невідомий режим синхронізації: {mode}")

        def report(phase: str, message: str, processed: int = 0, total: int = 0) -> None:
            if progress_cb:
                progress_cb(phase, message, processed, total)

        snapshot = self.store.read_json(self.store.snapshot_path, self.store.default_snapshot)
        state = self.store.read_json(self.store.state_path, self.store.default_state)

        if mode == "single_anime":
            if not anime_mikai_id:
                raise ValueError("anime_mikai_id є обов'язковим для режиму single_anime")
            report("single_anime", f"Оновлення релізів тайтлу Mikai #{anime_mikai_id}...", 0, 1)
            self._fetch_single_anime_releases_into_snapshot(snapshot, int(anime_mikai_id))
            snapshot["meta"]["total_releases_cached"] = len(snapshot.get("anime_releases") or {})
            self.store.write_json(self.store.snapshot_path, snapshot)
            log_entry = {
                "mode": mode,
                "ran_at": _utc_now_iso(),
                "updated_anime": 1,
                "message": f"Оновлено релізи тайтлу #{anime_mikai_id}",
            }
            state["last_sync_log"] = log_entry
            self.store.write_json(self.store.state_path, state)
            report("done", log_entry["message"], 1, 1)
            return log_entry

        # Refresh teams & catalog cards for titles_teams / full_releases (and when empty on incremental)
        should_refresh_catalog = mode in {"titles_teams", "full_releases"} or not snapshot.get("anime") or not snapshot.get("teams")
        if should_refresh_catalog:
            report("teams", "Завантаження списку команд Mikai...", 0, 4)
            teams_list = self.client.fetch_all_teams(
                progress_cb=lambda cur, tot: report("teams", f"Завантаження команд ({cur}/{tot})...", cur, tot)
            )
            snapshot["teams"] = {str(t["id"]): t for t in teams_list if t.get("id") is not None}
            snapshot["meta"]["last_teams_scan_at"] = _utc_now_iso()
            snapshot["meta"]["total_teams"] = len(snapshot["teams"])

            report("anime", "Завантаження каталогу тайтлів Mikai...", 0, 1)
            anime_list = self.client.fetch_all_anime(
                progress_cb=lambda cur, tot: report("anime", f"Завантаження тайтлів ({cur}/{tot})...", cur, tot)
            )
            snapshot["anime"] = {
                str((a.get("ids") or {}).get("mikai")): a
                for a in anime_list
                if (a.get("ids") or {}).get("mikai") is not None
            }
            snapshot["meta"]["last_titles_scan_at"] = _utc_now_iso()
            snapshot["meta"]["total_anime"] = len(snapshot["anime"])

            # Ensure team mappings JSON reflects newly added teams while keeping locked manual edits
            report("team_matching", "Співставлення команд із базою VOC-ALL...", 0, 1)
            self.recompute_team_mappings(snapshot=snapshot, reset_unlocked=True)

        refreshed_release_titles = 0
        if mode == "incremental":
            cursor = snapshot.get("meta", {}).get("last_updates_cursor")
            report("updates", "Перевірка нових релізів через /updates...", 0, 1)
            updates = self.client.fetch_updates_since(since_iso=cursor)
            touched_ids: List[int] = []
            latest_pub = cursor
            for upd in updates:
                mid = ((upd.get("anime") or {}).get("ids") or {}).get("mikai")
                if mid is not None and int(mid) not in touched_ids:
                    touched_ids.append(int(mid))
                pub = upd.get("publishedAt")
                if pub and (not latest_pub or pub > latest_pub):
                    latest_pub = pub

            # Ensure any new anime from /updates is also in snapshot['anime']
            for upd in updates:
                a_card = upd.get("anime") or {}
                mid = (a_card.get("ids") or {}).get("mikai")
                if mid is not None and str(mid) not in snapshot["anime"]:
                    snapshot["anime"][str(mid)] = a_card

            if touched_ids:
                refreshed_release_titles = self._batch_fetch_releases(
                    snapshot,
                    touched_ids,
                    progress_cb=lambda cur, tot: report(
                        "releases",
                        f"Оновлення релізів змінених тайтлів ({cur}/{tot})...",
                        cur,
                        tot,
                    ),
                )
            if latest_pub:
                snapshot["meta"]["last_updates_cursor"] = latest_pub
            snapshot["meta"]["total_anime"] = len(snapshot["anime"])
        elif mode == "full_releases":
            # Scan all Mikai anime that match a VOC-ALL title first (or entire catalog)
            voc_anime = self._load_voc_anime()
            matched_mikai_ids = self._find_matched_mikai_ids(snapshot["anime"], voc_anime)
            if not matched_mikai_ids:
                matched_mikai_ids = [int(k) for k in snapshot["anime"].keys()]
            refreshed_release_titles = self._batch_fetch_releases(
                snapshot,
                matched_mikai_ids,
                progress_cb=lambda cur, tot: report(
                    "releases",
                    f"Сканування релізів Mikai ({cur}/{tot} тайтлів)...",
                    cur,
                    tot,
                ),
            )
            now_iso = _utc_now_iso()
            snapshot["meta"]["last_full_scan_at"] = now_iso
            if not snapshot["meta"].get("last_updates_cursor"):
                latest = self.client.fetch_updates_since(since_iso=None)
                if latest and latest[0].get("publishedAt"):
                    snapshot["meta"]["last_updates_cursor"] = latest[0]["publishedAt"]
                else:
                    snapshot["meta"]["last_updates_cursor"] = now_iso

        snapshot["meta"]["total_releases_cached"] = len(snapshot.get("anime_releases") or {})
        self.store.write_json(self.store.snapshot_path, snapshot)

        msg = (
            f"Синхронізація ({mode}) завершена: "
            f"{len(snapshot['anime'])} тайтлів, {len(snapshot['teams'])} команд, "
            f"оновлено релізів для {refreshed_release_titles} тайтлів"
        )
        log_entry = {
            "mode": mode,
            "ran_at": _utc_now_iso(),
            "teams": len(snapshot["teams"]),
            "anime": len(snapshot["anime"]),
            "refreshed_release_titles": refreshed_release_titles,
            "message": msg,
        }
        state["last_sync_log"] = log_entry
        self.store.write_json(self.store.state_path, state)
        report("done", msg, 1, 1)
        return log_entry

    def _fetch_single_anime_releases_into_snapshot(
        self,
        snapshot: Dict[str, Any],
        mikai_id: int,
    ) -> bool:
        key = str(mikai_id)
        etag = (snapshot.get("release_etags") or {}).get(key)
        result, new_etag, not_modified = self.client.fetch_anime_player_releases(mikai_id, etag=etag)
        if new_etag:
            snapshot.setdefault("release_etags", {})[key] = new_etag
        if not_modified or result is None:
            return False

        if isinstance(result.get("anime"), dict) and ((result["anime"].get("ids") or {}).get("mikai")):
            snapshot.setdefault("anime", {})[key] = result["anime"]

        snapshot.setdefault("anime_releases", {})[key] = {
            "fetched_at": _utc_now_iso(),
            "licensed": bool(result.get("licensed")),
            "releases": result.get("releases") or [],
        }
        return True

    def _batch_fetch_releases(
        self,
        snapshot: Dict[str, Any],
        mikai_ids: List[int],
        progress_cb: Optional[Callable[[int, int], None]] = None,
        max_workers: int = 6,
    ) -> int:
        total = len(mikai_ids)
        if total == 0:
            return 0

        updated = 0
        completed = 0
        etags = snapshot.get("release_etags") or {}

        def _fetch_one(mid: int) -> Tuple[int, Optional[Dict[str, Any]], Optional[str], bool]:
            res, new_etag, not_mod = self.client.fetch_anime_player_releases(mid, etag=etags.get(str(mid)))
            return mid, res, new_etag, not_mod

        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            futures = [pool.submit(_fetch_one, mid) for mid in mikai_ids]
            for fut in as_completed(futures):
                completed += 1
                try:
                    mid, res, new_etag, not_mod = fut.result()
                    key = str(mid)
                    if new_etag:
                        snapshot.setdefault("release_etags", {})[key] = new_etag
                    if not not_mod and res is not None:
                        snapshot.setdefault("anime_releases", {})[key] = {
                            "fetched_at": _utc_now_iso(),
                            "licensed": bool(res.get("licensed")),
                            "releases": res.get("releases") or [],
                        }
                        updated += 1
                except Exception as exc:
                    logger.warning("Не вдалося завантажити релізи тайтлу Mikai: %s", exc)

                if progress_cb and (completed % 25 == 0 or completed == total):
                    progress_cb(completed, total)

        return updated

    # ------------------------------------------------------------------
    # Database readers (batched & non-N+1)
    # ------------------------------------------------------------------
    @staticmethod
    def _load_voc_anime() -> List[Dict[str, Any]]:
        with get_cursor() as cur:
            cur.execute(
                """
                SELECT id, title, romaji, hikka_url, hikka_slug, mal_id, mikai, format, episodes, year, status
                FROM anime_titles
                ORDER BY id ASC
                """
            )
            return [dict(r) for r in cur.fetchall()]

    @staticmethod
    def _load_voc_teams() -> List[Dict[str, Any]]:
        with get_cursor() as cur:
            cur.execute(
                """
                SELECT
                    t.id,
                    t.name,
                    t.altname,
                    t.tg,
                    t.youtube,
                    t.tiktok,
                    t.site,
                    t.status,
                    COALESCE(
                        array_agg(fn.name) FILTER (WHERE fn.name IS NOT NULL),
                        '{}'
                    ) AS former_names
                FROM teams t
                LEFT JOIN team_former_names fn ON fn.team_id = t.id
                GROUP BY t.id
                ORDER BY t.name ASC
                """
            )
            return [dict(r) for r in cur.fetchall()]

    @staticmethod
    def _load_voc_releases_for_titles(title_ids: List[int]) -> Dict[int, List[Dict[str, Any]]]:
        if not title_ids:
            return {}
        by_title: Dict[int, List[Dict[str, Any]]] = {}
        with get_cursor() as cur:
            cur.execute(
                """
                SELECT
                    atr.title_id,
                    r.id AS release_id,
                    r.title,
                    r.status,
                    r.episodes,
                    r.episodes_sub,
                    r.dub_info,
                    r.sub_info,
                    r.were_watch,
                    r.version_name,
                    r.is_primary_version,
                    COALESCE(
                        json_agg(
                            json_build_object(
                                'team_id', rt.team_id,
                                'team_name', t.name,
                                'is_collab', rt.is_collab
                            )
                        ) FILTER (WHERE rt.team_id IS NOT NULL),
                        '[]'::json
                    ) AS teams
                FROM anime_title_releases atr
                JOIN anime_releases r ON r.id = atr.release_id
                LEFT JOIN release_teams rt ON rt.release_id = r.id
                LEFT JOIN teams t ON t.id = rt.team_id
                WHERE atr.title_id = ANY(%s)
                GROUP BY atr.title_id, r.id
                ORDER BY r.id ASC
                """,
                (title_ids,),
            )
            for row in cur.fetchall():
                item = dict(row)
                tid = int(item["title_id"])
                by_title.setdefault(tid, []).append(item)
        return by_title

    @staticmethod
    def _build_voc_anime_indexes(
        voc_anime: List[Dict[str, Any]],
    ) -> Tuple[Dict[str, Dict[str, Any]], Dict[int, Dict[str, Any]]]:
        by_slug: Dict[str, Dict[str, Any]] = {}
        by_mal: Dict[int, Dict[str, Any]] = {}
        for row in voc_anime:
            slug = (row.get("hikka_slug") or "").strip().lower()
            if not slug and row.get("hikka_url"):
                slug = HikkaService.extract_slug(row["hikka_url"]).lower()
            if slug and slug not in by_slug:
                by_slug[slug] = row
            mal = row.get("mal_id")
            if mal is not None:
                try:
                    mal_int = int(mal)
                    if mal_int not in by_mal:
                        by_mal[mal_int] = row
                except (TypeError, ValueError):
                    pass
        return by_slug, by_mal

    def _find_matched_mikai_ids(
        self,
        mikai_anime_map: Dict[str, Any],
        voc_anime: List[Dict[str, Any]],
    ) -> List[int]:
        by_slug, by_mal = self._build_voc_anime_indexes(voc_anime)
        matched: List[int] = []
        for raw_id, card in mikai_anime_map.items():
            ids = card.get("ids") or {}
            h_slug = HikkaService.extract_slug(str(ids.get("hikka") or "")).lower()
            mal_id = ids.get("mal")
            if h_slug and h_slug in by_slug:
                matched.append(int(raw_id))
            elif mal_id is not None and str(mal_id).isdigit() and int(mal_id) in by_mal:
                matched.append(int(raw_id))
        return matched

    # ------------------------------------------------------------------
    # Step 3: Team matching engine
    # ------------------------------------------------------------------
    def recompute_team_mappings(
        self,
        snapshot: Optional[Dict[str, Any]] = None,
        reset_unlocked: bool = True,
    ) -> Dict[str, Any]:
        """Rebuilds `team_mappings.json` matching Mikai teams against VOC-ALL teams."""
        snap = snapshot or self.store.read_json(self.store.snapshot_path, self.store.default_snapshot)
        existing_data = self.store.read_json(self.store.mappings_path, self.store.default_mappings)
        existing_mappings = existing_data.get("mappings") or {}

        voc_teams = self._load_voc_teams()
        mikai_teams = snap.get("teams") or {}

        # Build fast lookup maps for VOC-ALL teams
        by_tg: Dict[str, List[Dict[str, Any]]] = {}
        by_name_compact: Dict[str, List[Tuple[Dict[str, Any], str, float]]] = {}
        by_social: Dict[str, List[Dict[str, Any]]] = {}

        for vt in voc_teams:
            tg_norm = normalize_telegram_handle(vt.get("tg"))
            if tg_norm:
                by_tg.setdefault(tg_norm, []).append(vt)

            for field_url in (vt.get("youtube"), vt.get("tiktok"), vt.get("site")):
                s_norm = normalize_social_url(field_url)
                if s_norm:
                    by_social.setdefault(s_norm, []).append(vt)

            name_sources: List[Tuple[str, str, float]] = []
            if vt.get("name"):
                name_sources.append((str(vt["name"]), "name", 1.0))
            for alt in vt.get("altname") or []:
                if alt:
                    name_sources.append((str(alt), "altname", 0.97))
            for former in vt.get("former_names") or []:
                if former:
                    name_sources.append((str(former), "former_name", 0.95))

            for raw_n, src_kind, conf in name_sources:
                _, comp = normalize_team_name(raw_n)
                if comp:
                    by_name_compact.setdefault(comp, []).append((vt, src_kind, conf))

        updated_mappings: Dict[str, Any] = {}
        for tid_str, mt in mikai_teams.items():
            m_name = str(mt.get("name") or "").strip()
            m_slug = str(mt.get("slug") or "").strip()
            links = mt.get("links") or {}
            m_tg = normalize_telegram_handle(links.get("telegram"))

            candidates = self._compute_team_candidates(mt, voc_teams, by_social)
            prev = existing_mappings.get(tid_str)

            # Respect locked manual or pre-locked choices while refreshing metadata & candidates
            if prev and prev.get("locked"):
                updated_mappings[tid_str] = {
                    **prev,
                    "mikai_id": mt.get("id"),
                    "mikai_name": m_name,
                    "mikai_slug": m_slug,
                    "mikai_tg": m_tg,
                    "mikai_links": links,
                    "has_voice": bool(mt.get("hasVoice")),
                    "has_subs": bool(mt.get("hasSubs")),
                    "anime_count": int(mt.get("animeCount") or 0),
                    "candidates": candidates,
                }
                continue

            if prev and not reset_unlocked:
                updated_mappings[tid_str] = {
                    **prev,
                    "mikai_name": m_name,
                    "mikai_slug": m_slug,
                    "mikai_tg": m_tg,
                    "mikai_links": links,
                    "candidates": candidates,
                }
                continue

            matched_ids: List[int] = []
            match_source = "none"
            confidence = 0.0
            status = "review"

            # 1. Exact Telegram match (unique)
            if m_tg and len(by_tg.get(m_tg, [])) == 1:
                vt = by_tg[m_tg][0]
                matched_ids = [int(vt["id"])]
                match_source = "telegram"
                confidence = 1.0
                status = "confirmed"
            else:
                # 2. Exact compact name / altname / former_name match (unique team ID)
                _, m_comp = normalize_team_name(m_name)
                exact_hits = by_name_compact.get(m_comp, []) if m_comp else []
                distinct_team_ids = {int(vt["id"]) for vt, _, _ in exact_hits}
                if len(distinct_team_ids) == 1:
                    best_hit = max(exact_hits, key=lambda x: x[2])
                    matched_ids = [int(best_hit[0]["id"])]
                    match_source = best_hit[1]
                    confidence = float(best_hit[2])
                    status = "confirmed"
                elif candidates:
                    match_source = candidates[0]["reason"]
                    confidence = float(candidates[0]["score"])
                    status = "review"

            updated_mappings[tid_str] = {
                "mikai_id": mt.get("id"),
                "mikai_name": m_name,
                "mikai_slug": m_slug,
                "mikai_tg": m_tg,
                "mikai_links": links,
                "has_voice": bool(mt.get("hasVoice")),
                "has_subs": bool(mt.get("hasSubs")),
                "anime_count": int(mt.get("animeCount") or 0),
                "voc_team_ids": matched_ids,
                "match_source": match_source,
                "confidence": round(confidence, 3),
                "status": status,
                "locked": False,
                "candidates": candidates,
            }

        payload = {"updated_at": _utc_now_iso(), "mappings": updated_mappings}
        self.store.write_json(self.store.mappings_path, payload)
        return payload

    @staticmethod
    def _compute_team_candidates(
        mikai_team: Dict[str, Any],
        voc_teams: List[Dict[str, Any]],
        by_social: Dict[str, List[Dict[str, Any]]],
        top_n: int = 6,
    ) -> List[Dict[str, Any]]:
        m_name = str(mikai_team.get("name") or "")
        links = mikai_team.get("links") or {}
        m_tg = normalize_telegram_handle(links.get("telegram"))

        social_team_ids: Set[int] = set()
        for url_key in ("youtube", "tiktok", "website", "site"):
            s_norm = normalize_social_url(links.get(url_key))
            if s_norm:
                for vt in by_social.get(s_norm, []):
                    social_team_ids.add(int(vt["id"]))

        scored: List[Dict[str, Any]] = []
        for vt in voc_teams:
            vt_id = int(vt["id"])
            best_score = _similarity_score(m_name, str(vt.get("name") or ""))
            reason = "fuzzy"

            for alt in vt.get("altname") or []:
                s = _similarity_score(m_name, str(alt)) * 0.98
                if s > best_score:
                    best_score = s
                    reason = "altname_fuzzy"

            for former in vt.get("former_names") or []:
                s = _similarity_score(m_name, str(former)) * 0.96
                if s > best_score:
                    best_score = s
                    reason = "former_fuzzy"

            if m_tg and normalize_telegram_handle(vt.get("tg")) == m_tg:
                best_score = 1.0
                reason = "telegram"
            elif vt_id in social_team_ids and best_score < 0.92:
                best_score = 0.92
                reason = "social_link"

            if best_score >= 0.42:
                scored.append(
                    {
                        "team_id": vt_id,
                        "name": vt.get("name"),
                        "tg": vt.get("tg") or "",
                        "score": round(best_score, 3),
                        "reason": reason,
                    }
                )

        scored.sort(key=lambda c: (-c["score"], c["name"] or ""))
        return scored[:top_n]

    def update_team_mapping(
        self,
        mikai_team_id: int,
        voc_team_ids: List[int],
        status: str,
        locked: bool = True,
    ) -> Dict[str, Any]:
        if status not in {"confirmed", "review", "ignored"}:
            raise ValueError("Некоректний статус мапінгу команди")

        mappings_doc = self.store.read_json(self.store.mappings_path, self.store.default_mappings)
        mappings = mappings_doc.get("mappings") or {}
        key = str(mikai_team_id)
        entry = mappings.get(key)
        if not entry:
            raise KeyError(f"Команду Mikai #{mikai_team_id} не знайдено в кеші")

        clean_ids = [int(x) for x in dict.fromkeys(voc_team_ids) if int(x) > 0]
        if status == "ignored":
            clean_ids = []

        entry["voc_team_ids"] = clean_ids
        entry["status"] = status
        entry["locked"] = bool(locked)
        entry["match_source"] = "manual" if locked else entry.get("match_source", "manual")
        entry["confidence"] = 1.0 if (status == "confirmed" and clean_ids) else entry.get("confidence", 0.0)
        mappings_doc["updated_at"] = _utc_now_iso()
        self.store.write_json(self.store.mappings_path, mappings_doc)
        return entry

    # ------------------------------------------------------------------
    # Diff Report Computation (Steps 1, 2, 3, 4a, 4b)
    # ------------------------------------------------------------------
    def build_report(self) -> Dict[str, Any]:
        """Computes Steps 1–4b comparison report from cached Mikai snapshot + live DB."""
        snapshot = self.store.read_json(self.store.snapshot_path, self.store.default_snapshot)
        mappings_doc = self.store.read_json(self.store.mappings_path, self.store.default_mappings)
        state = self.store.read_json(self.store.state_path, self.store.default_state)

        voc_anime = self._load_voc_anime()
        voc_teams = self._load_voc_teams()
        voc_team_by_id = {int(t["id"]): t for t in voc_teams}
        by_slug, by_mal = self._build_voc_anime_indexes(voc_anime)

        ignored_anime_ids = {int(x) for x in (state.get("ignored_mikai_anime_ids") or [])}
        ignored_release_keys = {str(x) for x in (state.get("ignored_mikai_release_ids") or [])}
        team_mappings = mappings_doc.get("mappings") or {}

        missing_titles: List[Dict[str, Any]] = []
        missing_mikai_urls: List[Dict[str, Any]] = []
        mismatched_mikai_urls: List[Dict[str, Any]] = []
        matched_pairs: List[Tuple[int, Dict[str, Any], Dict[str, Any], str]] = []

        mikai_anime_map = snapshot.get("anime") or {}
        for raw_id, mcard in mikai_anime_map.items():
            mikai_id = int(raw_id)
            ids = mcard.get("ids") or {}
            titles = mcard.get("titles") or {}
            mikai_slug = str(ids.get("slug") or "")
            mikai_url = build_mikai_anime_url(mikai_id, mikai_slug)

            raw_hikka = str(ids.get("hikka") or "").strip()
            norm_hikka = HikkaService.extract_slug(raw_hikka).lower()
            mal_id = ids.get("mal")

            voc_match: Optional[Dict[str, Any]] = None
            match_by = ""
            if norm_hikka and norm_hikka in by_slug:
                voc_match = by_slug[norm_hikka]
                match_by = "hikka_slug"
            elif mal_id is not None and str(mal_id).isdigit() and int(mal_id) in by_mal:
                voc_match = by_mal[int(mal_id)]
                match_by = "mal_id"

            if not voc_match:
                poster_img = (((mcard.get("images") or {}).get("poster") or {}).get("medium") or {})
                missing_titles.append(
                    {
                        "mikai_id": mikai_id,
                        "mikai_url": mikai_url,
                        "hikka_slug": norm_hikka or raw_hikka,
                        "hikka_url": f"https://hikka.io/anime/{norm_hikka or raw_hikka}" if (norm_hikka or raw_hikka) else None,
                        "mal_id": mal_id,
                        "title_ua": titles.get("ua") or titles.get("english") or titles.get("original") or mikai_slug,
                        "title_original": titles.get("original") or "",
                        "format": mcard.get("format") or "",
                        "year": mcard.get("year"),
                        "episodes": mcard.get("episodes"),
                        "poster": poster_img.get("webp") or poster_img.get("jpg") or "",
                        "ignored": mikai_id in ignored_anime_ids,
                    }
                )
                continue

            matched_pairs.append((mikai_id, mcard, voc_match, mikai_url))
            existing_mikai = (voc_match.get("mikai") or "").strip()
            if not existing_mikai:
                missing_mikai_urls.append(
                    {
                        "voc_anime_id": int(voc_match["id"]),
                        "voc_title": voc_match.get("title") or "",
                        "voc_hikka_slug": voc_match.get("hikka_slug") or norm_hikka,
                        "mikai_id": mikai_id,
                        "mikai_title": titles.get("ua") or titles.get("original") or "",
                        "mikai_url": mikai_url,
                        "match_by": match_by,
                    }
                )
            elif existing_mikai.rstrip("/") != mikai_url.rstrip("/"):
                mismatched_mikai_urls.append(
                    {
                        "voc_anime_id": int(voc_match["id"]),
                        "voc_title": voc_match.get("title") or "",
                        "existing_mikai_url": existing_mikai,
                        "mikai_url": mikai_url,
                        "match_by": match_by,
                    }
                )

        # Load VOC-ALL releases for all matched titles in one query
        matched_voc_title_ids = [int(pair[2]["id"]) for pair in matched_pairs]
        voc_releases_by_title = self._load_voc_releases_for_titles(matched_voc_title_ids)

        missing_releases: List[Dict[str, Any]] = []
        missing_badges: List[Dict[str, Any]] = []
        already_badged_count = 0

        cached_releases_map = snapshot.get("anime_releases") or {}
        for mikai_id, mcard, voc_anime_row, mikai_url in matched_pairs:
            cached_rel_entry = cached_releases_map.get(str(mikai_id))
            if not cached_rel_entry:
                continue

            voc_title_id = int(voc_anime_row["id"])
            voc_rels = voc_releases_by_title.get(voc_title_id, [])
            m_titles = mcard.get("titles") or {}
            anime_label = voc_anime_row.get("title") or m_titles.get("ua") or ""

            for mrel in cached_rel_entry.get("releases") or []:
                m_rel_id = str(mrel.get("id") or "")
                rel_key = make_release_key(mikai_id, m_rel_id)
                kind = str(mrel.get("kind") or "voice")
                m_teams = mrel.get("teams") or []

                resolved_teams, all_confirmed, all_ignored, unmapped_names = self._resolve_mikai_release_teams(
                    m_teams, team_mappings, voc_team_by_id
                )
                if all_ignored or not m_teams:
                    continue

                mapped_voc_team_ids = {int(t["voc_team_id"]) for t in resolved_teams}
                if not mapped_voc_team_ids:
                    # Teams haven't been mapped yet; surface nothing under releases until mapped
                    continue

                matched_voc, match_precision = self._match_voc_releases(
                    voc_rels=voc_rels,
                    mapped_voc_team_ids=mapped_voc_team_ids,
                    fully_mapped=all_confirmed,
                    mikai_kind=kind,
                )

                if not matched_voc:
                    # Missing release in VOC-ALL (only report reliably when all Mikai release teams are confirmed,
                    # or surface partial collab clearly marked)
                    team_names_str = ", ".join(t["voc_team_name"] or t["mikai_name"] for t in resolved_teams)
                    missing_releases.append(
                        {
                            "release_key": rel_key,
                            "mikai_anime_id": mikai_id,
                            "mikai_release_id": m_rel_id,
                            "mikai_url": mikai_url,
                            "voc_anime_id": voc_title_id,
                            "voc_anime_title": anime_label,
                            "voc_anime_episodes": voc_anime_row.get("episodes"),
                            "voc_anime_format": voc_anime_row.get("format"),
                            "voc_anime_year": voc_anime_row.get("year"),
                            "kind": kind,
                            "is_collab": bool(mrel.get("isCollab")) or len(mapped_voc_team_ids) > 1,
                            "teams": resolved_teams,
                            "team_ids": sorted(mapped_voc_team_ids),
                            "teams_label": team_names_str,
                            "unmapped_teams": unmapped_names,
                            "fully_mapped": all_confirmed,
                            "episodes_count": mrel.get("episodesCount"),
                            "last_episode": mrel.get("lastEpisode"),
                            "updated_at": mrel.get("updatedAt"),
                            "ignored": rel_key in ignored_release_keys,
                        }
                    )
                    continue

                # Release exists in VOC-ALL -> Step 4b: check Mikai badge
                lacking_badge = [r for r in matched_voc if not has_mikai_badge(r.get("were_watch"))]
                if not lacking_badge:
                    already_badged_count += 1
                    continue

                is_unambiguous = (
                    all_confirmed
                    and match_precision == "exact"
                    and len(matched_voc) == 1
                    and len(lacking_badge) == 1
                )

                missing_badges.append(
                    {
                        "release_key": rel_key,
                        "mikai_anime_id": mikai_id,
                        "mikai_release_id": m_rel_id,
                        "mikai_url": mikai_url,
                        "voc_anime_id": voc_title_id,
                        "voc_anime_title": anime_label,
                        "kind": kind,
                        "mikai_teams_label": ", ".join(str(t.get("name") or "") for t in m_teams),
                        "episodes_count": mrel.get("episodesCount"),
                        "precision": match_precision,
                        "unambiguous": is_unambiguous,
                        "target_release_id": int(lacking_badge[0]["release_id"]) if is_unambiguous else None,
                        "candidates": [
                            {
                                "release_id": int(vr["release_id"]),
                                "title": vr.get("title") or "",
                                "status": vr.get("status") or "",
                                "version_name": vr.get("version_name") or "",
                                "episodes": vr.get("episodes") or "",
                                "episodes_sub": vr.get("episodes_sub") or "",
                                "dub_info": vr.get("dub_info") or [],
                                "sub_info": vr.get("sub_info") or [],
                                "has_badge": has_mikai_badge(vr.get("were_watch")),
                                "teams": [t.get("team_name") for t in (vr.get("teams") or []) if t.get("team_name")],
                            }
                            for vr in matched_voc
                        ],
                    }
                )

        # Build Step 3 teams list sorted: review first -> confirmed -> ignored
        status_order = {"review": 0, "confirmed": 1, "ignored": 2}
        team_rows: List[Dict[str, Any]] = []
        for entry in team_mappings.values():
            resolved_names = [
                voc_team_by_id[vid]["name"]
                for vid in (entry.get("voc_team_ids") or [])
                if vid in voc_team_by_id
            ]
            team_rows.append({**entry, "voc_team_names": resolved_names})
        team_rows.sort(key=lambda r: (status_order.get(r.get("status", "review"), 3), -int(r.get("anime_count") or 0), r.get("mikai_name") or ""))

        active_missing_titles = [t for t in missing_titles if not t["ignored"]]
        active_missing_releases = [r for r in missing_releases if not r["ignored"]]
        unambiguous_badges = [b for b in missing_badges if b["unambiguous"]]

        return {
            "summary": {
                "mikai_anime_total": len(mikai_anime_map),
                "matched_anime_total": len(matched_pairs),
                "missing_titles_active": len(active_missing_titles),
                "missing_titles_ignored": len(missing_titles) - len(active_missing_titles),
                "missing_mikai_urls": len(missing_mikai_urls),
                "mismatched_mikai_urls": len(mismatched_mikai_urls),
                "teams_total": len(team_rows),
                "teams_confirmed": sum(1 for r in team_rows if r.get("status") == "confirmed" and r.get("voc_team_ids")),
                "teams_review": sum(1 for r in team_rows if r.get("status") == "review"),
                "teams_ignored": sum(1 for r in team_rows if r.get("status") == "ignored"),
                "cached_release_anime_total": len(cached_releases_map),
                "missing_releases_active": len(active_missing_releases),
                "missing_releases_ignored": len(missing_releases) - len(active_missing_releases),
                "badges_missing_total": len(missing_badges),
                "badges_unambiguous": len(unambiguous_badges),
                "badges_ambiguous": len(missing_badges) - len(unambiguous_badges),
                "badges_already_present": already_badged_count,
            },
            "missing_titles": missing_titles,
            "missing_mikai_urls": missing_mikai_urls,
            "mismatched_mikai_urls": mismatched_mikai_urls,
            "teams": team_rows,
            "missing_releases": missing_releases,
            "missing_badges": missing_badges,
            "voc_teams": [
                {"id": int(t["id"]), "name": t["name"], "tg": t.get("tg") or ""}
                for t in voc_teams
            ],
        }

    @staticmethod
    def _resolve_mikai_release_teams(
        m_teams: List[Dict[str, Any]],
        team_mappings: Dict[str, Any],
        voc_team_by_id: Dict[int, Dict[str, Any]],
    ) -> Tuple[List[Dict[str, Any]], bool, bool, List[str]]:
        resolved: List[Dict[str, Any]] = []
        unmapped: List[str] = []
        all_confirmed = True
        ignored_count = 0

        for mt in m_teams:
            tid = mt.get("id")
            mname = str(mt.get("name") or f"Mikai #{tid}")
            mapping = team_mappings.get(str(tid))
            if not mapping:
                all_confirmed = False
                unmapped.append(mname)
                continue
            status = mapping.get("status")
            if status == "ignored":
                ignored_count += 1
                continue
            voc_ids = [int(v) for v in (mapping.get("voc_team_ids") or []) if int(v) in voc_team_by_id]
            if status != "confirmed" or not voc_ids:
                all_confirmed = False
                unmapped.append(mname)
                continue
            for vid in voc_ids:
                resolved.append(
                    {
                        "mikai_team_id": tid,
                        "mikai_name": mname,
                        "voc_team_id": vid,
                        "voc_team_name": voc_team_by_id[vid]["name"],
                    }
                )

        all_ignored = bool(m_teams) and ignored_count == len(m_teams)
        return resolved, all_confirmed, all_ignored, unmapped

    @staticmethod
    def _match_voc_releases(
        voc_rels: List[Dict[str, Any]],
        mapped_voc_team_ids: Set[int],
        fully_mapped: bool,
        mikai_kind: str,
    ) -> Tuple[List[Dict[str, Any]], str]:
        """Matches VOC-ALL releases for a title against Mikai team IDs and kind."""
        team_matches: List[Tuple[Dict[str, Any], bool]] = []
        for vr in voc_rels:
            vr_team_ids = {int(t["team_id"]) for t in (vr.get("teams") or []) if t.get("team_id") is not None}
            if not vr_team_ids:
                continue
            if vr_team_ids == mapped_voc_team_ids and fully_mapped:
                team_matches.append((vr, True))
            elif vr_team_ids & mapped_voc_team_ids:
                team_matches.append((vr, False))

        if not team_matches:
            return [], "none"

        exact_kind_exact_teams: List[Dict[str, Any]] = []
        exact_kind_partial_teams: List[Dict[str, Any]] = []
        combined_sub_fallback: List[Dict[str, Any]] = []

        for vr, is_exact_team_set in team_matches:
            has_dub, has_sub, is_sub_only = classify_voc_release_kind(vr)
            kind_ok = is_sub_only if mikai_kind == "sub" else not is_sub_only
            if kind_ok:
                if is_exact_team_set:
                    exact_kind_exact_teams.append(vr)
                else:
                    exact_kind_partial_teams.append(vr)
            elif mikai_kind == "sub" and has_sub and has_dub:
                # Dub release that also contains subtitles
                combined_sub_fallback.append(vr)

        if exact_kind_exact_teams:
            return exact_kind_exact_teams, "exact"
        if exact_kind_partial_teams:
            return exact_kind_partial_teams, "partial_team"
        if combined_sub_fallback:
            return combined_sub_fallback, "combined_sub"
        return [], "none"

    # ------------------------------------------------------------------
    # Write actions to PostgreSQL & JSON state
    # ------------------------------------------------------------------
    def apply_mikai_urls(
        self,
        items: List[Dict[str, Any]],
        allow_overwrite: bool = False,
    ) -> Dict[str, Any]:
        """Writes `anime_titles.mikai` for matched anime IDs and invalidates cache."""
        updated = 0
        skipped = 0
        with get_cursor() as cur:
            for item in items:
                voc_id = int(item["voc_anime_id"])
                url = str(item["mikai_url"]).strip()
                if not url.startswith("https://mikai.me/"):
                    skipped += 1
                    continue
                if allow_overwrite:
                    cur.execute(
                        "UPDATE anime_titles SET mikai = %s, last_edited = CURRENT_TIMESTAMP WHERE id = %s",
                        (url, voc_id),
                    )
                else:
                    cur.execute(
                        """
                        UPDATE anime_titles
                        SET mikai = %s, last_edited = CURRENT_TIMESTAMP
                        WHERE id = %s AND (mikai IS NULL OR BTRIM(mikai) = '')
                        """,
                        (url, voc_id),
                    )
                if cur.rowcount > 0:
                    updated += 1
                else:
                    skipped += 1

        if updated > 0:
            cache.invalidate()
        return {"updated": updated, "skipped": skipped}

    def quick_import_title(self, hikka_slug: str, mikai_url: str) -> Dict[str, Any]:
        """Imports a missing title via HikkaService and persists its Mikai URL."""
        clean_slug = HikkaService.extract_slug(hikka_slug)
        if not clean_slug:
            raise ValueError("Некоректний Hikka slug")

        existing = AdminRepository.find_existing_anime(slug=clean_slug)
        if existing:
            if mikai_url:
                self.apply_mikai_urls([{"voc_anime_id": int(existing["id"]), "mikai_url": mikai_url}], allow_overwrite=False)
            return {"anime": existing, "created": False}

        hikka_data = HikkaService.fetch_anime_by_slug(clean_slug)
        if not hikka_data:
            raise LookupError(f"Не вдалося отримати метадані з Hikka API для '{clean_slug}'")

        hikka_data["mikai"] = mikai_url
        created = AdminRepository.create_anime(hikka_data)
        cache.invalidate()
        return {"anime": created, "created": True}

    def set_ignored_titles(self, mikai_anime_ids: Iterable[int], ignored: bool) -> Dict[str, Any]:
        state = self.store.read_json(self.store.state_path, self.store.default_state)
        current = {int(x) for x in (state.get("ignored_mikai_anime_ids") or [])}
        targets = {int(x) for x in mikai_anime_ids}
        if ignored:
            current |= targets
        else:
            current -= targets
        state["ignored_mikai_anime_ids"] = sorted(current)
        self.store.write_json(self.store.state_path, state)
        return {"ignored_count": len(state["ignored_mikai_anime_ids"])}

    def set_ignored_releases(self, release_keys: Iterable[str], ignored: bool) -> Dict[str, Any]:
        state = self.store.read_json(self.store.state_path, self.store.default_state)
        current = {str(x) for x in (state.get("ignored_mikai_release_ids") or [])}
        targets = {str(x) for x in release_keys}
        if ignored:
            current |= targets
        else:
            current -= targets
        state["ignored_mikai_release_ids"] = sorted(current)
        self.store.write_json(self.store.state_path, state)
        return {"ignored_count": len(state["ignored_mikai_release_ids"])}

    def apply_mikai_badges(self, release_ids: Iterable[int]) -> Dict[str, Any]:
        """Appends `{"name": "Мікай", "color": "blue"}` to `were_watch` without duplicating."""
        clean_ids = sorted({int(x) for x in release_ids if int(x) > 0})
        if not clean_ids:
            return {"updated": 0, "already_had": 0}

        updated = 0
        already_had = 0
        with get_cursor() as cur:
            cur.execute("SELECT id, were_watch FROM anime_releases WHERE id = ANY(%s)", (clean_ids,))
            rows = cur.fetchall()
            for row in rows:
                ww = row["were_watch"] if isinstance(row["were_watch"], list) else []
                if has_mikai_badge(ww):
                    already_had += 1
                    continue
                new_ww = [*ww, dict(MIKAI_BADGE)]
                cur.execute(
                    "UPDATE anime_releases SET were_watch = %s::jsonb, last_edited = CURRENT_TIMESTAMP WHERE id = %s",
                    (json.dumps(new_ww, ensure_ascii=False), int(row["id"])),
                )
                updated += 1

        if updated > 0:
            cache.invalidate()
        return {"updated": updated, "already_had": already_had}

    def quick_create_release(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Creates a new VOC-ALL release from Mikai data with the Mikai badge attached."""
        title_id = int(payload["title_id"])
        with get_cursor() as cur:
            cur.execute("SELECT id, title FROM anime_titles WHERE id = %s", (title_id,))
            anime_row = cur.fetchone()
        if not anime_row:
            raise LookupError(f"Тайтл VOC-ALL #{title_id} не знайдено")

        kind = str(payload.get("kind") or "voice")
        team_ids = [int(t) for t in (payload.get("team_ids") or []) if int(t) > 0]
        is_collab = bool(payload.get("is_collab")) or len(team_ids) > 1
        release_title = str(payload.get("title") or anime_row["title"]).strip() or anime_row["title"]

        episodes = str(payload.get("episodes") or "").strip() or None
        episodes_sub = str(payload.get("episodes_sub") or "").strip() or None
        dub_info = payload.get("dub_info") or []
        sub_info = payload.get("sub_info") or []
        status = str(payload.get("status") or ("Субтитровано" if kind == "sub" else "В процесі")).strip()
        version_name = str(payload.get("version_name") or "").strip() or None

        release_data = {
            "title": release_title,
            "status": status,
            "episodes": episodes,
            "episodes_sub": episodes_sub,
            "dub_info": dub_info,
            "sub_info": sub_info,
            "were_watch": [dict(MIKAI_BADGE)],
            "torrent_links": [],
            "version_name": version_name,
            "is_primary_version": True,
        }

        created = AdminReleaseRepository.create_release(
            release_data,
            title_ids=[title_id],
            team_ids=team_ids,
            is_collab=is_collab,
        )
        cache.invalidate()
        return created
