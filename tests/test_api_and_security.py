"""
Backend security, API route, and OpenGraph SSR unit/integration tests.
Runs without touching the live PostgreSQL database (all DB/service calls are mocked).
"""

import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.app import main as app_main
from backend.app.cache import cache
from backend.app.config import settings
from backend.app.dub_constants import (
    VIRTUAL_DUB_FILTER_MULTI,
    VIRTUAL_DUB_FILTER_SMALL,
    sanitize_dub_info,
)
from backend.app.security import (
    _LOGIN_FAILURES,
    check_login_rate_limit,
    clear_login_failures,
    generate_admin_token,
    record_login_failure,
    resolve_safe_path,
    validate_image_bytes,
    verify_admin_token,
)


class TestSecurityUtilities(unittest.TestCase):
    def setUp(self):
        self._orig_pwd = settings.ADMIN_PASSWORD
        self._orig_secret = settings.ADMIN_TOKEN_SECRET
        self._orig_ttl = settings.ADMIN_TOKEN_TTL_SECONDS
        settings.ADMIN_PASSWORD = "test-admin-password"
        settings.ADMIN_TOKEN_SECRET = "test-hmac-secret-key"
        settings.ADMIN_TOKEN_TTL_SECONDS = 3600
        _LOGIN_FAILURES.clear()

    def tearDown(self):
        settings.ADMIN_PASSWORD = self._orig_pwd
        settings.ADMIN_TOKEN_SECRET = self._orig_secret
        settings.ADMIN_TOKEN_TTL_SECONDS = self._orig_ttl
        _LOGIN_FAILURES.clear()

    def test_validate_image_bytes_magic_headers(self):
        self.assertTrue(validate_image_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 10, ".png"))
        self.assertTrue(validate_image_bytes(b"\xff\xd8\xff\xe0" + b"\x00" * 10, ".jpg"))
        self.assertTrue(validate_image_bytes(b"RIFF\x00\x00\x00\x00WEBP" + b"\x00" * 4, ".webp"))
        self.assertTrue(validate_image_bytes(b"\x00\x00\x00\x1cftypavif" + b"\x00" * 4, ".avif"))

        self.assertFalse(validate_image_bytes(b"short", ".png"))
        self.assertFalse(validate_image_bytes(b"<html>bad</html>", ".png"))
        self.assertFalse(validate_image_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 10, ".jpg"))

    def test_resolve_safe_path_blocks_traversal(self):
        base = Path(".").resolve() / "images"
        safe = resolve_safe_path(base, "Локалізовані", "poster.webp")
        self.assertTrue(str(safe).startswith(str(base)))

        with self.assertRaises(ValueError):
            resolve_safe_path(base, "../etc/passwd")
        with self.assertRaises(ValueError):
            resolve_safe_path(base, "sub", "..", "..", "secret.txt")

    def test_admin_token_signing_and_invalidation(self):
        token = generate_admin_token()
        self.assertTrue(verify_admin_token(token))
        self.assertFalse(verify_admin_token(token + "x"))
        self.assertFalse(verify_admin_token("invalid-format"))

        # Rotating admin password invalidates prior token fingerprint
        settings.ADMIN_PASSWORD = "rotated-password"
        self.assertFalse(verify_admin_token(token))

    def test_login_rate_limit(self):
        ip = "198.51.100.7"
        for _ in range(10):
            check_login_rate_limit(ip)
            record_login_failure(ip)

        from fastapi import HTTPException
        with self.assertRaises(HTTPException) as ctx:
            check_login_rate_limit(ip)
        self.assertEqual(ctx.exception.status_code, 429)

        clear_login_failures(ip)
        check_login_rate_limit(ip)


