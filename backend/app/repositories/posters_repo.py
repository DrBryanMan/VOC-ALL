"""
Repository for anime_posters using direct SQL queries.
"""

from typing import Optional, Dict, Any, List, Tuple
from pathlib import Path
import shutil
import re
from backend.app.db import get_cursor
from backend.app.config import settings
from backend.app.security import resolve_safe_path


def extract_subcategory(file_path: Optional[str]) -> Optional[str]:
    """Витягує підпапку з file_path (наприклад, 'Постери/Авторські/Від Олехандро/file.webp' -> 'Від Олехандро')."""
    if not file_path:
        return None
    parts = [p for p in file_path.replace("\\", "/").split("/") if p]
    if parts and parts[0] == "images":
        parts = parts[1:]
    if len(parts) >= 4 and parts[0] == "Постери":
        return "/".join(parts[2:-1])
    return None


def _enrich_poster_row(row: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not row:
        return None
    d = dict(row)
    d["subcategory"] = extract_subcategory(d.get("file_path"))
    return d


class PostersRepository:

    @staticmethod
    def get_posters(
        page: int = 1,
        limit: int = 20,
        search: Optional[str] = None,
        category: Optional[str] = None,
        subcategory: Optional[str] = None,
        sort: Optional[str] = "newest",
        anime_id: Optional[int] = None,
        release_id: Optional[int] = None,
        unlinked: Optional[bool] = None,
        author: Optional[str] = None,
        team: Optional[str] = None,
        only_releases: Optional[bool] = None,
    ) -> Tuple[List[Dict[str, Any]], int]:
        offset = (page - 1) * limit
        conditions = []
        params = []

        if search:
            clean_search = search.strip()
            norm_search = clean_search.replace("’", "'").replace("ʼ", "'").replace("`", "'")
            term = f"%{clean_search}%"
            norm_term = f"%{norm_search}%"

            search_conds = [
                "p.filename ILIKE %s",
                "p.author ILIKE %s",
                "p.team ILIKE %s",
                "p.hikka_slug ILIKE %s",
                "a.title ILIKE %s",
                "REPLACE(REPLACE(REPLACE(a.title, '’', ''''), 'ʼ', ''''), '`', '''') ILIKE %s",
                "a.romaji ILIKE %s",
                "REPLACE(REPLACE(REPLACE(a.romaji, '’', ''''), 'ʼ', ''''), '`', '''') ILIKE %s",
                "array_to_string(a.synonyms, ' ') ILIKE %s",
                "r.title ILIKE %s",
            ]
            search_params = [
                term, term, term, term,
                term, norm_term,
                term, norm_term,
                term,
                term,
            ]

            digits = clean_search.lstrip('#')
            if digits.isdigit():
                search_conds.append("p.anime_id = %s")
                search_conds.append("p.release_id = %s")
                search_conds.append("p.id = %s")
                search_params.extend([int(digits), int(digits), int(digits)])

            conditions.append(f"({' OR '.join(search_conds)})")
            params.extend(search_params)

        if category:
            conditions.append("p.category = %s")
            params.append(category)

        if subcategory:
            clean_sub = subcategory.strip().strip("/\\")
            conditions.append("p.file_path ILIKE %s")
            params.append(f"%/{clean_sub}/%")

        if author:
            clean_author = author.strip()
            conditions.append("(p.author ILIKE %s OR p.author ILIKE %s OR p.author ILIKE %s OR p.author ILIKE %s)")
            params.extend([clean_author, f"{clean_author},%", f"%, {clean_author}", f"%, {clean_author},%"])

        if team:
            clean_team = team.strip()
            conditions.append("""(
                p.team ILIKE %s OR p.team ILIKE %s OR p.team ILIKE %s OR p.team ILIKE %s OR EXISTS (
                    SELECT 1 FROM release_teams rt 
                    JOIN teams t ON t.id = rt.team_id 
                    WHERE rt.release_id = p.release_id AND t.name ILIKE %s
                )
            )""")
            params.extend([clean_team, f"{clean_team},%", f"%, {clean_team}", f"%, {clean_team},%", clean_team])

        if only_releases is True:
            conditions.append("p.release_id IS NOT NULL")
        elif only_releases is False:
            conditions.append("p.release_id IS NULL")

        if anime_id is not None:
            conditions.append("p.anime_id = %s")
            params.append(anime_id)

        if release_id is not None:
            conditions.append("p.release_id = %s")
            params.append(release_id)

        if unlinked is True:
            conditions.append("p.anime_id IS NULL AND p.release_id IS NULL")
        elif unlinked is False:
            conditions.append("(p.anime_id IS NOT NULL OR p.release_id IS NOT NULL)")

        where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""

        count_sql = f"""
            SELECT COUNT(*) AS total 
            FROM anime_posters p 
            LEFT JOIN anime_titles a ON p.anime_id = a.id
            LEFT JOIN anime_releases r ON p.release_id = r.id
            {where_clause};
        """

        sort_map = {
            "newest": "p.id DESC",
            "oldest": "p.id ASC",
            "id_desc": "p.id DESC",
            "id_asc": "p.id ASC",
            "name_asc": "p.filename ASC",
            "name_desc": "p.filename DESC",
            "filename_asc": "p.filename ASC",
            "filename_desc": "p.filename DESC",
            "title_asc": "COALESCE(a.title, a.romaji, r.title, p.filename) ASC",
            "title_desc": "COALESCE(a.title, a.romaji, r.title, p.filename) DESC",
        }
        order_clause = sort_map.get(sort, "p.id DESC")

        query_sql = f"""
            SELECT 
                p.id, p.anime_id, p.release_id, p.hikka_slug, p.category, p.author, p.team,
                p.filename, p.file_path, p.is_main, p.is_release_main, p.created_at, p.updated_at,
                a.title AS anime_title,
                a.romaji AS anime_romaji,
                r.title AS release_title
            FROM anime_posters p
            LEFT JOIN anime_titles a ON p.anime_id = a.id
            LEFT JOIN anime_releases r ON p.release_id = r.id
            {where_clause}
            ORDER BY {order_clause}
            LIMIT %s OFFSET %s;
        """

        with get_cursor() as cur:
            cur.execute(count_sql, tuple(params))
            total = cur.fetchone()["total"]

            cur.execute(query_sql, tuple(params) + (limit, offset))
            items = [_enrich_poster_row(r) for r in cur.fetchall()]

        return items, total

    @staticmethod
    def get_by_id(poster_id: int) -> Optional[Dict[str, Any]]:
        sql = """
            SELECT 
                p.id, p.anime_id, p.release_id, p.hikka_slug, p.category, p.author, p.team,
                p.filename, p.file_path, p.is_main, p.is_release_main, p.created_at, p.updated_at,
                a.title AS anime_title,
                a.romaji AS anime_romaji,
                r.title AS release_title
            FROM anime_posters p
            LEFT JOIN anime_titles a ON p.anime_id = a.id
            LEFT JOIN anime_releases r ON p.release_id = r.id
            WHERE p.id = %s;
        """
        with get_cursor() as cur:
            cur.execute(sql, (poster_id,))
            return _enrich_poster_row(cur.fetchone())

    @staticmethod
    def get_by_anime_id(anime_id: int) -> List[Dict[str, Any]]:
        sql = """
            SELECT 
                id, anime_id, release_id, hikka_slug, category, author, team,
                filename, file_path, is_main, is_release_main, created_at, updated_at
            FROM anime_posters
            WHERE anime_id = %s
            ORDER BY is_main DESC, is_release_main DESC, id ASC;
        """
        with get_cursor() as cur:
            cur.execute(sql, (anime_id,))
            return [_enrich_poster_row(r) for r in cur.fetchall()]

    @staticmethod
    def get_by_release_id(release_id: int) -> List[Dict[str, Any]]:
        sql = """
            SELECT 
                id, anime_id, release_id, hikka_slug, category, author, team,
                filename, file_path, is_main, is_release_main, created_at, updated_at
            FROM anime_posters
            WHERE release_id = %s
            ORDER BY is_release_main DESC, is_main DESC, id ASC;
        """
        with get_cursor() as cur:
            cur.execute(sql, (release_id,))
            return [_enrich_poster_row(r) for r in cur.fetchall()]


    @staticmethod
    def get_categories() -> List[str]:
        images_dir = Path(settings.BASE_DIR) / "images" / "Постери"
        if images_dir.exists() and images_dir.is_dir():
            folders = [d.name for d in images_dir.iterdir() if d.is_dir()]
            if folders:
                return sorted(folders)
        sql = """
            SELECT DISTINCT category 
            FROM anime_posters 
            WHERE category IS NOT NULL AND category != ''
            ORDER BY category ASC;
        """
        with get_cursor() as cur:
            cur.execute(sql)
            rows = cur.fetchall()
            return [r["category"] for r in rows]

    @staticmethod
    def get_folders_tree() -> Dict[str, List[str]]:
        images_dir = Path(settings.BASE_DIR) / "images" / "Постери"
        tree: Dict[str, List[str]] = {}
        if images_dir.exists() and images_dir.is_dir():
            for cat_dir in sorted(images_dir.iterdir()):
                if cat_dir.is_dir():
                    subs = [
                        sub.name for sub in sorted(cat_dir.iterdir())
                        if sub.is_dir()
                    ]
                    tree[cat_dir.name] = subs
        return tree

    @staticmethod
    def get_authors() -> List[str]:
        """Повертає відсортований список унікальних авторів постерів."""
        sql = """
            SELECT DISTINCT author 
            FROM anime_posters 
            WHERE author IS NOT NULL AND TRIM(author) != ''
              AND author NOT ILIKE '%.webp' 
              AND author NOT ILIKE '%.png' 
              AND author NOT ILIKE '%.jpg' 
              AND author NOT ILIKE '%.jpeg' 
              AND author NOT ILIKE '%.avif'
            ORDER BY author ASC;
        """
        with get_cursor() as cur:
            cur.execute(sql)
            rows = cur.fetchall()
            authors_set = set()
            for r in rows:
                val = r["author"]
                if val and val.strip():
                    authors_set.add(val.strip())
            return sorted(authors_set, key=lambda s: s.lower())

    @staticmethod
    def get_teams() -> List[str]:
        """Повертає відсортований список унікальних команд постерів."""
        sql = """
            SELECT DISTINCT team 
            FROM anime_posters 
            WHERE team IS NOT NULL AND TRIM(team) != ''
              AND team NOT ILIKE '%.webp' 
              AND team NOT ILIKE '%.png' 
              AND team NOT ILIKE '%.jpg' 
              AND team NOT ILIKE '%.jpeg' 
              AND team NOT ILIKE '%.avif'
            ORDER BY team ASC;
        """
        with get_cursor() as cur:
            cur.execute(sql)
            rows = cur.fetchall()
            teams_set = set()
            for r in rows:
                raw_team = r["team"]
                if not raw_team:
                    continue
                if "," in raw_team:
                    for part in raw_team.split(","):
                        p = part.strip()
                        if p:
                            teams_set.add(p)
                else:
                    teams_set.add(raw_team.strip())
            return sorted(teams_set, key=lambda s: s.lower())

    @staticmethod
    def update_poster(poster_id: int, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        with get_cursor() as cur:
            cur.execute("SELECT * FROM anime_posters WHERE id = %s;", (poster_id,))
            old_row = cur.fetchone()
            if not old_row:
                return None
            old_anime_id = old_row["anime_id"]
            old_release_id = old_row.get("release_id")
            was_main = old_row["is_main"]
            was_release_main = old_row.get("is_release_main")
            old_category = old_row["category"]

            # If category, subcategory, or filename changed, move/rename the physical image file
            new_category = data.get("category")
            new_filename = data.get("filename")
            has_sub = "subcategory" in data
            raw_new_sub = data.get("subcategory")
            new_subcategory = raw_new_sub.strip().strip("/\\") if raw_new_sub and raw_new_sub.strip() else None

            old_sub = extract_subcategory(old_row["file_path"])
            category_changed = bool(new_category and new_category != old_category)
            sub_changed = bool(has_sub and new_subcategory != old_sub)
            clean_filename = new_filename.strip() if new_filename and new_filename.strip() else None
            filename_changed = bool(clean_filename and clean_filename != old_row["filename"])

            if category_changed or sub_changed or filename_changed:
                images_base_dir = Path(settings.BASE_DIR) / "images"
                old_rel_path = old_row["file_path"].lstrip("/\\")
                old_full_path = resolve_safe_path(images_base_dir, old_rel_path)

                effective_category = new_category.strip() if category_changed else old_category
                effective_sub = new_subcategory if has_sub else old_sub

                posters_root = images_base_dir / "Постери"
                dir_parts = [effective_category]
                if effective_sub:
                    dir_parts.append(effective_sub)
                target_dir = resolve_safe_path(posters_root, *dir_parts)

                if filename_changed:
                    fname = clean_filename
                    orig_suffix = Path(old_row["filename"]).suffix
                    if not Path(fname).suffix and orig_suffix:
                        fname = f"{fname}{orig_suffix}"
                    effective_filename = fname
                else:
                    effective_filename = old_row["filename"]

                target_full_path = resolve_safe_path(target_dir, effective_filename)
                target_rel_path = str(target_full_path.relative_to(images_base_dir.resolve())).replace("\\", "/")

                target_dir.mkdir(parents=True, exist_ok=True)

                if target_full_path.exists():
                    # Check if target path is already claimed by ANOTHER poster in DB
                    cur.execute(
                        "SELECT id FROM anime_posters WHERE file_path = %s AND id != %s LIMIT 1;",
                        (target_rel_path, poster_id)
                    )
                    other_poster = cur.fetchone()
                    if other_poster:
                        stem = target_full_path.stem
                        suffix = target_full_path.suffix
                        target_full_path = target_dir / f"{stem}_{poster_id}{suffix}"
                        if old_full_path.exists() and old_full_path.is_file():
                            shutil.move(str(old_full_path), str(target_full_path))
                    else:
                        # Target file exists and NO OTHER poster in DB is using it
                        if old_full_path.exists() and old_full_path.is_file():
                            if old_full_path.resolve() == target_full_path.resolve():
                                if old_full_path.name != target_full_path.name:
                                    temp_path = target_dir / f"__temp_{poster_id}_{effective_filename}"
                                    shutil.move(str(old_full_path), str(temp_path))
                                    shutil.move(str(temp_path), str(target_full_path))
                            else:
                                shutil.move(str(old_full_path), str(target_full_path))
                        # If old_full_path doesn't exist, we adopt target_full_path as is without adding suffix
                else:
                    if old_full_path.exists() and old_full_path.is_file():
                        shutil.move(str(old_full_path), str(target_full_path))

                # Update relative path and filename for database
                new_rel_path = str(target_full_path.relative_to(images_base_dir.resolve())).replace("\\", "/")
                data["file_path"] = new_rel_path
                data["filename"] = target_full_path.name

            fields = []
            values = []

            for key in ["category", "author", "team", "hikka_slug", "filename", "file_path", "anime_id", "release_id", "is_main", "is_release_main"]:
                if key in data:
                    fields.append(f"{key} = %s")
                    values.append(data[key])

            if not fields:
                return PostersRepository.get_by_id(poster_id)

            fields.append("updated_at = NOW()")
            values.append(poster_id)

            update_sql = f"""
                UPDATE anime_posters
                SET {', '.join(fields)}
                WHERE id = %s
                RETURNING *;
            """
            cur.execute(update_sql, tuple(values))
            poster = cur.fetchone()
            if not poster:
                return None

            # If poster has no anime_id, it cannot be main
            if not poster["anime_id"] and poster["is_main"]:
                cur.execute("UPDATE anime_posters SET is_main = FALSE WHERE id = %s;", (poster_id,))
                poster["is_main"] = False

            # If poster has no release_id, it cannot be release_main
            if not poster["release_id"] and poster["is_release_main"]:
                cur.execute("UPDATE anime_posters SET is_release_main = FALSE WHERE id = %s;", (poster_id,))
                poster["is_release_main"] = False

            # Case A: Poster IS marked as main for its anime
            if poster["is_main"] and poster["anime_id"]:
                # Ensure all other posters for this anime are set to is_main = FALSE
                cur.execute(
                    "UPDATE anime_posters SET is_main = FALSE WHERE anime_id = %s AND id != %s;",
                    (poster["anime_id"], poster_id)
                )
                local_path = f"/images/{poster['file_path']}"
                cur.execute(
                    "UPDATE anime_titles SET poster = %s WHERE id = %s;",
                    (local_path, poster["anime_id"])
                )

            # Case B: Poster is NOT main for its anime (or user unchecked is_main)
            if poster["anime_id"] and not poster["is_main"]:
                cur.execute(
                    "SELECT file_path FROM anime_posters WHERE anime_id = %s AND is_main = TRUE LIMIT 1;",
                    (poster["anime_id"],)
                )
                existing_main = cur.fetchone()
                if existing_main:
                    cur.execute(
                        "UPDATE anime_titles SET poster = %s WHERE id = %s;",
                        (f"/images/{existing_main['file_path']}", poster["anime_id"])
                    )
                else:
                    # Check if there is an is_release_main fallback poster
                    cur.execute(
                        "SELECT file_path FROM anime_posters WHERE anime_id = %s AND is_release_main = TRUE LIMIT 1;",
                        (poster["anime_id"],)
                    )
                    rel_main = cur.fetchone()
                    if rel_main:
                        cur.execute(
                            "UPDATE anime_titles SET poster = %s WHERE id = %s;",
                            (f"/images/{rel_main['file_path']}", poster["anime_id"])
                        )
                    else:
                        # All localized posters are unchecked! Revert to original hikka_poster
                        cur.execute(
                            "UPDATE anime_titles SET poster = hikka_poster WHERE id = %s;",
                            (poster["anime_id"],)
                        )

            # Case C: Poster was moved away from an old anime, and was main for that old anime
            if was_main and old_anime_id and poster["anime_id"] != old_anime_id:
                cur.execute(
                    "SELECT file_path FROM anime_posters WHERE anime_id = %s AND is_main = TRUE LIMIT 1;",
                    (old_anime_id,)
                )
                old_main = cur.fetchone()
                if old_main:
                    cur.execute(
                        "UPDATE anime_titles SET poster = %s WHERE id = %s;",
                        (f"/images/{old_main['file_path']}", old_anime_id)
                    )
                else:
                    cur.execute(
                        "UPDATE anime_titles SET poster = hikka_poster WHERE id = %s;",
                        (old_anime_id,)
                    )

            # Release poster logic:
            # Case D: Poster is attached to a release
            if poster["release_id"]:
                local_path = f"/images/{poster['file_path']}"
                # Update release poster
                cur.execute("UPDATE anime_releases SET poster = %s WHERE id = %s;", (local_path, poster["release_id"]))

                # If is_release_main is set, ensure only one poster has is_release_main per anime
                if poster["is_release_main"] and poster["anime_id"]:
                    cur.execute(
                        "UPDATE anime_posters SET is_release_main = FALSE WHERE anime_id = %s AND id != %s;",
                        (poster["anime_id"], poster_id)
                    )
                    # If the anime title has no is_main poster, adopt this fallback
                    cur.execute("SELECT id FROM anime_posters WHERE anime_id = %s AND is_main = TRUE LIMIT 1;", (poster["anime_id"],))
                    if not cur.fetchone():
                        cur.execute("UPDATE anime_titles SET poster = %s WHERE id = %s;", (local_path, poster["anime_id"]))

            # Case E: Poster was detached from old release
            if old_release_id and poster["release_id"] != old_release_id:
                cur.execute(
                    "SELECT file_path FROM anime_posters WHERE release_id = %s ORDER BY is_release_main DESC, id ASC LIMIT 1;",
                    (old_release_id,)
                )
                remaining_rel_poster = cur.fetchone()
                if remaining_rel_poster:
                    cur.execute("UPDATE anime_releases SET poster = %s WHERE id = %s;", (f"/images/{remaining_rel_poster['file_path']}", old_release_id))
                else:
                    cur.execute("UPDATE anime_releases SET poster = NULL WHERE id = %s;", (old_release_id,))

            # Case F: is_release_main was unchecked
            if was_release_main and not poster["is_release_main"] and poster["anime_id"]:
                cur.execute("SELECT id FROM anime_posters WHERE anime_id = %s AND is_main = TRUE LIMIT 1;", (poster["anime_id"],))
                if not cur.fetchone():
                    cur.execute("SELECT file_path FROM anime_posters WHERE anime_id = %s AND is_release_main = TRUE LIMIT 1;", (poster["anime_id"],))
                    alt_rel_main = cur.fetchone()
                    if alt_rel_main:
                        cur.execute("UPDATE anime_titles SET poster = %s WHERE id = %s;", (f"/images/{alt_rel_main['file_path']}", poster["anime_id"]))
                    else:
                        cur.execute("UPDATE anime_titles SET poster = hikka_poster WHERE id = %s;", (poster["anime_id"],))


        return PostersRepository.get_by_id(poster_id)

    @staticmethod
    def attach_poster(poster_id: int, anime_id: int, set_main: bool = False, release_id: Optional[int] = None) -> Optional[Dict[str, Any]]:
        with get_cursor() as cur:
            cur.execute("SELECT * FROM anime_posters WHERE id = %s;", (poster_id,))
            poster = cur.fetchone()
            if not poster:
                return None

            # Check if anime currently has any posters
            cur.execute("SELECT COUNT(*) as count FROM anime_posters WHERE anime_id = %s;", (anime_id,))
            has_posters = cur.fetchone()["count"] > 0

            make_main = set_main or not has_posters

            if make_main:
                cur.execute("UPDATE anime_posters SET is_main = FALSE WHERE anime_id = %s;", (anime_id,))
                local_path = f"/images/{poster['file_path']}"
                cur.execute("UPDATE anime_titles SET poster = %s WHERE id = %s;", (local_path, anime_id))

            cur.execute(
                """
                UPDATE anime_posters 
                SET anime_id = %s, is_main = %s, release_id = COALESCE(%s, release_id), updated_at = NOW() 
                WHERE id = %s RETURNING *;
                """,
                (anime_id, make_main, release_id, poster_id)
            )

            if release_id:
                local_path = f"/images/{poster['file_path']}"
                cur.execute("UPDATE anime_releases SET poster = %s WHERE id = %s;", (local_path, release_id))

        return PostersRepository.get_by_id(poster_id)

    @staticmethod
    def detach_poster(poster_id: int) -> Optional[Dict[str, Any]]:
        with get_cursor() as cur:
            cur.execute("SELECT * FROM anime_posters WHERE id = %s;", (poster_id,))
            poster = cur.fetchone()
            if not poster:
                return None

            anime_id = poster["anime_id"]
            was_main = poster["is_main"]
            was_release_main = poster.get("is_release_main")

            cur.execute(
                "UPDATE anime_posters SET anime_id = NULL, is_main = FALSE, is_release_main = FALSE, updated_at = NOW() WHERE id = %s;",
                (poster_id,)
            )

            # If it was main, check if another poster remains as main, or if is_release_main exists, otherwise revert to hikka_poster
            if was_main and anime_id:
                cur.execute(
                    "SELECT file_path FROM anime_posters WHERE anime_id = %s AND is_main = TRUE LIMIT 1;",
                    (anime_id,)
                )
                still_main = cur.fetchone()
                if still_main:
                    local_path = f"/images/{still_main['file_path']}"
                    cur.execute("UPDATE anime_titles SET poster = %s WHERE id = %s;", (local_path, anime_id))
                else:
                    cur.execute(
                        "SELECT file_path FROM anime_posters WHERE anime_id = %s AND is_release_main = TRUE LIMIT 1;",
                        (anime_id,)
                    )
                    rel_main = cur.fetchone()
                    if rel_main:
                        cur.execute("UPDATE anime_titles SET poster = %s WHERE id = %s;", (f"/images/{rel_main['file_path']}", anime_id))
                    else:
                        cur.execute("UPDATE anime_titles SET poster = hikka_poster WHERE id = %s;", (anime_id,))
            elif was_release_main and anime_id:
                cur.execute("SELECT id FROM anime_posters WHERE anime_id = %s AND is_main = TRUE LIMIT 1;", (anime_id,))
                if not cur.fetchone():
                    cur.execute("SELECT file_path FROM anime_posters WHERE anime_id = %s AND is_release_main = TRUE LIMIT 1;", (anime_id,))
                    alt_rel_main = cur.fetchone()
                    if alt_rel_main:
                        cur.execute("UPDATE anime_titles SET poster = %s WHERE id = %s;", (f"/images/{alt_rel_main['file_path']}", anime_id))
                    else:
                        cur.execute("UPDATE anime_titles SET poster = hikka_poster WHERE id = %s;", (anime_id,))

        return PostersRepository.get_by_id(poster_id)

    @staticmethod
    def set_main_poster(poster_id: int, anime_id: int) -> Optional[Dict[str, Any]]:
        with get_cursor() as cur:
            cur.execute(
                "SELECT * FROM anime_posters WHERE id = %s AND anime_id = %s;",
                (poster_id, anime_id)
            )
            poster = cur.fetchone()
            if not poster:
                return None

            cur.execute(
                "UPDATE anime_posters SET is_main = FALSE WHERE anime_id = %s;",
                (anime_id,)
            )
            cur.execute(
                "UPDATE anime_posters SET is_main = TRUE, updated_at = NOW() WHERE id = %s;",
                (poster_id,)
            )
            local_path = f"/images/{poster['file_path']}"
            cur.execute(
                "UPDATE anime_titles SET poster = %s WHERE id = %s;",
                (local_path, anime_id)
            )

        return PostersRepository.get_by_id(poster_id)

    @staticmethod
    def attach_release(poster_id: int, release_id: int, set_release_main: bool = False) -> Optional[Dict[str, Any]]:
        with get_cursor() as cur:
            cur.execute("SELECT * FROM anime_posters WHERE id = %s;", (poster_id,))
            poster = cur.fetchone()
            if not poster:
                return None

            anime_id = poster.get("anime_id")
            if not anime_id:
                cur.execute("SELECT title_id FROM anime_title_releases WHERE release_id = %s LIMIT 1;", (release_id,))
                t_row = cur.fetchone()
                if t_row:
                    anime_id = t_row["title_id"]

            local_path = f"/images/{poster['file_path']}"

            if set_release_main and anime_id:
                cur.execute("UPDATE anime_posters SET is_release_main = FALSE WHERE anime_id = %s;", (anime_id,))

            cur.execute(
                """
                UPDATE anime_posters 
                SET release_id = %s, is_release_main = %s, anime_id = COALESCE(anime_id, %s), updated_at = NOW() 
                WHERE id = %s RETURNING *;
                """,
                (release_id, set_release_main, anime_id, poster_id)
            )

            # Update release poster
            cur.execute("UPDATE anime_releases SET poster = %s WHERE id = %s;", (local_path, release_id))

            # If set_release_main and title has no is_main poster, update title poster
            if set_release_main and anime_id:
                cur.execute("SELECT id FROM anime_posters WHERE anime_id = %s AND is_main = TRUE LIMIT 1;", (anime_id,))
                if not cur.fetchone():
                    cur.execute("UPDATE anime_titles SET poster = %s WHERE id = %s;", (local_path, anime_id))

        return PostersRepository.get_by_id(poster_id)

    @staticmethod
    def detach_release(poster_id: int) -> Optional[Dict[str, Any]]:
        with get_cursor() as cur:
            cur.execute("SELECT * FROM anime_posters WHERE id = %s;", (poster_id,))
            poster = cur.fetchone()
            if not poster:
                return None

            release_id = poster.get("release_id")
            anime_id = poster.get("anime_id")
            was_release_main = poster.get("is_release_main")

            cur.execute(
                "UPDATE anime_posters SET release_id = NULL, is_release_main = FALSE, updated_at = NOW() WHERE id = %s;",
                (poster_id,)
            )

            if release_id:
                cur.execute(
                    "SELECT file_path FROM anime_posters WHERE release_id = %s ORDER BY is_release_main DESC, id ASC LIMIT 1;",
                    (release_id,)
                )
                rem = cur.fetchone()
                if rem:
                    cur.execute("UPDATE anime_releases SET poster = %s WHERE id = %s;", (f"/images/{rem['file_path']}", release_id))
                else:
                    cur.execute("UPDATE anime_releases SET poster = NULL WHERE id = %s;", (release_id,))

            if was_release_main and anime_id:
                cur.execute("SELECT id FROM anime_posters WHERE anime_id = %s AND is_main = TRUE LIMIT 1;", (anime_id,))
                if not cur.fetchone():
                    cur.execute(
                        "SELECT file_path FROM anime_posters WHERE anime_id = %s AND is_release_main = TRUE LIMIT 1;",
                        (anime_id,)
                    )
                    alt = cur.fetchone()
                    if alt:
                        cur.execute("UPDATE anime_titles SET poster = %s WHERE id = %s;", (f"/images/{alt['file_path']}", anime_id))
                    else:
                        cur.execute("UPDATE anime_titles SET poster = hikka_poster WHERE id = %s;", (anime_id,))

        return PostersRepository.get_by_id(poster_id)

    @staticmethod
    def set_release_main(poster_id: int, anime_id: int) -> Optional[Dict[str, Any]]:
        with get_cursor() as cur:
            cur.execute(
                "SELECT * FROM anime_posters WHERE id = %s AND anime_id = %s;",
                (poster_id, anime_id)
            )
            poster = cur.fetchone()
            if not poster:
                return None

            cur.execute(
                "UPDATE anime_posters SET is_release_main = FALSE WHERE anime_id = %s;",
                (anime_id,)
            )
            cur.execute(
                "UPDATE anime_posters SET is_release_main = TRUE, updated_at = NOW() WHERE id = %s;",
                (poster_id,)
            )
            local_path = f"/images/{poster['file_path']}"

            if poster.get("release_id"):
                cur.execute("UPDATE anime_releases SET poster = %s WHERE id = %s;", (local_path, poster["release_id"]))

            cur.execute("SELECT id FROM anime_posters WHERE anime_id = %s AND is_main = TRUE LIMIT 1;", (anime_id,))
            if not cur.fetchone():
                cur.execute("UPDATE anime_titles SET poster = %s WHERE id = %s;", (local_path, anime_id))

        return PostersRepository.get_by_id(poster_id)

    @staticmethod
    def create_poster(
        filename: str,
        category: str,
        file_bytes: bytes,
        subcategory: Optional[str] = None,
        author: Optional[str] = None,
        team: Optional[str] = None,
        anime_id: Optional[int] = None,
        release_id: Optional[int] = None,
        is_main: bool = False,
        is_release_main: bool = False,
    ) -> Dict[str, Any]:
        images_base_dir = Path(settings.BASE_DIR) / "images"
        posters_root = images_base_dir / "Постери"

        clean_sub = subcategory.strip().strip("/\\") if subcategory and subcategory.strip() else None
        dir_parts = [category.strip() or "Локалізовані"]
        if clean_sub:
            dir_parts.append(clean_sub)

        target_dir = resolve_safe_path(posters_root, *dir_parts)
        target_file_path = resolve_safe_path(target_dir, Path(filename).name if filename else "poster.jpg")

        target_dir.mkdir(parents=True, exist_ok=True)

        # Ensure unique filename if already exists
        if target_file_path.exists():
            stem = target_file_path.stem
            suffix = target_file_path.suffix
            import time
            target_file_path = resolve_safe_path(target_dir, f"{stem}_{int(time.time())}{suffix}")

        with open(target_file_path, "wb") as f:
            f.write(file_bytes)

        rel_path = str(target_file_path.relative_to(images_base_dir.resolve())).replace("\\", "/")
        clean_filename = target_file_path.name

        hikka_slug = None
        with get_cursor() as cur:
            if not anime_id and release_id:
                cur.execute("SELECT title_id FROM anime_title_releases WHERE release_id = %s LIMIT 1;", (release_id,))
                t_row = cur.fetchone()
                if t_row:
                    anime_id = t_row["title_id"]

            if anime_id:
                cur.execute("SELECT hikka_url FROM anime_titles WHERE id = %s;", (anime_id,))
                t_row = cur.fetchone()
                if t_row and t_row.get("hikka_url"):
                    clean_url = t_row["hikka_url"].rstrip("/")
                    hikka_slug = clean_url.split("/")[-1] if "/" in clean_url else clean_url

            insert_sql = """
                INSERT INTO anime_posters (filename, category, author, team, hikka_slug, file_path, anime_id, release_id, is_main, is_release_main, created_at, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NOW(), NOW())
                RETURNING id;
            """
            cur.execute(
                insert_sql,
                (clean_filename, category, author, team, hikka_slug, rel_path, anime_id, release_id, is_main, is_release_main)
            )
            new_id = cur.fetchone()["id"]

            local_path = f"/images/{rel_path}"

            if is_main and anime_id:
                cur.execute(
                    "UPDATE anime_posters SET is_main = FALSE WHERE anime_id = %s AND id != %s;",
                    (anime_id, new_id)
                )
                cur.execute("UPDATE anime_titles SET poster = %s WHERE id = %s;", (local_path, anime_id))

            if release_id:
                cur.execute("UPDATE anime_releases SET poster = %s WHERE id = %s;", (local_path, release_id))

            if is_release_main and anime_id:
                cur.execute(
                    "UPDATE anime_posters SET is_release_main = FALSE WHERE anime_id = %s AND id != %s;",
                    (anime_id, new_id)
                )
                cur.execute("SELECT id FROM anime_posters WHERE anime_id = %s AND is_main = TRUE LIMIT 1;", (anime_id,))
                if not cur.fetchone():
                    cur.execute("UPDATE anime_titles SET poster = %s WHERE id = %s;", (local_path, anime_id))

        return PostersRepository.get_by_id(new_id)

    @staticmethod
    def sync_posters(clean_orphaned: bool = False) -> Dict[str, Any]:
        """
        Сканує папку images/Постери та синхронізує базу даних anime_posters:
        - виправляє неіснуючі / помилково перейменовані шляхи (наприклад, _2 замість оригінального, .png.webp тощо)
        - знаходить та додає нові файли на диску, яких ще немає в базі
        - оптимізовано прив'язує постери до аніме через O(1) індексацію
        - виявляє осиротілі записи в БД (коли файл було видалено безпосередньо з диску)
        - опціонально очищує осиротілі записи при clean_orphaned=True
        - повертає статистику синхронізації
        """
        images_base_dir = Path(settings.BASE_DIR) / "images"
        posters_dir = images_base_dir / "Постери"
        if not posters_dir.exists():
            return {
                "scanned_files": 0,
                "fixed_paths": 0,
                "added_posters": 0,
                "orphaned_posters": 0,
                "cleaned_orphaned": 0,
                "total_in_db": 0,
            }

        valid_exts = {".webp", ".png", ".jpg", ".jpeg", ".avif"}
        disk_files: Dict[str, Path] = {}
        for f in posters_dir.rglob("*"):
            if f.is_file() and f.suffix.lower() in valid_exts:
                rel = str(f.relative_to(images_base_dir)).replace("\\", "/").strip("/")
                disk_files[rel] = f

        scanned_count = len(disk_files)
        claimed_rel_paths = set()
        fixed_count = 0
        added_count = 0
        orphaned_ids: List[int] = []

        with get_cursor() as cur:
            cur.execute("""
                SELECT id, anime_id, category, author, team, filename, file_path, is_main
                FROM anime_posters
                ORDER BY id ASC;
            """)
            db_posters = cur.fetchall()

            for p in db_posters:
                pid = p["id"]
                rel_path = p["file_path"].replace("\\", "/").strip("/")

                if rel_path in disk_files:
                    claimed_rel_paths.add(rel_path)
                    continue

                # File doesn't exist at rel_path! Try to find a matching file on disk.
                full_path = images_base_dir / rel_path
                parent_dir = full_path.parent
                matched_disk_rel = None

                # Strategy A: Check in same directory
                if parent_dir.exists():
                    parent_files = [f for f in parent_dir.iterdir() if f.is_file() and f.suffix.lower() in valid_exts]

                    clean_name = re.sub(r'_\d+(\.[^.]+)$', r'\1', p["filename"])
                    clean_ext = re.sub(r'\.(png|jpg|jpeg)\.webp$', r'.webp', clean_name, flags=re.I)

                    for pf in parent_files:
                        cand_rel = str(pf.relative_to(images_base_dir)).replace("\\", "/").strip("/")
                        if cand_rel in claimed_rel_paths:
                            continue
                        if pf.name == clean_name or pf.name == clean_ext or pf.stem.lower() == Path(clean_name).stem.lower():
                            matched_disk_rel = cand_rel
                            break
                        if pf.stem.lower() == Path(p["filename"]).stem.lower():
                            matched_disk_rel = cand_rel
                            break

                # Strategy B: If still not found, search across all disk files for exact filename or stem
                if not matched_disk_rel:
                    fname_lower = p["filename"].lower()
                    clean_fname_lower = re.sub(r'_\d+(\.[^.]+)$', r'\1', fname_lower)
                    for cand_rel, cand_path in disk_files.items():
                        if cand_rel in claimed_rel_paths:
                            continue
                        if cand_path.name.lower() in (fname_lower, clean_fname_lower):
                            matched_disk_rel = cand_rel
                            break

                if matched_disk_rel:
                    cand_path = disk_files[matched_disk_rel]
                    claimed_rel_paths.add(matched_disk_rel)
                    cur.execute("""
                        UPDATE anime_posters
                        SET file_path = %s, filename = %s, updated_at = NOW()
                        WHERE id = %s;
                    """, (matched_disk_rel, cand_path.name, pid))

                    if p["is_main"] and p["anime_id"]:
                        cur.execute("""
                            UPDATE anime_titles
                            SET poster = %s
                            WHERE id = %s;
                        """, (f"/images/{matched_disk_rel}", p["anime_id"]))

                    fixed_count += 1
                else:
                    # File was not found anywhere on disk -> orphaned record
                    orphaned_ids.append(pid)

            # 2.5 Clean up orphaned records if explicitly requested
            cleaned_orphaned_count = 0
            if clean_orphaned and orphaned_ids:
                for opid in orphaned_ids:
                    if PostersRepository._delete_poster_with_cursor(cur, opid, delete_file=False):
                        cleaned_orphaned_count += 1

            # 3. Add any untracked disk files to DB
            untracked_rel_paths = [r for r in disk_files if r not in claimed_rel_paths]

            if untracked_rel_paths:
                cur.execute("SELECT id, title, romaji FROM anime_titles;")
                titles = cur.fetchall()

                # Optimized pre-indexed lookup maps for O(1) matching
                def norm(s: Optional[str]) -> str:
                    if not s:
                        return ""
                    s = s.strip().lower()
                    s = s.replace("’", "'").replace("ʼ", "'").replace("`", "'")
                    return re.sub(r'[\s_\-]+', ' ', s).strip()

                exact_map: Dict[str, int] = {}
                prefix_list: List[Tuple[str, int]] = []

                for t in titles:
                    tid = t["id"]
                    t_title = norm(t.get("title"))
                    t_romaji = norm(t.get("romaji"))

                    if t_title:
                        exact_map.setdefault(t_title, tid)
                        t_clean = re.sub(r'\s+(\d+(\.\d+)?|movie\s*\d*)$', '', t_title, flags=re.I).strip()
                        if t_clean:
                            exact_map.setdefault(t_clean, tid)
                        if len(t_title) >= 4:
                            prefix_list.append((t_title, tid))

                    if t_romaji:
                        exact_map.setdefault(t_romaji, tid)
                        r_clean = re.sub(r'\s+(\d+(\.\d+)?|movie\s*\d*)$', '', t_romaji, flags=re.I).strip()
                        if r_clean:
                            exact_map.setdefault(r_clean, tid)
                        if len(t_romaji) >= 4:
                            prefix_list.append((t_romaji, tid))

                prefix_list.sort(key=lambda x: len(x[0]), reverse=True)

                for rel in untracked_rel_paths:
                    file_path_obj = disk_files[rel]
                    fname = file_path_obj.name
                    parts = rel.split("/")
                    category = parts[1] if len(parts) > 1 else "Локалізовані"
                    author = None
                    team = None
                    if len(parts) > 3:
                        sub = parts[2]
                        if sub.startswith("Від "):
                            author = sub[4:].strip()
                        else:
                            team = sub.strip()

                    # Ensure filename is never used as author or team
                    if author and (author == fname or any(author.lower().endswith(ext) for ext in valid_exts)):
                        author = None
                    if team and (team == fname or any(team.lower().endswith(ext) for ext in valid_exts)):
                        team = None

                    stem = file_path_obj.stem
                    clean_title_stem = re.sub(r'[\s_]+(\d+(\.\d+)?|movie\s*\d*)$', '', stem, flags=re.I).strip()
                    s_norm_clean = norm(clean_title_stem)
                    s_norm_raw = norm(stem)

                    # 1. Instant O(1) hash map lookup
                    matched_anime_id = exact_map.get(s_norm_clean) or exact_map.get(s_norm_raw)

                    # 2. Prefix/substring lookup if not found by exact key
                    if not matched_anime_id and len(s_norm_clean) >= 4:
                        for p_term, aid in prefix_list:
                            if s_norm_clean == p_term or s_norm_clean.startswith(p_term) or (len(p_term) >= 5 and p_term in s_norm_clean):
                                matched_anime_id = aid
                                break

                    cur.execute("""
                        INSERT INTO anime_posters (
                            anime_id, category, author, team, filename, file_path, is_main, created_at, updated_at
                        ) VALUES (%s, %s, %s, %s, %s, %s, FALSE, NOW(), NOW())
                        ON CONFLICT (file_path) DO NOTHING;
                    """, (matched_anime_id, category, author, team, fname, rel))
                    if cur.rowcount > 0:
                        added_count += 1

            cur.execute("SELECT COUNT(*) as total FROM anime_posters;")
            total_count = cur.fetchone()["total"]

        return {
            "scanned_files": scanned_count,
            "fixed_paths": fixed_count,
            "added_posters": added_count,
            "orphaned_posters": len(orphaned_ids),
            "cleaned_orphaned": cleaned_orphaned_count,
            "total_in_db": total_count,
        }


    @staticmethod
    def _delete_poster_with_cursor(cur: Any, poster_id: int, delete_file: bool = False) -> Optional[Dict[str, Any]]:
        """Deletes a poster record using an existing database cursor."""
        cur.execute("SELECT * FROM anime_posters WHERE id = %s;", (poster_id,))
        poster = cur.fetchone()
        if not poster:
            return None

        anime_id = poster.get("anime_id")
        release_id = poster.get("release_id")
        was_main = poster.get("is_main")
        was_release_main = poster.get("is_release_main")
        file_path = poster.get("file_path")

        # 1. Відновлення постера тайтлу, якщо цей постер був основним
        if anime_id:
            if was_main:
                cur.execute(
                    """
                    SELECT id, file_path, is_release_main 
                    FROM anime_posters 
                    WHERE anime_id = %s AND id != %s 
                    ORDER BY is_release_main DESC, id ASC 
                    LIMIT 1;
                    """,
                    (anime_id, poster_id)
                )
                next_poster = cur.fetchone()
                if next_poster:
                    cur.execute("UPDATE anime_posters SET is_main = TRUE WHERE id = %s;", (next_poster["id"],))
                    cur.execute("UPDATE anime_titles SET poster = %s WHERE id = %s;", (f"/images/{next_poster['file_path']}", anime_id))
                else:
                    cur.execute("UPDATE anime_titles SET poster = hikka_poster WHERE id = %s;", (anime_id,))
            elif was_release_main:
                cur.execute("SELECT id FROM anime_posters WHERE anime_id = %s AND is_main = TRUE AND id != %s LIMIT 1;", (anime_id, poster_id))
                if not cur.fetchone():
                    cur.execute(
                        """
                        SELECT file_path 
                        FROM anime_posters 
                        WHERE anime_id = %s AND is_release_main = TRUE AND id != %s 
                        LIMIT 1;
                        """,
                        (anime_id, poster_id)
                    )
                    alt_rel = cur.fetchone()
                    if alt_rel:
                        cur.execute("UPDATE anime_titles SET poster = %s WHERE id = %s;", (f"/images/{alt_rel['file_path']}", anime_id))
                    else:
                        cur.execute("UPDATE anime_titles SET poster = hikka_poster WHERE id = %s;", (anime_id,))

        # 2. Відновлення постера релізу
        if release_id:
            cur.execute(
                """
                SELECT file_path 
                FROM anime_posters 
                WHERE release_id = %s AND id != %s 
                ORDER BY is_release_main DESC, id ASC 
                LIMIT 1;
                """,
                (release_id, poster_id)
            )
            rem_rel = cur.fetchone()
            if rem_rel:
                cur.execute("UPDATE anime_releases SET poster = %s WHERE id = %s;", (f"/images/{rem_rel['file_path']}", release_id))
            else:
                cur.execute("UPDATE anime_releases SET poster = NULL WHERE id = %s;", (release_id,))

        # 3. Видалення фізичного файлу на диску (якщо запитано і жоден інший запис не використовує цей файл)
        file_deleted = False
        if delete_file and file_path:
            cur.execute("SELECT id FROM anime_posters WHERE file_path = %s AND id != %s LIMIT 1;", (file_path, poster_id))
            other_using = cur.fetchone()
            if not other_using:
                images_base_dir = Path(settings.BASE_DIR) / "images"
                clean_rel = file_path.lstrip("/\\")
                full_disk_path = images_base_dir / clean_rel
                if full_disk_path.exists() and full_disk_path.is_file():
                    try:
                        full_disk_path.unlink()
                        file_deleted = True
                    except Exception:
                        file_deleted = False

        # 4. Видалення запису з бази даних
        cur.execute("DELETE FROM anime_posters WHERE id = %s;", (poster_id,))

        return {
            "success": True,
            "id": poster_id,
            "filename": poster.get("filename"),
            "file_path": file_path,
            "deleted_file": file_deleted,
        }

    @staticmethod
    def delete_poster(poster_id: int, delete_file: bool = False) -> Optional[Dict[str, Any]]:
        """
        Видаляє запис про постер з бази даних, та опціонально видаляє фізичний файл з диска.
        Коректно відновлює або оновлює головний постер для прив'язаного тайтлу чи релізу.
        """
        with get_cursor() as cur:
            return PostersRepository._delete_poster_with_cursor(cur, poster_id, delete_file=delete_file)

    @staticmethod
    def get_titles_with_posters(
        page: int = 1,
        limit: int = 24,
        search: Optional[str] = None,
        filter_mode: str = "all",
        sort: str = "title_asc",
        author: Optional[str] = None,
        team: Optional[str] = None,
        only_releases: Optional[bool] = None,
    ) -> Tuple[List[Dict[str, Any]], int]:
        offset = (page - 1) * limit
        conditions = []
        params = []

        if filter_mode == "without_posters":
            conditions.append("NOT EXISTS (SELECT 1 FROM anime_posters p_sub WHERE p_sub.anime_id = a.id)")
        elif filter_mode == "with_posters":
            conditions.append("EXISTS (SELECT 1 FROM anime_posters p_sub WHERE p_sub.anime_id = a.id)")

        if author:
            clean_author = author.strip()
            conditions.append("""EXISTS (
                SELECT 1 FROM anime_posters p_sub 
                WHERE p_sub.anime_id = a.id AND (
                    p_sub.author ILIKE %s OR p_sub.author ILIKE %s OR p_sub.author ILIKE %s OR p_sub.author ILIKE %s
                )
            )""")
            params.extend([clean_author, f"{clean_author},%", f"%, {clean_author}", f"%, {clean_author},%"])

        if team:
            clean_team = team.strip()
            conditions.append("""EXISTS (
                SELECT 1 FROM anime_posters p_sub 
                WHERE p_sub.anime_id = a.id AND (
                    p_sub.team ILIKE %s OR p_sub.team ILIKE %s OR p_sub.team ILIKE %s OR p_sub.team ILIKE %s OR EXISTS (
                        SELECT 1 FROM release_teams rt 
                        JOIN teams t ON t.id = rt.team_id 
                        WHERE rt.release_id = p_sub.release_id AND t.name ILIKE %s
                    )
                )
            )""")
            params.extend([clean_team, f"{clean_team},%", f"%, {clean_team}", f"%, {clean_team},%", clean_team])

        if only_releases is True:
            conditions.append("EXISTS (SELECT 1 FROM anime_posters p_sub WHERE p_sub.anime_id = a.id AND p_sub.release_id IS NOT NULL)")
        elif only_releases is False:
            conditions.append("NOT EXISTS (SELECT 1 FROM anime_posters p_sub WHERE p_sub.anime_id = a.id AND p_sub.release_id IS NOT NULL)")

        if search:
            clean_search = search.strip()
            norm_search = clean_search.replace("’", "'").replace("ʼ", "'").replace("`", "'")
            term = f"%{clean_search}%"
            norm_term = f"%{norm_search}%"

            search_conds = [
                "a.title ILIKE %s",
                "a.romaji ILIKE %s",
                "array_to_string(a.synonyms, ' ') ILIKE %s",
                "EXISTS (SELECT 1 FROM anime_posters p_sub WHERE p_sub.anime_id = a.id AND (p_sub.author ILIKE %s OR p_sub.team ILIKE %s OR p_sub.filename ILIKE %s))",
            ]
            search_params = [
                term,
                norm_term,
                term,
                term, term, term,
            ]

            if any(c in clean_search for c in ("'", "’", "ʼ", "`")):
                search_conds.extend([
                    "REPLACE(REPLACE(REPLACE(a.title, '’', ''''), 'ʼ', ''''), '`', '''') ILIKE %s",
                    "REPLACE(REPLACE(REPLACE(a.romaji, '’', ''''), 'ʼ', ''''), '`', '''') ILIKE %s",
                ])
                search_params.extend([norm_term, norm_term])

            digits = clean_search.lstrip('#')
            if digits.isdigit():
                search_conds.append("a.id = %s")
                search_params.append(int(digits))

            conditions.append(f"({' OR '.join(search_conds)})")
            params.extend(search_params)

        where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""

        sort_map = {
            "title_asc": "a.title ASC, a.id ASC",
            "title_desc": "a.title DESC, a.id DESC",
            "posters_desc": "COUNT(p.id) DESC, a.title ASC",
            "posters_asc": "COUNT(p.id) ASC, a.title ASC",
            "year_desc": "a.year DESC NULLS LAST, a.id DESC",
            "year_asc": "a.year ASC NULLS LAST, a.id ASC",
            "date_desc": "MAX(p.created_at) DESC NULLS LAST, a.id DESC",
            "date_asc": "MAX(p.created_at) ASC NULLS LAST, a.id ASC",
            "newest": "MAX(p.created_at) DESC NULLS LAST, a.id DESC",
            "newest_desc": "MAX(p.created_at) DESC NULLS LAST, a.id DESC",
            "newest_asc": "MAX(p.created_at) ASC NULLS LAST, a.id ASC",
            "oldest": "MAX(p.created_at) ASC NULLS LAST, a.id ASC",
        }
        order_clause = sort_map.get(sort, "a.title ASC, a.id ASC")

        count_sql = f"SELECT COUNT(*) AS total FROM anime_titles a {where_clause};"

        query_sql = f"""
            SELECT 
                a.id, a.title, a.romaji, a.year, a.format, a.hikka_poster, a.hikka_url, a.poster, a.cover,
                COUNT(p.id) AS posters_count,
                COALESCE(
                    json_agg(
                        json_build_object(
                            'id', p.id,
                            'filename', p.filename,
                            'file_path', p.file_path,
                            'author', p.author,
                            'team', p.team,
                            'category', p.category,
                            'is_main', p.is_main,
                            'is_release_main', p.is_release_main
                        ) ORDER BY p.is_main DESC, p.id DESC
                    ) FILTER (WHERE p.id IS NOT NULL),
                    '[]'::json
                ) AS posters
            FROM anime_titles a
            LEFT JOIN anime_posters p ON p.anime_id = a.id
            {where_clause}
            GROUP BY a.id
            ORDER BY {order_clause}
            LIMIT %s OFFSET %s;
        """

        with get_cursor() as cur:
            cur.execute(count_sql, tuple(params))
            total_row = cur.fetchone()
            total = total_row["total"] if total_row else 0

            exec_params = list(params) + [limit, offset]
            cur.execute(query_sql, tuple(exec_params))
            rows = cur.fetchall()

            result = []
            for r in rows:
                item = dict(r)
                posters = item.get("posters") or []
                for p in posters:
                    p["subcategory"] = extract_subcategory(p.get("file_path"))
                item["posters"] = posters
                result.append(item)

            return result, total


