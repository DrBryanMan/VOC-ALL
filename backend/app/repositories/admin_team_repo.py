"""
Admin Team & Person Repository: Teams, rename history, lineage, and person management.
"""

import uuid
import re
from typing import Dict, Any, List, Optional
from backend.app.db import get_cursor


class AdminTeamRepository:

    @staticmethod
    def create_team(data: Dict[str, Any]) -> Dict[str, Any]:
        """Creates a new team in the database."""
        notion_id = str(uuid.uuid4())

        def clean_str(val):
            if val is None:
                return None
            s = str(val).strip()
            return s if s else None

        altname = data.get("altname") or []
        if isinstance(altname, str):
            altname = [a.strip() for a in altname.split(",") if a.strip()]
        elif isinstance(altname, list):
            altname = [str(a).strip() for a in altname if str(a).strip()]

        type_team = data.get("type_team") or []
        if isinstance(type_team, str):
            type_team = [t.strip() for t in type_team.split(",") if t.strip()]
        elif isinstance(type_team, list):
            type_team = [str(t).strip() for t in type_team if str(t).strip()]

        type_activity = data.get("type_activity") or []
        if isinstance(type_activity, str):
            type_activity = [a.strip() for a in type_activity.split(",") if a.strip()]
        elif isinstance(type_activity, list):
            type_activity = [str(a).strip() for a in type_activity if str(a).strip()]

        founded_val = data.get("founded")
        if founded_val is not None:
            f_str = str(founded_val).strip()
            if re.match(r"^\d{4}$", f_str):
                founded_val = f"{f_str}-01-01"
            elif not f_str:
                founded_val = None
            else:
                from datetime import date
                try:
                    date.fromisoformat(f_str)
                except ValueError:
                    raise ValueError("Некоректний формат дати заснування (очікується YYYY або YYYY-MM-DD)")
                founded_val = f_str
        else:
            founded_val = None

        stopped_at_val = data.get("stopped_at")
        if stopped_at_val is not None:
            s_str = str(stopped_at_val).strip()
            if re.match(r"^\d{4}$", s_str):
                stopped_at_val = f"{s_str}-01-01"
            elif not s_str:
                stopped_at_val = None
            else:
                from datetime import date
                try:
                    date.fromisoformat(s_str)
                except ValueError:
                    raise ValueError("Некоректний формат дати припинення (очікується YYYY або YYYY-MM-DD)")
                stopped_at_val = s_str
        else:
            stopped_at_val = None

        sql = """
            INSERT INTO teams (
                notion_id, name, altname, cover, logo, founded, stopped_at,
                type_team, type_activity, status, site, anitube,
                youtube, insta, tiktok, tg, tg_video
            ) VALUES (
                %s, %s, %s, %s, %s, %s, %s,
                %s, %s, %s, %s, %s,
                %s, %s, %s, %s, %s
            )
            RETURNING id, notion_id, name, status, type_team, logo, created_time;
        """

        with get_cursor() as cur:
            cur.execute(
                sql,
                (
                    notion_id,
                    clean_str(data.get("name")),
                    altname,
                    clean_str(data.get("cover")),
                    clean_str(data.get("logo")),
                    founded_val,
                    stopped_at_val,
                    type_team,
                    type_activity,
                    data.get("status") or "Активна",
                    clean_str(data.get("site")),
                    clean_str(data.get("anitube")),
                    clean_str(data.get("youtube")),
                    clean_str(data.get("insta")),
                    clean_str(data.get("tiktok")),
                    clean_str(data.get("tg")),
                    clean_str(data.get("tg_video")),
                ),
            )
            new_team = cur.fetchone()
            new_id = new_team["id"]

            member_ids = data.get("member_ids") or []
            former_member_ids = data.get("former_member_ids") or []
            active_members = set(int(pid) for pid in member_ids if pid)
            for pid in active_members:
                cur.execute(
                    "INSERT INTO team_members (team_id, person_id, is_current) VALUES (%s, %s, TRUE) ON CONFLICT (team_id, person_id) DO UPDATE SET is_current = TRUE;",
                    (new_id, pid),
                )
            for pid in former_member_ids:
                if pid and int(pid) not in active_members:
                    cur.execute(
                        "INSERT INTO team_members (team_id, person_id, is_current) VALUES (%s, %s, FALSE) ON CONFLICT (team_id, person_id) DO UPDATE SET is_current = FALSE;",
                        (new_id, int(pid)),
                    )

            former_names = data.get("former_names") or []
            for item in former_names:
                if isinstance(item, dict):
                    fn_name = clean_str(item.get("name"))
                    fn_date = clean_str(item.get("renamed_at"))
                    fn_logo = clean_str(item.get("logo"))
                else:
                    fn_name = clean_str(getattr(item, "name", None))
                    fn_date = clean_str(getattr(item, "renamed_at", None))
                    fn_logo = clean_str(getattr(item, "logo", None))
                if fn_name and fn_date:
                    cur.execute(
                        "INSERT INTO team_former_names (team_id, name, renamed_at, logo) VALUES (%s, %s, %s, %s);",
                        (new_id, fn_name, fn_date, fn_logo),
                    )

            # Team lineage relations (parent / child)
            parent_relations = data.get("parent_relations") or []
            for item in parent_relations:
                p_rel_tid = item.get("related_team_id") if isinstance(item, dict) else getattr(item, "related_team_id", None)
                p_rel_type = (item.get("relation_type") if isinstance(item, dict) else getattr(item, "relation_type", "spin_off")) or "spin_off"
                p_rel_date = clean_str(item.get("relation_date") if isinstance(item, dict) else getattr(item, "relation_date", None))
                p_rel_desc = clean_str(item.get("description") if isinstance(item, dict) else getattr(item, "description", None))
                if p_rel_tid and int(p_rel_tid) != new_id:
                    cur.execute(
                        """
                        INSERT INTO team_relations (parent_team_id, child_team_id, relation_type, relation_date, description)
                        VALUES (%s, %s, %s, %s, %s)
                        ON CONFLICT (parent_team_id, child_team_id, relation_type)
                        DO UPDATE SET relation_date = EXCLUDED.relation_date, description = EXCLUDED.description;
                        """,
                        (int(p_rel_tid), new_id, p_rel_type, p_rel_date, p_rel_desc),
                    )

            child_relations = data.get("child_relations") or []
            for item in child_relations:
                c_rel_tid = item.get("related_team_id") if isinstance(item, dict) else getattr(item, "related_team_id", None)
                c_rel_type = (item.get("relation_type") if isinstance(item, dict) else getattr(item, "relation_type", "spin_off")) or "spin_off"
                c_rel_date = clean_str(item.get("relation_date") if isinstance(item, dict) else getattr(item, "relation_date", None))
                c_rel_desc = clean_str(item.get("description") if isinstance(item, dict) else getattr(item, "description", None))
                if c_rel_tid and int(c_rel_tid) != new_id:
                    cur.execute(
                        """
                        INSERT INTO team_relations (parent_team_id, child_team_id, relation_type, relation_date, description)
                        VALUES (%s, %s, %s, %s, %s)
                        ON CONFLICT (parent_team_id, child_team_id, relation_type)
                        DO UPDATE SET relation_date = EXCLUDED.relation_date, description = EXCLUDED.description;
                        """,
                        (new_id, int(c_rel_tid), c_rel_type, c_rel_date, c_rel_desc),
                    )

            from backend.app.cache import cache
            cache.invalidate("inactive_team_ids")
            cache.invalidate("stats")
            return new_team

    @staticmethod
    def create_person(data: Dict[str, Any]) -> Dict[str, Any]:
        """Creates a new person record and links teams."""
        notion_id = str(uuid.uuid4())
        synonyms = data.get("synonyms") or []
        if isinstance(synonyms, str):
            synonyms = [s.strip() for s in synonyms.split(",") if s.strip()]

        roles = data.get("roles") or []
        if isinstance(roles, str):
            roles = [r.strip() for r in roles.split(",") if r.strip()]

        def clean_str(val):
            if val is None:
                return None
            s = str(val).strip()
            return s if s else None

        raw_service = clean_str(data.get("service_status"))
        service_status = raw_service if raw_service in ("serving", "fallen") else None
        fallen_date = clean_str(data.get("fallen_date")) if service_status == "fallen" else None
        service_note = clean_str(data.get("service_note")) if service_status else None

        sql = """
            INSERT INTO people (
                notion_id, name, real_name, synonyms, roles, birth_date,
                avatar, cover, tg, tg_channel, youtube, tiktok, instagram,
                service_status, fallen_date, service_note
            ) VALUES (
                %s, %s, %s, %s, %s, %s,
                %s, %s, %s, %s, %s, %s, %s,
                %s, %s, %s
            )
            RETURNING id;
        """
        with get_cursor() as cur:
            cur.execute(
                sql,
                (
                    notion_id,
                    data.get("name"),
                    clean_str(data.get("real_name")),
                    synonyms,
                    roles,
                    clean_str(data.get("birth_date")),
                    clean_str(data.get("avatar")),
                    clean_str(data.get("cover")),
                    clean_str(data.get("tg")),
                    clean_str(data.get("tg_channel")),
                    clean_str(data.get("youtube")),
                    clean_str(data.get("tiktok")),
                    clean_str(data.get("instagram")),
                    service_status,
                    fallen_date,
                    service_note,
                ),
            )
            new_id = cur.fetchone()["id"]

            team_ids = data.get("team_ids") or []
            former_team_ids = data.get("former_team_ids") or []
            active_teams = set(int(tid) for tid in team_ids if tid)
            for tid in active_teams:
                cur.execute(
                    "INSERT INTO team_members (team_id, person_id, is_current) VALUES (%s, %s, TRUE) ON CONFLICT (team_id, person_id) DO UPDATE SET is_current = TRUE;",
                    (tid, new_id),
                )
            for tid in former_team_ids:
                if tid and int(tid) not in active_teams:
                    cur.execute(
                        "INSERT INTO team_members (team_id, person_id, is_current) VALUES (%s, %s, FALSE) ON CONFLICT (team_id, person_id) DO UPDATE SET is_current = FALSE;",
                        (int(tid), new_id),
                    )

        from backend.app.cache import cache
        cache.invalidate("stats")
        cache.invalidate("honor_alley")
        from backend.app.repositories.people_repo import PeopleRepository
        return PeopleRepository.get_by_id(new_id)

    @staticmethod
    def update_person(person_id: int, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Updates fields of an existing person record and syncs team memberships."""
        synonyms = data.get("synonyms")
        if isinstance(synonyms, str):
            synonyms = [s.strip() for s in synonyms.split(",") if s.strip()]
        elif synonyms is not None and not isinstance(synonyms, list):
            synonyms = list(synonyms)

        roles = data.get("roles")
        if isinstance(roles, str):
            roles = [r.strip() for r in roles.split(",") if r.strip()]
        elif roles is not None and not isinstance(roles, list):
            roles = list(roles)

        team_ids = data.get("team_ids")
        former_team_ids = data.get("former_team_ids")

        def clean_str(val):
            if val is None:
                return None
            s = str(val).strip()
            return s if s else None

        with get_cursor() as cur:
            cur.execute("SELECT * FROM people WHERE id = %s;", (person_id,))
            existing = cur.fetchone()
            if not existing:
                return None

            name = data.get("name") if data.get("name") is not None else existing["name"]
            real_name = clean_str(data.get("real_name")) if "real_name" in data else existing["real_name"]
            synonyms_val = synonyms if synonyms is not None else existing["synonyms"]
            roles_val = roles if roles is not None else existing["roles"]
            birth_date = clean_str(data.get("birth_date")) if "birth_date" in data else existing["birth_date"]
            avatar = clean_str(data.get("avatar")) if "avatar" in data else existing["avatar"]
            cover = clean_str(data.get("cover")) if "cover" in data else existing["cover"]
            tg = clean_str(data.get("tg")) if "tg" in data else existing["tg"]
            tg_channel = clean_str(data.get("tg_channel")) if "tg_channel" in data else existing["tg_channel"]
            youtube = clean_str(data.get("youtube")) if "youtube" in data else existing["youtube"]
            tiktok = clean_str(data.get("tiktok")) if "tiktok" in data else existing["tiktok"]
            instagram = clean_str(data.get("instagram")) if "instagram" in data else existing["instagram"]

            if "service_status" in data:
                raw_service = clean_str(data.get("service_status"))
                service_status = raw_service if raw_service in ("serving", "fallen") else None
            else:
                service_status = existing.get("service_status")

            if service_status == "fallen":
                fallen_date = clean_str(data.get("fallen_date")) if "fallen_date" in data else existing.get("fallen_date")
            else:
                fallen_date = None

            if service_status:
                service_note = clean_str(data.get("service_note")) if "service_note" in data else existing.get("service_note")
            else:
                service_note = None

            sql = """
                UPDATE people SET
                    name = %s,
                    real_name = %s,
                    synonyms = %s,
                    roles = %s,
                    birth_date = %s,
                    avatar = %s,
                    cover = %s,
                    tg = %s,
                    tg_channel = %s,
                    youtube = %s,
                    tiktok = %s,
                    instagram = %s,
                    service_status = %s,
                    fallen_date = %s,
                    service_note = %s,
                    last_edited = NOW()
                WHERE id = %s
                RETURNING id;
            """
            cur.execute(
                sql,
                (
                    name,
                    real_name,
                    synonyms_val,
                    roles_val,
                    birth_date,
                    avatar,
                    cover,
                    tg,
                    tg_channel,
                    youtube,
                    tiktok,
                    instagram,
                    service_status,
                    fallen_date,
                    service_note,
                    person_id,
                ),
            )

            if team_ids is not None or former_team_ids is not None:
                cur.execute("DELETE FROM team_members WHERE person_id = %s;", (person_id,))
                active_teams = set(int(tid) for tid in (team_ids or []) if tid)
                for tid in active_teams:
                    cur.execute(
                        "INSERT INTO team_members (team_id, person_id, is_current) VALUES (%s, %s, TRUE) ON CONFLICT (team_id, person_id) DO UPDATE SET is_current = TRUE;",
                        (tid, person_id),
                    )
                for tid in (former_team_ids or []):
                    if tid and int(tid) not in active_teams:
                        cur.execute(
                            "INSERT INTO team_members (team_id, person_id, is_current) VALUES (%s, %s, FALSE) ON CONFLICT (team_id, person_id) DO UPDATE SET is_current = FALSE;",
                            (int(tid), person_id),
                        )

        from backend.app.cache import cache
        cache.invalidate("stats")
        cache.invalidate("honor_alley")
        from backend.app.repositories.people_repo import PeopleRepository
        return PeopleRepository.get_by_id(person_id)

    @staticmethod
    def update_team(team_id: int, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Updates fields of an existing team and syncs its member links."""
        altname = data.get("altname")
        if isinstance(altname, str):
            altname = [a.strip() for a in altname.split(",") if a.strip()]

        type_team = data.get("type_team")
        if isinstance(type_team, str):
            type_team = [t.strip() for t in type_team.split(",") if t.strip()]

        type_activity = data.get("type_activity")
        if isinstance(type_activity, str):
            type_activity = [a.strip() for a in type_activity.split(",") if a.strip()]

        def clean_str(val):
            if val is None:
                return None
            s = str(val).strip()
            return s if s else None

        founded_val = data.get("founded")
        if founded_val is not None:
            f_str = str(founded_val).strip()
            import re
            if re.match(r"^\d{4}$", f_str):
                founded_val = f"{f_str}-01-01"
            elif not f_str:
                founded_val = None
            else:
                from datetime import date
                try:
                    date.fromisoformat(f_str)
                except ValueError:
                    raise ValueError("Некоректний формат дати заснування (очікується YYYY або YYYY-MM-DD)")
                founded_val = f_str

        stopped_at_val = data.get("stopped_at")
        if stopped_at_val is not None:
            s_str = str(stopped_at_val).strip()
            import re
            if re.match(r"^\d{4}$", s_str):
                stopped_at_val = f"{s_str}-01-01"
            elif not s_str:
                stopped_at_val = None
            else:
                from datetime import date
                try:
                    date.fromisoformat(s_str)
                except ValueError:
                    raise ValueError("Некоректний формат дати припинення (очікується YYYY або YYYY-MM-DD)")
                stopped_at_val = s_str

        with get_cursor() as cur:
            cur.execute("SELECT * FROM teams WHERE id = %s;", (team_id,))
            existing = cur.fetchone()
            if not existing:
                return None

            name = data.get("name") if data.get("name") is not None else existing["name"]
            altname_val = altname if altname is not None else existing["altname"]
            cover = clean_str(data.get("cover")) if "cover" in data else existing["cover"]
            logo = clean_str(data.get("logo")) if "logo" in data else existing["logo"]
            founded = founded_val if "founded" in data else existing["founded"]
            stopped_at = stopped_at_val if "stopped_at" in data else existing.get("stopped_at")
            type_team_val = type_team if type_team is not None else existing["type_team"]
            type_activity_val = type_activity if type_activity is not None else existing["type_activity"]
            status = data.get("status") if data.get("status") is not None else existing["status"]
            site = clean_str(data.get("site")) if "site" in data else existing["site"]
            anitube = clean_str(data.get("anitube")) if "anitube" in data else existing["anitube"]
            youtube = clean_str(data.get("youtube")) if "youtube" in data else existing["youtube"]
            insta = clean_str(data.get("insta")) if "insta" in data else existing["insta"]
            tiktok = clean_str(data.get("tiktok")) if "tiktok" in data else existing["tiktok"]
            tg = clean_str(data.get("tg")) if "tg" in data else existing["tg"]
            tg_video = clean_str(data.get("tg_video")) if "tg_video" in data else existing["tg_video"]

            sql = """
                UPDATE teams SET
                    name = %s,
                    altname = %s,
                    cover = %s,
                    logo = %s,
                    founded = %s,
                    stopped_at = %s,
                    type_team = %s,
                    type_activity = %s,
                    status = %s,
                    site = %s,
                    anitube = %s,
                    youtube = %s,
                    insta = %s,
                    tiktok = %s,
                    tg = %s,
                    tg_video = %s,
                    last_edited = NOW()
                WHERE id = %s
                RETURNING id;
            """
            cur.execute(
                sql,
                (
                    name,
                    altname_val,
                    cover,
                    logo,
                    founded,
                    stopped_at,
                    type_team_val,
                    type_activity_val,
                    status,
                    site,
                    anitube,
                    youtube,
                    insta,
                    tiktok,
                    tg,
                    tg_video,
                    team_id,
                ),
            )

            member_ids = data.get("member_ids")
            former_member_ids = data.get("former_member_ids")
            if member_ids is not None or former_member_ids is not None:
                cur.execute("DELETE FROM team_members WHERE team_id = %s;", (team_id,))
                active_members = set(int(pid) for pid in (member_ids or []) if pid)
                for pid in active_members:
                    cur.execute(
                        "INSERT INTO team_members (team_id, person_id, is_current) VALUES (%s, %s, TRUE) ON CONFLICT (team_id, person_id) DO UPDATE SET is_current = TRUE;",
                        (team_id, pid),
                    )
                for pid in (former_member_ids or []):
                    if pid and int(pid) not in active_members:
                        cur.execute(
                            "INSERT INTO team_members (team_id, person_id, is_current) VALUES (%s, %s, FALSE) ON CONFLICT (team_id, person_id) DO UPDATE SET is_current = FALSE;",
                            (team_id, int(pid)),
                        )

            former_names = data.get("former_names")
            if former_names is not None:
                cur.execute("DELETE FROM team_former_names WHERE team_id = %s;", (team_id,))
                for item in former_names:
                    if isinstance(item, dict):
                        fn_name = clean_str(item.get("name"))
                        fn_date = clean_str(item.get("renamed_at"))
                        fn_logo = clean_str(item.get("logo"))
                    else:
                        fn_name = clean_str(getattr(item, "name", None))
                        fn_date = clean_str(getattr(item, "renamed_at", None))
                        fn_logo = clean_str(getattr(item, "logo", None))
                    if fn_name and fn_date:
                        cur.execute(
                            "INSERT INTO team_former_names (team_id, name, renamed_at, logo) VALUES (%s, %s, %s, %s);",
                            (team_id, fn_name, fn_date, fn_logo),
                        )

            # Sync lineage relations (parent / child)
            parent_relations = data.get("parent_relations")
            if parent_relations is not None:
                cur.execute("DELETE FROM team_relations WHERE child_team_id = %s;", (team_id,))
                for item in parent_relations:
                    p_rel_tid = item.get("related_team_id") if isinstance(item, dict) else getattr(item, "related_team_id", None)
                    p_rel_type = (item.get("relation_type") if isinstance(item, dict) else getattr(item, "relation_type", "spin_off")) or "spin_off"
                    p_rel_date = clean_str(item.get("relation_date") if isinstance(item, dict) else getattr(item, "relation_date", None))
                    p_rel_desc = clean_str(item.get("description") if isinstance(item, dict) else getattr(item, "description", None))
                    if p_rel_tid and int(p_rel_tid) != team_id:
                        cur.execute(
                            """
                            INSERT INTO team_relations (parent_team_id, child_team_id, relation_type, relation_date, description)
                            VALUES (%s, %s, %s, %s, %s)
                            ON CONFLICT (parent_team_id, child_team_id, relation_type)
                            DO UPDATE SET relation_date = EXCLUDED.relation_date, description = EXCLUDED.description;
                            """,
                            (int(p_rel_tid), team_id, p_rel_type, p_rel_date, p_rel_desc),
                        )

            child_relations = data.get("child_relations")
            if child_relations is not None:
                cur.execute("DELETE FROM team_relations WHERE parent_team_id = %s;", (team_id,))
                for item in child_relations:
                    c_rel_tid = item.get("related_team_id") if isinstance(item, dict) else getattr(item, "related_team_id", None)
                    c_rel_type = (item.get("relation_type") if isinstance(item, dict) else getattr(item, "relation_type", "spin_off")) or "spin_off"
                    c_rel_date = clean_str(item.get("relation_date") if isinstance(item, dict) else getattr(item, "relation_date", None))
                    c_rel_desc = clean_str(item.get("description") if isinstance(item, dict) else getattr(item, "description", None))
                    if c_rel_tid and int(c_rel_tid) != team_id:
                        cur.execute(
                            """
                            INSERT INTO team_relations (parent_team_id, child_team_id, relation_type, relation_date, description)
                            VALUES (%s, %s, %s, %s, %s)
                            ON CONFLICT (parent_team_id, child_team_id, relation_type)
                            DO UPDATE SET relation_date = EXCLUDED.relation_date, description = EXCLUDED.description;
                            """,
                            (team_id, int(c_rel_tid), c_rel_type, c_rel_date, c_rel_desc),
                        )

        from backend.app.cache import cache
        cache.invalidate("inactive_team_ids")
        cache.invalidate("stats")
        from backend.app.repositories.team_repo import TeamRepository
        return TeamRepository.get_by_id(team_id)

    @staticmethod
    def delete_team(team_id: int) -> bool:
        """Deletes a team and cascading relations."""
        with get_cursor() as cur:
            cur.execute("DELETE FROM teams WHERE id = %s RETURNING id;", (team_id,))
            res = bool(cur.fetchone())
            if res:
                from backend.app.cache import cache
                cache.invalidate("inactive_team_ids")
                cache.invalidate("stats")
            return res
