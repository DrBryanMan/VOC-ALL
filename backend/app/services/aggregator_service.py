"""
Service for scraping and aggregating anime links from Ukrainian tracker and streaming websites:
AniTube, UaKino, Toloka Dub, and Toloka Sub.
Supports Smart Incremental Updates, Full Historical Scrapes, and Legacy JSON Migration.
"""

import os
import re
import json
import time
import random
import threading
import logging
from typing import Dict, Any, List, Optional, Tuple
from pathlib import Path
from bs4 import BeautifulSoup

try:
    from curl_cffi import requests as cffi_requests
except ImportError:
    cffi_requests = None

from backend.app.config import settings
from backend.app.repositories.aggregator_repo import AggregatorRepository

logger = logging.getLogger(__name__)


# ══════════════════════════════════════════════════════
# TITLE CLEANING & PARSING HELPERS
# ══════════════════════════════════════════════════════
def clean_anime_title(raw_title: str) -> Tuple[str, Optional[str], Dict[str, Any]]:
    """
    Cleans raw title, extracts romaji/english name and metadata (season, year, codec).
    Returns (clean_title, romaji_title, metadata).
    """
    title = raw_title.strip()
    metadata: Dict[str, Any] = {}
    romaji: Optional[str] = None

    # Detect year
    year_match = re.search(r"\b(19\d\d|20\d\d)\b", title)
    if year_match:
        metadata["year"] = year_match.group(1)

    # Detect Season info e.g. (Сезон 1) or [1 сезон]
    season_match = re.search(r"\(?[Сс]езон\s*(\d+)\)?|(\d+)\s*-[ийі]*\s*[Сс]езон", title)
    if season_match:
        metadata["season"] = season_match.group(1) or season_match.group(2)

    # If title contains ' / ' (very common on Toloka and AniTube):
    if " / " in title:
        parts = [p.strip() for p in title.split(" / ") if p.strip()]
        ukr_part = parts[0]
        other_part = parts[1] if len(parts) > 1 else ""

        # Remove technical tags from Ukrainian part
        clean_ukr = re.sub(r"\(.*?\)|\[.*?\]", "", ukr_part).strip()

        # Extract romaji from second part if it looks like English/Romaji
        clean_other = re.sub(r"\(.*?\)|\[.*?\]", "", other_part).strip()
        clean_other = clean_other.split("|")[0].strip()
        clean_other = re.sub(r"\b(WEBRip|WEB-DL|BDRip|DVDRip|HDTV|Ai Rem|\d+p|H\.26\d|HEVC|x26\d|Ukr/\w+|Sub\s+\w+)\b", "", clean_other, flags=re.IGNORECASE).strip()
        clean_other = re.sub(r"\s+", " ", clean_other).strip()

        if clean_other and re.search(r"[a-zA-Z]", clean_other):
            romaji = clean_other

        return clean_ukr or ukr_part, romaji, metadata

    # Clean brackets and technical suffix
    cleaned = re.sub(r"\[.*?\]|\(.*?\)", "", title).strip()
    cleaned = re.sub(r"\s+\d+\s*сезон.*$", "", cleaned, flags=re.IGNORECASE).strip()
    cleaned = re.sub(r"\s+Частина\s+\d+.*$", "", cleaned, flags=re.IGNORECASE).strip()

    return cleaned or title, None, metadata


def extract_external_id(site: str, url: str) -> str:
    """Extracts numeric or unique ID from URL."""
    if site == "anitube":
        m = re.search(r"/(\d+)-", url)
        return m.group(1) if m else url
    elif site == "uakino":
        m = re.search(r"/(\d+)-", url)
        return m.group(1) if m else url
    elif site in ("toloka", "toloka-sub"):
        m = re.search(r"/t(\d+)", url)
        return f"t{m.group(1)}" if m else url
    return url


