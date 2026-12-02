"""
High-performance JSON Data Migration Script for VOC-ALL.
Migrates teams, anime titles, and anime releases from CPRcatalog JSON files to PostgreSQL.
Uses execute_values batch insertion, upsert (ON CONFLICT), and date sanitization.
"""

import os
import sys
import json
import argparse
from pathlib import Path
from datetime import datetime, date
import psycopg2
from psycopg2.extras import execute_values, RealDictCursor
from dotenv import load_dotenv

# Ensure UTF-8 output on Windows console
if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except AttributeError:
        pass

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")

DB_HOST = os.getenv("DB_HOST", "localhost")
DB_PORT = int(os.getenv("DB_PORT", 5432))
DB_USER = os.getenv("DB_USER", "postgres")
DB_PASSWORD = os.getenv("DB_PASSWORD", "f787067e")
DB_NAME = os.getenv("DB_NAME", "voc_all")

DEFAULT_JSON_DIR = Path(r"c:\Bryan\Projects\CPRcatalog\json")


def get_db_connection():
    return psycopg2.connect(
        host=DB_HOST,
        port=DB_PORT,
        user=DB_USER,
        password=DB_PASSWORD,
        dbname=DB_NAME,
    )


# --- Helper Sanitization Functions ---

def safe_str(val):
    if val is None:
        return None
    s = str(val).strip()
    return s if s else None


def safe_int(val):
    if val is None or val == "":
        return None
    try:
        return int(val)
    except (ValueError, TypeError):
        return None


def safe_float(val):
    if val is None or val == "":
        return None
    try:
        return float(val)
    except (ValueError, TypeError):
        return None


def safe_date(val):
    if not val:
        return None
    if isinstance(val, (date, datetime)):
        return val.strftime("%Y-%m-%d")
    s = str(val).strip()
    if not s:
        return None
    # Notion sometimes stores dates like '2025-02-30' or '2025-01-07T...'
    if "T" in s:
        s = s.split("T")[0]
    try:
        dt = datetime.strptime(s, "%Y-%m-%d")
        return dt.date().strftime("%Y-%m-%d")
    except ValueError:
        return None


def safe_datetime(val):
    if not val:
        return None
    if isinstance(val, datetime):
        return val.isoformat()
    s = str(val).strip()
    if not s:
        return None
    try:
        # Normalize ISO strings
        s = s.replace("Z", "+00:00")
        dt = datetime.fromisoformat(s)
        return dt.isoformat()
    except (ValueError, TypeError):
        return None


def safe_list(val):
    if val is None or val == "Не вказано":
        return []
    if isinstance(val, list):
        clean = []
        for item in val:
            if isinstance(item, str):
                clean.append(item.strip())
            elif isinstance(item, dict) and "name" in item:
                clean.append(str(item["name"]).strip())
            else:
                clean.append(str(item))
        return clean
    if isinstance(val, str):
        s = val.strip()
        return [s] if s else []
    return []


def safe_json_str(val):
    if val is None or val == "Не вказано":
        return "[]"
    if isinstance(val, (list, dict)):
        return json.dumps(val, ensure_ascii=False)
    return "[]"


def extract_url(val):
    if not val:
        return None
    if isinstance(val, str):
        return val.strip()
    if isinstance(val, dict):
        return val.get("url") or val.get("external", {}).get("url") or val.get("file", {}).get("url")
    return None


# --- Migration Functions ---

def clean_database(conn):
    print("\n[!] Очищення існуючих таблиць та скидання послідовностей ID...")
    with conn.cursor() as cur:
        cur.execute("""
            TRUNCATE TABLE anime_title_releases, release_teams, anime_releases, anime_titles, teams 
            RESTART IDENTITY CASCADE;
        """)
    conn.commit()
    print("[✓] Таблиці успішно очищено!")