class TestApiRoutesAndSSR(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._orig_pwd = settings.ADMIN_PASSWORD
        cls._orig_secret = settings.ADMIN_TOKEN_SECRET
        settings.ADMIN_PASSWORD = "test-admin-password"
        settings.ADMIN_TOKEN_SECRET = "test-hmac-secret-key"

        cls._patches = [
            patch.object(app_main, "init_db_pool", return_value=False),
            patch.object(app_main, "close_db_pool", return_value=None),
            patch.object(app_main, "is_db_connected", return_value=True),
            patch.object(app_main, "start_aggregator_scheduler", return_value=None),
            patch.object(app_main, "stop_aggregator_scheduler", return_value=None),
        ]
        for p in cls._patches:
            p.start()

        cls.client = TestClient(app_main.app)

    @classmethod
    def tearDownClass(cls):
        for p in reversed(cls._patches):
            p.stop()
        settings.ADMIN_PASSWORD = cls._orig_pwd
        settings.ADMIN_TOKEN_SECRET = cls._orig_secret

    def test_pwa_manifest_and_service_worker(self):
        manifest_resp = self.client.get("/manifest.json")
        self.assertEqual(manifest_resp.status_code, 200)
        manifest = manifest_resp.json()
        self.assertEqual(manifest.get("display"), "standalone")
        self.assertTrue(len(manifest.get("icons", [])) >= 1)

        sw_resp = self.client.get("/sw.js")
        self.assertEqual(sw_resp.status_code, 200)
        self.assertIn("SHELL_CACHE", sw_resp.text)

    def test_ssr_opengraph_meta_escapes_html(self):
        fake_anime = {
            "id": 42,
            "title": 'Frieren "<script>alert(1)</script>',
            "format": "ТБ",
            "year": "2023",
            "genre": "Фентезі, Пригоди",
            "poster": "Локалізовані/frieren.webp",
        }
        with patch("backend.app.repositories.anime_repo.AnimeRepository.get_by_id", return_value=fake_anime):
            resp = self.client.get("/anime/42")

        self.assertEqual(resp.status_code, 200)
        self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", resp.text)
        self.assertNotIn('content="Frieren "<script>', resp.text)
        self.assertIn('property="og:url" content="', resp.text)

    def test_anime_multifilter_query_forwarding(self):
        with patch("backend.app.api.anime.AnimeRepository.get_titles", return_value=([], 0)) as mock_get:
            resp = self.client.get(
                "/api/v1/anime?genre=Екшн,Драма&format=ТБ,Фільм&year_from=2020&year_to=2025&team_id=7&has_releases=true"
            )
        self.assertEqual(resp.status_code, 200)
        mock_get.assert_called_once()
        kwargs = mock_get.call_args.kwargs
        self.assertEqual(kwargs["genre"], "Екшн,Драма")
        self.assertEqual(kwargs["format_val"], "ТБ,Фільм")
        self.assertEqual(kwargs["year_from"], 2020)
        self.assertEqual(kwargs["year_to"], 2025)
        self.assertEqual(kwargs["team_id"], 7)
        self.assertTrue(kwargs["has_releases"])

    def test_releases_multifilter_and_filters_endpoint(self):
        with patch("backend.app.api.releases.ReleaseRepository.get_releases", return_value=([], 0)) as mock_get:
            resp = self.client.get(
                f"/api/v1/releases?status=Завершено,Закинуто&dub_type={VIRTUAL_DUB_FILTER_SMALL},Фандаб&has_torrents=true&has_online=false"
            )
        self.assertEqual(resp.status_code, 200)
        kwargs = mock_get.call_args.kwargs
        self.assertEqual(kwargs["status"], "Завершено,Закинуто")
        self.assertEqual(kwargs["dub_type"], f"{VIRTUAL_DUB_FILTER_SMALL},Фандаб")
        self.assertTrue(kwargs["has_torrents"])
        self.assertFalse(kwargs["has_online"])

        fake_filters = {
            "statuses": ["Завершено"],
            "dub_types": [VIRTUAL_DUB_FILTER_SMALL, VIRTUAL_DUB_FILTER_MULTI, "Фандаб"],
            "teams": [],
        }
        with patch("backend.app.api.releases.ReleaseRepository.get_filters_data", return_value=fake_filters):
            f_resp = self.client.get("/api/v1/releases/filters")
        self.assertEqual(f_resp.status_code, 200)
        self.assertEqual(
            f_resp.json()["dub_types"],
            [VIRTUAL_DUB_FILTER_SMALL, VIRTUAL_DUB_FILTER_MULTI, "Фандаб"],
        )

    def test_search_validation_and_success(self):
        bad_resp = self.client.get("/api/v1/search?q=")
        self.assertEqual(bad_resp.status_code, 422)

        mocked_search = {
            "query": "Frieren",
            "category": "all",
            "anime": [],
            "releases": [],
            "teams": [],
            "people": [],
            "total": 0,
            "results": [],
        }
        with patch("backend.app.api.search.SearchRepository.search", return_value=mocked_search):
            ok_resp = self.client.get("/api/v1/search?q=Frieren")
        self.assertEqual(ok_resp.status_code, 200)
        self.assertEqual(ok_resp.json()["query"], "Frieren")

    def test_admin_auth_enforcement_health_cache_and_merge(self):
        self.assertEqual(self.client.get("/api/v1/admin/health").status_code, 401)
        self.assertEqual(self.client.post("/api/v1/admin/cache/invalidate").status_code, 401)
        self.assertEqual(
            self.client.post("/api/v1/fallback/generate", json={"section": "all"}).status_code,
            401,
        )

        token = generate_admin_token()
        headers = {"X-Admin-Token": token}

        cache.invalidate()
        cache.set("unit:a", {"ok": 1}, ttl_seconds=120)
        cache.set("other:b", {"ok": 2}, ttl_seconds=120)

        fake_fb = {"sections": {"anime": {"exists": True, "size_mb": 1.25}, "search_index": {"exists": False, "size_mb": 0}}}
        fake_sched = {"enabled": True, "target_time": "20:00", "is_active": True}

        with patch("backend.app.api.admin.is_db_connected", return_value=True), \
             patch("backend.app.services.fallback_service.get_fallback_status", return_value=fake_fb), \
             patch("backend.app.services.aggregator_scheduler.get_scheduler_info", return_value=fake_sched):
            health_resp = self.client.get("/api/v1/admin/health", headers=headers)

        self.assertEqual(health_resp.status_code, 200)
        health_data = health_resp.json()
        self.assertTrue(health_data["db"]["connected"])
        self.assertEqual(health_data["cache"]["entries"], 2)
        self.assertEqual(health_data["fallback"]["sections_ready"], 1)
        self.assertEqual(health_data["fallback"]["sections_total"], 2)
        self.assertTrue(health_data["scheduler"]["is_active"])

        inv_resp = self.client.post("/api/v1/admin/cache/invalidate?prefix=unit:", headers=headers)
        self.assertEqual(inv_resp.status_code, 200)
        inv_data = inv_resp.json()
        self.assertEqual(inv_data["removed"], 1)
        self.assertEqual(inv_data["cache"]["entries"], 1)
        cache.invalidate()

        # Franchise merge self-merge guard & happy path
        self_merge = self.client.post(
            "/api/v1/admin/franchises/5/merge",
            json={"target_franchise_id": 5},
            headers=headers,
        )
        self.assertEqual(self_merge.status_code, 400)

        with patch(
            "backend.app.api.admin.FranchiseRepository.merge_franchises",
            return_value={"id": 9, "name": "Merged Series", "titles": []},
        ) as mock_merge:
            ok_merge = self.client.post(
                "/api/v1/admin/franchises/5/merge",
                json={"target_franchise_id": 9},
                headers=headers,
            )
        self.assertEqual(ok_merge.status_code, 200)
        self.assertEqual(ok_merge.json()["franchise"]["id"], 9)
        mock_merge.assert_called_once_with(5, 9)

    def test_parse_birth_date_parts(self):
        from backend.app.repositories.release_repo import _parse_birth_date_parts

        self.assertEqual(_parse_birth_date_parts("22.04"), (4, 22, None))
        self.assertEqual(_parse_birth_date_parts("20/04"), (4, 20, None))
        self.assertEqual(_parse_birth_date_parts("1998-04-22"), (4, 22, 1998))
        self.assertEqual(_parse_birth_date_parts("29.11.2023"), (11, 29, 2023))
        self.assertIsNone(_parse_birth_date_parts(""))
        self.assertIsNone(_parse_birth_date_parts("not-a-date"))
        self.assertIsNone(_parse_birth_date_parts("32.13"))

    def test_honor_alley_endpoint_and_service_status_filter(self):
        mock_honor = {
            "fallen": [
                {
                    "id": 1186,
                    "notion_id": "00000000-0000-0000-0000-000000001186",
                    "name": "Вояка Schweik",
                    "real_name": "Костянтин Рослов",
                    "synonyms": [],
                    "roles": ["Озвучування"],
                    "avatar": None,
                    "service_status": "fallen",
                    "fallen_date": "29.11.2023",
                    "service_note": None,
                    "teams": [],
                    "releases_count": 3,
                }
            ],
            "serving": [],
        }
        with patch("backend.app.api.people.PeopleRepository.get_honor_alley", return_value=mock_honor):
            resp = self.client.get("/api/v1/people/honor-alley")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(len(data["fallen"]), 1)
        self.assertEqual(data["fallen"][0]["fallen_date"], "29.11.2023")

        with patch("backend.app.api.people.PeopleRepository.get_people", return_value=([], 0)) as mock_people:
            filter_resp = self.client.get("/api/v1/people?service_status=serving")
        self.assertEqual(filter_resp.status_code, 200)
        self.assertEqual(mock_people.call_args.kwargs["service_status"], "serving")

    def test_ongoing_sort_and_on_this_day_and_latest_added(self):
        with patch("backend.app.api.anime.AnimeRepository.get_titles", return_value=([], 0)) as mock_titles:
            resp = self.client.get("/api/v1/anime?status=ongoing&sort_by=last_edited_desc&limit=6")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(mock_titles.call_args.kwargs["status"], "ongoing")
        self.assertEqual(mock_titles.call_args.kwargs["sort_by"], "last_edited_desc")

        mock_otd = {
            "is_fallback": False,
            "releases_is_fallback": True,
            "month": 4,
            "day": 22,
            "birthdays": [{"id": 1, "name": "Test Person", "birth_date": "22.04"}],
            "upcoming_birthdays": [],
            "teams_founded": [],
            "releases": [{"id": 10, "title": "Test Release", "anime_poster": "poster.webp"}],
            "events": [{"id": 10, "title": "Test Release", "anime_poster": "poster.webp"}],
        }
        with patch("backend.app.api.releases.ReleaseRepository.get_on_this_day", return_value=mock_otd):
            otd_resp = self.client.get("/api/v1/releases/on-this-day?month=4&day=22")
        self.assertEqual(otd_resp.status_code, 200)
        otd_json = otd_resp.json()
        self.assertEqual(len(otd_json["birthdays"]), 1)
        self.assertTrue(otd_json["releases_is_fallback"])
        self.assertEqual(otd_json["releases"][0]["anime_poster"], "poster.webp")

        mock_latest = [{"id": 10, "title": "Fresh Release", "anime_poster": "fresh.webp", "teams": []}]
        with patch("backend.app.api.releases.ReleaseRepository.get_latest_added_releases", return_value=mock_latest):
            latest_resp = self.client.get("/api/v1/releases/latest-added?limit=8")
        self.assertEqual(latest_resp.status_code, 200)
        self.assertEqual(latest_resp.json()[0]["anime_poster"], "fresh.webp")

    def test_admin_update_person_honor_fields(self):
        token = generate_admin_token()
        headers = {"X-Admin-Token": token}
        fake_person = {
            "id": 42,
            "name": "Defender",
            "service_status": "fallen",
            "fallen_date": "29.11.2023",
            "service_note": "Note",
        }
        with patch("backend.app.api.admin.AdminRepository.update_person", return_value=fake_person) as mock_update:
            resp = self.client.put(
                "/api/v1/admin/people/42",
                json={
                    "service_status": "fallen",
                    "fallen_date": "29.11.2023",
                    "service_note": "Note",
                },
                headers=headers,
            )
        self.assertEqual(resp.status_code, 200)
        sent = mock_update.call_args.args[1]
        self.assertEqual(sent["service_status"], "fallen")
        self.assertEqual(sent["fallen_date"], "29.11.2023")
        self.assertEqual(sent["service_note"], "Note")

    def test_sanitize_dub_info_removes_legacy_fixes_typos_and_deduplicates(self):
        self.assertEqual(sanitize_dub_info(None), [])
        self.assertEqual(sanitize_dub_info(""), [])
        self.assertEqual(
            sanitize_dub_info([
                "х1 голоса",
                "х2 голоса",
                "х3 голоса",
                "х4 голоса",
                "Багатоголоса",
                "Професийна (ТБ)",
                "Професийна (студія)",
                "Професійна (ТБ)",
                " Фандаб ",
                "Фандаб",
            ]),
            ["Професійна (ТБ)", "Професійна (студія)", "Фандаб"],
        )
        self.assertEqual(
            sanitize_dub_info("Багатоголоса, Професийна (ТБ), Офдаб"),
            ["Професійна (ТБ)", "Офдаб"],
        )

    def test_releases_response_includes_voice_count(self):
        fake_item = {
            "id": 101,
            "notion_id": "11111111-1111-1111-1111-111111111111",
            "title": "Test Dub",
            "status": "В процесі",
            "dub_info": ["Фандаб"],
            "sub_info": [],
            "voice_count": 3,
            "teams": [],
            "anime_titles": [],
        }
        with patch("backend.app.api.releases.ReleaseRepository.get_releases", return_value=([fake_item], 1)):
            resp = self.client.get("/api/v1/releases")
        self.assertEqual(resp.status_code, 200)
        items = resp.json()["items"]
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["voice_count"], 3)

    def test_hikka_relations_preview_fallback_slug_and_unparsed_items(self):
        from contextlib import nullcontext

        token = generate_admin_token()
        headers = {"X-Admin-Token": token}

        fake_title = {
            "id": 4012,
            "title": "Верховний порядок",
            "romaji": "Di Yi Xulie",
            "year": "2023",
            "format": "ОМА",
            "poster": None,
            "hikka_poster": None,
            "mal_id": None,
            "hikka_slug": None,
            "hikka_url": None,
            "relations": [],
            "franchise": None,
        }

        with patch("backend.app.api.admin.AnimeRepository.get_by_id", return_value=fake_title):
            missing_slug_resp = self.client.get(
                "/api/v1/admin/anime/4012/hikka-relations",
                headers=headers,
            )
        self.assertEqual(missing_slug_resp.status_code, 400)

        fake_franchise = [
            {
                "slug": "di-yi-xulie-bc8bb7",
                "title": "First Order (Hikka)",
                "romaji": "First Order",
                "year": "2023",
                "format": "ОМА",
                "mal_id": None,
                "poster": None,
                "relation_type": "related",
            },
            {
                "slug": "di-yi-xulie-2",
                "title": "Di Yi Xulie 2",
                "romaji": "Di Yi Xulie 2",
                "year": "2025",
                "format": "ОМА",
                "mal_id": None,
                "poster": None,
                "relation_type": "sequel",
            },
        ]

        class DummyCursor:
            def execute(self, *args, **kwargs):
                return None

            def fetchall(self):
                return []

        with (
            patch("backend.app.api.admin.AnimeRepository.get_by_id", return_value=fake_title),
            patch("backend.app.api.admin.HikkaService.fetch_anime_franchise", return_value=fake_franchise),
            patch("backend.app.api.admin.get_cursor", return_value=nullcontext(DummyCursor())),
        ):
            ok_resp = self.client.get(
                "/api/v1/admin/anime/4012/hikka-relations?slug=di-yi-xulie-bc8bb7",
                headers=headers,
            )

        self.assertEqual(ok_resp.status_code, 200)
        body = ok_resp.json()
        self.assertEqual(body["total_hikka_items"], 2)
        self.assertEqual(body["total_in_db"], 1)
        self.assertEqual(body["slug"], "di-yi-xulie-bc8bb7")
        self.assertEqual(len(body["items"]), 2)

        current_item = next(it for it in body["items"] if it["slug"] == "di-yi-xulie-bc8bb7")
        unparsed_item = next(it for it in body["items"] if it["slug"] == "di-yi-xulie-2")
        self.assertTrue(current_item["is_in_db"])
        self.assertTrue(current_item["is_current"])
        self.assertFalse(unparsed_item["is_in_db"])
        self.assertFalse(unparsed_item["is_current"])
        self.assertEqual(unparsed_item["relation_type"], "sequel")

    def test_quick_parse_hikka_reuses_existing_by_metadata(self):
        token = generate_admin_token()
        headers = {"X-Admin-Token": token}

        fake_hikka = {
            "title": "Existing Title",
            "romaji": "Romaji",
            "mal_id": 12345,
            "slug": "existing-slug",
        }
        fake_existing = {"id": 77, "title": "Existing Title"}

        with (
            patch(
                "backend.app.api.admin.AdminRepository.find_existing_anime",
                side_effect=[None, fake_existing],
            ) as mock_find,
            patch(
                "backend.app.api.admin.HikkaService.fetch_anime_by_slug",
                return_value=fake_hikka,
            ),
            patch("backend.app.api.admin.AdminRepository.create_anime") as mock_create,
        ):
            resp = self.client.post(
                "/api/v1/admin/hikka/quick-parse",
                json={"slug": "existing-slug"},
                headers=headers,
            )

        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["anime"]["id"], 77)
        self.assertEqual(mock_find.call_count, 2)
        mock_create.assert_not_called()

    def test_increment_episode_value_formats(self):
        from backend.app.services.episode_utils import increment_episode_value, parse_total_episodes

        self.assertEqual(increment_episode_value(None), ("1", 1, None))
        self.assertEqual(increment_episode_value(""), ("1", 1, None))
        self.assertEqual(increment_episode_value("5"), ("6", 6, None))
        self.assertEqual(increment_episode_value("10 / 24"), ("11 / 24", 11, 24))
        self.assertEqual(increment_episode_value("10/24"), ("11/24", 11, 24))
        self.assertEqual(increment_episode_value("12 + 1"), ("13 + 1", 13, None))
        self.assertEqual(increment_episode_value("11+2"), ("12+2", 12, None))
        self.assertEqual(increment_episode_value("1070-1072"), ("1070-1073", 1073, None))
        self.assertEqual(increment_episode_value("1 (частина)"), (None, None, None))
        self.assertEqual(parse_total_episodes("12"), 12)
        self.assertIsNone(parse_total_episodes("12+1"))

    def test_admin_increment_release_episode_endpoint(self):
        unauth_resp = self.client.post("/api/v1/admin/releases/15/increment-episode", json={})
        self.assertEqual(unauth_resp.status_code, 401)

        token = generate_admin_token()
        headers = {"X-Admin-Token": token}

        normal_result = {
            "release": {"id": 15, "title": "Test Release", "status": "В процесі", "episodes": "6", "episodes_sub": None},
            "field": "episodes",
            "old_value": "5",
            "new_value": "6",
            "status_changed": False,
            "old_status": "В процесі",
            "new_status": "В процесі",
            "total_episodes": 12,
        }
        with patch("backend.app.api.admin.AdminReleaseRepository.increment_release_episode", return_value=normal_result) as mock_inc:
            ok_resp = self.client.post("/api/v1/admin/releases/15/increment-episode", json={}, headers=headers)
        self.assertEqual(ok_resp.status_code, 200)
        self.assertEqual(ok_resp.json()["new_value"], "6")
        self.assertFalse(ok_resp.json()["status_changed"])
        mock_inc.assert_called_once_with(release_id=15, target_field=None)

        completed_result = {
            "release": {"id": 15, "title": "Test Release", "status": "Завершено", "episodes": "12", "episodes_sub": None},
            "field": "episodes",
            "old_value": "11",
            "new_value": "12",
            "status_changed": True,
            "old_status": "В процесі",
            "new_status": "Завершено",
            "total_episodes": 12,
        }
        with patch("backend.app.api.admin.AdminReleaseRepository.increment_release_episode", return_value=completed_result):
            comp_resp = self.client.post("/api/v1/admin/releases/15/increment-episode", json={"field": "episodes"}, headers=headers)
        self.assertEqual(comp_resp.status_code, 200)
        self.assertTrue(comp_resp.json()["status_changed"])
        self.assertEqual(comp_resp.json()["new_status"], "Завершено")

        with patch(
            "backend.app.api.admin.AdminReleaseRepository.increment_release_episode",
            side_effect=ValueError("Не вдалося автоматично збільшити формат"),
        ):
            bad_resp = self.client.post("/api/v1/admin/releases/15/increment-episode", json={}, headers=headers)
        self.assertEqual(bad_resp.status_code, 400)

        with patch("backend.app.api.admin.AdminReleaseRepository.increment_release_episode", return_value=None):
            missing_resp = self.client.post("/api/v1/admin/releases/999/increment-episode", json={}, headers=headers)
        self.assertEqual(missing_resp.status_code, 404)

    def test_fallback_gzip_serving_manifest_and_download(self):
        import gzip as gzip_mod
        import json as json_mod
        import tempfile

        from backend.app.services import fallback_service

        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            sample_payload = {
                "metadata": {"section": "teams", "version": "2.0.0", "total_items": 1},
                "items": [{"id": 1, "name": "Test Team"}],
            }
            raw_bytes = json_mod.dumps(sample_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            gz_bytes = gzip_mod.compress(raw_bytes * 40, compresslevel=9, mtime=0)
            gz_real = gzip_mod.compress(raw_bytes, compresslevel=9, mtime=0)
            (tmp_dir / "teams_fallback.json.gz").write_bytes(gz_real)
            (tmp_dir / "large_fallback.json.gz").write_bytes(gz_bytes)
            (tmp_dir / "manifest.json").write_text(
                json_mod.dumps({
                    "version": "2.0.0",
                    "generated_at": "2026-12-03T18:00:00",
                    "sections": {
                        "teams": {
                            "file": "teams_fallback.json.gz",
                            "sha256": "abc123",
                            "size_bytes": len(gz_real),
                            "raw_bytes": len(raw_bytes),
                            "count": 1,
                            "updated_at": "2026-12-03 18:00:00",
                        }
                    },
                }),
                encoding="utf-8",
            )

            with (
                patch.object(app_main, "fallback_dir", tmp_dir),
                patch.object(fallback_service, "FALLBACK_DIR", tmp_dir),
                patch.object(fallback_service, "MANIFEST_FILE", tmp_dir / "manifest.json"),
                patch.object(fallback_service, "is_db_connected", return_value=False),
            ):
                m_resp = self.client.get("/data/fallback/manifest.json")
                self.assertEqual(m_resp.status_code, 200)
                self.assertEqual(m_resp.headers.get("cache-control"), "no-cache")
                self.assertEqual(m_resp.json()["version"], "2.0.0")

                gz_resp = self.client.get("/data/fallback/large_fallback.json.gz")
                self.assertEqual(gz_resp.status_code, 200)
                self.assertEqual(gz_resp.headers.get("content-type"), "application/gzip")
                self.assertIsNone(gz_resp.headers.get("content-encoding"))
                self.assertEqual(gz_resp.content[:2], b"\x1f\x8b")

                dl_resp = self.client.get("/api/v1/fallback/download/teams")
                self.assertEqual(dl_resp.status_code, 200)
                self.assertIn("teams_fallback.json", dl_resp.headers.get("content-disposition", ""))
                self.assertEqual(dl_resp.json()["items"][0]["name"], "Test Team")

                st_resp = self.client.get("/api/v1/fallback/status")
                self.assertEqual(st_resp.status_code, 200)
                self.assertEqual(st_resp.json()["sections"]["teams"]["count"], 1)

    def test_hikka_tiny_builder_v2_gzip_and_download(self):
        import gzip as gzip_mod
        import json as json_mod
        import tempfile

        from backend.app.services import fallback_service
        from backend.app.services.hikka_tiny_builder import build_hikka_tiny

        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)

            def write_gz(name, payload):
                raw = json_mod.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
                (tmp_dir / f"{name}_fallback.json.gz").write_bytes(gzip_mod.compress(raw, 9, mtime=0))

            write_gz("teams", {
                "metadata": {"section": "teams", "version": "2.0.0", "total_items": 2},
                "items": [
                    {"id": 10, "name": "NewTeam", "logo": "https://img/new.webp"},
                    {"id": 20, "name": "SubTeam", "logo": None},
                ],
            })
            write_gz("anime", {
                "metadata": {"section": "anime", "version": "2.0.0", "generated_at": "2026-12-03T20:00:00", "total_items": 3},
                "items": [
                    {"id": 100, "title": "Frieren", "hikka_slug": "sousou-no-frieren"},
                    {"id": 101, "title": "No Slug"},
                    {"id": 102, "title": "Poster Only", "hikka_slug": "poster-only-slug"},
                ],
            })
            write_gz("posters", {
                "metadata": {"section": "posters", "version": "2.0.0", "total_items": 4},
                "items": [
                    {
                        "id": 1,
                        "anime_id": 100,
                        "file_path": "Постери/Від команд/Amanogawa/frieren.webp",
                        "author": "shelkin",
                        "team": "Amanogawa",
                    },
                    {
                        "id": 2,
                        "anime_id": 100,
                        "file_path": "Постери/Авторські/main.webp",
                        "author": "Олехандро",
                        "is_main": True,
                    },
                    {
                        "id": 3,
                        "anime_id": 100,
                        "file_path": "Постери/Невідсортовані/ignored.webp",
                        "author": "Ignored",
                    },
                    {
                        "id": 4,
                        "anime_id": 102,
                        "file_path": "Постери/Від команд/GM/only.webp",
                        "team": "Glass Moon",
                    },
                ],
            })
            write_gz("releases", {
                "metadata": {"section": "releases", "version": "2.0.0", "total_items": 3},
                "items": [
                    {
                        "id": 1,
                        "title": "Alt dub",
                        "status": "В процесі",
                        "is_pseudo_dropped": True,
                        "episodes": "6",
                        "dub_info": ["Фандаб"],
                        "sub_info": ["Відсутні"],
                        "voice_count": 3,
                        "were_watch": [{"name": "ТҐ", "color": "gray"}],
                        "torrent_links": [
                            {"href": "https://toloka.to/t700867", "text": "WEBDLRip 1080p", "status": "active"},
                            {"href": "https://toloka.to/t700868", "text": "Dead", "status": "dead"},
                            {"href": "https://nyaa.si/download/1.torrent", "text": "Nyaa", "status": "active"},
                        ],
                        "version_name": "BD",
                        "episodes_last_update": "2026-12-01T12:00:00",
                        "teams": [[10, 0, "", "OldTeam"]],
                        "anime_ids": [100],
                    },
                    {
                        "id": 2,
                        "title": "Primary subs only",
                        "status": "Субтитровано",
                        "episodes_sub": "12",
                        "dub_info": ["Субтитри"],
                        "is_primary_version": True,
                        "teams": [[20]],
                        "anime_ids": [100],
                    },
                ],
            })

            res = build_hikka_tiny(src_dir=tmp_dir)
            self.assertEqual(res["count"], 2)
            self.assertEqual(res["teams_count"], 2)

            tiny = json_mod.loads((tmp_dir / "hikka_tiny.json").read_text(encoding="utf-8"))
            self.assertEqual(tiny["v"], 1)
            self.assertEqual(tiny["at"], "2026-12-03T20:00:00")
            self.assertEqual(tiny["teams"]["10"], ["NewTeam", "https://img/new.webp"])
            self.assertEqual(tiny["teams"]["20"], ["SubTeam", None])

            entry = tiny["anime"]["sousou-no-frieren"]
            self.assertEqual(entry["id"], 100)
            self.assertEqual(len(entry["r"]), 2)
            # Main poster first, Невідсортовані excluded
            self.assertEqual(entry["p"], [
                ["Постери/Авторські/main.webp", "Олехандро"],
                ["Постери/Від команд/Amanogawa/frieren.webp", "shelkin (Amanogawa)"],
            ])

            poster_only = tiny["anime"]["poster-only-slug"]
            self.assertEqual(poster_only["id"], 102)
            self.assertEqual(poster_only["r"], [])
            self.assertEqual(poster_only["p"], [["Постери/Від команд/GM/only.webp", "Glass Moon"]])

            # Primary version sorted first (id=2), then alt (id=1)
            r_sub, r_alt = entry["r"][0], entry["r"][1]
            self.assertEqual(r_sub["id"], 2)
            self.assertNotIn("alt", r_sub)
            self.assertNotIn("d", r_sub)
            self.assertEqual(r_sub["sb"], 1)

            self.assertEqual(r_alt["id"], 1)
            self.assertEqual(r_alt["alt"], 1)
            self.assertEqual(r_alt["s"], "Закинуто")
            self.assertEqual(r_alt["n"], "OldTeam")
            self.assertEqual(r_alt["d"], 1)
            self.assertNotIn("sb", r_alt)
            self.assertEqual(r_alt["vc"], 3)
            self.assertEqual(r_alt["w"], ["ТҐ"])
            self.assertEqual(r_alt["tor"], 2)
            self.assertEqual(r_alt["tl"], [["https://toloka.to/t700867", "WEBDLRip 1080p"]])
            self.assertEqual(r_alt["ver"], "BD")
            self.assertEqual(r_alt["u"], "2026-12-01")

            with (
                patch.object(fallback_service, "FALLBACK_DIR", tmp_dir),
                patch.object(fallback_service, "MANIFEST_FILE", tmp_dir / "manifest.json"),
                patch.object(fallback_service, "is_db_connected", return_value=False),
            ):
                dl = self.client.get("/api/v1/fallback/download/hikka_tiny")
                self.assertEqual(dl.status_code, 200)
                self.assertIn('filename="hikka_tiny.json"', dl.headers.get("content-disposition", ""))
                self.assertEqual(dl.json()["anime"]["sousou-no-frieren"]["id"], 100)


if __name__ == "__main__":
    unittest.main(verbosity=2)
