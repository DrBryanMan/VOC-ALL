"""HTTP client for the Mikai.me Public API v1.4."""

from __future__ import annotations

import logging
import threading
import time
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib.parse import urlencode

import requests

from backend.app.config import settings

logger = logging.getLogger(__name__)

BASE_URL = "https://api.mikai.me/public/v1"
DEFAULT_USER_AGENT = "VOC-ALL-MikaiAggregator/1.0"
DEFAULT_PAGE_LIMIT = 50


class MikaiApiError(RuntimeError):
    """Raised when a Mikai API request fails or returns an invalid payload."""

    def __init__(self, message: str, status_code: Optional[int] = None):
        super().__init__(message)
        self.status_code = status_code


class _RateLimiter:
    """Thread-safe spacing limiter to stay safely below Mikai's 600 req/min quota."""

    def __init__(self, max_per_second: float = 8.0):
        self._min_interval = 1.0 / max(max_per_second, 0.5)
        self._lock = threading.Lock()
        self._next_allowed = 0.0

    def acquire(self) -> None:
        sleep_for = 0.0
        with self._lock:
            now = time.monotonic()
            if now < self._next_allowed:
                sleep_for = self._next_allowed - now
                self._next_allowed += self._min_interval
            else:
                self._next_allowed = now + self._min_interval
        if sleep_for > 0:
            time.sleep(sleep_for)