def import_teams(conn, json_dir: Path, limit: int = None):
    file_path = json_dir / "TeamsDB.json"
    print(f"\n[*] 1. Завантаження команд з {file_path.name}...")
    with open(file_path, "r", encoding="utf-8") as f:
        teams_data = json.load(f)

    if limit:
        teams_data = teams_data[:limit]

    rows = []
    for t in teams_data:
        notion_id = safe_str(t.get("id"))
        if not notion_id:
            continue
        name = safe_str(t.get("name")) or "Невідомо"
        altname = safe_list(t.get("altname"))
        cover = extract_url(t.get("cover"))
        logo = extract_url(t.get("logo"))
        founded = safe_date(t.get("founded"))
        type_team = safe_list(t.get("type_team"))
        type_activity = safe_list(t.get("type_activity"))
        status = safe_str(t.get("status")) or "Невідомо"
        site = safe_str(t.get("site"))
        anitube = safe_str(t.get("anitube"))
        youtube = safe_str(t.get("youtube"))
        insta = safe_str(t.get("insta"))
        tiktok = safe_str(t.get("tiktok"))
        tg = safe_str(t.get("tg"))
        tg_video = safe_str(t.get("tg_video"))
        created_time = safe_datetime(t.get("created_time"))
        last_edited = safe_datetime(t.get("last_edited"))

        rows.append((
            notion_id, name, altname, cover, logo, founded,
            type_team, type_activity, status, site, anitube, youtube,
            insta, tiktok, tg, tg_video, created_time, last_edited
        ))

    insert_sql = """
        INSERT INTO teams (
            notion_id, name, altname, cover, logo, founded,
            type_team, type_activity, status, site, anitube, youtube,
            insta, tiktok, tg, tg_video, created_time, last_edited
        ) VALUES %s
        ON CONFLICT (notion_id) DO UPDATE SET
            name = EXCLUDED.name,
            altname = EXCLUDED.altname,
            cover = EXCLUDED.cover,
            logo = EXCLUDED.logo,
            founded = EXCLUDED.founded,
            type_team = EXCLUDED.type_team,
            type_activity = EXCLUDED.type_activity,
            status = EXCLUDED.status,
            site = EXCLUDED.site,
            anitube = EXCLUDED.anitube,
            youtube = EXCLUDED.youtube,
            insta = EXCLUDED.insta,
            tiktok = EXCLUDED.tiktok,
            tg = EXCLUDED.tg,
            tg_video = EXCLUDED.tg_video,
            last_edited = EXCLUDED.last_edited;
    """

    with conn.cursor() as cur:
        execute_values(cur, insert_sql, rows, page_size=500)
    conn.commit()
    print(f"[✓] Успішно імпортовано {len(rows)} команд!")