# ══════════════════════════════════════════════════════
# SITE SCRAPERS
# ══════════════════════════════════════════════════════
class SiteScraper:
    def __init__(self):
        self.session = None
        self.last_error: Optional[str] = None
        self._init_session()

    def _init_session(self):
        if cffi_requests:
            self.session = cffi_requests.Session()
        else:
            import requests
            self.session = requests.Session()

    def get_html(self, url: str, headers: Optional[Dict[str, str]] = None) -> Optional[str]:
        h = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
            "Accept-Language": "uk-UA,uk;q=0.9,en-US;q=0.8,en;q=0.7",
            "Referer": "https://google.com/",
        }
        if headers:
            h.update(headers)

        try:
            if cffi_requests:
                resp = self.session.get(url, headers=h, impersonate="chrome120", timeout=15)
            else:
                resp = self.session.get(url, headers=h, timeout=15)

            if resp.status_code == 200:
                self.last_error = None
                return resp.text
            else:
                self.last_error = f"HTTP {resp.status_code} ({url})"
                logger.warning(f"HTTP {resp.status_code} fetching {url}")
                return None
        except Exception as e:
            self.last_error = f"{type(e).__name__}: {e}"
            logger.error(f"Error fetching {url}: {e}")
            return None

    def scrape_anitube_page(self, page: int = 1) -> List[Dict[str, Any]]:
        """Parses a single page from AniTube."""
        url = "https://anitube.in.ua/anime" if page <= 1 else f"https://anitube.in.ua/anime/page/{page}/"
        html = self.get_html(url)
        if not html:
            return []

        soup = BeautifulSoup(html, "html.parser")
        items = []

        for block in soup.select(".story"):
            title_el = block.select_one(".story_c h2 a")
            if not title_el:
                continue

            raw_title = title_el.text.strip()
            item_url = title_el.get("href", "").strip()
            if not item_url:
                continue

            poster_el = block.select_one(".story_c_l .story_post img[data-src], .story_c_l .story_post img")
            poster_url = ""
            if poster_el:
                poster_url = (poster_el.get("data-src") or poster_el.get("src") or "").strip()
                if "spacer.gif" in poster_url:
                    poster_url = (poster_el.get("data-src") or "").strip()
            if poster_url and not poster_url.startswith("http"):
                poster_url = f"https://anitube.in.ua{poster_url}"

            clean_title, romaji, meta = clean_anime_title(raw_title)
            ext_id = extract_external_id("anitube", item_url)

            items.append({
                "site": "anitube",
                "external_id": ext_id,
                "url": item_url,
                "title": raw_title,
                "clean_title": clean_title,
                "romaji_title": romaji,
                "poster_url": poster_url,
                "metadata": meta,
            })

        return items

    def scrape_uakino_page(self, page: int = 1) -> List[Dict[str, Any]]:
        """Parses a single page from UaKino."""
        url = "https://uakino.best/animeukr" if page <= 1 else f"https://uakino.best/animeukr/page/{page}/"
        html = self.get_html(url, headers={"Referer": "https://uakino.best/"})
        if not html:
            return []

        soup = BeautifulSoup(html, "html.parser")
        items = []

        for block in soup.select(".movie-item"):
            title_el = block.select_one(".movie-title")
            if not title_el:
                continue

            raw_title = title_el.text.strip()
            item_url = title_el.get("href", "").strip()
            if not item_url:
                continue
            if not item_url.startswith("http"):
                item_url = f"https://uakino.best{item_url}"
            elif item_url.startswith("https://uakino.me"):
                item_url = item_url.replace("https://uakino.me", "https://uakino.best")

            poster_el = block.select_one(".movie-img img[data-src], .movie-img img")
            poster_url = ""
            if poster_el:
                poster_url = (poster_el.get("data-src") or poster_el.get("src") or "").strip()
            if poster_url and not poster_url.startswith("http"):
                poster_url = f"https://uakino.best{poster_url}"
            elif poster_url.startswith("https://uakino.me"):
                poster_url = poster_url.replace("https://uakino.me", "https://uakino.best")

            clean_title, romaji, meta = clean_anime_title(raw_title)
            ext_id = extract_external_id("uakino", item_url)

            items.append({
                "site": "uakino",
                "external_id": ext_id,
                "url": item_url,
                "title": raw_title,
                "clean_title": clean_title,
                "romaji_title": romaji,
                "poster_url": poster_url,
                "metadata": meta,
            })

        return items

    def get_max_pages(self, site: str) -> int:
        """Dynamically detects total available pages on the target site."""
        try:
            if site == "anitube":
                html = self.get_html("https://anitube.in.ua/anime")
                if html:
                    soup = BeautifulSoup(html, "html.parser")
                    last_link = soup.select_one(".navigation .navi_pages a:last-child")
                    if last_link and last_link.text.strip().isdigit():
                        return int(last_link.text.strip())
                    nums = re.findall(r"/page/(\d+)/", html)
                    if nums:
                        return max(map(int, nums))
                return 339

            elif site == "uakino":
                html = self.get_html("https://uakino.best/animeukr", headers={"Referer": "https://uakino.best/"})
                if html:
                    soup = BeautifulSoup(html, "html.parser")
                    links = soup.select(".navigation a")
                    nums = [int(a.text.strip()) for a in links if a.text.strip().isdigit()]
                    if nums:
                        return max(nums)
                return 76

            elif site in ("toloka", "toloka-sub"):
                forum_id = "f127" if site == "toloka" else "f194"
                url = f"https://toloka.to/{forum_id}?sort=8"
                html = self.get_html(url)
                if not html or "topictitle" not in html:
                    if self.login_toloka():
                        html = self.get_html(url)
                if html:
                    soup = BeautifulSoup(html, "html.parser")
                    links = soup.select("span.navigation a")
                    nums = [int(a.text.strip()) for a in links if a.text.strip().isdigit()]
                    if nums:
                        return max(nums)
                return 47 if site == "toloka" else 6
        except Exception as e:
            logger.error(f"Error determining max pages for {site}: {e}")
        return 50

    def login_toloka(self) -> bool:
        """Logs into Toloka if credentials are provided."""
        username = os.getenv("TOLOKA_USERNAME")
        password = os.getenv("TOLOKA_PASSWORD")
        if not username or not password:
            return False

        login_url = "https://toloka.to/login.php"
        payload = {
            "username": username,
            "password": password,
            "autologin": "on",
            "login": "Вхід",
        }
        try:
            if cffi_requests:
                resp = self.session.post(login_url, data=payload, impersonate="chrome120", timeout=15)
            else:
                resp = self.session.post(login_url, data=payload, timeout=15)

            resp_text = resp.content.decode("windows-1251", errors="ignore")
            cookies_dict = self.session.cookies.get_dict()
            if (
                "login.php?logout=true" in resp_text
                or username.lower() in resp_text.lower()
                or "toloka_data" in cookies_dict
                or "autologinid" in str(cookies_dict)
                or "Вихід" in resp_text
                or "вийти" in resp_text.lower()
            ):
                logger.info("Successfully logged into Toloka.")
                return True
        except Exception as e:
            logger.error(f"Toloka login error: {e}")
        return False

    def scrape_toloka_page(self, site_type: str = "toloka", page: int = 1, fetch_posters: bool = True) -> List[Dict[str, Any]]:
        """Parses a page from Toloka Dub (f127) or Sub (f194)."""
        forum_id = "f127" if site_type == "toloka" else "f194"
        offset = (page - 1) * 90
        url = f"https://toloka.to/{forum_id}?sort=8" if page <= 1 else f"https://toloka.to/{forum_id}-{offset}?sort=8"

        html = self.get_html(url)
        if not html:
            return []

        # If forum topic list is missing (unauthenticated), attempt login
        if "topictitle" not in html:
            if self.login_toloka():
                html = self.get_html(url)
                if not html or "topictitle" not in html:
                    return []
            else:
                return []

        soup = BeautifulSoup(html, "html.parser")
        items = []

        for row in soup.select("table.forumline td.row1"):
            title_el = row.select_one("a.topictitle")
            if not title_el:
                continue

            raw_title = title_el.text.strip()
            item_url = title_el.get("href", "").strip()
            if not item_url:
                continue
            if not item_url.startswith("http"):
                item_url = f"https://toloka.to/{item_url}"

            # Normalize Toloka URL: strip phpBB session id (?sid=...) or tracking query params
            item_url = re.sub(r"\?.*$", "", item_url)

            clean_title, romaji, meta = clean_anime_title(raw_title)
            ext_id = extract_external_id(site_type, item_url)

            poster_url = None
            if fetch_posters and item_url:
                # Check DB cache first to avoid hammering Toloka on every page scrape
                existing_poster = AggregatorRepository.get_poster_by_url(item_url, ext_id, site=site_type)
                if existing_poster:
                    poster_url = existing_poster
                else:
                    poster_url = self.get_toloka_poster(item_url)
                    time.sleep(random.uniform(1.2, 1.8))

            items.append({
                "site": site_type,
                "external_id": ext_id,
                "url": item_url,
                "title": raw_title,
                "clean_title": clean_title,
                "romaji_title": romaji,
                "poster_url": poster_url,
                "metadata": meta,
            })

        return items

    def get_toloka_poster(self, detail_url: str) -> Optional[str]:
        """Fetches poster URL from a Toloka topic page with retry and 429 backoff."""
        clean_url = re.sub(r"\?.*$", "", detail_url)
        for attempt in range(3):
            try:
                h = {
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
                    "Accept-Language": "uk-UA,uk;q=0.9,en-US;q=0.8,en;q=0.7",
                    "Referer": "https://toloka.to/",
                }
                if cffi_requests:
                    resp = self.session.get(clean_url, headers=h, impersonate="chrome120", timeout=15)
                else:
                    resp = self.session.get(clean_url, headers=h, timeout=15)

                if resp.status_code == 429:
                    logger.warning(f"Toloka 429 (Rate Limit) for {clean_url}, waiting 20s (attempt {attempt + 1}/3)...")
                    time.sleep(20)
                    continue

                if resp.status_code != 200:
                    logger.warning(f"HTTP {resp.status_code} fetching Toloka topic {clean_url}")
                    return None

                html = resp.text
                soup = BeautifulSoup(html, "html.parser")
                img = (
                    soup.select_one(".postbody div img")
                    or soup.select_one(".postbody img")
                    or soup.select_one("var.postImg img")
                    or soup.select_one(".postbody a.postLink img")
                )
                if img:
                    src = (img.get("data-src") or img.get("src") or "").strip()
                    if src.startswith("//"):
                        src = f"https:{src}"
                    elif src.startswith("/"):
                        src = f"https://toloka.to{src}"
                    if src.startswith("http") and "spacer.gif" not in src:
                        return src
                return None
            except Exception as e:
                err_str = str(e)
                logger.debug(f"Error fetching Toloka poster from {detail_url}: {e}")
                if "429" in err_str:
                    time.sleep(20)
                    continue
                break
        return None