class MikaiClient:
    """Thread-safe HTTP client for Mikai Public API v1."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        base_url: str = BASE_URL,
        max_per_second: float = 8.0,
        timeout: float = 20.0,
    ):
        self.api_key = (api_key if api_key is not None else settings.MIKAI_API_KEY).strip()
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self._limiter = _RateLimiter(max_per_second=max_per_second)
        self._local = threading.local()

    def _get_session(self) -> requests.Session:
        session = getattr(self._local, "session", None)
        if session is None:
            session = requests.Session()
            session.headers.update(
                {
                    "Accept": "application/json",
                    "User-Agent": DEFAULT_USER_AGENT,
                }
            )
            if self.api_key:
                session.headers["Authorization"] = f"Bearer {self.api_key}"
            self._local.session = session
        return session

    def _request(
        self,
        method: str,
        path: str,
        params: Optional[Dict[str, Any]] = None,
        etag: Optional[str] = None,
        max_attempts: int = 3,
    ) -> Tuple[Optional[Dict[str, Any]], Optional[str], bool]:
        """Executes an API request with rate-limiting, retries, and ETag support.

        Returns `(payload, new_etag, not_modified)`.
        """
        if not self.api_key:
            raise MikaiApiError("MIKAI_API_KEY не налаштовано в .env", status_code=401)

        url = f"{self.base_url}/{path.lstrip('/')}"
        if params:
            filtered = {k: v for k, v in params.items() if v is not None}
            if filtered:
                url = f"{url}?{urlencode(filtered)}"

        req_headers: Dict[str, str] = {}
        if etag:
            req_headers["If-None-Match"] = etag

        last_error: Optional[Exception] = None
        for attempt in range(1, max_attempts + 1):
            self._limiter.acquire()
            try:
                resp = self._get_session().request(
                    method=method,
                    url=url,
                    headers=req_headers,
                    timeout=self.timeout,
                )
            except requests.RequestException as exc:
                last_error = exc
                if attempt < max_attempts:
                    time.sleep(0.6 * attempt)
                    continue
                raise MikaiApiError(f"Мережева помилка Mikai API: {exc}") from exc

            if resp.status_code == 304:
                return None, resp.headers.get("ETag") or etag, True

            if resp.status_code == 429 or resp.status_code >= 500:
                retry_after = resp.headers.get("Retry-After")
                delay = float(retry_after) if retry_after and retry_after.isdigit() else (0.8 * attempt)
                last_error = MikaiApiError(
                    f"Mikai API HTTP {resp.status_code}",
                    status_code=resp.status_code,
                )
                if attempt < max_attempts:
                    time.sleep(min(delay, 10.0))
                    continue
                raise last_error

            if not resp.ok:
                detail = resp.text[:300].strip()
                raise MikaiApiError(
                    f"Mikai API помилка HTTP {resp.status_code}: {detail}",
                    status_code=resp.status_code,
                )

            try:
                data = resp.json()
            except ValueError as exc:
                raise MikaiApiError(f"Некоректний JSON від Mikai API ({url})") from exc

            if not isinstance(data, dict) or data.get("ok") is False:
                raise MikaiApiError(f"Mikai API повернув помилку: {data}")

            return data, resp.headers.get("ETag"), False

        raise MikaiApiError(f"Не вдалося виконати запит до {path}: {last_error}")

    def get_me(self) -> Dict[str, Any]:
        """Verifies API key status and rate-limit metadata."""
        data, _, _ = self._request("GET", "/me")
        return (data or {}).get("result") or {}

    def fetch_all_teams(
        self,
        progress_cb: Optional[Callable[[int, int], None]] = None,
    ) -> List[Dict[str, Any]]:
        """Fetches the complete list of Mikai teams."""
        return self._fetch_paginated("/teams", limit=DEFAULT_PAGE_LIMIT, id_extractor=lambda item: item.get("id"), progress_cb=progress_cb)

    def fetch_all_anime(
        self,
        progress_cb: Optional[Callable[[int, int], None]] = None,
    ) -> List[Dict[str, Any]]:
        """Fetches the complete catalog of Mikai anime cards using limit=50."""
        return self._fetch_paginated(
            "/anime",
            limit=DEFAULT_PAGE_LIMIT,
            id_extractor=lambda item: (item.get("ids") or {}).get("mikai"),
            progress_cb=progress_cb,
        )

    def fetch_anime_player_releases(
        self,
        ref: int | str,
        etag: Optional[str] = None,
    ) -> Tuple[Optional[Dict[str, Any]], Optional[str], bool]:
        """Fetches player release summaries (kind, isCollab, teams, episodesCount) without episodes."""
        data, new_etag, not_modified = self._request(
            "GET",
            f"/anime/{ref}/player",
            params={"episodes": "false"},
            etag=etag,
        )
        if not_modified or not data:
            return None, new_etag, not_modified
        return data.get("result") or {}, new_etag, False

    def fetch_updates_since(
        self,
        since_iso: Optional[str] = None,
        max_pages: int = 20,
    ) -> List[Dict[str, Any]]:
        """Fetches incremental release updates ordered ascending (or latest page if no cursor)."""
        if not since_iso:
            data, _, _ = self._request(
                "GET",
                "/updates",
                params={"order": "desc", "limit": DEFAULT_PAGE_LIMIT, "page": 1},
            )
            return list((data or {}).get("result") or [])

        items: List[Dict[str, Any]] = []
        page = 1
        while page <= max_pages:
            data, _, _ = self._request(
                "GET",
                "/updates",
                params={"order": "asc", "since": since_iso, "limit": DEFAULT_PAGE_LIMIT, "page": page},
            )
            batch = (data or {}).get("result") or []
            if not batch:
                break
            items.extend(batch)
            total_pages = int((data or {}).get("pages") or 1)
            if page >= total_pages:
                break
            page += 1
        return items

    def _fetch_paginated(
        self,
        path: str,
        limit: int,
        id_extractor: Callable[[Dict[str, Any]], Any],
        progress_cb: Optional[Callable[[int, int], None]] = None,
    ) -> List[Dict[str, Any]]:
        first, _, _ = self._request("GET", path, params={"limit": limit, "page": 1})
        total_pages = max(int((first or {}).get("pages") or 1), 1)
        items: List[Dict[str, Any]] = []
        seen: set[Any] = set()

        def append_batch(batch: List[Dict[str, Any]]) -> None:
            for item in batch:
                item_id = id_extractor(item)
                if item_id is not None:
                    if item_id in seen:
                        continue
                    seen.add(item_id)
                items.append(item)

        append_batch((first or {}).get("result") or [])
        if progress_cb:
            progress_cb(1, total_pages)

        for page in range(2, total_pages + 1):
            payload, _, _ = self._request("GET", path, params={"limit": limit, "page": page})
            batch = (payload or {}).get("result") or []
            if not batch:
                break
            append_batch(batch)
            if progress_cb:
                progress_cb(page, total_pages)

        return items
