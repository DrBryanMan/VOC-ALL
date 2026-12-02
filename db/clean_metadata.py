"""
Script to inspect and fix inconsistent metadata in PostgreSQL database (voc_all).
"""
import os
import sys
from pathlib import Path
import psycopg2
from dotenv import load_dotenv

if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except AttributeError:
        pass

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

def clean_database():
    conn = psycopg2.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", 5432)),
        user=os.getenv("DB_USER", "postgres"),
        password=os.getenv("DB_PASSWORD", ""),
        dbname=os.getenv("DB_NAME", "voc_all"),
    )
    cur = conn.cursor()

    print("=== INSPECTING ANIME_TITLES ===")
    
    # 1. Format fixes: 'TV' -> 'ТБ', 'MOVIE' -> 'Фільм'
    cur.execute("SELECT id, title, format FROM anime_titles WHERE format IN ('TV', 'MOVIE');")
    tv_records = cur.fetchall()
    print(f"Records with format TV/MOVIE: {tv_records}")

    cur.execute("UPDATE anime_titles SET format = 'ТБ' WHERE format = 'TV';")
    print(f"Updated format 'TV' -> 'ТБ': {cur.rowcount} rows")
    cur.execute("UPDATE anime_titles SET format = 'Фільм' WHERE format = 'MOVIE';")
    print(f"Updated format 'MOVIE' -> 'Фільм': {cur.rowcount} rows")

    # 2. Season fixes: 'Літо 2026' -> 'summer', 'Весна 2026' -> 'spring', etc.
    cur.execute("SELECT id, title, season FROM anime_titles WHERE season NOT IN ('winter', 'spring', 'summer', 'fall') AND season IS NOT NULL;")
    bad_seasons = cur.fetchall()
    print(f"\nNon-canonical seasons ({len(bad_seasons)}): {bad_seasons}")

    cur.execute("UPDATE anime_titles SET season = 'summer' WHERE season ILIKE '%літо%' OR season ILIKE '%summer%';")
    print(f"Updated 'Літо' seasons -> 'summer': {cur.rowcount} rows")
    cur.execute("UPDATE anime_titles SET season = 'spring' WHERE season ILIKE '%весна%' OR season ILIKE '%spring%';")
    print(f"Updated 'Весна' seasons -> 'spring': {cur.rowcount} rows")
    cur.execute("UPDATE anime_titles SET season = 'autumn' WHERE season ILIKE '%autumn%';")
    cur.execute("UPDATE anime_titles SET season = 'fall' WHERE season ILIKE '%осінь%' OR season = 'autumn';")
    print(f"Updated 'Осінь' seasons -> 'fall': {cur.rowcount} rows")
    cur.execute("UPDATE anime_titles SET season = 'winter' WHERE season ILIKE '%зима%' OR season ILIKE '%winter%';")
    print(f"Updated 'Зима' seasons -> 'winter': {cur.rowcount} rows")

    # 3. Status fixes in anime_titles:
    # 'Вийшло' -> 'announced' (for 2026 titles) or 'finished'
    # Check what titles have 'Вийшло' or 'Завершено' in anime_titles
    cur.execute("SELECT id, title, year, status FROM anime_titles WHERE status NOT IN ('finished', 'ongoing', 'announced') AND status IS NOT NULL;")
    bad_statuses = cur.fetchall()
    print(f"\nNon-canonical statuses in anime_titles ({len(bad_statuses)}): {bad_statuses}")

    # For titles with year >= 2026 or future, 'Вийшло' was incorrectly set by Hikka parser because status was announced
    for title_id, title_name, year_val, status_val in bad_statuses:
        # Check what status they should have
        # ID 1804 and 4298 are announced for 2026!
        # ID 4300 is also announced for 2026!
        new_status = 'announced' if year_val and str(year_val) >= '2026' else 'finished'
        cur.execute("UPDATE anime_titles SET status = %s WHERE id = %s;", (new_status, title_id))
        print(f"Updated title {title_id} ('{title_name}') status '{status_val}' -> '{new_status}'")

    conn.commit()
    print("\n[✓] All metadata cleanup queries successfully committed!")

    # Verify final states
    cur.execute("SELECT format, COUNT(*) FROM anime_titles GROUP BY format ORDER BY COUNT(*) DESC;")
    print("\nFinal format distribution in anime_titles:")
    for r in cur.fetchall():
        print(f"  {r[0]}: {r[1]}")

    cur.execute("SELECT season, COUNT(*) FROM anime_titles GROUP BY season ORDER BY COUNT(*) DESC;")
    print("\nFinal season distribution in anime_titles:")
    for r in cur.fetchall():
        print(f"  {r[0]}: {r[1]}")

    cur.execute("SELECT status, COUNT(*) FROM anime_titles GROUP BY status ORDER BY COUNT(*) DESC;")
    print("\nFinal status distribution in anime_titles:")
    for r in cur.fetchall():
        print(f"  {r[0]}: {r[1]}")

    conn.close()

if __name__ == "__main__":
    clean_database()