# ══════════════════════════════════════════════════════
# BACKGROUND TASK RUNNER WITH LIVE PROGRESS & PERSISTENCE
# ══════════════════════════════════════════════════════
LAST_RUN_FILE = Path(settings.BASE_DIR) / "backend" / "data" / "aggregator_last_run.json"


class ScrapeTaskRunner:
    def __init__(self):
        self.lock = threading.Lock()
        self.is_running = False
        self.should_stop = False
        self.site = "all"
        self.mode = "smart_incremental"  # 'smart_incremental', 'fixed_pages', 'full'
        self.trigger = "manual"  # 'manual', 'scheduled'
        self.current_page = 0
        self.max_pages = 0
        self.total_scraped = 0
        self.new_items = 0
        self.updated_items = 0
        self.new_items_list = []
        self.status = "idle"  # 'idle', 'running', 'completed', 'stopped', 'error'
        self.message = "Готовий до роботи"
        self.started_at = None
        self.finished_at = None
        self.thread = None
        self.last_run = self._load_last_run()

    def _load_last_run(self) -> Optional[Dict[str, Any]]:
        """Loads the most recent scrape report from persistent JSON storage."""
        if not LAST_RUN_FILE.exists():
            return None
        try:
            with open(LAST_RUN_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception as e:
            logger.warning(f"Could not load last aggregator run report: {e}")
            return None

    def _save_last_run(self) -> None:
        """Persists the latest run report, replacing any previous report."""
        try:
            LAST_RUN_FILE.parent.mkdir(parents=True, exist_ok=True)
            with open(LAST_RUN_FILE, "w", encoding="utf-8") as f:
                json.dump(self.last_run, f, ensure_ascii=False, indent=2)
        except Exception as e:
            logger.error(f"Failed to persist last aggregator run report: {e}")

    def get_status(self) -> Dict[str, Any]:
        with self.lock:
            schedule_info = None
            try:
                from backend.app.services.aggregator_scheduler import get_scheduler_info
                schedule_info = get_scheduler_info()
            except Exception:
                pass

            return {
                "is_running": self.is_running,
                "status": self.status,
                "site": self.site,
                "mode": self.mode,
                "trigger": self.trigger,
                "current_page": self.current_page,
                "max_pages": self.max_pages,
                "total_scraped": self.total_scraped,
                "new_items": self.new_items,
                "updated_items": self.updated_items,
                "new_items_list": list(self.new_items_list[:50]),
                "message": self.message,
                "started_at": self.started_at,
                "finished_at": self.finished_at,
                "last_run": self.last_run,
                "schedule": schedule_info,
            }

    def start(self, site: str = "anitube", mode: str = "smart_incremental", pages: int = 5, trigger: str = "manual") -> bool:
        with self.lock:
            if self.is_running:
                return False

            self.is_running = True
            self.should_stop = False
            self.site = site
            self.mode = mode
            self.trigger = trigger
            self.fixed_pages = pages
            self.current_page = 0
            self.max_pages = pages if mode == "fixed_pages" else 0
            self.total_scraped = 0
            self.new_items = 0
            self.updated_items = 0
            self.new_items_list = []
            self.status = "running"
            trigger_label = "за розкладом" if trigger == "scheduled" else "вручну"
            self.message = f"Запуск парсингу для {site.upper()} ({mode}, {trigger_label})..."
            self.started_at = time.strftime("%Y-%m-%d %H:%M:%S")
            self.finished_at = None

            self.thread = threading.Thread(target=self._run_task, daemon=True)
            self.thread.start()
            return True

    def stop(self):
        with self.lock:
            if self.is_running:
                self.should_stop = True
                self.message = "Зупинка процесу парсингу..."

    def _run_task(self):
        scraper = SiteScraper()
        sites_to_scrape = [self.site] if self.site != "all" else ["anitube", "uakino", "toloka", "toloka-sub"]
        site_errors: List[str] = []

        try:
            for current_site in sites_to_scrape:
                if self.should_stop:
                    break

                # Optimization: in smart_incremental mode we do not need to query get_max_pages
                if self.mode == "smart_incremental":
                    limit_pages = 50
                    max_display_pages = 0
                elif self.mode == "fixed_pages":
                    detected_pages = scraper.get_max_pages(current_site)
                    limit_pages = min(self.fixed_pages, detected_pages) if self.fixed_pages > 0 else detected_pages
                    max_display_pages = limit_pages
                else:  # full
                    detected_pages = scraper.get_max_pages(current_site)
                    limit_pages = detected_pages
                    max_display_pages = limit_pages

                with self.lock:
                    self.current_page = 0
                    self.max_pages = max_display_pages
                    if self.mode == "smart_incremental":
                        self.message = f"Розумний парсинг {current_site.upper()} (пошук нових релізів)..."
                    else:
                        self.message = f"Парсинг {current_site.upper()} (1 з {limit_pages} стор.)..."

                consecutive_all_known_pages = 0
                page = 1

                while page <= limit_pages:
                    if self.should_stop:
                        break

                    with self.lock:
                        self.current_page = page
                        if self.mode == "smart_incremental":
                            self.message = f"Розумний парсинг {current_site.upper()} (перевірка стор. {page}, знайдено нових: {self.new_items})..."
                        else:
                            self.message = f"Парсинг {current_site.upper()} ({page} з {limit_pages} стор.)..."

                    items = []
                    if current_site == "anitube":
                        items = scraper.scrape_anitube_page(page)
                    elif current_site == "uakino":
                        items = scraper.scrape_uakino_page(page)
                    elif current_site in ("toloka", "toloka-sub"):
                        items = scraper.scrape_toloka_page(current_site, page)

                    if not items:
                        if scraper.last_error:
                            site_errors.append(f"{current_site}: {scraper.last_error}")
                            logger.warning(f"{current_site}: blocked/failed on page {page}: {scraper.last_error}")
                        else:
                            logger.info(f"{current_site}: empty page {page}, finished site.")
                        break

                    new_on_page = 0
                    for it in items:
                        res = AggregatorRepository.upsert_item(it)
                        with self.lock:
                            self.total_scraped += 1

                        # Genuinely new item: newly added to DB and needs processing
                        if res.get("is_new_for_processing"):
                            new_on_page += 1
                            with self.lock:
                                self.new_items += 1
                                self.new_items_list.append({
                                    "id": res.get("id"),
                                    "title": res.get("clean_title") or res.get("title"),
                                    "site": res.get("site"),
                                    "url": res.get("url"),
                                    "poster_url": res.get("poster_url"),
                                })
                        else:
                            with self.lock:
                                self.updated_items += 1

                    # Smart Incremental Stop Logic:
                    # If page had zero new items (all items already known in DB or catalog)
                    if self.mode == "smart_incremental":
                        if new_on_page == 0:
                            consecutive_all_known_pages += 1
                            logger.info(
                                f"{current_site}: сторінка {page} містить 0 нових релізів "
                                f"(поспіль відомих сторінок: {consecutive_all_known_pages}/2)"
                            )
                            if consecutive_all_known_pages >= 2:
                                logger.info(
                                    f"{current_site}: розумна зупинка на сторінці {page}. "
                                    f"Усі актуальні релізи вже є в базі або списку на опрацювання."
                                )
                                break
                        else:
                            consecutive_all_known_pages = 0

                    page += 1
                    # Polite sleep between pages
                    time.sleep(random.uniform(1.0, 1.8))

            # Run automatic matching against VOC-ALL catalog after scrape
            AggregatorRepository.match_all_pending()

            with self.lock:
                self.is_running = False
                has_fatal_scrape_error = (not self.should_stop) and self.total_scraped == 0 and bool(site_errors)
                if self.should_stop:
                    self.status = "stopped"
                elif has_fatal_scrape_error:
                    self.status = "error"
                else:
                    self.status = "completed"
                self.finished_at = time.strftime("%Y-%m-%d %H:%M:%S")
                if has_fatal_scrape_error:
                    self.message = f"Помилка доступу до джерел (отримано 0 записів): {'; '.join(site_errors)}"
                elif self.new_items > 0:
                    self.message = (
                        f"Парсинг завершено! Опрацьовано: {self.total_scraped}, "
                        f"нових до опрацювання: {self.new_items}, оновлено: {self.updated_items}"
                    )
                else:
                    warn_suffix = f" Попередження: {'; '.join(site_errors)}." if site_errors else ""
                    self.message = (
                        f"Парсинг завершено! Перевірено {self.total_scraped} посилань. "
                        f"Усі релізи вже є в базі або списку на опрацювання (нових: 0).{warn_suffix}"
                    )
                self.last_run = {
                    "status": self.status,
                    "trigger": self.trigger,
                    "site": self.site,
                    "mode": self.mode,
                    "started_at": self.started_at,
                    "finished_at": self.finished_at,
                    "total_scraped": self.total_scraped,
                    "new_items": self.new_items,
                    "updated_items": self.updated_items,
                    "new_items_list": list(self.new_items_list[:50]),
                    "message": self.message,
                }
            self._save_last_run()

        except Exception as e:
            logger.error(f"Scraper task failed: {e}", exc_info=True)
            with self.lock:
                self.is_running = False
                self.status = "error"
                self.message = f"Помилка парсингу: {str(e)}"
                self.finished_at = time.strftime("%Y-%m-%d %H:%M:%S")
                self.last_run = {
                    "status": "error",
                    "trigger": self.trigger,
                    "site": self.site,
                    "mode": self.mode,
                    "started_at": self.started_at,
                    "finished_at": self.finished_at,
                    "total_scraped": self.total_scraped,
                    "new_items": self.new_items,
                    "updated_items": self.updated_items,
                    "new_items_list": list(self.new_items_list[:50]),
                    "message": self.message,
                }
            self._save_last_run()


# Global Runner Instance
scraper_runner = ScrapeTaskRunner()


# ══════════════════════════════════════════════════════
# LEGACY DATA MIGRATION FROM LOCAL JSON FILES
# ══════════════════════════════════════════════════════
def import_legacy_json_files() -> Dict[str, Any]:
    """
    Imports historical JSON files from 'Ani Sites Agregator/data/*.json' into external_aggregated_titles table.
    Sets is_in_legacy_json = TRUE.
    """
    legacy_dir_raw = (settings.LEGACY_AGGREGATOR_DIR or "").strip()
    if not legacy_dir_raw:
        return {"error": "Шлях до старих JSON файлів (LEGACY_AGGREGATOR_DIR) не налаштований"}
    legacy_dir = Path(legacy_dir_raw)
    if not legacy_dir.exists():
        return {"error": "Папку зі старими JSON файлами не знайдено"}

    files_map = {
        "anitube": legacy_dir / "anitube_links.json",
        "uakino": legacy_dir / "uakino_links.json",
        "toloka": legacy_dir / "toloka_links.json",
        "toloka-sub": legacy_dir / "toloka-sub_links.json",
    }

    imported_stats = {}
    total_imported = 0

    for site, path in files_map.items():
        if not path.exists():
            continue

        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)

            count = 0
            for item in data:
                raw_title = item.get("title", "").strip()
                url = item.get("link", "").strip()
                if not url:
                    continue

                clean_title, romaji, meta = clean_anime_title(raw_title)
                ext_id = extract_external_id(site, url)

                AggregatorRepository.upsert_item({
                    "site": site,
                    "external_id": ext_id,
                    "url": url,
                    "title": raw_title,
                    "clean_title": clean_title,
                    "romaji_title": romaji,
                    "poster_url": item.get("poster"),
                    "hikka_url": item.get("hikka_url"),
                    "is_in_legacy_json": True,
                    "is_live_on_site": True,
                    "status": "pending",
                    "metadata": meta,
                })
                count += 1

            imported_stats[site] = count
            total_imported += count
        except Exception as e:
            logger.error(f"Error importing {path}: {e}")
            imported_stats[site] = f"Помилка: {e}"

    # Auto-match with VOC-ALL database
    match_result = AggregatorRepository.match_all_pending()

    return {
        "success": True,
        "total_imported": total_imported,
        "by_site": imported_stats,
        "matching": match_result,
    }
