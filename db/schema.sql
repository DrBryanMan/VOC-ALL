-- Schema for VOC-ALL project
-- Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- 1. Teams Table
CREATE TABLE IF NOT EXISTS teams (
    id BIGSERIAL PRIMARY KEY,
    notion_id UUID NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    altname TEXT[] DEFAULT '{}'::text[],
    cover TEXT,
    logo TEXT,
    founded DATE,
    stopped_at DATE DEFAULT NULL,
    type_team TEXT[] DEFAULT '{}'::text[],
    type_activity TEXT[] DEFAULT '{}'::text[],
    status VARCHAR(100) DEFAULT 'Невідомо',
    site TEXT,
    anitube TEXT,
    youtube TEXT,
    insta TEXT,
    tiktok TEXT,
    tg TEXT,
    tg_video TEXT,
    created_time TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    last_edited TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 1.1. Team Former Names Table (Rebranding History)
CREATE TABLE IF NOT EXISTS team_former_names (
    id BIGSERIAL PRIMARY KEY,
    team_id BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    renamed_at DATE NOT NULL,
    logo VARCHAR(500) DEFAULT NULL,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 2. Anime Titles Table
CREATE TABLE IF NOT EXISTS anime_titles (
    id BIGSERIAL PRIMARY KEY,
    notion_id UUID NOT NULL UNIQUE,
    title VARCHAR(500) NOT NULL,
    romaji VARCHAR(500),
    synonyms TEXT[] DEFAULT '{}'::text[],
    hikka_synonyms TEXT[] DEFAULT '{}'::text[],
    media_type VARCHAR(100) DEFAULT 'Аніме',
    format VARCHAR(100),
    format_cpr VARCHAR(100),
    year VARCHAR(20),
    genre TEXT,
    status VARCHAR(100),
    season VARCHAR(50),
    duration INTEGER,
    score_mal NUMERIC(4, 2),
    scoredby_mal INTEGER,
    score_hikka NUMERIC(4, 2),
    scoredby_hikka INTEGER,
    anitube TEXT,
    uaserial TEXT,
    uakino TEXT,
    mikai TEXT,
    tg_channel TEXT,
    episodes TEXT,
    source VARCHAR(100),
    mal_id INTEGER,
    cover TEXT,
    poster TEXT,
    posters JSONB DEFAULT '[]'::jsonb,
    hikka_url TEXT,
    hikka_slug VARCHAR(255),
    hikka_poster TEXT,
    created_time TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    last_edited TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 3. Anime Releases Table
CREATE TABLE IF NOT EXISTS anime_releases (
    id BIGSERIAL PRIMARY KEY,
    notion_id UUID NOT NULL UNIQUE,
    title VARCHAR(500) NOT NULL,
    status VARCHAR(100) DEFAULT 'Невідомо',
    episodes TEXT,
    episodes_sub TEXT,
    dub_info TEXT[] DEFAULT '{}'::text[],
    sub_info TEXT[] DEFAULT '{}'::text[],
    were_watch JSONB DEFAULT '[]'::jsonb,
    torrent_links JSONB DEFAULT '[]'::jsonb,
    fexlink TEXT,
    sitelink TEXT,
    start_date DATE,
    end_date DATE,
    dropped_date DATE,
    problems TEXT[] DEFAULT '{}'::text[],
    poster TEXT,
    version_name VARCHAR(100) DEFAULT NULL,
    is_primary_version BOOLEAN NOT NULL DEFAULT TRUE,
    episodes_last_update TIMESTAMPTZ,
    torrent_links_last_added TIMESTAMPTZ,
    created_time TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    last_edited TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 4. Junction: Release Teams
CREATE TABLE IF NOT EXISTS release_teams (
    release_id BIGINT NOT NULL REFERENCES anime_releases(id) ON DELETE CASCADE,
    team_id BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    is_collab BOOLEAN NOT NULL DEFAULT FALSE,
    custom_name VARCHAR(255) DEFAULT NULL,
    PRIMARY KEY (release_id, team_id)
);

-- 5. Junction: Anime Title Releases
CREATE TABLE IF NOT EXISTS anime_title_releases (
    title_id BIGINT NOT NULL REFERENCES anime_titles(id) ON DELETE CASCADE,
    release_id BIGINT NOT NULL REFERENCES anime_releases(id) ON DELETE CASCADE,
    PRIMARY KEY (title_id, release_id)
);

-- 5.1. Junction: Anime Release Subtitles (Dubbed Release <-> Subbed Release)
CREATE TABLE IF NOT EXISTS anime_release_subtitles (
    dubbed_release_id BIGINT NOT NULL REFERENCES anime_releases(id) ON DELETE CASCADE,
    subbed_release_id BIGINT NOT NULL REFERENCES anime_releases(id) ON DELETE CASCADE,
    PRIMARY KEY (dubbed_release_id, subbed_release_id)
);

-- 5.2. Junction: Anime Release Absorptions (Parent Absorber <-> Child Absorbed)
CREATE TABLE IF NOT EXISTS anime_release_absorptions (
    parent_release_id BIGINT NOT NULL REFERENCES anime_releases(id) ON DELETE CASCADE,
    child_release_id BIGINT NOT NULL REFERENCES anime_releases(id) ON DELETE CASCADE,
    link_type VARCHAR(50) NOT NULL DEFAULT 'absorption',
    comment TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (parent_release_id, child_release_id),
    CONSTRAINT chk_release_absorptions_distinct CHECK (parent_release_id <> child_release_id)
);

-- 6. Anime Posters Table
CREATE TABLE IF NOT EXISTS anime_posters (
    id SERIAL PRIMARY KEY,
    anime_id BIGINT REFERENCES anime_titles(id) ON DELETE SET NULL,
    release_id BIGINT REFERENCES anime_releases(id) ON DELETE SET NULL,
    hikka_slug VARCHAR(255),
    category VARCHAR(100),
    author VARCHAR(255),
    team VARCHAR(255),
    filename VARCHAR(255) NOT NULL,
    file_path TEXT NOT NULL,
    is_main BOOLEAN DEFAULT FALSE,
    is_release_main BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 7. People Table
CREATE TABLE IF NOT EXISTS people (
    id BIGSERIAL PRIMARY KEY,
    notion_id UUID NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    real_name VARCHAR(255),
    synonyms TEXT[] DEFAULT '{}'::text[],
    roles TEXT[] DEFAULT '{}'::text[],
    birth_date VARCHAR(100),
    avatar TEXT,
    cover TEXT,
    tg TEXT,
    tg_channel TEXT,
    youtube TEXT,
    tiktok TEXT,
    instagram TEXT,
    service_status VARCHAR(32) DEFAULT NULL,
    fallen_date VARCHAR(50) DEFAULT NULL,
    service_note TEXT DEFAULT NULL,
    created_time TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    last_edited TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_people_service_status ON people(service_status) WHERE service_status IS NOT NULL;

-- 8. Junction: Team Members
CREATE TABLE IF NOT EXISTS team_members (
    team_id BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    person_id BIGINT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    is_current BOOLEAN DEFAULT TRUE,
    PRIMARY KEY (team_id, person_id)
);

-- 8.1. Team Relations (lineage / parent-child)
CREATE TABLE IF NOT EXISTS team_relations (
    id BIGSERIAL PRIMARY KEY,
    parent_team_id BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    child_team_id BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    relation_type VARCHAR(50) NOT NULL DEFAULT 'spin_off',
    relation_date VARCHAR(100),
    description TEXT,
    CONSTRAINT uq_team_relations_pair_type UNIQUE (parent_team_id, child_team_id, relation_type)
);

-- 9. Junction: Anime Release People
CREATE TABLE IF NOT EXISTS anime_release_people (
    release_id BIGINT NOT NULL REFERENCES anime_releases(id) ON DELETE CASCADE,
    person_id BIGINT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    role VARCHAR(100) NOT NULL,
    guest_team_id BIGINT REFERENCES teams(id) ON DELETE SET NULL,
    extra_info VARCHAR(255) DEFAULT NULL,
    PRIMARY KEY (release_id, person_id, role)
);

-- Indexes for performance and sorting
CREATE INDEX IF NOT EXISTS idx_teams_notion_id ON teams(notion_id);
CREATE INDEX IF NOT EXISTS idx_teams_status ON teams(status);
CREATE INDEX IF NOT EXISTS idx_teams_stopped_at ON teams(stopped_at);

CREATE INDEX IF NOT EXISTS idx_anime_titles_notion_id ON anime_titles(notion_id);
CREATE INDEX IF NOT EXISTS idx_anime_titles_year ON anime_titles(year);
CREATE INDEX IF NOT EXISTS idx_anime_titles_format ON anime_titles(format);
CREATE INDEX IF NOT EXISTS idx_anime_titles_status ON anime_titles(status);
CREATE INDEX IF NOT EXISTS idx_anime_titles_created ON anime_titles(created_time DESC);

CREATE INDEX IF NOT EXISTS idx_anime_releases_notion_id ON anime_releases(notion_id);
CREATE INDEX IF NOT EXISTS idx_anime_releases_status ON anime_releases(status);
CREATE INDEX IF NOT EXISTS idx_anime_releases_updates ON anime_releases(episodes_last_update DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_anime_releases_created ON anime_releases(created_time DESC);
CREATE INDEX IF NOT EXISTS idx_anime_releases_start_date ON anime_releases(start_date);
CREATE INDEX IF NOT EXISTS idx_anime_releases_end_date ON anime_releases(end_date);
CREATE INDEX IF NOT EXISTS idx_anime_releases_poster ON anime_releases(poster) WHERE poster IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_anime_releases_sub_info ON anime_releases USING gin (sub_info);
CREATE INDEX IF NOT EXISTS idx_anime_releases_dub_info ON anime_releases USING gin (dub_info);
CREATE INDEX IF NOT EXISTS idx_anime_releases_episodes_sub ON anime_releases(episodes_sub) WHERE episodes_sub IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_anime_posters_anime_id ON anime_posters(anime_id);
CREATE INDEX IF NOT EXISTS idx_anime_posters_release_id ON anime_posters(release_id);
CREATE INDEX IF NOT EXISTS idx_anime_posters_is_release_main ON anime_posters(anime_id, is_release_main) WHERE is_release_main = TRUE;
CREATE INDEX IF NOT EXISTS idx_anime_posters_category ON anime_posters(category);
CREATE INDEX IF NOT EXISTS idx_anime_posters_filename ON anime_posters(filename);
CREATE INDEX IF NOT EXISTS idx_anime_posters_author ON anime_posters(author);
CREATE INDEX IF NOT EXISTS idx_anime_posters_team ON anime_posters(team);
CREATE UNIQUE INDEX IF NOT EXISTS idx_anime_posters_file_path_unique ON anime_posters(file_path);

CREATE INDEX IF NOT EXISTS idx_rel_teams_team ON release_teams(team_id);
CREATE INDEX IF NOT EXISTS idx_title_rels_release ON anime_title_releases(release_id);
CREATE INDEX IF NOT EXISTS idx_anime_rel_subs_dubbed ON anime_release_subtitles(dubbed_release_id);
CREATE INDEX IF NOT EXISTS idx_anime_rel_subs_subbed ON anime_release_subtitles(subbed_release_id);
CREATE INDEX IF NOT EXISTS idx_anime_rel_absorptions_parent ON anime_release_absorptions(parent_release_id);
CREATE INDEX IF NOT EXISTS idx_anime_rel_absorptions_child ON anime_release_absorptions(child_release_id);
CREATE INDEX IF NOT EXISTS idx_anime_rel_absorptions_link_type ON anime_release_absorptions(link_type);
CREATE INDEX IF NOT EXISTS idx_anime_releases_is_primary ON anime_releases(is_primary_version);

CREATE INDEX IF NOT EXISTS idx_people_notion_id ON people(notion_id);
CREATE INDEX IF NOT EXISTS idx_people_created ON people(created_time DESC);
CREATE INDEX IF NOT EXISTS idx_team_members_person ON team_members(person_id);
CREATE INDEX IF NOT EXISTS idx_team_members_team ON team_members(team_id);
CREATE INDEX IF NOT EXISTS idx_team_relations_parent ON team_relations(parent_team_id);
CREATE INDEX IF NOT EXISTS idx_team_relations_child ON team_relations(child_team_id);
CREATE INDEX IF NOT EXISTS idx_release_people_person ON anime_release_people(person_id);
CREATE INDEX IF NOT EXISTS idx_release_people_release ON anime_release_people(release_id);
CREATE INDEX IF NOT EXISTS idx_release_people_role ON anime_release_people(role);

-- Trigram GIN indexes for fast fuzzy search
CREATE INDEX IF NOT EXISTS idx_teams_name_trgm ON teams USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_team_former_names_team ON team_former_names(team_id);
CREATE INDEX IF NOT EXISTS idx_team_former_names_name_trgm ON team_former_names USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_anime_titles_title_trgm ON anime_titles USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_anime_titles_romaji_trgm ON anime_titles USING gin (romaji gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_anime_releases_title_trgm ON anime_releases USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_people_name_trgm ON people USING gin (name gin_trgm_ops);

-- 10. Franchises Table
CREATE TABLE IF NOT EXISTS franchises (
    id BIGSERIAL PRIMARY KEY,
    notion_id UUID UNIQUE,
    name VARCHAR(255) NOT NULL,
    altname TEXT[] DEFAULT '{}'::text[],
    hikka_slug VARCHAR(255),
    description TEXT,
    created_time TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    last_edited TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 11. Junction: Anime Franchises (Franchise <-> Titles)
CREATE TABLE IF NOT EXISTS anime_franchises (
    franchise_id BIGINT NOT NULL REFERENCES franchises(id) ON DELETE CASCADE,
    title_id BIGINT NOT NULL REFERENCES anime_titles(id) ON DELETE CASCADE,
    order_index INT DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (franchise_id, title_id)
);

-- 12. Junction: Anime Title Relations (Direct Relations: Sequel, Prequel, Spin-off, etc.)
CREATE TABLE IF NOT EXISTS anime_title_relations (
    title_id BIGINT NOT NULL REFERENCES anime_titles(id) ON DELETE CASCADE,
    related_title_id BIGINT NOT NULL REFERENCES anime_titles(id) ON DELETE CASCADE,
    relation_type VARCHAR(50) NOT NULL DEFAULT 'related',
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (title_id, related_title_id),
    CONSTRAINT chk_diff_titles CHECK (title_id <> related_title_id)
);

-- Indexes for franchises & relations
CREATE INDEX IF NOT EXISTS idx_anime_titles_hikka_slug ON anime_titles(hikka_slug);
CREATE INDEX IF NOT EXISTS idx_franchises_notion_id ON franchises(notion_id);
CREATE INDEX IF NOT EXISTS idx_franchises_hikka_slug ON franchises(hikka_slug);
CREATE INDEX IF NOT EXISTS idx_franchises_name_trgm ON franchises USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_anime_franchises_title ON anime_franchises(title_id);
CREATE INDEX IF NOT EXISTS idx_anime_franchises_franchise ON anime_franchises(franchise_id);
CREATE INDEX IF NOT EXISTS idx_anime_title_relations_related ON anime_title_relations(related_title_id);
CREATE INDEX IF NOT EXISTS idx_anime_title_relations_type ON anime_title_relations(relation_type);

-- 13. External Aggregated Titles (AniTube, UaKino, Toloka Dub, Toloka Sub)
CREATE TABLE IF NOT EXISTS external_aggregated_titles (
    id BIGSERIAL PRIMARY KEY,
    site VARCHAR(50) NOT NULL,               -- 'anitube', 'uakino', 'toloka', 'toloka-sub'
    external_id VARCHAR(100),                -- '5243', '27566', 't687518'
    url TEXT NOT NULL UNIQUE,                -- посилання на сторінку
    title TEXT NOT NULL,                     -- сирий заголовок
    clean_title TEXT,                        -- очищена назва
    romaji_title TEXT,                       -- латинізована/ромадзі назва
    poster_url TEXT,                         -- постер
    hikka_url TEXT,                          -- лінк на Hikka (якщо є)
    hikka_slug VARCHAR(255),                 -- slug Hikka
    status VARCHAR(50) NOT NULL DEFAULT 'pending', -- 'pending', 'processed', 'ignored'
    is_in_legacy_json BOOLEAN NOT NULL DEFAULT FALSE,
    is_live_on_site BOOLEAN NOT NULL DEFAULT TRUE,
    last_seen_on_site TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    matched_anime_id BIGINT REFERENCES anime_titles(id) ON DELETE SET NULL,
    matched_release_id BIGINT REFERENCES anime_releases(id) ON DELETE SET NULL,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    last_checked_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_ext_agg_site_status ON external_aggregated_titles(site, status);
CREATE INDEX IF NOT EXISTS idx_ext_agg_external_id ON external_aggregated_titles(site, external_id);
CREATE INDEX IF NOT EXISTS idx_ext_agg_is_live ON external_aggregated_titles(site, is_live_on_site);
CREATE INDEX IF NOT EXISTS idx_ext_agg_clean_title_trgm ON external_aggregated_titles USING gin (clean_title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_ext_agg_lower_clean_title ON external_aggregated_titles(lower(clean_title));
CREATE INDEX IF NOT EXISTS idx_ext_agg_lower_romaji_title ON external_aggregated_titles(lower(romaji_title));
CREATE INDEX IF NOT EXISTS idx_anime_titles_lower_title ON anime_titles(lower(title));
CREATE INDEX IF NOT EXISTS idx_anime_titles_lower_romaji ON anime_titles(lower(romaji));


