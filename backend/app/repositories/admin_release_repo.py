"""
Admin Release Repository: Release creation, modification, title-linking, and deletion.
"""

import uuid
import json
import re
from typing import Dict, Any, List, Optional, Tuple
from backend.app.db import get_cursor
from backend.app.dub_constants import (
    VIRTUAL_DUB_FILTER_MULTI,
    VIRTUAL_DUB_FILTER_SMALL,
    sanitize_dub_info,
)
from backend.app.services.episode_utils import (
    increment_episode_value,
    is_subtitled_only_release,
    parse_total_episodes,
)


class AdminReleaseRepository:
    @staticmethod
    def _extract_guest_team_id(
        pid: int,
        role_map: Optional[Dict[Any, Any]],
        global_map: Optional[Dict[Any, Any]],
    ) -> Optional[int]:
        val = None
        if role_map:
            val = role_map.get(str(pid)) if str(pid) in role_map else role_map.get(pid)
        if val is None and global_map:
            val = global_map.get(str(pid)) if str(pid) in global_map else global_map.get(pid)
        if val is not None:
            try:
                tid = int(val)
                return tid if tid > 0 else None
            except (ValueError, TypeError):
                return None
        return None

    @staticmethod
    def _extract_extra_info(
        pid: int,
        role_map: Optional[Dict[Any, Any]],
        global_map: Optional[Dict[Any, Any]],
    ) -> Optional[str]:
        val = None
        if role_map:
            val = role_map.get(str(pid)) if str(pid) in role_map else role_map.get(pid)
        if val is None and global_map:
            val = global_map.get(str(pid)) if str(pid) in global_map else global_map.get(pid)
        if val is not None:
            s = str(val).strip()
            return s if s else None
        return None

    @staticmethod
    def _safe_int(val: Any) -> Optional[int]:
        if val is None:
            return None
        try:
            v = int(val)
            return v if v > 0 else None
        except (ValueError, TypeError):
            return None

    @staticmethod
    def _sync_release_title_to_synonyms(cur: Any, anime_id: int, raw_release_title: Optional[str]) -> None:
        """
        Syncs a release title to an anime title:
        1. Strips suffix '(суб)' from release title.
        2. If anime has NO other releases linked yet, and its title is identical to romaji
           (or in synonyms, i.e. copied from ja/en/native without a Ukrainian title),
           automatically promotes the release title to become the anime title, moving the old title to synonyms.
        3. Otherwise, if cleaned release title differs from anime title and is not yet in synonyms,
           appends it to synonyms.
        """
        if not anime_id or not raw_release_title:
            return
        clean_rel_title = re.sub(r"\s*\(\s*суб\s*\)\s*$", "", raw_release_title.strip(), flags=re.IGNORECASE).strip()
        if not clean_rel_title:
            return

        cur.execute("SELECT title, romaji, synonyms FROM anime_titles WHERE id = %s;", (anime_id,))
        t_row = cur.fetchone()
        if not t_row:
            return

        anime_title = (t_row.get("title") or "").strip()
        romaji = (t_row.get("romaji") or "").strip()
        existing_synonyms = t_row.get("synonyms") or []

        # Check total linked releases for this anime
        cur.execute("SELECT COUNT(*) AS count FROM anime_title_releases WHERE title_id = %s;", (anime_id,))
        c_row = cur.fetchone()
        total_releases = c_row.get("count", 0) if c_row else 0

        # Title is considered non-Ukrainian fallback if:
        # - It matches romaji (case-insensitive)
        # - OR it matches any of the English/Japanese synonyms
        # - OR it doesn't contain Cyrillic letters while the release title has Cyrillic
        title_is_fallback = False
        if anime_title:
            is_same_as_romaji = bool(romaji and anime_title.lower() == romaji.lower())
            is_in_synonyms = any(anime_title.lower() == s.strip().lower() for s in existing_synonyms)
            has_no_cyrillic = not bool(re.search(r"[\u0400-\u04FF]", anime_title))
            title_is_fallback = is_same_as_romaji or is_in_synonyms or has_no_cyrillic

        # If this anime has at most 1 release (the one just linked) and current anime title is a non-UA fallback
        if total_releases <= 1 and title_is_fallback and clean_rel_title.lower() != anime_title.lower():
            new_synonyms = []
            for s in existing_synonyms:
                s_clean = s.strip()
                if s_clean.lower() != clean_rel_title.lower() and not any(x.lower() == s_clean.lower() for x in new_synonyms):
                    new_synonyms.append(s_clean)
            if anime_title and not any(x.lower() == anime_title.lower() for x in new_synonyms):
                new_synonyms.append(anime_title)

            cur.execute(
                """
                UPDATE anime_titles
                SET title = %s,
                    synonyms = %s,
                    last_edited = NOW()
                WHERE id = %s;
                """,
                (clean_rel_title, new_synonyms, anime_id),
            )
            return

        if clean_rel_title.lower() == anime_title.lower():
            return

        existing_synonyms = t_row.get("synonyms") or []
        if not any(s.strip().lower() == clean_rel_title.lower() for s in existing_synonyms):
            cur.execute(
                """
                UPDATE anime_titles
                SET synonyms = array_append(COALESCE(synonyms, '{}'), %s),
                    last_edited = NOW()
                WHERE id = %s;
                """,
                (clean_rel_title, anime_id),
            )

    @staticmethod
    def create_release(
        data: Dict[str, Any],
        title_id: Optional[int] = None,
        title_ids: Optional[List[int]] = None,
        team_ids: Optional[List[int]] = None,
        collab_team_ids: Optional[List[int]] = None,
        is_collab: bool = False,
        voice_people_ids: Optional[List[int]] = None,
        translate_people_ids: Optional[List[int]] = None,
        voice_guest_team_ids: Optional[Dict[str, Optional[int]]] = None,
        translate_guest_team_ids: Optional[Dict[str, Optional[int]]] = None,
        people_guest_teams: Optional[Dict[str, Optional[int]]] = None,
        voice_extra_info: Optional[Dict[str, Optional[str]]] = None,
        translate_extra_info: Optional[Dict[str, Optional[str]]] = None,
        people_extra_info: Optional[Dict[str, Optional[str]]] = None,
        subtitles_release_id: Optional[int] = None,
        absorption_role: Optional[str] = None,
        absorbed_release_ids: Optional[List[int]] = None,
        restored_by_release_id: Optional[int] = None,
        absorption_link_type: Optional[str] = "absorption",
        absorption_comment: Optional[str] = None,
        team_custom_names: Optional[Dict[str, Optional[str]]] = None,
        other_participants: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        """Creates a new release record and links it with anime titles, teams and people."""
        if title_ids is None and "title_ids" in data:
            title_ids = data.get("title_ids")
        if title_id is None and "title_id" in data:
            title_id = data.get("title_id")
        if team_ids is None and "team_ids" in data:
            team_ids = data.get("team_ids")
        if collab_team_ids is None and "collab_team_ids" in data:
            collab_team_ids = data.get("collab_team_ids")
        if team_custom_names is None and "team_custom_names" in data:
            team_custom_names = data.get("team_custom_names")
        if voice_people_ids is None and "voice_people_ids" in data:
            voice_people_ids = data.get("voice_people_ids")
        if translate_people_ids is None and "translate_people_ids" in data:
            translate_people_ids = data.get("translate_people_ids")
        if voice_guest_team_ids is None and "voice_guest_team_ids" in data:
            voice_guest_team_ids = data.get("voice_guest_team_ids")
        if translate_guest_team_ids is None and "translate_guest_team_ids" in data:
            translate_guest_team_ids = data.get("translate_guest_team_ids")
        if people_guest_teams is None and "people_guest_teams" in data:
            people_guest_teams = data.get("people_guest_teams")
        if voice_extra_info is None and "voice_extra_info" in data:
            voice_extra_info = data.get("voice_extra_info")
        if translate_extra_info is None and "translate_extra_info" in data:
            translate_extra_info = data.get("translate_extra_info")
        if people_extra_info is None and "people_extra_info" in data:
            people_extra_info = data.get("people_extra_info")
        if other_participants is None and "other_participants" in data:
            other_participants = data.get("other_participants")
        if subtitles_release_id is None and "subtitles_release_id" in data:
            subtitles_release_id = data.get("subtitles_release_id")
        if absorption_role is None and "absorption_role" in data:
            absorption_role = data.get("absorption_role")
        if absorbed_release_ids is None and "absorbed_release_ids" in data:
            absorbed_release_ids = data.get("absorbed_release_ids")
        if restored_by_release_id is None and "restored_by_release_id" in data:
            restored_by_release_id = data.get("restored_by_release_id")
        if (absorption_link_type is None or absorption_link_type == "absorption") and "absorption_link_type" in data:
            absorption_link_type = data.get("absorption_link_type") or "absorption"
        if absorption_comment is None and "absorption_comment" in data:
            absorption_comment = data.get("absorption_comment")

        notion_id = str(uuid.uuid4())

        dub_info = sanitize_dub_info(data.get("dub_info"))

        sub_info = data.get("sub_info") or []
        if isinstance(sub_info, str):
            sub_info = [s.strip() for s in sub_info.split(",") if s.strip()]

        problems = data.get("problems") or []
        if isinstance(problems, str):
            problems = [p.strip() for p in problems.split(",") if p.strip()]

        were_watch = data.get("were_watch") or []
        were_watch_json = json.dumps(were_watch) if isinstance(were_watch, (list, dict)) else "[]"

        torrent_links = data.get("torrent_links") or []
        torrent_links_json = json.dumps(torrent_links) if isinstance(torrent_links, (list, dict)) else "[]"

        start_date = data.get("start_date") or None
        if start_date == "":
            start_date = None

        end_date = data.get("end_date") or None
        if end_date == "":
            end_date = None

        dropped_date = data.get("dropped_date") or None
        if dropped_date == "":
            dropped_date = None
        elif dropped_date and len(str(dropped_date).strip()) == 7:
            dropped_date = f"{str(dropped_date).strip()}-01"

        poster = data.get("poster")
        poster_id = data.get("poster_id")

        raw_status = data.get("status") or "В процесі"
        norm_status = raw_status.strip().lower()
        if norm_status in ("онгоінг", "онґоїнґ", "ongoing", "releasing", "виходить"):
            release_status = "В процесі"
        elif norm_status in ("finished", "completed"):
            release_status = "Завершено"
        else:
            release_status = raw_status

        # If creating a release with 1 episode and default 'В процесі' status:
        # Automatically set status to 'Завершено'
        if release_status == "В процесі":
            rel_ep = str(data.get("episodes") or "").strip()
            rel_ep_sub = str(data.get("episodes_sub") or "").strip()
            target_title_ids = []
            if title_id:
                target_title_ids.append(title_id)
            if title_ids:
                target_title_ids.extend([t for t in title_ids if t not in target_title_ids])

            title_ep = None
            if target_title_ids:
                with get_cursor() as cur_check:
                    cur_check.execute(
                        "SELECT episodes FROM anime_titles WHERE id = %s",
                        (target_title_ids[0],)
                    )
                    t_row = cur_check.fetchone()
                    if t_row and t_row.get("episodes"):
                        title_ep = str(t_row["episodes"]).strip()

            is_single_episode = False
            if title_ep == "1":
                is_single_episode = True
            elif (rel_ep == "1" or rel_ep_sub == "1") and (not title_ep or title_ep == "1"):
                is_single_episode = True

            if is_single_episode:
                release_status = "Завершено"
                if not data.get("episodes") and not data.get("episodes_sub") and title_ep == "1":
                    data["episodes"] = "1"

        has_torrents = bool(torrent_links and len(torrent_links) > 0)
        has_episodes = bool(data.get("episodes") or data.get("episodes_sub"))

        version_name = data.get("version_name")
        is_primary_version = data.get("is_primary_version") if data.get("is_primary_version") is not None else True

        sql = """
            INSERT INTO anime_releases (
                notion_id, title, status, episodes, episodes_sub,
                dub_info, sub_info, were_watch, torrent_links,
                fexlink, sitelink, start_date, end_date, dropped_date, problems, poster,
                version_name, is_primary_version,
                created_time, last_edited,
                torrent_links_last_added, episodes_last_update
            ) VALUES (
                %s, %s, %s, %s, %s,
                %s, %s, %s, %s,
                %s, %s, %s, %s, %s, %s, %s,
                %s, %s,
                NOW(), NOW(),
                CASE WHEN %s THEN NOW() ELSE NULL END,
                CASE WHEN %s THEN NOW() ELSE NULL END
            )
            RETURNING id, notion_id, title, status, episodes, created_time;
        """

        with get_cursor() as cur:
            cur.execute(
                sql,
                (
                    notion_id,
                    data.get("title"),
                    release_status,
                    str(data.get("episodes", "")) if data.get("episodes") is not None else None,
                    str(data.get("episodes_sub", "")) if data.get("episodes_sub") is not None else None,
                    dub_info,
                    sub_info,
                    were_watch_json,
                    torrent_links_json,
                    data.get("fexlink"),
                    data.get("sitelink"),
                    start_date,
                    end_date,
                    dropped_date,
                    problems,
                    poster,
                    version_name,
                    is_primary_version,
                    has_torrents,
                    has_episodes,
                ),
            )
            release = cur.fetchone()
            release_id = release["id"]

            # If poster_id was supplied, link poster in anime_posters
            if poster_id:
                cur.execute(
                    """
                    UPDATE anime_posters 
                    SET release_id = %s, anime_id = COALESCE(anime_id, %s), updated_at = NOW() 
                    WHERE id = %s RETURNING file_path;
                    """,
                    (release_id, title_id, poster_id)
                )
                p_row = cur.fetchone()
                if p_row and not poster:
                    cur.execute("UPDATE anime_releases SET poster = %s WHERE id = %s;", (f"/images/{p_row['file_path']}", release_id))

            # Link with Titles if provided
            effective_title_ids = title_ids if title_ids is not None else ([title_id] if title_id else [])
            for tid in effective_title_ids:
                if tid > 0:
                    cur.execute(
                        """
                        INSERT INTO anime_title_releases (title_id, release_id)
                        VALUES (%s, %s)
                        ON CONFLICT DO NOTHING;
                        """,
                        (tid, release_id),
                    )

                    # Sync release title to anime synonyms if different
                    AdminReleaseRepository._sync_release_title_to_synonyms(cur, tid, data.get("title"))

            # Link with Teams if provided
            if team_ids or collab_team_ids:
                collab_set = set(collab_team_ids or [])
                all_team_ids = list(dict.fromkeys((team_ids or []) + list(collab_set)))
                for tid in all_team_ids:
                    is_c = (tid in collab_set) if collab_team_ids is not None else is_collab
                    c_name = None
                    if team_custom_names:
                        c_name = team_custom_names.get(str(tid)) or team_custom_names.get(tid)
                    cur.execute(
                        """
                        INSERT INTO release_teams (release_id, team_id, is_collab, custom_name)
                        VALUES (%s, %s, %s, %s)
                        ON CONFLICT (release_id, team_id) DO UPDATE
                        SET is_collab = EXCLUDED.is_collab, custom_name = EXCLUDED.custom_name;
                        """,
                        (release_id, tid, is_c, c_name),
                    )

            # Link Voice participants
            if voice_people_ids:
                for pid in set(voice_people_ids):
                    g_tid = AdminReleaseRepository._extract_guest_team_id(pid, voice_guest_team_ids, people_guest_teams)
                    e_info = AdminReleaseRepository._extract_extra_info(pid, voice_extra_info, people_extra_info)
                    cur.execute(
                        """
                        INSERT INTO anime_release_people (release_id, person_id, role, guest_team_id, extra_info)
                        VALUES (%s, %s, 'voice', %s, %s)
                        ON CONFLICT (release_id, person_id, role) DO UPDATE 
                        SET guest_team_id = EXCLUDED.guest_team_id, extra_info = EXCLUDED.extra_info;
                        """,
                        (release_id, pid, g_tid, e_info),
                    )
                    cur.execute(
                        """
                        UPDATE people
                        SET roles = array_append(COALESCE(roles, '{}'), 'Озвучення')
                        WHERE id = %s AND NOT ('Озвучення' = ANY(COALESCE(roles, '{}')));
                        """,
                        (pid,),
                    )

            # Link Translate participants
            if translate_people_ids:
                for pid in set(translate_people_ids):
                    g_tid = AdminReleaseRepository._extract_guest_team_id(pid, translate_guest_team_ids, people_guest_teams)
                    e_info = AdminReleaseRepository._extract_extra_info(pid, translate_extra_info, people_extra_info)
                    cur.execute(
                        """
                        INSERT INTO anime_release_people (release_id, person_id, role, guest_team_id, extra_info)
                        VALUES (%s, %s, 'translate', %s, %s)
                        ON CONFLICT (release_id, person_id, role) DO UPDATE 
                        SET guest_team_id = EXCLUDED.guest_team_id, extra_info = EXCLUDED.extra_info;
                        """,
                        (release_id, pid, g_tid, e_info),
                    )
                    cur.execute(
                        """
                        UPDATE people
                        SET roles = array_append(COALESCE(roles, '{}'), 'Переклад')
                        WHERE id = %s AND NOT ('Переклад' = ANY(COALESCE(roles, '{}')));
                        """,
                        (pid,),
                    )

            # Link Other / Custom participants
            if other_participants:
                for part in other_participants:
                    pid = AdminReleaseRepository._safe_int(part.get("person_id") or part.get("id"))
                    role_str = str(part.get("role") or "").strip()
                    g_tid = AdminReleaseRepository._safe_int(part.get("guest_team_id"))
                    e_info = str(part.get("extra_info") or "").strip() or None
                    if pid and role_str:
                        cur.execute(
                            """
                            INSERT INTO anime_release_people (release_id, person_id, role, guest_team_id, extra_info)
                            VALUES (%s, %s, %s, %s, %s)
                            ON CONFLICT (release_id, person_id, role) DO UPDATE 
                            SET guest_team_id = EXCLUDED.guest_team_id, extra_info = EXCLUDED.extra_info;
                            """,
                            (release_id, pid, role_str, g_tid, e_info),
                        )
                        cur.execute(
                            """
                            UPDATE people
                            SET roles = array_append(COALESCE(roles, '{}'), %s)
                            WHERE id = %s AND NOT (%s = ANY(COALESCE(roles, '{}')));
                            """,
                            (role_str, pid, role_str),
                        )

            # Link Subtitles / Dubbed relation in create_release
            if subtitles_release_id and int(subtitles_release_id) > 0 and int(subtitles_release_id) != release_id:
                s_id = int(subtitles_release_id)
                cur.execute("SELECT title, sub_info, dub_info FROM anime_releases WHERE id = %s;", (release_id,))
                this_rel = cur.fetchone() or {}
                this_title = (this_rel.get("title") or "").lower()

                cur.execute("SELECT title, sub_info, dub_info FROM anime_releases WHERE id = %s;", (s_id,))
                other_rel = cur.fetchone() or {}
                other_title = (other_rel.get("title") or "").lower()

                this_is_sub = ("(суб)" in this_title) or ("(sub)" in this_title) or (bool(this_rel.get("sub_info")) and not bool(this_rel.get("dub_info")))
                other_is_sub = ("(суб)" in other_title) or ("(sub)" in other_title) or (bool(other_rel.get("sub_info")) and not bool(other_rel.get("dub_info")))

                if this_is_sub and not other_is_sub:
                    dub_id = s_id
                    sub_id = release_id
                elif other_is_sub and not this_is_sub:
                    dub_id = release_id
                    sub_id = s_id
                elif this_is_sub:
                    dub_id = s_id
                    sub_id = release_id
                else:
                    dub_id = release_id
                    sub_id = s_id

                cur.execute(
                    """
                    INSERT INTO anime_release_subtitles (dubbed_release_id, subbed_release_id)
                    VALUES (%s, %s)
                    ON CONFLICT DO NOTHING;
                    """,
                    (dub_id, sub_id),
                )

            # Absorptions / Lineage handling in create_release
            if absorption_role == "absorbed" and absorbed_release_ids:
                for ch_id in set(absorbed_release_ids):
                    if ch_id and ch_id != release_id:
                        cur.execute(
                            """
                            INSERT INTO anime_release_absorptions (parent_release_id, child_release_id, link_type, comment)
                            VALUES (%s, %s, %s, %s)
                            ON CONFLICT DO NOTHING;
                            """,
                            (release_id, ch_id, absorption_link_type, absorption_comment),
                        )
            elif absorption_role == "restored" and restored_by_release_id:
                if restored_by_release_id != release_id:
                    cur.execute(
                        """
                        INSERT INTO anime_release_absorptions (parent_release_id, child_release_id, link_type, comment)
                        VALUES (%s, %s, %s, %s)
                        ON CONFLICT DO NOTHING;
                        """,
                        (restored_by_release_id, release_id, absorption_link_type, absorption_comment),
                    )

            from backend.app.cache import cache
            cache.invalidate("inactive_team_ids")
            cache.invalidate("stats")
            cache.invalidate("titles_with_releases_count")
            return release

    @staticmethod
    def update_release(
        release_id: int,
        data: Dict[str, Any],
        title_id: Optional[int] = None,
        title_ids: Optional[List[int]] = None,
        team_ids: Optional[List[int]] = None,
        collab_team_ids: Optional[List[int]] = None,
        is_collab: bool = False,
        voice_people_ids: Optional[List[int]] = None,
        translate_people_ids: Optional[List[int]] = None,
        voice_guest_team_ids: Optional[Dict[str, Optional[int]]] = None,
        translate_guest_team_ids: Optional[Dict[str, Optional[int]]] = None,
        people_guest_teams: Optional[Dict[str, Optional[int]]] = None,
        voice_extra_info: Optional[Dict[str, Optional[str]]] = None,
        translate_extra_info: Optional[Dict[str, Optional[str]]] = None,
        people_extra_info: Optional[Dict[str, Optional[str]]] = None,
        subtitles_release_id: Optional[int] = None,
        absorption_role: Optional[str] = None,
        absorbed_release_ids: Optional[List[int]] = None,
        restored_by_release_id: Optional[int] = None,
        absorption_link_type: Optional[str] = "absorption",
        absorption_comment: Optional[str] = None,
        team_custom_names: Optional[Dict[str, Optional[str]]] = None,
        other_participants: Optional[List[Dict[str, Any]]] = None,
    ) -> Optional[Dict[str, Any]]:
        """Updates an existing release and its title, teams and people associations."""
        if title_ids is None and "title_ids" in data:
            title_ids = data.get("title_ids")
        if title_id is None and "title_id" in data:
            title_id = data.get("title_id")
        if team_ids is None and "team_ids" in data:
            team_ids = data.get("team_ids")
        if collab_team_ids is None and "collab_team_ids" in data:
            collab_team_ids = data.get("collab_team_ids")
        if team_custom_names is None and "team_custom_names" in data:
            team_custom_names = data.get("team_custom_names")
        if voice_people_ids is None and "voice_people_ids" in data:
            voice_people_ids = data.get("voice_people_ids")
        if translate_people_ids is None and "translate_people_ids" in data:
            translate_people_ids = data.get("translate_people_ids")
        if voice_guest_team_ids is None and "voice_guest_team_ids" in data:
            voice_guest_team_ids = data.get("voice_guest_team_ids")
        if translate_guest_team_ids is None and "translate_guest_team_ids" in data:
            translate_guest_team_ids = data.get("translate_guest_team_ids")
        if people_guest_teams is None and "people_guest_teams" in data:
            people_guest_teams = data.get("people_guest_teams")
        if voice_extra_info is None and "voice_extra_info" in data:
            voice_extra_info = data.get("voice_extra_info")
        if translate_extra_info is None and "translate_extra_info" in data:
            translate_extra_info = data.get("translate_extra_info")
        if people_extra_info is None and "people_extra_info" in data:
            people_extra_info = data.get("people_extra_info")
        if other_participants is None and "other_participants" in data:
            other_participants = data.get("other_participants")
        if subtitles_release_id is None and "subtitles_release_id" in data:
            subtitles_release_id = data.get("subtitles_release_id")
        if absorption_role is None and "absorption_role" in data:
            absorption_role = data.get("absorption_role")
        if absorbed_release_ids is None and "absorbed_release_ids" in data:
            absorbed_release_ids = data.get("absorbed_release_ids")
        if restored_by_release_id is None and "restored_by_release_id" in data:
            restored_by_release_id = data.get("restored_by_release_id")
        if (absorption_link_type is None or absorption_link_type == "absorption") and "absorption_link_type" in data:
            absorption_link_type = data.get("absorption_link_type") or "absorption"
        if absorption_comment is None and "absorption_comment" in data:
            absorption_comment = data.get("absorption_comment")

        dub_info = sanitize_dub_info(data.get("dub_info"))

        sub_info = data.get("sub_info") or []
        if isinstance(sub_info, str):
            sub_info = [s.strip() for s in sub_info.split(",") if s.strip()]

        problems = data.get("problems") or []
        if isinstance(problems, str):
            problems = [p.strip() for p in problems.split(",") if p.strip()]

        were_watch = data.get("were_watch") or []
        were_watch_json = json.dumps(were_watch) if isinstance(were_watch, (list, dict)) else "[]"

        torrent_links = data.get("torrent_links") or []
        torrent_links_json = json.dumps(torrent_links) if isinstance(torrent_links, (list, dict)) else "[]"

        start_date = data.get("start_date") or None
        if start_date == "":
            start_date = None

        end_date = data.get("end_date") or None
        if end_date == "":
            end_date = None

        dropped_date = data.get("dropped_date") or None
        if dropped_date == "":
            dropped_date = None
        elif dropped_date and len(str(dropped_date).strip()) == 7:
            dropped_date = f"{str(dropped_date).strip()}-01"

        poster = data.get("poster")
        poster_id = data.get("poster_id")

        with get_cursor() as cur:
            cur.execute(
                "SELECT episodes, episodes_sub, torrent_links, torrent_links_last_added, episodes_last_update FROM anime_releases WHERE id = %s;",
                (release_id,)
            )
            existing = cur.fetchone()
            if not existing:
                return None

            # Check if episodes changed or were updated
            old_ep = str(existing.get("episodes") or "").strip()
            new_ep = str(data.get("episodes") or "").strip() if data.get("episodes") is not None else old_ep
            old_sub = str(existing.get("episodes_sub") or "").strip()
            new_sub = str(data.get("episodes_sub") or "").strip() if data.get("episodes_sub") is not None else old_sub

            update_episodes_date = False
            if (new_ep != old_ep or new_sub != old_sub) and (new_ep or new_sub):
                update_episodes_date = True
            elif (new_ep or new_sub) and not existing.get("episodes_last_update"):
                update_episodes_date = True

            # Check if torrent links changed or were added
            old_torrents = existing.get("torrent_links") or []
            new_torrents = torrent_links if "torrent_links" in data else old_torrents

            update_torrents_date = False
            if len(new_torrents) > 0:
                if len(new_torrents) != len(old_torrents) or json.dumps(new_torrents, sort_keys=True) != json.dumps(old_torrents, sort_keys=True):
                    update_torrents_date = True
                elif not existing.get("torrent_links_last_added"):
                    update_torrents_date = True

            sql = """
                UPDATE anime_releases
                SET
                    title = %s,
                    status = %s,
                    episodes = %s,
                    episodes_sub = %s,
                    dub_info = %s,
                    sub_info = %s,
                    were_watch = %s,
                    torrent_links = %s,
                    fexlink = %s,
                    sitelink = %s,
                    start_date = %s,
                    end_date = %s,
                    dropped_date = %s,
                    problems = %s,
                    poster = %s,
                    version_name = %s,
                    is_primary_version = %s,
                    last_edited = NOW(),
                    torrent_links_last_added = CASE WHEN %s THEN NOW() ELSE torrent_links_last_added END,
                    episodes_last_update = CASE WHEN %s THEN NOW() ELSE episodes_last_update END
                WHERE id = %s
                RETURNING id, notion_id, title, status, episodes, episodes_sub, start_date, end_date, dropped_date;
            """
            raw_status = data.get("status")
            if raw_status:
                norm_status = raw_status.strip().lower()
                if norm_status in ("онгоінг", "онґоїнґ", "ongoing", "releasing", "виходить"):
                    updated_status = "В процесі"
                elif norm_status in ("finished", "completed"):
                    updated_status = "Завершено"
                else:
                    updated_status = raw_status
            else:
                updated_status = "Невідомо"

            cur.execute(
                sql,
                (
                    data.get("title"),
                    updated_status,
                    str(data.get("episodes", "")) if data.get("episodes") is not None else None,
                    str(data.get("episodes_sub", "")) if data.get("episodes_sub") is not None else None,
                    dub_info,
                    sub_info,
                    were_watch_json,
                    torrent_links_json,
                    data.get("fexlink"),
                    data.get("sitelink"),
                    start_date,
                    end_date,
                    dropped_date,
                    problems,
                    poster,
                    data.get("version_name"),
                    data.get("is_primary_version") if data.get("is_primary_version") is not None else True,
                    update_torrents_date,
                    update_episodes_date,
                    release_id,
                ),
            )
            release = cur.fetchone()
            if not release:
                return None

            # If poster_id is provided, link poster
            if poster_id:
                cur.execute(
                    """
                    UPDATE anime_posters 
                    SET release_id = %s, anime_id = COALESCE(anime_id, %s), updated_at = NOW() 
                    WHERE id = %s RETURNING file_path;
                    """,
                    (release_id, title_id, poster_id)
                )
                p_row = cur.fetchone()
                if p_row and not poster:
                    cur.execute("UPDATE anime_releases SET poster = %s WHERE id = %s;", (f"/images/{p_row['file_path']}", release_id))
            elif "poster" in data and not poster:
                # If poster was explicitly cleared, detach current posters from this release
                cur.execute(
                    "UPDATE anime_posters SET release_id = NULL, is_release_main = FALSE WHERE release_id = %s;",
                    (release_id,)
                )

            # Update Title relation if title_ids or title_id is provided
            if title_ids is not None:
                cur.execute("DELETE FROM anime_title_releases WHERE release_id = %s;", (release_id,))
                for tid in title_ids:
                    if tid > 0:
                        cur.execute(
                            """
                            INSERT INTO anime_title_releases (title_id, release_id)
                            VALUES (%s, %s)
                            ON CONFLICT DO NOTHING;
                            """,
                            (tid, release_id),
                        )
                        # Sync release title to anime synonyms if different
                        AdminReleaseRepository._sync_release_title_to_synonyms(cur, tid, data.get("title"))
            elif title_id is not None:
                if title_id > 0:
                    cur.execute(
                        """
                        INSERT INTO anime_title_releases (title_id, release_id)
                        VALUES (%s, %s)
                        ON CONFLICT DO NOTHING;
                        """,
                        (title_id, release_id),
                    )
                    # Sync release title to anime synonyms if different
                    AdminReleaseRepository._sync_release_title_to_synonyms(cur, title_id, data.get("title"))
                elif title_id == 0:
                    cur.execute("DELETE FROM anime_title_releases WHERE release_id = %s;", (release_id,))

            # Update Teams relations if team_ids or collab_team_ids is provided
            if team_ids is not None or collab_team_ids is not None:
                cur.execute("DELETE FROM release_teams WHERE release_id = %s;", (release_id,))
                collab_set = set(collab_team_ids or [])
                all_team_ids = list(dict.fromkeys((team_ids or []) + list(collab_set)))
                for tid in all_team_ids:
                    is_c = (tid in collab_set) if collab_team_ids is not None else is_collab
                    c_name = None
                    if team_custom_names:
                        c_name = team_custom_names.get(str(tid)) or team_custom_names.get(tid)
                    cur.execute(
                        """
                        INSERT INTO release_teams (release_id, team_id, is_collab, custom_name)
                        VALUES (%s, %s, %s, %s)
                        ON CONFLICT (release_id, team_id) DO UPDATE
                        SET is_collab = EXCLUDED.is_collab, custom_name = EXCLUDED.custom_name;
                        """,
                        (release_id, tid, is_c, c_name),
                    )

            # Update Voice participants if voice_people_ids is provided
            if voice_people_ids is not None:
                cur.execute(
                    "DELETE FROM anime_release_people WHERE release_id = %s AND role = 'voice';",
                    (release_id,),
                )
                for pid in set(voice_people_ids):
                    g_tid = AdminReleaseRepository._extract_guest_team_id(pid, voice_guest_team_ids, people_guest_teams)
                    e_info = AdminReleaseRepository._extract_extra_info(pid, voice_extra_info, people_extra_info)
                    cur.execute(
                        """
                        INSERT INTO anime_release_people (release_id, person_id, role, guest_team_id, extra_info)
                        VALUES (%s, %s, 'voice', %s, %s)
                        ON CONFLICT (release_id, person_id, role) DO UPDATE 
                        SET guest_team_id = EXCLUDED.guest_team_id, extra_info = EXCLUDED.extra_info;
                        """,
                        (release_id, pid, g_tid, e_info),
                    )
                    cur.execute(
                        """
                        UPDATE people
                        SET roles = array_append(COALESCE(roles, '{}'), 'Озвучення')
                        WHERE id = %s AND NOT ('Озвучення' = ANY(COALESCE(roles, '{}')));
                        """,
                        (pid,),
                    )

            # Update Translate participants if translate_people_ids is provided
            if translate_people_ids is not None:
                cur.execute(
                    "DELETE FROM anime_release_people WHERE release_id = %s AND role = 'translate';",
                    (release_id,),
                )
                for pid in set(translate_people_ids):
                    g_tid = AdminReleaseRepository._extract_guest_team_id(pid, translate_guest_team_ids, people_guest_teams)
                    e_info = AdminReleaseRepository._extract_extra_info(pid, translate_extra_info, people_extra_info)
                    cur.execute(
                        """
                        INSERT INTO anime_release_people (release_id, person_id, role, guest_team_id, extra_info)
                        VALUES (%s, %s, 'translate', %s, %s)
                        ON CONFLICT (release_id, person_id, role) DO UPDATE 
                        SET guest_team_id = EXCLUDED.guest_team_id, extra_info = EXCLUDED.extra_info;
                        """,
                        (release_id, pid, g_tid, e_info),
                    )
                    cur.execute(
                        """
                        UPDATE people
                        SET roles = array_append(COALESCE(roles, '{}'), 'Переклад')
                        WHERE id = %s AND NOT ('Переклад' = ANY(COALESCE(roles, '{}')));
                        """,
                        (pid,),
                    )

            # Update Other / Custom participants if other_participants is provided
            if other_participants is not None:
                cur.execute(
                    "DELETE FROM anime_release_people WHERE release_id = %s AND role NOT IN ('voice', 'translate');",
                    (release_id,),
                )
                for part in other_participants:
                    pid = AdminReleaseRepository._safe_int(part.get("person_id") or part.get("id"))
                    role_str = str(part.get("role") or "").strip()
                    g_tid = AdminReleaseRepository._safe_int(part.get("guest_team_id"))
                    e_info = str(part.get("extra_info") or "").strip() or None
                    if pid and role_str:
                        cur.execute(
                            """
                            INSERT INTO anime_release_people (release_id, person_id, role, guest_team_id, extra_info)
                            VALUES (%s, %s, %s, %s, %s)
                            ON CONFLICT (release_id, person_id, role) DO UPDATE 
                            SET guest_team_id = EXCLUDED.guest_team_id, extra_info = EXCLUDED.extra_info;
                            """,
                            (release_id, pid, role_str, g_tid, e_info),
                        )
                        cur.execute(
                            """
                            UPDATE people
                            SET roles = array_append(COALESCE(roles, '{}'), %s)
                            WHERE id = %s AND NOT (%s = ANY(COALESCE(roles, '{}')));
                            """,
                            (role_str, pid, role_str),
                        )

            # Update Subtitles / Dubbed relation
            if subtitles_release_id is not None:
                cur.execute(
                    "DELETE FROM anime_release_subtitles WHERE dubbed_release_id = %s OR subbed_release_id = %s;",
                    (release_id, release_id),
                )
                if subtitles_release_id > 0 and subtitles_release_id != release_id:
                    cur.execute("SELECT title, sub_info, dub_info FROM anime_releases WHERE id = %s;", (release_id,))
                    this_rel = cur.fetchone() or {}
                    this_title = (this_rel.get("title") or "").lower()

                    cur.execute("SELECT title, sub_info, dub_info FROM anime_releases WHERE id = %s;", (subtitles_release_id,))
                    other_rel = cur.fetchone() or {}
                    other_title = (other_rel.get("title") or "").lower()

                    this_is_sub = ("(суб)" in this_title) or ("(sub)" in this_title) or (bool(this_rel.get("sub_info")) and not bool(this_rel.get("dub_info")))
                    other_is_sub = ("(суб)" in other_title) or ("(sub)" in other_title) or (bool(other_rel.get("sub_info")) and not bool(other_rel.get("dub_info")))

                    if this_is_sub and not other_is_sub:
                        dub_id = subtitles_release_id
                        sub_id = release_id
                    elif other_is_sub and not this_is_sub:
                        dub_id = release_id
                        sub_id = subtitles_release_id
                    elif this_is_sub:
                        dub_id = subtitles_release_id
                        sub_id = release_id
                    else:
                        dub_id = release_id
                        sub_id = subtitles_release_id

                    cur.execute(
                        """
                        INSERT INTO anime_release_subtitles (dubbed_release_id, subbed_release_id)
                        VALUES (%s, %s)
                        ON CONFLICT DO NOTHING;
                        """,
                        (dub_id, sub_id),
                    )

            # Update Absorptions / Restorations
            if absorption_role is not None:
                cur.execute(
                    "DELETE FROM anime_release_absorptions WHERE parent_release_id = %s OR child_release_id = %s;",
                    (release_id, release_id),
                )
                if absorption_role == "absorbed" and absorbed_release_ids:
                    for ch_id in set(absorbed_release_ids):
                        if ch_id and ch_id != release_id:
                            cur.execute(
                                """
                                INSERT INTO anime_release_absorptions (parent_release_id, child_release_id, link_type, comment)
                                VALUES (%s, %s, %s, %s)
                                ON CONFLICT (parent_release_id, child_release_id) DO UPDATE
                                SET link_type = EXCLUDED.link_type, comment = EXCLUDED.comment;
                                """,
                                (release_id, ch_id, absorption_link_type or "absorption", absorption_comment),
                            )
                elif absorption_role == "restored" and restored_by_release_id:
                    if restored_by_release_id != release_id:
                        cur.execute(
                            """
                            INSERT INTO anime_release_absorptions (parent_release_id, child_release_id, link_type, comment)
                            VALUES (%s, %s, %s, %s)
                            ON CONFLICT (parent_release_id, child_release_id) DO UPDATE
                            SET link_type = EXCLUDED.link_type, comment = EXCLUDED.comment;
                            """,
                            (restored_by_release_id, release_id, absorption_link_type or "absorption", absorption_comment),
                        )

            from backend.app.cache import cache
            cache.invalidate("inactive_team_ids")
            cache.invalidate("stats")
            cache.invalidate("titles_with_releases_count")
            return release

    @staticmethod
    def increment_release_episode(
        release_id: int,
        target_field: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        """Atomically increments episodes (or episodes_sub) by +1 and auto-completes status when reaching title total."""
        with get_cursor() as cur:
            cur.execute(
                """
                SELECT id, title, status, episodes, episodes_sub, dub_info, sub_info
                FROM anime_releases
                WHERE id = %s
                FOR UPDATE;
                """,
                (release_id,),
            )
            existing = cur.fetchone()
            if not existing:
                return None

            cur.execute(
                "SELECT COUNT(*) AS cnt FROM anime_release_people WHERE release_id = %s AND role = 'voice';",
                (release_id,),
            )
            vc_row = cur.fetchone()
            voice_count = int(vc_row["cnt"]) if vc_row and vc_row.get("cnt") is not None else 0

            cur.execute(
                """
                SELECT at.episodes
                FROM anime_title_releases atr
                JOIN anime_titles at ON at.id = atr.title_id
                WHERE atr.release_id = %s
                ORDER BY atr.title_id ASC
                LIMIT 1;
                """,
                (release_id,),
            )
            title_row = cur.fetchone()
            title_episodes_raw = title_row.get("episodes") if title_row else None

            sub_only = is_subtitled_only_release(existing, voice_count)
            if target_field in ("episodes", "episodes_sub"):
                field = target_field
            else:
                field = "episodes_sub" if sub_only else "episodes"

            old_value = str(existing.get(field) or "").strip()
            new_value, new_count, explicit_total = increment_episode_value(old_value)
            if new_value is None:
                raise ValueError(
                    f"Не вдалося автоматично збільшити формат епізодів «{old_value}». Відредагуйте значення вручну."
                )

            old_status = (existing.get("status") or "").strip()
            new_status = old_status
            total_episodes = (
                explicit_total
                if explicit_total is not None
                else parse_total_episodes(title_episodes_raw)
            )
            if (
                old_status.lower() == "в процесі"
                and total_episodes is not None
                and new_count is not None
                and new_count >= total_episodes
            ):
                other_ep = str(existing.get("episodes") or "").strip()
                if field == "episodes_sub" and (sub_only or not other_ep):
                    new_status = "Субтитровано"
                else:
                    new_status = "Завершено"

            status_changed = new_status != old_status

            if field == "episodes_sub":
                sql = """
                    UPDATE anime_releases
                    SET
                        episodes_sub = %s,
                        status = %s,
                        episodes_last_update = NOW(),
                        last_edited = NOW()
                    WHERE id = %s
                    RETURNING id, notion_id, title, status, episodes, episodes_sub, start_date, end_date, dropped_date;
                """
            else:
                sql = """
                    UPDATE anime_releases
                    SET
                        episodes = %s,
                        status = %s,
                        episodes_last_update = NOW(),
                        last_edited = NOW()
                    WHERE id = %s
                    RETURNING id, notion_id, title, status, episodes, episodes_sub, start_date, end_date, dropped_date;
                """

            cur.execute(sql, (new_value, new_status, release_id))
            updated = cur.fetchone()
            if not updated:
                return None

            from backend.app.cache import cache
            cache.invalidate("inactive_team_ids")
            cache.invalidate("stats")
            cache.invalidate("titles_with_releases_count")

            return {
                "release": dict(updated),
                "field": field,
                "old_value": old_value,
                "new_value": new_value,
                "status_changed": status_changed,
                "old_status": old_status,
                "new_status": new_status,
                "total_episodes": total_episodes,
            }

    @staticmethod
    def delete_release(release_id: int) -> bool:
        """Deletes a release and cascading relations."""
        with get_cursor() as cur:
            cur.execute("DELETE FROM anime_releases WHERE id = %s RETURNING id;", (release_id,))
            res = bool(cur.fetchone())
            if res:
                from backend.app.cache import cache
                cache.invalidate("inactive_team_ids")
                cache.invalidate("stats")
                cache.invalidate("titles_with_releases_count")
            return res

    @staticmethod
    def link_release_to_title(anime_id: int, release_id: int) -> bool:
        """Links an existing release to an anime title."""
        with get_cursor() as cur:
            cur.execute(
                """
                INSERT INTO anime_title_releases (title_id, release_id)
                VALUES (%s, %s)
                ON CONFLICT DO NOTHING;
                """,
                (anime_id, release_id),
            )
            # Sync release title to anime synonyms if different
            cur.execute("SELECT title FROM anime_releases WHERE id = %s;", (release_id,))
            r_row = cur.fetchone()
            if r_row:
                AdminReleaseRepository._sync_release_title_to_synonyms(cur, anime_id, r_row.get("title"))
            from backend.app.cache import cache
            cache.invalidate("stats")
            cache.invalidate("titles_with_releases_count")
            return True

    @staticmethod
    def unlink_release_from_title(anime_id: int, release_id: int) -> bool:
        """Unlinks a release from an anime title without deleting the release record."""
        with get_cursor() as cur:
            cur.execute(
                "DELETE FROM anime_title_releases WHERE title_id = %s AND release_id = %s RETURNING title_id;",
                (anime_id, release_id),
            )
            deleted = bool(cur.fetchone())
            if deleted:
                from backend.app.cache import cache
                cache.invalidate("stats")
                cache.invalidate("titles_with_releases_count")
            return deleted

    @staticmethod
    def get_releases_table(
        page: Optional[int] = 1,
        limit: Optional[int] = None,
        sort_field: str = "id",
        sort_order: str = "desc",
        search: Optional[str] = None,
        filters: Optional[List[Dict[str, Any]]] = None,
    ) -> Tuple[List[Dict[str, Any]], int, Dict[str, Any]]:
        """Queries releases for the Notion-style admin table view with dynamic filtering and sorting."""
        filters = filters or []
        conditions = []
        params = []

        # Full-text search
        if search and search.strip():
            term = f"%{search.strip().lower()}%"
            conditions.append("""(
                LOWER(r.title) LIKE %s 
                OR EXISTS (SELECT 1 FROM release_teams rt_s JOIN teams t_s ON rt_s.team_id = t_s.id WHERE rt_s.release_id = r.id AND (LOWER(t_s.name) LIKE %s OR LOWER(COALESCE(rt_s.custom_name, '')) LIKE %s))
                OR EXISTS (SELECT 1 FROM anime_title_releases atr_s JOIN anime_titles at_s ON atr_s.title_id = at_s.id WHERE atr_s.release_id = r.id AND (LOWER(at_s.title) LIKE %s OR LOWER(COALESCE(at_s.romaji, '')) LIKE %s))
                OR EXISTS (SELECT 1 FROM anime_release_people arp_s JOIN people p_s ON arp_s.person_id = p_s.id WHERE arp_s.release_id = r.id AND (LOWER(p_s.name) LIKE %s OR LOWER(arp_s.role) LIKE %s))
            )""")
            params.extend([term, term, term, term, term, term, term])

        # Dynamic filters
        for f in filters:
            field = f.get("field")
            op = f.get("operator")
            val = f.get("value")

            if op == "is_empty":
                if field == "poster":
                    conditions.append("(r.poster IS NULL OR r.poster = '')")
                elif field == "team":
                    conditions.append("NOT EXISTS (SELECT 1 FROM release_teams rt_f WHERE rt_f.release_id = r.id)")
                elif field == "title_rel":
                    conditions.append("NOT EXISTS (SELECT 1 FROM anime_title_releases atr_f WHERE atr_f.release_id = r.id)")
                elif field == "voices":
                    conditions.append("NOT EXISTS (SELECT 1 FROM anime_release_people arp_f WHERE arp_f.release_id = r.id AND arp_f.role = 'voice')")
                elif field == "translators":
                    conditions.append("NOT EXISTS (SELECT 1 FROM anime_release_people arp_f WHERE arp_f.release_id = r.id AND arp_f.role = 'translate')")
                elif field == "other_participants":
                    conditions.append("NOT EXISTS (SELECT 1 FROM anime_release_people arp_f WHERE arp_f.release_id = r.id AND arp_f.role NOT IN ('voice', 'translate'))")
                elif field == "status":
                    conditions.append("(r.status IS NULL OR r.status = '' OR r.status = 'Невідомо')")
                elif field == "dub_info":
                    conditions.append("(r.dub_info IS NULL OR cardinality(r.dub_info) = 0)")
                elif field == "sub_info":
                    conditions.append("(r.sub_info IS NULL OR cardinality(r.sub_info) = 0)")
                elif field == "problems":
                    conditions.append("(r.problems IS NULL OR cardinality(r.problems) = 0)")
                elif field in ("episodes", "episodes_sub", "sitelink", "fexlink"):
                    conditions.append(f"(r.{field} IS NULL OR trim(r.{field}) = '')")
                elif field == "total_episodes":
                    conditions.append("NOT EXISTS (SELECT 1 FROM anime_title_releases atr_f JOIN anime_titles at_f ON atr_f.title_id = at_f.id WHERE atr_f.release_id = r.id AND at_f.episodes IS NOT NULL AND trim(at_f.episodes) != '')")
                elif field in ("start_date", "end_date", "dropped_date"):
                    conditions.append(f"(r.{field} IS NULL)")
                elif field == "period":
                    conditions.append("(r.start_date IS NULL AND r.end_date IS NULL)")
                elif field == "were_watch":
                    conditions.append("(r.were_watch IS NULL OR jsonb_typeof(r.were_watch) != 'array' OR jsonb_array_length(r.were_watch) = 0)")
                elif field == "torrents":
                    conditions.append("(r.torrent_links IS NULL OR jsonb_typeof(r.torrent_links) != 'array' OR jsonb_array_length(r.torrent_links) = 0)")
                continue

            if op == "is_not_empty":
                if field == "poster":
                    conditions.append("(r.poster IS NOT NULL AND r.poster != '')")
                elif field == "team":
                    conditions.append("EXISTS (SELECT 1 FROM release_teams rt_f WHERE rt_f.release_id = r.id)")
                elif field == "title_rel":
                    conditions.append("EXISTS (SELECT 1 FROM anime_title_releases atr_f WHERE atr_f.release_id = r.id)")
                elif field == "voices":
                    conditions.append("EXISTS (SELECT 1 FROM anime_release_people arp_f WHERE arp_f.release_id = r.id AND arp_f.role = 'voice')")
                elif field == "translators":
                    conditions.append("EXISTS (SELECT 1 FROM anime_release_people arp_f WHERE arp_f.release_id = r.id AND arp_f.role = 'translate')")
                elif field == "other_participants":
                    conditions.append("EXISTS (SELECT 1 FROM anime_release_people arp_f WHERE arp_f.release_id = r.id AND arp_f.role NOT IN ('voice', 'translate'))")
                elif field == "status":
                    conditions.append("(r.status IS NOT NULL AND r.status != '' AND r.status != 'Невідомо')")
                elif field == "dub_info":
                    conditions.append("(r.dub_info IS NOT NULL AND cardinality(r.dub_info) > 0)")
                elif field == "sub_info":
                    conditions.append("(r.sub_info IS NOT NULL AND cardinality(r.sub_info) > 0)")
                elif field == "problems":
                    conditions.append("(r.problems IS NOT NULL AND cardinality(r.problems) > 0)")
                elif field in ("episodes", "episodes_sub", "sitelink", "fexlink"):
                    conditions.append(f"(r.{field} IS NOT NULL AND trim(r.{field}) != '')")
                elif field == "total_episodes":
                    conditions.append("EXISTS (SELECT 1 FROM anime_title_releases atr_f JOIN anime_titles at_f ON atr_f.title_id = at_f.id WHERE atr_f.release_id = r.id AND at_f.episodes IS NOT NULL AND trim(at_f.episodes) != '')")
                elif field in ("start_date", "end_date", "dropped_date"):
                    conditions.append(f"(r.{field} IS NOT NULL)")
                elif field == "period":
                    conditions.append("(r.start_date IS NOT NULL OR r.end_date IS NOT NULL)")
                elif field == "were_watch":
                    conditions.append("(r.were_watch IS NOT NULL AND jsonb_typeof(r.were_watch) = 'array' AND jsonb_array_length(r.were_watch) > 0)")
                elif field == "torrents":
                    conditions.append("(r.torrent_links IS NOT NULL AND jsonb_typeof(r.torrent_links) = 'array' AND jsonb_array_length(r.torrent_links) > 0)")
                continue

            if val is None or str(val).strip() == "":
                continue
            str_val = str(val).strip()
            low_val = str_val.lower()

            if field == "title":
                if op == "contains":
                    conditions.append("LOWER(r.title) LIKE %s")
                    params.append(f"%{low_val}%")
                elif op == "not_contains":
                    conditions.append("LOWER(r.title) NOT LIKE %s")
                    params.append(f"%{low_val}%")
                elif op == "equals":
                    conditions.append("LOWER(r.title) = %s")
                    params.append(low_val)
                elif op == "starts_with":
                    conditions.append("LOWER(r.title) LIKE %s")
                    params.append(f"{low_val}%")

            elif field == "status":
                if op == "equals":
                    conditions.append("r.status = %s")
                    params.append(str_val)
                elif op == "not_equals":
                    conditions.append("r.status != %s")
                    params.append(str_val)

            elif field == "team":
                if op == "contains":
                    conditions.append("EXISTS (SELECT 1 FROM release_teams rt_f JOIN teams t_f ON rt_f.team_id = t_f.id WHERE rt_f.release_id = r.id AND (LOWER(t_f.name) LIKE %s OR LOWER(COALESCE(rt_f.custom_name, '')) LIKE %s))")
                    params.extend([f"%{low_val}%", f"%{low_val}%"])
                elif op == "not_contains":
                    conditions.append("NOT EXISTS (SELECT 1 FROM release_teams rt_f JOIN teams t_f ON rt_f.team_id = t_f.id WHERE rt_f.release_id = r.id AND (LOWER(t_f.name) LIKE %s OR LOWER(COALESCE(rt_f.custom_name, '')) LIKE %s))")
                    params.extend([f"%{low_val}%", f"%{low_val}%"])
                elif op == "equals":
                    conditions.append("EXISTS (SELECT 1 FROM release_teams rt_f JOIN teams t_f ON rt_f.team_id = t_f.id WHERE rt_f.release_id = r.id AND (LOWER(t_f.name) = %s OR LOWER(COALESCE(rt_f.custom_name, '')) = %s))")
                    params.extend([low_val, low_val])
                elif op == "starts_with":
                    conditions.append("EXISTS (SELECT 1 FROM release_teams rt_f JOIN teams t_f ON rt_f.team_id = t_f.id WHERE rt_f.release_id = r.id AND (LOWER(t_f.name) LIKE %s OR LOWER(COALESCE(rt_f.custom_name, '')) LIKE %s))")
                    params.extend([f"{low_val}%", f"{low_val}%"])

            elif field == "title_rel":
                if op == "contains":
                    conditions.append("EXISTS (SELECT 1 FROM anime_title_releases atr_f JOIN anime_titles at_f ON atr_f.title_id = at_f.id WHERE atr_f.release_id = r.id AND (LOWER(at_f.title) LIKE %s OR LOWER(COALESCE(at_f.romaji, '')) LIKE %s))")
                    params.extend([f"%{low_val}%", f"%{low_val}%"])
                elif op == "not_contains":
                    conditions.append("NOT EXISTS (SELECT 1 FROM anime_title_releases atr_f JOIN anime_titles at_f ON atr_f.title_id = at_f.id WHERE atr_f.release_id = r.id AND (LOWER(at_f.title) LIKE %s OR LOWER(COALESCE(at_f.romaji, '')) LIKE %s))")
                    params.extend([f"%{low_val}%", f"%{low_val}%"])
                elif op == "equals":
                    conditions.append("EXISTS (SELECT 1 FROM anime_title_releases atr_f JOIN anime_titles at_f ON atr_f.title_id = at_f.id WHERE atr_f.release_id = r.id AND LOWER(at_f.title) = %s)")
                    params.append(low_val)
                elif op == "starts_with":
                    conditions.append("EXISTS (SELECT 1 FROM anime_title_releases atr_f JOIN anime_titles at_f ON atr_f.title_id = at_f.id WHERE atr_f.release_id = r.id AND LOWER(at_f.title) LIKE %s)")
                    params.append(f"{low_val}%")

            elif field == "voices":
                if op == "contains":
                    conditions.append("EXISTS (SELECT 1 FROM anime_release_people arp_f JOIN people p_f ON arp_f.person_id = p_f.id WHERE arp_f.release_id = r.id AND arp_f.role = 'voice' AND LOWER(p_f.name) LIKE %s)")
                    params.append(f"%{low_val}%")
                elif op == "not_contains":
                    conditions.append("NOT EXISTS (SELECT 1 FROM anime_release_people arp_f JOIN people p_f ON arp_f.person_id = p_f.id WHERE arp_f.release_id = r.id AND arp_f.role = 'voice' AND LOWER(p_f.name) LIKE %s)")
                    params.append(f"%{low_val}%")
                elif op == "equals":
                    conditions.append("EXISTS (SELECT 1 FROM anime_release_people arp_f JOIN people p_f ON arp_f.person_id = p_f.id WHERE arp_f.release_id = r.id AND arp_f.role = 'voice' AND LOWER(p_f.name) = %s)")
                    params.append(low_val)
                elif op == "starts_with":
                    conditions.append("EXISTS (SELECT 1 FROM anime_release_people arp_f JOIN people p_f ON arp_f.person_id = p_f.id WHERE arp_f.release_id = r.id AND arp_f.role = 'voice' AND LOWER(p_f.name) LIKE %s)")
                    params.append(f"{low_val}%")

            elif field == "translators":
                if op == "contains":
                    conditions.append("EXISTS (SELECT 1 FROM anime_release_people arp_f JOIN people p_f ON arp_f.person_id = p_f.id WHERE arp_f.release_id = r.id AND arp_f.role = 'translate' AND LOWER(p_f.name) LIKE %s)")
                    params.append(f"%{low_val}%")
                elif op == "not_contains":
                    conditions.append("NOT EXISTS (SELECT 1 FROM anime_release_people arp_f JOIN people p_f ON arp_f.person_id = p_f.id WHERE arp_f.release_id = r.id AND arp_f.role = 'translate' AND LOWER(p_f.name) LIKE %s)")
                    params.append(f"%{low_val}%")
                elif op == "equals":
                    conditions.append("EXISTS (SELECT 1 FROM anime_release_people arp_f JOIN people p_f ON arp_f.person_id = p_f.id WHERE arp_f.release_id = r.id AND arp_f.role = 'translate' AND LOWER(p_f.name) = %s)")
                    params.append(low_val)
                elif op == "starts_with":
                    conditions.append("EXISTS (SELECT 1 FROM anime_release_people arp_f JOIN people p_f ON arp_f.person_id = p_f.id WHERE arp_f.release_id = r.id AND arp_f.role = 'translate' AND LOWER(p_f.name) LIKE %s)")
                    params.append(f"{low_val}%")

            elif field == "other_participants":
                if op == "contains":
                    conditions.append("EXISTS (SELECT 1 FROM anime_release_people arp_f JOIN people p_f ON arp_f.person_id = p_f.id WHERE arp_f.release_id = r.id AND arp_f.role NOT IN ('voice', 'translate') AND (LOWER(p_f.name) LIKE %s OR LOWER(arp_f.role) LIKE %s))")
                    params.extend([f"%{low_val}%", f"%{low_val}%"])
                elif op == "not_contains":
                    conditions.append("NOT EXISTS (SELECT 1 FROM anime_release_people arp_f JOIN people p_f ON arp_f.person_id = p_f.id WHERE arp_f.release_id = r.id AND arp_f.role NOT IN ('voice', 'translate') AND (LOWER(p_f.name) LIKE %s OR LOWER(arp_f.role) LIKE %s))")
                    params.extend([f"%{low_val}%", f"%{low_val}%"])
                elif op == "equals":
                    conditions.append("EXISTS (SELECT 1 FROM anime_release_people arp_f JOIN people p_f ON arp_f.person_id = p_f.id WHERE arp_f.release_id = r.id AND arp_f.role NOT IN ('voice', 'translate') AND (LOWER(p_f.name) = %s OR LOWER(arp_f.role) = %s))")
                    params.extend([low_val, low_val])
                elif op == "starts_with":
                    conditions.append("EXISTS (SELECT 1 FROM anime_release_people arp_f JOIN people p_f ON arp_f.person_id = p_f.id WHERE arp_f.release_id = r.id AND arp_f.role NOT IN ('voice', 'translate') AND (LOWER(p_f.name) LIKE %s OR LOWER(arp_f.role) LIKE %s))")
                    params.extend([f"{low_val}%", f"{low_val}%"])

            elif field == "dub_info":
                if low_val in ("малоголоска (1-4)", "малоголоска"):
                    voice_cnt_expr = "(SELECT COUNT(DISTINCT arp_vc.person_id) FROM anime_release_people arp_vc WHERE arp_vc.release_id = r.id AND arp_vc.role = 'voice')"
                    if op == "contains":
                        conditions.append(f"{voice_cnt_expr} BETWEEN 1 AND 4")
                    elif op == "not_contains":
                        conditions.append(f"NOT ({voice_cnt_expr} BETWEEN 1 AND 4)")
                elif low_val in ("багатоголоска (5+)", "багатоголоска"):
                    voice_cnt_expr = "(SELECT COUNT(DISTINCT arp_vc.person_id) FROM anime_release_people arp_vc WHERE arp_vc.release_id = r.id AND arp_vc.role = 'voice')"
                    if op == "contains":
                        conditions.append(f"{voice_cnt_expr} >= 5")
                    elif op == "not_contains":
                        conditions.append(f"NOT ({voice_cnt_expr} >= 5)")
                elif op == "contains":
                    conditions.append("EXISTS (SELECT 1 FROM unnest(r.dub_info) di WHERE LOWER(di) LIKE %s)")
                    params.append(f"%{low_val}%")
                elif op == "not_contains":
                    conditions.append("NOT EXISTS (SELECT 1 FROM unnest(r.dub_info) di WHERE LOWER(di) LIKE %s)")
                    params.append(f"%{low_val}%")

            elif field == "sub_info":
                if op == "contains":
                    conditions.append("EXISTS (SELECT 1 FROM unnest(r.sub_info) si WHERE LOWER(si) LIKE %s)")
                    params.append(f"%{low_val}%")
                elif op == "not_contains":
                    conditions.append("NOT EXISTS (SELECT 1 FROM unnest(r.sub_info) si WHERE LOWER(si) LIKE %s)")
                    params.append(f"%{low_val}%")

            elif field == "problems":
                if op == "contains":
                    conditions.append("EXISTS (SELECT 1 FROM unnest(r.problems) pr WHERE LOWER(pr) LIKE %s)")
                    params.append(f"%{low_val}%")
                elif op == "not_contains":
                    conditions.append("NOT EXISTS (SELECT 1 FROM unnest(r.problems) pr WHERE LOWER(pr) LIKE %s)")
                    params.append(f"%{low_val}%")

            elif field == "were_watch":
                if op == "contains":
                    conditions.append("EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.were_watch) = 'array' THEN r.were_watch ELSE '[]'::jsonb END) elem WHERE LOWER(COALESCE(elem->>'name', elem#>>'{}', '')) LIKE %s)")
                    params.append(f"%{low_val}%")
                elif op == "not_contains":
                    conditions.append("NOT EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.were_watch) = 'array' THEN r.were_watch ELSE '[]'::jsonb END) elem WHERE LOWER(COALESCE(elem->>'name', elem#>>'{}', '')) LIKE %s)")
                    params.append(f"%{low_val}%")
                elif op == "equals":
                    conditions.append("EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.were_watch) = 'array' THEN r.were_watch ELSE '[]'::jsonb END) elem WHERE LOWER(COALESCE(elem->>'name', elem#>>'{}', '')) = %s)")
                    params.append(low_val)

            elif field in ("sitelink", "fexlink"):
                if op == "contains":
                    conditions.append(f"LOWER(COALESCE(r.{field}, '')) LIKE %s")
                    params.append(f"%{low_val}%")
                elif op == "not_contains":
                    conditions.append(f"LOWER(COALESCE(r.{field}, '')) NOT LIKE %s")
                    params.append(f"%{low_val}%")
                elif op == "equals":
                    conditions.append(f"LOWER(COALESCE(r.{field}, '')) = %s")
                    params.append(low_val)
                elif op == "starts_with":
                    conditions.append(f"LOWER(COALESCE(r.{field}, '')) LIKE %s")
                    params.append(f"{low_val}%")

            elif field in ("episodes", "episodes_sub"):
                if op == "contains":
                    conditions.append(f"LOWER(COALESCE(r.{field}, '')) LIKE %s")
                    params.append(f"%{low_val}%")
                elif op == "not_contains":
                    conditions.append(f"LOWER(COALESCE(r.{field}, '')) NOT LIKE %s")
                    params.append(f"%{low_val}%")
                elif op == "equals":
                    conditions.append(f"r.{field} = %s")
                    params.append(str_val)
                elif op == "starts_with":
                    conditions.append(f"LOWER(COALESCE(r.{field}, '')) LIKE %s")
                    params.append(f"{low_val}%")

            elif field == "total_episodes":
                if op == "contains":
                    conditions.append("EXISTS (SELECT 1 FROM anime_title_releases atr_f JOIN anime_titles at_f ON atr_f.title_id = at_f.id WHERE atr_f.release_id = r.id AND LOWER(COALESCE(at_f.episodes, '')) LIKE %s)")
                    params.append(f"%{low_val}%")
                elif op == "equals":
                    conditions.append("EXISTS (SELECT 1 FROM anime_title_releases atr_f JOIN anime_titles at_f ON atr_f.title_id = at_f.id WHERE atr_f.release_id = r.id AND at_f.episodes = %s)")
                    params.append(str_val)

            elif field == "period":
                if op == "before":
                    conditions.append("COALESCE(r.end_date, r.start_date) <= %s")
                    params.append(str_val)
                elif op == "after":
                    conditions.append("COALESCE(r.start_date, r.end_date) >= %s")
                    params.append(str_val)
                elif op == "equals":
                    conditions.append("(r.start_date = %s OR r.end_date = %s)")
                    params.extend([str_val, str_val])
                elif op == "year":
                    try:
                        yr = int(str_val)
                        conditions.append("(EXTRACT(YEAR FROM r.start_date) = %s OR EXTRACT(YEAR FROM r.end_date) = %s)")
                        params.extend([yr, yr])
                    except ValueError:
                        pass

            elif field in ("start_date", "end_date", "dropped_date"):
                date_col = f"r.{field}"
                if op == "equals":
                    conditions.append(f"{date_col} = %s")
                    params.append(str_val)
                elif op == "before":
                    conditions.append(f"{date_col} <= %s")
                    params.append(str_val)
                elif op == "after":
                    conditions.append(f"{date_col} >= %s")
                    params.append(str_val)
                elif op == "year":
                    try:
                        conditions.append(f"EXTRACT(YEAR FROM {date_col}) = %s")
                        params.append(int(str_val))
                    except ValueError:
                        pass

            elif field in ("created_time", "last_edited"):
                ts_col = f"r.{field}"
                if op == "equals":
                    conditions.append(f"{ts_col}::date = %s")
                    params.append(str_val)
                elif op == "before":
                    conditions.append(f"{ts_col}::date <= %s")
                    params.append(str_val)
                elif op == "after":
                    conditions.append(f"{ts_col}::date >= %s")
                    params.append(str_val)
                elif op == "year":
                    try:
                        conditions.append(f"EXTRACT(YEAR FROM {ts_col}) = %s")
                        params.append(int(str_val))
                    except ValueError:
                        pass

            elif field == "id":
                try:
                    id_val = int(str_val)
                    if op == "equals":
                        conditions.append("r.id = %s")
                        params.append(id_val)
                    elif op == "greater":
                        conditions.append("r.id >= %s")
                        params.append(id_val)
                    elif op == "less":
                        conditions.append("r.id <= %s")
                        params.append(id_val)
                except ValueError:
                    pass

            elif field == "is_composite":
                if str_val in ("true", "1"):
                    conditions.append("(SELECT COUNT(*) FROM anime_title_releases atr_c WHERE atr_c.release_id = r.id) > 1")
                elif str_val in ("false", "0"):
                    conditions.append("(SELECT COUNT(*) FROM anime_title_releases atr_c WHERE atr_c.release_id = r.id) <= 1")

        where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""

        sort_cols = {
            "id": "r.id",
            "title": "LOWER(r.title)",
            "status": "r.status",
            "period": "COALESCE(r.start_date, r.end_date)",
            "start_date": "r.start_date",
            "end_date": "r.end_date",
            "team": "(SELECT MIN(COALESCE(rt_o.custom_name, t_o.name)) FROM release_teams rt_o JOIN teams t_o ON rt_o.team_id = t_o.id WHERE rt_o.release_id = r.id)",
            "title_rel": "(SELECT MIN(at_o.title) FROM anime_title_releases atr_o JOIN anime_titles at_o ON atr_o.title_id = at_o.id WHERE atr_o.release_id = r.id)",
            "episodes": "NULLIF(substring(r.episodes from '^[0-9]+'), '')::int",
            "episodes_sub": "NULLIF(substring(r.episodes_sub from '^[0-9]+'), '')::int",
            "total_episodes": "(SELECT MIN(NULLIF(substring(at_o.episodes from '^[0-9]+'), '')::int) FROM anime_title_releases atr_o JOIN anime_titles at_o ON atr_o.title_id = at_o.id WHERE atr_o.release_id = r.id)",
            "voices": "(SELECT MIN(p_o.name) FROM anime_release_people arp_o JOIN people p_o ON arp_o.person_id = p_o.id WHERE arp_o.release_id = r.id AND arp_o.role = 'voice')",
            "translators": "(SELECT MIN(p_o.name) FROM anime_release_people arp_o JOIN people p_o ON arp_o.person_id = p_o.id WHERE arp_o.release_id = r.id AND arp_o.role = 'translate')",
            "other_participants": "(SELECT MIN(p_o.name) FROM anime_release_people arp_o JOIN people p_o ON arp_o.person_id = p_o.id WHERE arp_o.release_id = r.id AND arp_o.role NOT IN ('voice', 'translate'))",
            "torrents": "COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(r.torrent_links) = 'array' THEN r.torrent_links ELSE '[]'::jsonb END), 0)",
            "were_watch": "COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(r.were_watch) = 'array' THEN r.were_watch ELSE '[]'::jsonb END), 0)",
            "problems": "COALESCE(cardinality(r.problems), 0)",
            "dub_info": "array_to_string(r.dub_info, ', ')",
            "sub_info": "array_to_string(r.sub_info, ', ')",
            "sitelink": "LOWER(NULLIF(trim(r.sitelink), ''))",
            "fexlink": "LOWER(NULLIF(trim(r.fexlink), ''))",
            "is_composite": "(SELECT COUNT(*) FROM anime_title_releases atr_o WHERE atr_o.release_id = r.id)",
            "poster": "CASE WHEN r.poster IS NOT NULL AND r.poster != '' THEN 1 ELSE 0 END",
            "created_time": "r.created_time",
            "last_edited": "r.last_edited",
        }
        order_by_col = sort_cols.get(sort_field, "r.id")
        direction = "ASC" if sort_order.lower() == "asc" else "DESC"

        limit_clause = ""
        items_params = list(params)
        if limit is not None and limit > 0:
            offset = ((page or 1) - 1) * limit
            limit_clause = "LIMIT %s OFFSET %s"
            items_params.extend([limit, offset])

        with get_cursor() as cur:
            # Query aggregates and total count
            agg_query = f"""
                WITH filtered_releases AS (
                    SELECT
                        r.id, r.title, r.status, r.episodes, r.episodes_sub,
                        r.dub_info, r.sub_info, r.problems, r.poster,
                        r.start_date, r.end_date, r.dropped_date,
                        r.fexlink, r.sitelink,
                        r.torrent_links, r.were_watch,
                        r.created_time, r.last_edited
                    FROM anime_releases r
                    {where_clause}
                )
                SELECT
                    COUNT(*) AS total,
                    COUNT(r.poster) FILTER (WHERE r.poster IS NOT NULL AND r.poster != '') AS values_poster,
                    COUNT(r.title) FILTER (WHERE r.title IS NOT NULL AND r.title != '') AS values_title,
                    COUNT(r.status) FILTER (WHERE r.status IS NOT NULL AND r.status != '' AND r.status != 'Невідомо') AS values_status,
                    COUNT(r.episodes) FILTER (WHERE r.episodes IS NOT NULL AND trim(r.episodes) != '') AS values_episodes,
                    COUNT(r.episodes_sub) FILTER (WHERE r.episodes_sub IS NOT NULL AND trim(r.episodes_sub) != '') AS values_episodes_sub,
                    COUNT(r.start_date) AS values_start_date,
                    COUNT(r.end_date) AS values_end_date,
                    COUNT(r.id) FILTER (WHERE r.start_date IS NOT NULL OR r.end_date IS NOT NULL) AS values_period,
                    COUNT(r.dub_info) FILTER (WHERE r.dub_info IS NOT NULL AND cardinality(r.dub_info) > 0) AS values_dub_info,
                    COUNT(r.sub_info) FILTER (WHERE r.sub_info IS NOT NULL AND cardinality(r.sub_info) > 0) AS values_sub_info,
                    COUNT(r.problems) FILTER (WHERE r.problems IS NOT NULL AND cardinality(r.problems) > 0) AS values_problems,
                    COUNT(r.sitelink) FILTER (WHERE r.sitelink IS NOT NULL AND trim(r.sitelink) != '') AS values_sitelink,
                    COUNT(r.fexlink) FILTER (WHERE r.fexlink IS NOT NULL AND trim(r.fexlink) != '') AS values_fexlink,
                    COUNT(r.id) FILTER (WHERE r.torrent_links IS NOT NULL AND jsonb_typeof(r.torrent_links) = 'array' AND jsonb_array_length(r.torrent_links) > 0) AS values_torrents,
                    COUNT(r.id) FILTER (WHERE r.were_watch IS NOT NULL AND jsonb_typeof(r.were_watch) = 'array' AND jsonb_array_length(r.were_watch) > 0) AS values_were_watch,
                    COUNT(r.id) FILTER (WHERE EXISTS (SELECT 1 FROM release_teams rt WHERE rt.release_id = r.id)) AS values_team,
                    COUNT(r.id) FILTER (WHERE EXISTS (SELECT 1 FROM anime_title_releases atr WHERE atr.release_id = r.id)) AS values_title_rel,
                    COUNT(r.id) FILTER (WHERE EXISTS (SELECT 1 FROM anime_release_people arp WHERE arp.release_id = r.id AND arp.role = 'voice')) AS values_voices,
                    COUNT(r.id) FILTER (WHERE EXISTS (SELECT 1 FROM anime_release_people arp WHERE arp.release_id = r.id AND arp.role = 'translate')) AS values_translators,
                    COUNT(r.id) FILTER (WHERE EXISTS (SELECT 1 FROM anime_release_people arp WHERE arp.release_id = r.id AND arp.role NOT IN ('voice', 'translate'))) AS values_other_participants,
                    COUNT(r.id) FILTER (WHERE (SELECT COUNT(*) FROM anime_title_releases atr_c WHERE atr_c.release_id = r.id) > 1) AS values_is_composite,
                    COUNT(r.id) FILTER (WHERE EXISTS (SELECT 1 FROM anime_title_releases atr JOIN anime_titles at ON atr.title_id = at.id WHERE atr.release_id = r.id AND at.episodes IS NOT NULL AND trim(at.episodes) != '')) AS values_total_episodes,
                    COUNT(r.created_time) AS values_created_time,
                    COUNT(r.last_edited) AS values_last_edited,

                    COUNT(DISTINCT r.title) AS unique_title,
                    COUNT(DISTINCT r.status) FILTER (WHERE r.status IS NOT NULL AND r.status != '' AND r.status != 'Невідомо') AS unique_status,
                    COUNT(DISTINCT NULLIF(trim(r.episodes), '')) AS unique_episodes,
                    COUNT(DISTINCT NULLIF(trim(r.episodes_sub), '')) AS unique_episodes_sub,
                    COUNT(DISTINCT r.start_date) AS unique_start_date,
                    COUNT(DISTINCT r.end_date) AS unique_end_date,
                    COUNT(DISTINCT (r.start_date, r.end_date)) FILTER (WHERE r.start_date IS NOT NULL OR r.end_date IS NOT NULL) AS unique_period,
                    COUNT(DISTINCT NULLIF(trim(r.sitelink), '')) AS unique_sitelink,
                    COUNT(DISTINCT NULLIF(trim(r.fexlink), '')) AS unique_fexlink,
                    COUNT(DISTINCT r.created_time::date) AS unique_created_time,
                    COUNT(DISTINCT r.last_edited::date) AS unique_last_edited,
                    (SELECT COUNT(DISTINCT rt.team_id) FROM release_teams rt JOIN filtered_releases fr ON rt.release_id = fr.id) AS unique_team,
                    (SELECT COUNT(DISTINCT atr.title_id) FROM anime_title_releases atr JOIN filtered_releases fr ON atr.release_id = fr.id) AS unique_title_rel,
                    (SELECT COUNT(DISTINCT arp.person_id) FROM anime_release_people arp JOIN filtered_releases fr ON arp.release_id = fr.id WHERE arp.role = 'voice') AS unique_voices,
                    (SELECT COUNT(DISTINCT arp.person_id) FROM anime_release_people arp JOIN filtered_releases fr ON arp.release_id = fr.id WHERE arp.role = 'translate') AS unique_translators,
                    (SELECT COUNT(DISTINCT arp.person_id) FROM anime_release_people arp JOIN filtered_releases fr ON arp.release_id = fr.id WHERE arp.role NOT IN ('voice', 'translate')) AS unique_other_participants
                FROM filtered_releases r;
            """
            cur.execute(agg_query, tuple(params))
            agg = cur.fetchone()
            total = agg["total"] if agg else 0

            # Query page items using correlated subqueries to avoid Cartesian product across 5 1:N joins
            items_query = f"""
                SELECT 
                    r.id,
                    r.notion_id,
                    r.title,
                    r.status,
                    r.episodes,
                    r.episodes_sub,
                    r.dub_info,
                    r.sub_info,
                    r.start_date,
                    r.end_date,
                    r.dropped_date,
                    r.fexlink,
                    r.sitelink,
                    r.poster,
                    r.problems,
                    r.created_time,
                    r.last_edited,
                    r.episodes_last_update,
                    r.torrent_links_last_added,
                    r.version_name,
                    r.is_primary_version,
                    CASE WHEN jsonb_typeof(r.were_watch) = 'array' THEN r.were_watch ELSE '[]'::jsonb END AS were_watch,
                    COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(r.torrent_links) = 'array' THEN r.torrent_links ELSE '[]'::jsonb END), 0) AS torrents_count,
                    COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(r.were_watch) = 'array' THEN r.were_watch ELSE '[]'::jsonb END), 0) AS were_watch_count,
                    COALESCE(
                        (SELECT json_agg(json_build_object(
                            'id', t.id,
                            'name', COALESCE(rt.custom_name, t.name),
                            'logo', t.logo,
                            'is_collab', rt.is_collab
                        ) ORDER BY rt.is_collab ASC, t.name ASC)
                        FROM release_teams rt
                        JOIN teams t ON rt.team_id = t.id
                        WHERE rt.release_id = r.id),
                        '[]'::json
                    ) AS teams,
                    COALESCE(
                        (SELECT json_agg(json_build_object(
                            'id', at.id,
                            'title', at.title,
                            'episodes', at.episodes,
                            'year', at.year
                        ) ORDER BY at.year ASC NULLS LAST, at.id ASC)
                        FROM anime_title_releases atr
                        JOIN anime_titles at ON atr.title_id = at.id
                        WHERE atr.release_id = r.id),
                        '[]'::json
                    ) AS anime_titles,
                    COALESCE(
                        (SELECT json_agg(json_build_object(
                            'id', pv.id,
                            'name', pv.name,
                            'extra_info', arpv.extra_info
                        ) ORDER BY pv.name ASC)
                        FROM anime_release_people arpv
                        JOIN people pv ON arpv.person_id = pv.id
                        WHERE arpv.release_id = r.id AND arpv.role = 'voice'),
                        '[]'::json
                    ) AS voices,
                    COALESCE(
                        (SELECT json_agg(json_build_object(
                            'id', pt.id,
                            'name', pt.name,
                            'extra_info', arpt.extra_info
                        ) ORDER BY pt.name ASC)
                        FROM anime_release_people arpt
                        JOIN people pt ON arpt.person_id = pt.id
                        WHERE arpt.release_id = r.id AND arpt.role = 'translate'),
                        '[]'::json
                    ) AS translators,
                    COALESCE(
                        (SELECT json_agg(json_build_object(
                            'id', po.id,
                            'name', po.name,
                            'role', arpo.role,
                            'extra_info', arpo.extra_info
                        ) ORDER BY arpo.role ASC, po.name ASC)
                        FROM anime_release_people arpo
                        JOIN people po ON arpo.person_id = po.id
                        WHERE arpo.release_id = r.id AND arpo.role NOT IN ('voice', 'translate')),
                        '[]'::json
                    ) AS other_participants
                FROM anime_releases r
                {where_clause}
                ORDER BY {order_by_col} {direction} NULLS LAST, r.id DESC
                {limit_clause};
            """
            cur.execute(items_query, tuple(items_params))
            raw_rows = cur.fetchall()

            items = []
            for row in raw_rows:
                item = dict(row)
                anime_titles = item.get("anime_titles") or []
                item["total_episodes"] = anime_titles[0].get("episodes") if anime_titles else None
                item["is_composite"] = len(anime_titles) > 1
                item["voice_count"] = len(item.get("voices") or [])
                items.append(item)

            # Summaries with column-specific values and unique counts
            summaries = {
                "total": total,
                "values": {
                    "poster": agg["values_poster"] if agg else 0,
                    "title": agg["values_title"] if agg else 0,
                    "team": agg["values_team"] if agg else 0,
                    "episodes": agg["values_episodes"] if agg else 0,
                    "episodes_sub": agg["values_episodes_sub"] if agg else 0,
                    "total_episodes": agg["values_total_episodes"] if agg else 0,
                    "status": agg["values_status"] if agg else 0,
                    "start_date": agg["values_start_date"] if agg else 0,
                    "end_date": agg["values_end_date"] if agg else 0,
                    "period": agg["values_period"] if agg else 0,
                    "dub_info": agg["values_dub_info"] if agg else 0,
                    "sub_info": agg["values_sub_info"] if agg else 0,
                    "title_rel": agg["values_title_rel"] if agg else 0,
                    "voices": agg["values_voices"] if agg else 0,
                    "translators": agg["values_translators"] if agg else 0,
                    "other_participants": agg["values_other_participants"] if agg else 0,
                    "problems": agg["values_problems"] if agg else 0,
                    "torrents": agg["values_torrents"] if agg else 0,
                    "were_watch": agg["values_were_watch"] if agg else 0,
                    "sitelink": agg["values_sitelink"] if agg else 0,
                    "fexlink": agg["values_fexlink"] if agg else 0,
                    "is_composite": agg["values_is_composite"] if agg else 0,
                    "id": total,
                    "created_time": agg["values_created_time"] if agg else total,
                    "last_edited": agg["values_last_edited"] if agg else total,
                },
                "unique": {
                    "title": agg["unique_title"] if agg else 0,
                    "status": agg["unique_status"] if agg else 0,
                    "episodes": agg["unique_episodes"] if agg else 0,
                    "episodes_sub": agg["unique_episodes_sub"] if agg else 0,
                    "start_date": agg["unique_start_date"] if agg else 0,
                    "end_date": agg["unique_end_date"] if agg else 0,
                    "period": agg["unique_period"] if agg else 0,
                    "sitelink": agg["unique_sitelink"] if agg else 0,
                    "fexlink": agg["unique_fexlink"] if agg else 0,
                    "created_time": agg["unique_created_time"] if agg else 0,
                    "last_edited": agg["unique_last_edited"] if agg else 0,
                    "team": agg["unique_team"] if agg else 0,
                    "title_rel": agg["unique_title_rel"] if agg else 0,
                    "voices": agg["unique_voices"] if agg else 0,
                    "translators": agg["unique_translators"] if agg else 0,
                    "other_participants": agg["unique_other_participants"] if agg else 0,
                    "id": total,
                }
            }

            return items, total, summaries

    @staticmethod
    def get_table_meta() -> Dict[str, Any]:
        """Returns metadata for the table view: teams, distinct dub_info, sub_info, watch_options, and statuses."""
        with get_cursor() as cur:
            cur.execute("SELECT id, name, logo FROM teams ORDER BY name ASC;")
            teams = cur.fetchall()

            # Distinct dub_info tags
            cur.execute("SELECT DISTINCT unnest(dub_info) AS tag FROM anime_releases WHERE dub_info IS NOT NULL AND cardinality(dub_info) > 0 ORDER BY tag;")
            dub_tags = [r["tag"] for r in cur.fetchall() if r["tag"]]

            # Distinct sub_info tags
            cur.execute("SELECT DISTINCT unnest(sub_info) AS tag FROM anime_releases WHERE sub_info IS NOT NULL AND cardinality(sub_info) > 0 ORDER BY tag;")
            sub_tags = [r["tag"] for r in cur.fetchall() if r["tag"]]

            # Distinct were_watch platform names
            cur.execute("""
                SELECT DISTINCT COALESCE(elem->>'name', elem#>>'{}') AS platform
                FROM anime_releases r,
                LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.were_watch) = 'array' THEN r.were_watch ELSE '[]'::jsonb END) elem
                WHERE r.were_watch IS NOT NULL
                ORDER BY platform;
            """)
            watch_options = [r["platform"] for r in cur.fetchall() if r["platform"]]

            # Distinct statuses
            cur.execute("SELECT DISTINCT status FROM anime_releases WHERE status IS NOT NULL AND status != '' ORDER BY status;")
            statuses = [r["status"] for r in cur.fetchall() if r["status"]]

        dub_options = [VIRTUAL_DUB_FILTER_SMALL, VIRTUAL_DUB_FILTER_MULTI] + [
            t for t in dub_tags if t not in (VIRTUAL_DUB_FILTER_SMALL, VIRTUAL_DUB_FILTER_MULTI)
        ]

        return {
            "teams": teams,
            "dub_options": dub_options,
            "sub_options": sub_tags,
            "watch_options": watch_options,
            "statuses": statuses or ["Завершено", "В процесі", "Відкладено", "Закинуто", "Невідомо"],
        }