def import_anime_titles(conn, json_dir: Path, limit: int = None):
    file_path = json_dir / "AnimeTitlesDB.json"
    print(f"\n[*] 2. Завантаження аніме-тайтлів з {file_path.name}...")
    with open(file_path, "r", encoding="utf-8") as f:
        titles_data = json.load(f)

    if limit:
        titles_data = titles_data[:limit]

    rows = []
    for a in titles_data:
        notion_id = safe_str(a.get("id"))
        if not notion_id:
            continue
        title = safe_str(a.get("title")) or "Без назви"
        romaji = safe_str(a.get("romaji"))
        synonyms = safe_list(a.get("synonyms"))
        hikka_synonyms = safe_list(a.get("hikkaSynonyms") or a.get("hikka_synonyms"))
        media_type = safe_str(a.get("type") or a.get("media_type")) or "Аніме"
        format_val = safe_str(a.get("format"))
        format_cpr = safe_str(a.get("format_cpr"))
        year = safe_str(a.get("year"))
        genre = safe_str(a.get("genre"))
        status = safe_str(a.get("status"))
        season = safe_str(a.get("season"))
        duration = safe_int(a.get("duration"))
        score_mal = safe_float(a.get("scoreMAL"))
        scoredby_mal = safe_int(a.get("scoredbyMAL"))
        score_hikka = safe_float(a.get("scoreHikka"))
        scoredby_hikka = safe_int(a.get("scoredbyHikka"))
        anitube = safe_str(a.get("anitube"))
        uaserial = safe_str(a.get("uaserial"))
        uakino = safe_str(a.get("uakino"))
        mikai = safe_str(a.get("mikai"))
        tg_channel = safe_str(a.get("tg_channel"))
        episodes = safe_str(a.get("episodes"))
        source = safe_str(a.get("source"))
        mal_id = safe_int(a.get("mal_id"))
        cover = extract_url(a.get("cover"))
        poster = extract_url(a.get("poster"))
        posters_json = safe_json_str(a.get("posters"))
        hikka_url = safe_str(a.get("hikka_url"))
        hikka_poster = safe_str(a.get("hikka_poster"))
        created_time = safe_datetime(a.get("created_time"))
        last_edited = safe_datetime(a.get("last_edited"))

        rows.append((
            notion_id, title, romaji, synonyms, hikka_synonyms,
            media_type, format_val, format_cpr, year, genre,
            status, season, duration, score_mal, scoredby_mal,
            score_hikka, scoredby_hikka, anitube, uaserial, uakino,
            mikai, tg_channel, episodes, source, mal_id,
            cover, poster, posters_json, hikka_url, hikka_poster,
            created_time, last_edited
        ))

    insert_sql = """
        INSERT INTO anime_titles (
            notion_id, title, romaji, synonyms, hikka_synonyms,
            media_type, format, format_cpr, year, genre,
            status, season, duration, score_mal, scoredby_mal,
            score_hikka, scoredby_hikka, anitube, uaserial, uakino,
            mikai, tg_channel, episodes, source, mal_id,
            cover, poster, posters, hikka_url, hikka_poster,
            created_time, last_edited
        ) VALUES %s
        ON CONFLICT (notion_id) DO UPDATE SET
            title = EXCLUDED.title,
            romaji = EXCLUDED.romaji,
            synonyms = EXCLUDED.synonyms,
            hikka_synonyms = EXCLUDED.hikka_synonyms,
            media_type = EXCLUDED.media_type,
            format = EXCLUDED.format,
            format_cpr = EXCLUDED.format_cpr,
            year = EXCLUDED.year,
            genre = EXCLUDED.genre,
            status = EXCLUDED.status,
            season = EXCLUDED.season,
            duration = EXCLUDED.duration,
            score_mal = EXCLUDED.score_mal,
            scoredby_mal = EXCLUDED.scoredby_mal,
            score_hikka = EXCLUDED.score_hikka,
            scoredby_hikka = EXCLUDED.scoredby_hikka,
            anitube = EXCLUDED.anitube,
            uaserial = EXCLUDED.uaserial,
            uakino = EXCLUDED.uakino,
            mikai = EXCLUDED.mikai,
            tg_channel = EXCLUDED.tg_channel,
            episodes = EXCLUDED.episodes,
            source = EXCLUDED.source,
            mal_id = EXCLUDED.mal_id,
            cover = EXCLUDED.cover,
            poster = EXCLUDED.poster,
            posters = EXCLUDED.posters,
            hikka_url = EXCLUDED.hikka_url,
            hikka_poster = EXCLUDED.hikka_poster,
            last_edited = EXCLUDED.last_edited;
    """

    with conn.cursor() as cur:
        execute_values(cur, insert_sql, rows, page_size=500)
    conn.commit()
    print(f"[✓] Успішно імпортовано {len(rows)} аніме-тайтлів!")


