-- Seed data: 1 team, 1 anime title, 1 release, and junction relations

-- 1. Insert 1 Team
INSERT INTO teams (
    id, notion_id, name, altname, cover, logo, founded,
    type_team, type_activity, status, site, anitube, youtube, insta, tiktok, tg, tg_video
) VALUES (
    1,
    '174d30fa-35d0-8100-9130-d0a74f65cb81',
    'Сенґоку',
    ARRAY['Sengoku']::text[],
    NULL,
    'https://raw.githubusercontent.com/DrBryanMan/UAPosters/refs/heads/main/Лого%20команд/Сенґоку.jpg',
    '2022-01-01',
    ARRAY['Фандаб', 'Сканлейт']::text[],
    ARRAY['Аніме', 'Манґа']::text[],
    'Припинено',
    NULL,
    'https://anitube.in.ua/tags/Сенґоку',
    NULL,
    NULL,
    NULL,
    'https://t.me/sengokuteam',
    NULL
) ON CONFLICT (id) DO NOTHING;

-- 2. Insert 1 Anime Title
INSERT INTO anime_titles (
    id, notion_id, title, romaji, synonyms, hikka_synonyms,
    media_type, format, format_cpr, year, genre, status, season, duration,
    score_mal, scoredby_mal, score_hikka, scoredby_hikka,
    anitube, uaserial, uakino, mikai, tg_channel, episodes, source, mal_id,
    cover, poster, posters, hikka_url, hikka_poster
) VALUES (
    1,
    '174d30fa-35d0-8025-9545-c774fff71ee0',
    'Члени Учнівської ради',
    'Seitokai Yakuindomo',
    ARRAY['SYD']::text[],
    ARRAY['SYD']::text[],
    'Аніме',
    'ТБ',
    'ТБ',
    '2010',
    'Комедія',
    'finished',
    'summer',
    24,
    7.54,
    227852,
    7.12,
    77,
    'https://anitube.in.ua/4598-chleni-uchnvskoyi-radi.html',
    NULL,
    NULL,
    'https://mikai.me/anime/3477-chleny-uchnivskoi-rady',
    NULL,
    '13',
    '4_koma_manga',
    8675,
    'https://s4.anilist.co/file/anilistcdn/media/anime/banner/8675-0wWRCPJPnYvZ.jpg',
    NULL,
    '[]'::jsonb,
    'https://hikka.io/anime/seitokai-yakuindomo-dbae10',
    'https://cdn.hikka.io/content/anime/seitokai-yakuindomo-dbae10/69G_fw4XgZ7cZvQy2zt5jQ.jpg'
) ON CONFLICT (id) DO NOTHING;

-- 3. Insert 1 Anime Release
INSERT INTO anime_releases (
    id, notion_id, title, status, episodes, episodes_sub,
    dub_info, sub_info, were_watch, torrent_links,
    fexlink, sitelink, start_date, end_date, problems,
    episodes_last_update, torrent_links_last_added
) VALUES (
    1,
    '174d30fa-35d0-8009-a4a4-cd55416a42b2',
    'Президентка студради-покоївка!',
    'Завершено',
    '26 + 1',
    NULL,
    ARRAY['Двоголосий закадровий']::text[],
    ARRAY[]::text[],
    '[{"name": "Толока", "color": "green"}]'::jsonb,
    '[{"text": "WEBRip 1080p", "href": "https://toloka.to/t662354"}]'::jsonb,
    NULL,
    NULL,
    '2025-02-01',
    '2025-05-01',
    ARRAY[]::text[],
    '2025-06-26T08:10:00Z',
    '2026-01-17T11:45:16.440Z'
) ON CONFLICT (id) DO NOTHING;

-- 4. Junction: Link Release to Team
INSERT INTO release_teams (release_id, team_id, is_collab)
VALUES (1, 1, FALSE)
ON CONFLICT DO NOTHING;

-- 5. Junction: Link Release to Anime Title
INSERT INTO anime_title_releases (title_id, release_id)
VALUES (1, 1)
ON CONFLICT DO NOTHING;

-- Reset serial sequences
SELECT setval('teams_id_seq', (SELECT MAX(id) FROM teams));
SELECT setval('anime_titles_id_seq', (SELECT MAX(id) FROM anime_titles));
SELECT setval('anime_releases_id_seq', (SELECT MAX(id) FROM anime_releases));
