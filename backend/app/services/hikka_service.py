"""
Service for interacting with Hikka API (hikka.io and fallback forge API).
Handles fetching, normalization, merging, and seasonal queries.
"""

import re
import threading
import time
from collections import defaultdict, deque
from datetime import datetime
from typing import Dict, Any, Optional, List, Tuple
from urllib.parse import urlparse
import httpx

from backend.app.cache import cache

HEADERS = {
    "User-Agent": "VOC-ALL-Catalog/1.0 (AdminBot; Contact: admin@voc-all.ua)",
    "Accept": "application/json",
}

STATUS_MAP = {
    "finished": "finished",
    "released": "finished",
    "complete": "finished",
    "completed": "finished",
    "ongoing": "ongoing",
    "airing": "ongoing",
    "releasing": "ongoing",
    "anons": "announced",
    "announced": "announced",
    "not_yet_released": "announced",
    "upcoming": "announced",
}

SEASON_MAP = {
    "winter": "winter",
    "spring": "spring",
    "summer": "summer",
    "fall": "fall",
    "autumn": "fall",
    "зима": "winter",
    "весна": "spring",
    "літо": "summer",
    "осінь": "fall",
}

FORMAT_MAP = {
    "tv": "ТБ",
    "tv_series": "ТБ",
    "movie": "Фільм",
    "ova": "ОВА",
    "ona": "ОМА",
    "special": "Спешл",
    "sp": "Спешл",
    "clip": "Кліп",
    "music": "Кліп",
    "recap": "Рекап",
    "compilation": "Компіляція",
    "other": "Інше",
}