def import_anime_releases(conn, json_dir: Path, limit: int = None):
    file_path = json_dir / "AnimeReleasesDB.json"
    print(f"\n[*] 3. Завантаження релізів з {file_path.name}...")
    with open(file_path, "r", encoding="utf-8") as f:
        releases_data = json.load(f)

    if limit:
        releases_data = releases_data[:limit]

    rows = []
    for r in releases_data:
        notion_id = safe_str(r.get("id"))
        if not notion_id:
            continue
        title = safe_str(r.get("title")) or "Без назви"
        status = safe_str(r.get("status")) or "Невідомо"
        episodes = safe_str(r.get("episodes"))
        episodes_sub = safe_str(r.get("episodessub"))
        dub_info = safe_list(r.get("dubinfo"))
        sub_info = safe_list(r.get("subinfo"))
        raw_torrents = r.get("torrentLinks") or []
        clean_torrents = [
            {
                "text": safe_str(t.get("text")) or "",
                "href": safe_str(t.get("href")),
                "status": safe_str(t.get("status")) or "active",
            }
            for t in raw_torrents
            if isinstance(t, dict) and safe_str(t.get("href"))
        ]
        torrent_links_json = json.dumps(clean_torrents, ensure_ascii=False)
        fexlink = safe_str(r.get("fexlink"))
        sitelink = safe_str(r.get("sitelink"))
        start_date = safe_date(r.get("start_date"))
        end_date = safe_date(r.get("end_date"))
        dropped_date = safe_date(r.get("dropped_date"))
        problems = safe_list(r.get("problems"))
        episodes_last_update = safe_datetime(r.get("episodesLastUpdate"))
        torrent_links_last_added = safe_datetime(r.get("torrentLinksLastAdded"))
        created_time = safe_datetime(r.get("created_time"))
        last_edited = safe_datetime(r.get("last_edited"))

        rows.append((
            notion_id, title, status, episodes, episodes_sub,
            dub_info, sub_info, were_watch_json, torrent_links_json,
            fexlink, sitelink, start_date, end_date, dropped_date, problems,
            episodes_last_update, torrent_links_last_added,
            created_time, last_edited
        ))

    insert_sql = """
        INSERT INTO anime_releases (
            notion_id, title, status, episodes, episodes_sub,
            dub_info, sub_info, were_watch, torrent_links,
            fexlink, sitelink, start_date, end_date, dropped_date, problems,
            episodes_last_update, torrent_links_last_added,
            created_time, last_edited
        ) VALUES %s
        ON CONFLICT (notion_id) DO UPDATE SET
            title = EXCLUDED.title,
            status = EXCLUDED.status,
            episodes = EXCLUDED.episodes,
            episodes_sub = EXCLUDED.episodes_sub,
            dub_info = EXCLUDED.dub_info,
            sub_info = EXCLUDED.sub_info,
            were_watch = EXCLUDED.were_watch,
            torrent_links = EXCLUDED.torrent_links,
            fexlink = EXCLUDED.fexlink,
            sitelink = EXCLUDED.sitelink,
            start_date = EXCLUDED.start_date,
            end_date = EXCLUDED.end_date,
            dropped_date = EXCLUDED.dropped_date,
            problems = EXCLUDED.problems,
            episodes_last_update = EXCLUDED.episodes_last_update,
            torrent_links_last_added = EXCLUDED.torrent_links_last_added,
            last_edited = EXCLUDED.last_edited;
    """

    with conn.cursor() as cur:
        execute_values(cur, insert_sql, rows, page_size=500)
    conn.commit()
    print(f"[✓] Успішно імпортовано {len(rows)} релізів!")


