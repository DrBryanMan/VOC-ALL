"""
In-memory thread-safe TTL cache for VOC-ALL.
Used for caching heavy read queries like filters, stats, and metadata.
"""

import time
import threading
from typing import Any, Dict, Tuple, Optional


class TTLCache:
    def __init__(self, default_ttl_seconds: int = 60):
        self.default_ttl = default_ttl_seconds
        self._cache: Dict[str, Tuple[float, Any]] = {}
        self._lock = threading.Lock()

    def get(self, key: str) -> Optional[Any]:
        with self._lock:
            item = self._cache.get(key)
            if item is None:
                return None
            expires_at, value = item
            if time.time() > expires_at:
                del self._cache[key]
                return None
            return value

    def set(self, key: str, value: Any, ttl_seconds: Optional[int] = None) -> None:
        ttl = ttl_seconds if ttl_seconds is not None else self.default_ttl
        with self._lock:
            self._cache[key] = (time.time() + ttl, value)

    def invalidate(self, prefix: Optional[str] = None) -> int:
        with self._lock:
            if prefix is None:
                removed = len(self._cache)
                self._cache.clear()
                return removed
            keys_to_del = [k for k in self._cache if k.startswith(prefix)]
            for k in keys_to_del:
                del self._cache[k]
            return len(keys_to_del)

    def stats(self) -> Dict[str, Any]:
        """Повертає актуальну статистику записів у пам'яті (без прострочених)."""
        now = time.time()
        with self._lock:
            expired = [k for k, (expires_at, _) in self._cache.items() if now > expires_at]
            for k in expired:
                del self._cache[k]
            return {
                "entries": len(self._cache),
                "default_ttl_seconds": self.default_ttl,
                "keys": sorted(self._cache.keys())[:25],
            }


cache = TTLCache(default_ttl_seconds=60)
