"""
Script to clean and standardize torrent_links in PostgreSQL (voc_all).
Removes entries with null or empty href and ensures proper JSONB structure.
"""
import os
import sys
import json
from pathlib import Path
import psycopg2
from dotenv import load_dotenv

if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except AttributeError:
        pass

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

def clean_torrents():
    conn = psycopg2.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", 5432)),
        user=os.getenv("DB_USER", "postgres"),
        password=os.getenv("DB_PASSWORD", ""),
        dbname=os.getenv("DB_NAME", "voc_all"),
    )
    cur = conn.cursor()

    cur.execute("SELECT id, title, torrent_links FROM anime_releases WHERE torrent_links IS NOT NULL AND jsonb_array_length(torrent_links) > 0;")
    rows = cur.fetchall()

    print(f"Total releases with torrent_links: {len(rows)}")

    cleaned_releases = 0
    removed_empty_links = 0
    total_valid_links = 0

    for rel_id, title, torrents in rows:
        if not isinstance(torrents, list):
            continue

        clean_list = []
        modified = False

        for t in torrents:
            if not isinstance(t, dict):
                modified = True
                continue

            href = str(t.get("href") or "").strip()
            if not href or href.lower() in ("none", "null", "#"):
                removed_empty_links += 1
                modified = True
                continue

            text = str(t.get("text") or "").strip()
            status = str(t.get("status") or "active").strip().lower()
            if status not in ("active", "archive", "deleted"):
                status = "active"

            clean_list.append({
                "text": text,
                "href": href,
                "status": status,
            })
            total_valid_links += 1

        if modified or len(clean_list) != len(torrents):
            cleaned_releases += 1
            cur.execute(
                "UPDATE anime_releases SET torrent_links = %s WHERE id = %s;",
                (json.dumps(clean_list), rel_id)
            )

    conn.commit()
    print(f"[✓] Successfully cleaned torrent_links!")
    print(f"    - Releases updated: {cleaned_releases}")
    print(f"    - Empty links removed: {removed_empty_links}")
    print(f"    - Remaining valid links: {total_valid_links}")

    # Double check for any remaining empty hrefs
    cur.execute('''
        SELECT COUNT(*) FROM anime_releases,
        jsonb_array_elements(torrent_links) AS elem
        WHERE elem->>'href' IS NULL OR elem->>'href' = '';
    ''')
    remaining_empty = cur.fetchone()[0]
    print(f"    - Remaining empty hrefs in DB: {remaining_empty}")

    conn.close()

if __name__ == "__main__":
    clean_torrents()