class HikkaService:
    _http_client: Optional[httpx.Client] = None
    _client_lock = threading.Lock()

    @classmethod
    def _get_client(cls) -> httpx.Client:
        """Returns a shared connection-pooled httpx.Client instance."""
        if cls._http_client is None or cls._http_client.is_closed:
            with cls._client_lock:
                if cls._http_client is None or cls._http_client.is_closed:
                    cls._http_client = httpx.Client(
                        timeout=12.0,
                        headers=HEADERS,
                        limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
                    )
        return cls._http_client

    @staticmethod
    def extract_slug(url_or_slug: str) -> str:
        """Extracts slug from Hikka URL (including dev.hikka.io) or returns slug as is."""
        clean = (url_or_slug or "").strip()
        if not clean:
            return ""
        # Normalize scheme-less domain URLs like hikka.io/anime/... or dev.hikka.io/anime/...
        if clean.startswith(("hikka.io/", "www.hikka.io/", "dev.hikka.io/")):
            clean = f"https://{clean}"
        if clean.startswith("http://") or clean.startswith("https://"):
            parsed = urlparse(clean)
            path_parts = [p for p in parsed.path.split("/") if p]
            if not path_parts:
                return ""
            if "anime" in path_parts:
                idx = path_parts.index("anime")
                if idx + 1 < len(path_parts):
                    return path_parts[idx + 1]
            return path_parts[-1]
        return clean.split("?")[0].split("#")[0].strip("/")

    @classmethod
    def fetch_anime_by_slug(cls, slug_or_url: str) -> Optional[Dict[str, Any]]:
        """Fetches metadata for a single anime from Hikka API or Forge fallback."""
        slug = cls.extract_slug(slug_or_url)
        if not slug:
            return None

        data = None

        # 1. Primary Source: official Hikka API
        primary_url = f"https://api.hikka.io/anime/{slug}"
        try:
            resp = cls._get_client().get(primary_url, timeout=10.0)
            if resp.status_code == 200:
                data = resp.json()
        except Exception:
            data = None

        # 2. Fallback: Hikka Forge API if primary fails
        if not data:
            forge_url = f"https://hikka-forge.lorgon.dev/anime/{slug}"
            try:
                resp = cls._get_client().get(forge_url, timeout=10.0)
                if resp.status_code == 200:
                    data = resp.json()
            except Exception:
                pass

        if not data:
            return None

        return cls.normalize_hikka_item(data, default_slug=slug)

    @staticmethod
    def format_episodes(
        status: Optional[str],
        episodes_total: Any,
        episodes_released: Any,
        episodes_fallback: Any = None,
    ) -> str:
        """
        Determines formatted episodes count based on Hikka metadata:
        - If episodes_total > 0: exact total (e.g. '12', '24').
        - If episodes_total unknown but episodes_released > 0:
            - If ongoing/airing: 'X+' (e.g. '4+', '1181+').
            - If finished: 'X' (e.g. '12').
        - If both total and released are 0/None: '?'
        """
        def _to_int(val):
            if val is None:
                return None
            try:
                v = int(val)
                return v if v > 0 else None
            except (ValueError, TypeError):
                return None

        tot = _to_int(episodes_total)
        rel = _to_int(episodes_released)
        fb = _to_int(episodes_fallback)

        norm_status = str(status or "").lower().strip()
        is_ongoing = norm_status in ("ongoing", "airing", "releasing")

        if tot is not None:
            return str(tot)

        if rel is not None:
            if is_ongoing:
                return f"{rel}+"
            return str(rel)

        if fb is not None:
            return str(fb)

        return "?"

    @classmethod
    def normalize_hikka_item(cls, data: Dict[str, Any], default_slug: Optional[str] = None) -> Dict[str, Any]:
        """Normalizes a raw Hikka API item into VOC-ALL schema structure."""
        slug = data.get("slug") or default_slug or ""
        # Priority: ua -> ja -> en -> native. Never fall back to slug.
        raw_ua = (data.get("title_ua") or "").strip()
        raw_title = (data.get("title") or "").strip()
        title_ua = raw_ua or (raw_title if raw_title and raw_title != slug else "")
        title_ja = (data.get("title_ja") or "").strip()
        title_en_val = (data.get("title_en") or "").strip()
        title_native = (data.get("title_native") or "").strip()
        other_fallback = (data.get("name") or "").strip() or (data.get("romaji") or "").strip()
        if other_fallback == slug:
            other_fallback = ""

        title = title_ua or title_ja or title_en_val or title_native or other_fallback or None
        romaji = (
            (data.get("title_ja") or "").strip()
            or (data.get("romaji") or "").strip()
            or (data.get("title_romanized") or "").strip()
            or (data.get("title_native") or "").strip()
            or (data.get("title_original") or "").strip()
            or None
        )

        # Year
        year = None
        if data.get("year"):
            year = str(data.get("year"))
        elif data.get("start_date") or data.get("aired_on"):
            date_val = str(data.get("start_date") or data.get("aired_on"))
            match = re.search(r"\b(19\d\d|20\d\d)\b", date_val)
            if match:
                year = match.group(1)

        # Status
        raw_status = str(data.get("status") or "").lower().strip()
        current_year = str(datetime.now().year)
        status_val = STATUS_MAP.get(raw_status, "announced" if year and str(year) >= current_year else "finished")

        # Season
        raw_season = str(data.get("season") or "").lower().strip()
        season_val = SEASON_MAP.get(raw_season)
        if not season_val and raw_season:
            for k, v in SEASON_MAP.items():
                if k in raw_season:
                    season_val = v
                    break

        # Episodes
        episodes_str = cls.format_episodes(
            status=status_val,
            episodes_total=data.get("episodes_total"),
            episodes_released=data.get("episodes_released"),
            episodes_fallback=data.get("episodes"),
        )

        # Poster
        poster_url = None
        raw_image = data.get("image") or data.get("imageUrl") or data.get("cover")
        if isinstance(raw_image, dict):
            poster_url = raw_image.get("original") or raw_image.get("main") or raw_image.get("url")
        elif isinstance(raw_image, str):
            poster_url = raw_image

        # Format
        raw_format = str(data.get("media_type") or data.get("format") or data.get("kind") or "").lower().strip()
        format_val = FORMAT_MAP.get(raw_format)
        if not format_val and raw_format:
            ukr_formats = {"тб": "ТБ", "фільм": "Фільм", "ова": "ОВА", "ома": "ОМА", "спешл": "Спешл", "інше": "Інше"}
            format_val = ukr_formats.get(raw_format, data.get("format") or data.get("media_type"))

        # Source
        raw_source = str(data.get("source") or "").lower().strip()
        source_val = raw_source if raw_source else None

        # Scores
        score_mal = data.get("score") or data.get("scoreMAL")
        score_hikka = data.get("native_score") or data.get("scoreHikka")
        mal_id_val = data.get("mal_id") or data.get("malId")

        raw_synonyms = data.get("synonyms") or []
        if isinstance(raw_synonyms, str):
            synonyms = [s.strip() for s in raw_synonyms.split(",") if s.strip()]
        elif isinstance(raw_synonyms, list):
            synonyms = [str(s).strip() for s in raw_synonyms if str(s).strip()]
        else:
            synonyms = []

        title_en = (data.get("title_en") or "").strip() or None
        if title_en:
            already_in_synonyms = any(s.lower() == title_en.lower() for s in synonyms)
            is_same_as_title = bool(title and str(title).strip().lower() == title_en.lower())
            is_same_as_romaji = bool(romaji and str(romaji).strip().lower() == title_en.lower())
            if not already_in_synonyms and not is_same_as_title and not is_same_as_romaji:
                synonyms.append(title_en)

        clean_synonyms = []
        for s in synonyms:
            cleaned = re.sub(r"\s*\(\s*суб\s*\)\s*$", "", s, flags=re.IGNORECASE).strip()
            if cleaned and cleaned.lower() != (title or "").lower():
                if not any(x.lower() == cleaned.lower() for x in clean_synonyms):
                    clean_synonyms.append(cleaned)

        return {
            "title": title,
            "romaji": romaji,
            "synonyms": clean_synonyms,
            "format": format_val,
            "year": year,
            "genre": None,
            "status": status_val,
            "season": season_val,
            "source": source_val,
            "duration": data.get("duration"),
            "episodes": episodes_str,
            "score_mal": float(score_mal) if score_mal else None,
            "score_hikka": float(score_hikka) if score_hikka else None,
            "poster": poster_url,
            "hikka_poster": poster_url,
            "hikka_url": f"https://hikka.io/anime/{slug}" if slug else None,
            "mal_id": int(mal_id_val) if mal_id_val else None,
            "slug": slug,
        }

    @classmethod
    def fetch_seasonal_anime(
        cls, year: int, season: str, page: int = 1, size: int = 50
    ) -> Dict[str, Any]:
        """Fetches seasonal anime from Hikka POST /anime or Forge fallback."""
        canonical_season = SEASON_MAP.get(season.lower(), season.lower())
        results = []
        total = 0
        pages = 1

        # 1. Primary: POST https://api.hikka.io/anime
        primary_url = f"https://api.hikka.io/anime?page={page}&size={size}"
        payload = {
            "season": [canonical_season],
            "years": [year, year],
        }

        try:
            resp = cls._get_client().post(primary_url, json=payload, timeout=12.0)
            if resp.status_code == 200:
                resp_json = resp.json()
                raw_items = resp_json.get("list") or []
                pagination = resp_json.get("pagination") or {}
                total = pagination.get("total", len(raw_items))
                pages = pagination.get("pages", 1)
                for it in raw_items:
                    normalized = cls.normalize_hikka_item(it)
                    raw_fmt = str(it.get("media_type") or it.get("format") or it.get("kind") or "").lower().strip()
                    norm_fmt = str(normalized.get("format") or "").lower().strip()
                    if raw_fmt in ("clip", "music", "кліп") or norm_fmt in ("кліп", "clip", "music"):
                        continue
                    results.append(normalized)
        except Exception:
            results = []

        # 2. Fallback: Hikka Forge API if primary returned 0 results or failed
        if not results:
            forge_url = f"https://hikka-forge.lorgon.dev/anime?year={year}&season={canonical_season}"
            try:
                resp = cls._get_client().get(forge_url, timeout=12.0)
                if resp.status_code == 200:
                    resp_json = resp.json()
                    raw_items = resp_json.get("content") or resp_json.get("items") or []
                    total = len(raw_items)
                    pages = 1
                    for it in raw_items:
                        normalized = cls.normalize_hikka_item(it)
                        raw_fmt = str(it.get("media_type") or it.get("format") or it.get("kind") or "").lower().strip()
                        norm_fmt = str(normalized.get("format") or "").lower().strip()
                        if raw_fmt in ("clip", "music", "кліп") or norm_fmt in ("кліп", "clip", "music"):
                            continue
                        results.append(normalized)
            except Exception:
                pass

        return {
            "items": results,
            "total": len(results),
            "page": page,
            "pages": pages,
            "year": year,
            "season": canonical_season,
        }

    @classmethod
    def merge_and_diff(
        cls, current: Dict[str, Any], parsed: Dict[str, Any]
    ) -> Tuple[Dict[str, Any], Dict[str, Any]]:
        """Merges parsed Hikka fields into existing anime record, producing payload and diff."""
        changes = {}

        def check_change(key: str, old_val: Any, new_val: Any):
            if new_val is not None and str(new_val).strip() != "" and str(old_val or "").strip() != str(new_val).strip():
                changes[key] = {"old": old_val, "new": new_val}

        # Status change check
        if parsed.get("status"):
            check_change("status", current.get("status"), parsed["status"])

        # Episodes change check
        if parsed.get("episodes"):
            check_change("episodes", current.get("episodes"), parsed["episodes"])

        # Score changes
        if parsed.get("score_hikka") is not None:
            check_change("score_hikka", current.get("score_hikka"), parsed["score_hikka"])
        if parsed.get("score_mal") is not None:
            check_change("score_mal", current.get("score_mal"), parsed["score_mal"])

        # Year / Season / Format / Duration
        if parsed.get("year"):
            check_change("year", current.get("year"), parsed["year"])
        if parsed.get("season"):
            check_change("season", current.get("season"), parsed["season"])
        if parsed.get("format"):
            check_change("format", current.get("format"), parsed["format"])
        if parsed.get("duration") is not None:
            check_change("duration", current.get("duration"), parsed["duration"])

        # Prepare payload for update
        merged_synonyms = list(current.get("synonyms") or [])
        if parsed.get("synonyms"):
            for s in parsed["synonyms"]:
                if s and not any(existing.lower() == s.lower() for existing in merged_synonyms):
                    merged_synonyms.append(s)

        merged_payload = {
            "title": (current.get("title") or "").strip() or parsed.get("title"),
            "romaji": parsed.get("romaji") or current.get("romaji"),
            "synonyms": merged_synonyms,
            "format": parsed.get("format") or current.get("format"),
            "format_cpr": current.get("format_cpr"),
            "year": parsed.get("year") or current.get("year"),
            "genre": current.get("genre"),
            "status": parsed.get("status") or current.get("status"),
            "season": parsed.get("season") or current.get("season"),
            "duration": parsed.get("duration") if parsed.get("duration") is not None else current.get("duration"),
            "episodes": parsed.get("episodes") or current.get("episodes"),
            "score_mal": parsed.get("score_mal") if parsed.get("score_mal") is not None else current.get("score_mal"),
            "score_hikka": parsed.get("score_hikka") if parsed.get("score_hikka") is not None else current.get("score_hikka"),
            "mal_id": parsed.get("mal_id") or current.get("mal_id"),
            "poster": parsed.get("poster") or current.get("poster"),
            "hikka_poster": parsed.get("hikka_poster") or current.get("hikka_poster"),
            "hikka_url": parsed.get("hikka_url") or current.get("hikka_url"),
            "cover": current.get("cover"),
            "anitube": current.get("anitube"),
            "uaserial": current.get("uaserial"),
            "uakino": current.get("uakino"),
            "mikai": current.get("mikai"),
            "tg_channel": current.get("tg_channel"),
        }

        return merged_payload, changes

    @staticmethod
    def compute_franchise_pair_types(franchise_data: Dict[str, Any]) -> Dict[Tuple[str, str], str]:
        """
        Computes pairwise relation types (slug_a, slug_b) -> relation_type from Hikka's
        /related/anime/{slug}/franchise graph response.
        """
        direct_map = {
            "sequel": ("sequel", "prequel"),
            "prequel": ("prequel", "sequel"),
            "side_story": ("side_story", "parent_story"),
            "parent_story": ("parent_story", "side_story"),
            "summary": ("summary", "full_story"),
            "full_story": ("full_story", "summary"),
            "spin_off": ("spin_off", "parent_story"),
            "alternative_version": ("alternative_version", "alternative_version"),
            "alternative_setting": ("alternative_version", "alternative_version"),
        }

        anime_list = franchise_data.get("anime") or []
        raw_relations = franchise_data.get("relations") or []

        all_slugs = {a["slug"] for a in anime_list if a.get("slug")}
        pair_types: Dict[Tuple[str, str], str] = {}
        sequel_adj = defaultdict(set)
        node_role: Dict[str, str] = {}

        # 1. Direct edges
        for rel in raw_relations:
            if rel.get("content_type") != "anime" or rel.get("related_content_type") != "anime":
                continue
            u = rel.get("slug")
            v = rel.get("related_slug")
            rtype = (rel.get("relation_type") or "").strip().lower()
            if not u or not v or u == v:
                continue
            all_slugs.add(u)
            all_slugs.add(v)

            if rtype in direct_map:
                fwd, inv = direct_map[rtype]
                pair_types[(u, v)] = fwd
                pair_types[(v, u)] = inv

            if rtype == "sequel":
                sequel_adj[u].add(v)
            elif rtype == "prequel":
                sequel_adj[v].add(u)
            elif rtype in ("side_story", "summary", "spin_off"):
                node_role[v] = rtype
            elif rtype in ("alternative_version", "alternative_setting"):
                if v not in node_role:
                    node_role[v] = "alternative_version"
                if u not in node_role:
                    node_role[u] = "alternative_version"

        # 2. Transitive sequel/prequel chains
        for start_slug in list(all_slugs):
            visited = set()
            q = deque(sequel_adj.get(start_slug, []))
            while q:
                curr = q.popleft()
                if curr in visited or curr == start_slug:
                    continue
                visited.add(curr)
                if (start_slug, curr) not in pair_types:
                    pair_types[(start_slug, curr)] = "sequel"
                if (curr, start_slug) not in pair_types:
                    pair_types[(curr, start_slug)] = "prequel"
                for nxt in sequel_adj.get(curr, []):
                    if nxt not in visited:
                        q.append(nxt)

        # Propagate non-main roles along sequel chains
        for _ in range(5):
            for u, vs in list(sequel_adj.items()):
                if u in node_role and node_role[u] != "main":
                    for v in vs:
                        if v not in node_role:
                            node_role[v] = node_role[u]

        for s in all_slugs:
            if s not in node_role:
                node_role[s] = "main"

        # 3. Indirect pairs in the franchise
        for u in all_slugs:
            for v in all_slugs:
                if u == v or (u, v) in pair_types:
                    continue
                v_role = node_role.get(v, "main")
                u_role = node_role.get(u, "main")
                if v_role in ("summary", "spin_off", "side_story", "alternative_version"):
                    pair_types[(u, v)] = v_role
                elif v_role == "main" and u_role in ("summary", "spin_off", "side_story"):
                    pair_types[(u, v)] = "parent_story"
                else:
                    pair_types[(u, v)] = "related"

        return pair_types

    @classmethod
    def match_titles_to_franchise_graph(
        cls,
        title_rows: List[Dict[str, Any]],
        graph_data: Dict[str, Any],
    ) -> Dict[int, str]:
        """Maps local anime title rows ({id, title, romaji, mal_id, hikka_slug, hikka_url}) to Hikka slugs present in graph_data."""
        hikka_anime = graph_data.get("anime") or []
        if not hikka_anime:
            return {}

        mal_to_slug: Dict[int, str] = {}
        title_to_slug: Dict[str, str] = {}
        known_slugs = set()

        for item in hikka_anime:
            s = item.get("slug")
            if not s:
                continue
            known_slugs.add(s)
            if item.get("mal_id"):
                try:
                    mal_to_slug[int(item["mal_id"])] = s
                except (ValueError, TypeError):
                    pass
            for key in ("title_ua", "title_ja", "title_en", "title_native"):
                val = (item.get(key) or "").strip().lower()
                if val:
                    title_to_slug[val] = s

        id_to_slug: Dict[int, str] = {}
        for t in title_rows:
            tid = t.get("id")
            if not tid:
                continue
            s = t.get("hikka_slug") or (cls.extract_slug(t["hikka_url"]) if t.get("hikka_url") else None)
            if s and s in known_slugs:
                id_to_slug[tid] = s
                continue
            s = None
            if t.get("mal_id"):
                try:
                    s = mal_to_slug.get(int(t["mal_id"]))
                except (ValueError, TypeError):
                    s = None
            if not s:
                t_ua = (t.get("title") or "").strip().lower()
                t_ro = (t.get("romaji") or "").strip().lower()
                s = title_to_slug.get(t_ua) or title_to_slug.get(t_ro)
            if s and s in known_slugs:
                id_to_slug[tid] = s

        return id_to_slug

    @classmethod
    def fetch_anime_franchise_graph(cls, slug_or_url: str, use_cache: bool = True) -> Optional[Dict[str, Any]]:
        """
        Fetches full franchise graph from Hikka API (/related/anime/{slug}/franchise)
        including normalized anime items and pairwise relation types.
        """
        slug = cls.extract_slug(slug_or_url)
        if not slug:
            return None

        cache_key = f"hikka_graph:{slug}"
        if use_cache:
            cached = cache.get(cache_key)
            if cached is not None:
                return cached

        graph_url = f"https://api.hikka.io/related/anime/{slug}/franchise"
        try:
            client = cls._get_client()
            resp = None
            for attempt in range(2):
                resp = client.get(graph_url, timeout=12.0)
                if resp.status_code == 429 and attempt == 0:
                    time.sleep(1.0)
                    continue
                break

            if resp is not None and resp.status_code in (400, 404):
                empty_res = {"items": [], "pair_types": {}, "raw": {}}
                if use_cache:
                    cache.set(cache_key, empty_res, ttl_seconds=120)
                return empty_res

            if resp is not None and resp.status_code == 200:
                data = resp.json()
                pair_types = cls.compute_franchise_pair_types(data)
                raw_items = data.get("anime") or []
                all_items = []
                for item in raw_items:
                    norm = cls.normalize_hikka_item(item)
                    item_slug = norm.get("slug")
                    norm["relation_type"] = pair_types.get((slug, item_slug), "related") if item_slug else "related"
                    all_items.append(norm)
                res = {
                    "items": all_items,
                    "pair_types": pair_types,
                    "raw": data,
                }
                if use_cache:
                    cache.set(cache_key, res, ttl_seconds=120)
                return res
        except Exception:
            pass
        return None

    @classmethod
    def fetch_anime_franchise(cls, slug_or_url: str) -> Optional[List[Dict[str, Any]]]:
        """Fetches all anime items in a franchise cluster from Hikka API with relation types."""
        slug = cls.extract_slug(slug_or_url)
        if not slug:
            return None

        # Primary: use Hikka related/anime/{slug}/franchise graph endpoint
        graph_res = cls.fetch_anime_franchise_graph(slug)
        if graph_res is not None and graph_res.get("items"):
            return graph_res["items"]

        # Fallback: /anime/{slug}/franchise
        primary_url = f"https://api.hikka.io/anime/{slug}/franchise"
        all_items = []
        try:
            client = cls._get_client()
            resp = client.get(f"{primary_url}?page=1&size=50", timeout=12.0)
            if resp.status_code == 400:
                # {"code": "anime:no_franchise"}
                return []
            if resp.status_code == 200:
                data = resp.json()
                raw_items = data.get("list") or []
                for item in raw_items:
                    norm = cls.normalize_hikka_item(item)
                    norm["relation_type"] = "related"
                    all_items.append(norm)

                pagination = data.get("pagination") or {}
                pages = pagination.get("pages", 1)
                if pages > 1:
                    for p in range(2, min(pages + 1, 6)):
                        p_resp = client.get(f"{primary_url}?page={p}&size=50", timeout=12.0)
                        if p_resp.status_code == 200:
                            p_data = p_resp.json()
                            for item in p_data.get("list") or []:
                                norm = cls.normalize_hikka_item(item)
                                norm["relation_type"] = "related"
                                all_items.append(norm)
                return all_items
        except Exception:
            pass

        return None