def build_relations(conn, json_dir: Path):
    print("\n[*] 4. Побудова зв'язків (Junction Tables: release_teams та anime_title_releases)...")

    # Load ID maps from database: notion_id -> bigint id
    with conn.cursor(cursor_factory=RealDictCursor) as cur:
        cur.execute("SELECT id, notion_id FROM teams;")
        teams_map = {str(row["notion_id"]): row["id"] for row in cur.fetchall()}

        cur.execute("SELECT id, notion_id FROM anime_titles;")
        titles_map = {str(row["notion_id"]): row["id"] for row in cur.fetchall()}

        cur.execute("SELECT id, notion_id FROM anime_releases;")
        releases_map = {str(row["notion_id"]): row["id"] for row in cur.fetchall()}

    print(f"  Знайдено в БД: {len(teams_map)} команд, {len(titles_map)} тайтлів, {len(releases_map)} релізів.")

    # Read AnimeReleasesDB.json to map releases to teams and anime titles
    rel_file = json_dir / "AnimeReleasesDB.json"
    with open(rel_file, "r", encoding="utf-8") as f:
        releases_data = json.load(f)

    release_teams_rows = []
    title_releases_rows = []
    release_subtitles_rows = []

    for r in releases_data:
        rel_uuid = str(r.get("id"))
        if rel_uuid not in releases_map:
            continue
        rel_id = releases_map[rel_uuid]

        # 1. Teams (primary)
        for t_uuid in safe_list(r.get("teams")):
            if t_uuid in teams_map:
                release_teams_rows.append((rel_id, teams_map[t_uuid], False))

        # 2. Teams (collab)
        for t_uuid in safe_list(r.get("teamscolab")):
            if t_uuid in teams_map:
                release_teams_rows.append((rel_id, teams_map[t_uuid], True))

        # 3. Anime Titles
        for a_uuid in safe_list(r.get("animeIds")):
            if a_uuid in titles_map:
                title_releases_rows.append((titles_map[a_uuid], rel_id))

        # 4. Subtitles (rel_id is dubbed, target is subbed)
        for s_uuid in safe_list(r.get("subtitles")):
            if s_uuid in releases_map:
                release_subtitles_rows.append((rel_id, releases_map[s_uuid]))

        # 5. Dubbed (rel_id is subbed, target is dubbed)
        for d_uuid in safe_list(r.get("dubbed")):
            if d_uuid in releases_map:
                release_subtitles_rows.append((releases_map[d_uuid], rel_id))

        # 6. Absorbed (rel_id is parent absorber, target is child absorbed)
        for abs_uuid in safe_list(r.get("absorbed")):
            if abs_uuid in releases_map and releases_map[abs_uuid] != rel_id:
                release_absorptions_rows.append((rel_id, releases_map[abs_uuid]))

        # 7. Restored (rel_id is child absorbed, target is parent absorber)
        for res_uuid in safe_list(r.get("restored")):
            if res_uuid in releases_map and releases_map[res_uuid] != rel_id:
                release_absorptions_rows.append((releases_map[res_uuid], rel_id))

    # Remove duplicates
    release_teams_rows = list(set(release_teams_rows))
    title_releases_rows = list(set(title_releases_rows))
    release_subtitles_rows = list(set(release_subtitles_rows))
    release_absorptions_rows = list(set(release_absorptions_rows))

    # Batch insert into junction tables
    with conn.cursor() as cur:
        if release_teams_rows:
            execute_values(
                cur,
                "INSERT INTO release_teams (release_id, team_id, is_collab) VALUES %s ON CONFLICT DO NOTHING;",
                release_teams_rows,
                page_size=1000
            )
        if title_releases_rows:
            execute_values(
                cur,
                "INSERT INTO anime_title_releases (title_id, release_id) VALUES %s ON CONFLICT DO NOTHING;",
                title_releases_rows,
                page_size=1000
            )
        if release_subtitles_rows:
            execute_values(
                cur,
                "INSERT INTO anime_release_subtitles (dubbed_release_id, subbed_release_id) VALUES %s ON CONFLICT DO NOTHING;",
                release_subtitles_rows,
                page_size=1000
            )
        if release_absorptions_rows:
            execute_values(
                cur,
                "INSERT INTO anime_release_absorptions (parent_release_id, child_release_id) VALUES %s ON CONFLICT DO NOTHING;",
                release_absorptions_rows,
                page_size=1000
            )
    conn.commit()

    print(f"[✓] Встановлено зв'язків release_teams: {len(release_teams_rows)}")
    print(f"[✓] Встановлено зв'язків anime_title_releases: {len(title_releases_rows)}")
    print(f"[✓] Встановлено зв'язків anime_release_subtitles: {len(release_subtitles_rows)}")
    print(f"[✓] Встановлено зв'язків anime_release_absorptions: {len(release_absorptions_rows)}")


def main():
    parser = argparse.ArgumentParser(description="Імпорт даних з JSON файлів у PostgreSQL VOC-ALL")
    parser.add_argument("--json-dir", type=Path, default=DEFAULT_JSON_DIR, help="Шлях до папки з JSON файлами")
    parser.add_argument("--clean", action="store_true", help="Очистити таблиці перед імпортом")
    parser.add_argument("--limit", type=int, default=None, help="Обмежити кількість імпортованих записів")
    args = parser.parse_args()

    print("=" * 60)
    print(f"🚀 Початок міграції даних у PostgreSQL: {DB_NAME} на {DB_HOST}:{DB_PORT}")
    print(f"📁 Джерело JSON: {args.json_dir}")
    if args.limit:
        print(f"⚡ Обмеження ліміту: {args.limit} записів на файл")
    print("=" * 60)

    start_time = datetime.now()
    conn = get_db_connection()

    try:
        if args.clean:
            clean_database(conn)

        import_teams(conn, args.json_dir, args.limit)
        import_anime_titles(conn, args.json_dir, args.limit)
        import_anime_releases(conn, args.json_dir, args.limit)
        build_relations(conn, args.json_dir)

        duration = (datetime.now() - start_time).total_seconds()
        print("\n" + "=" * 60)
        print(f"[🎉] Міграцію успішно завершено за {duration:.2f} сек.!")
        print("=" * 60)

    except Exception as e:
        conn.rollback()
        print(f"\n[❌] Помилка під час міграції: {e}", file=sys.stderr)
        raise e
    finally:
        conn.close()


if __name__ == "__main__":
    main()
