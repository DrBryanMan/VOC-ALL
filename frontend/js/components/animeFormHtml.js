/**
 * Anime Form HTML Generator
 * Generates markup for anime title metadata input fields.
 */

import { escapeAttr } from '../helpers/formUtils.js';
import {
  ANIME_FORMATS,
  ANIME_STATUSES,
  ANIME_SEASONS,
  ANIME_SOURCES,
  renderSelectOptions,
  normalizeAnimeFormat,
} from '../helpers/metaOptions.js';

export function renderAnimeFormHtml(data = {}, options = {}) {
  const isModal = Boolean(options.isModal);
  const formId = options.formId || 'animeCreateForm';
  const prefix = options.prefix || 'anime';

  // Normalize incoming values for selects
  const currentFormat = normalizeAnimeFormat(data.format) || '';
  
  let currentStatus = data.status || '';
  if (currentStatus === 'Завершено' || currentStatus === 'Вийшло') currentStatus = 'finished';
  else if (currentStatus === 'В процесі' || currentStatus === 'Виходить' || currentStatus === 'releasing') currentStatus = 'ongoing';
  else if (currentStatus === 'Анонс' || currentStatus === 'not_yet_released') currentStatus = 'announced';

  let currentSeason = (data.season || '').toLowerCase().trim();
  if (currentSeason.includes('літо') || currentSeason.includes('summer')) currentSeason = 'summer';
  else if (currentSeason.includes('весна') || currentSeason.includes('spring')) currentSeason = 'spring';
  else if (currentSeason.includes('зима') || currentSeason.includes('winter')) currentSeason = 'winter';
  else if (currentSeason.includes('осінь') || currentSeason.includes('fall') || currentSeason.includes('autumn')) currentSeason = 'fall';

  const currentSource = (data.source || '').toLowerCase().trim();

  return `
    <div class="form-row">
      <div class="form-group">
        <label class="form-label" for="${prefix}Title">Назва (Українською)<span class="form-label-required">*</span></label>
        <input type="text" id="${prefix}Title" class="ui-input" required placeholder="Наприклад: Проводжальниця Фрірен" value="${escapeAttr(data.title || '')}">
      </div>
      <div class="form-group">
        <label class="form-label" for="${prefix}Romaji">Ромаджі (оригінальна назва)</label>
        <input type="text" id="${prefix}Romaji" class="ui-input" placeholder="Наприклад: Sousou no Frieren" value="${escapeAttr(data.romaji || '')}">
      </div>
    </div>

    <div class="form-row three-col">
      <div class="form-group">
        <label class="form-label" for="${prefix}Format">Формат на ТБ</label>
        <select id="${prefix}Format" class="ui-select">
          ${renderSelectOptions(ANIME_FORMATS, currentFormat, 'Не вказано')}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label" for="${prefix}FormatCpr">Класифікація (CPR)</label>
        <input type="text" id="${prefix}FormatCpr" class="ui-input" placeholder="Movie, TV Series..." value="${escapeAttr(data.format_cpr || '')}">
      </div>
      <div class="form-group">
        <label class="form-label" for="${prefix}Year">Рік виходу</label>
        <input type="text" id="${prefix}Year" class="ui-input" placeholder="Наприклад: 2023" value="${escapeAttr(data.year || '')}">
      </div>
    </div>

    <div class="form-row three-col">
      <div class="form-group">
        <label class="form-label" for="${prefix}Status">Статус</label>
        <select id="${prefix}Status" class="ui-select">
          ${renderSelectOptions(ANIME_STATUSES, currentStatus, 'Не вказано')}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label" for="${prefix}Season">Сезон</label>
        <select id="${prefix}Season" class="ui-select">
          ${renderSelectOptions(ANIME_SEASONS, currentSeason, 'Не вказано')}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label" for="${prefix}Episodes">Кількість епізодів</label>
        <input type="text" id="${prefix}Episodes" class="ui-input" placeholder="Наприклад: 12" value="${escapeAttr(data.episodes || '')}">
      </div>
    </div>

    <div class="form-row">
      <div class="form-group">
        <label class="form-label" for="${prefix}Duration">Тривалість серії (хв)</label>
        <input type="number" id="${prefix}Duration" class="ui-input" placeholder="24" value="${escapeAttr(data.duration || '')}">
      </div>
      <div class="form-group">
        <label class="form-label" for="${prefix}Source">Першоджерело</label>
        <select id="${prefix}Source" class="ui-select">
          ${renderSelectOptions(ANIME_SOURCES, currentSource, 'Не вказано')}
        </select>
      </div>
    </div>

    <div class="form-group">
      <label class="form-label" for="${prefix}Genre">Жанри (через кому)</label>
      <input type="text" id="${prefix}Genre" class="ui-input" placeholder="Пригоди, Драма, Фентезі" value="${escapeAttr(data.genre || '')}">
    </div>

    <div class="form-group">
      <label class="form-label">Синоніми та альтернативні назви</label>
      <div id="${prefix}SynonymsTagContainer" class="tag-input-container"></div>
      <span class="form-hint">
        Введіть назву та натисніть Enter або кому, щоб додати
      </span>
    </div>

    <div class="form-row">
      <div class="form-group">
        <label class="form-label" for="${prefix}Poster">URL постера (Hikka)</label>
        <input type="url" id="${prefix}Poster" class="ui-input" placeholder="https://cdn.hikka.io/..." value="${escapeAttr(data.hikka_poster || '')}">
      </div>
      <div class="form-group">
        <label class="form-label" for="${prefix}Cover">URL обкладинки (Cover)</label>
        <input type="url" id="${prefix}Cover" class="ui-input" placeholder="https://..." value="${escapeAttr(data.cover || '')}">
      </div>
    </div>

    <div class="form-row three-col">
      <div class="form-group">
        <label class="form-label" for="${prefix}ScoreMal">Рейтинг MyAnimeList</label>
        <input type="number" step="0.01" id="${prefix}ScoreMal" class="ui-input" placeholder="8.50" value="${escapeAttr(data.score_mal || '')}">
      </div>
      <div class="form-group">
        <label class="form-label" for="${prefix}ScoreHikka">Рейтинг Hikka</label>
        <input type="number" step="0.01" id="${prefix}ScoreHikka" class="ui-input" placeholder="8.70" value="${escapeAttr(data.score_hikka || '')}">
      </div>
      <div class="form-group">
        <label class="form-label" for="${prefix}MalId">MyAnimeList ID</label>
        <input type="number" id="${prefix}MalId" class="ui-input" placeholder="52991" value="${escapeAttr(data.mal_id || '')}">
      </div>
    </div>

    <div class="form-row">
      <div class="form-group">
        <label class="form-label" for="${prefix}HikkaUrl">Hikka URL</label>
        <input type="url" id="${prefix}HikkaUrl" class="ui-input" placeholder="https://hikka.io/anime/..." value="${escapeAttr(data.hikka_url || '')}">
      </div>
      <div class="form-group">
        <label class="form-label" for="${prefix}Anitube">AniTube URL</label>
        <input type="url" id="${prefix}Anitube" class="ui-input" placeholder="https://anitube.in.ua/..." value="${escapeAttr(data.anitube || '')}">
      </div>
    </div>

    <div class="form-row three-col">
      <div class="form-group">
        <label class="form-label" for="${prefix}Uaserial">UASerials URL</label>
        <input type="url" id="${prefix}Uaserial" class="ui-input" placeholder="https://uaserials.pro/..." value="${escapeAttr(data.uaserial || '')}">
      </div>
      <div class="form-group">
        <label class="form-label" for="${prefix}Uakino">Uakino URL</label>
        <input type="url" id="${prefix}Uakino" class="ui-input" placeholder="https://uakino.club/..." value="${escapeAttr(data.uakino || '')}">
      </div>
      <div class="form-group">
        <label class="form-label" for="${prefix}Mikai">Mikai URL</label>
        <input type="url" id="${prefix}Mikai" class="ui-input" placeholder="https://mikai.me/..." value="${escapeAttr(data.mikai || '')}">
      </div>
    </div>

    <div class="form-group">
      <label class="form-label" for="${prefix}TgChannel">Telegram канал / чат</label>
      <input type="url" id="${prefix}TgChannel" class="ui-input" placeholder="https://t.me/..." value="${escapeAttr(data.tg_channel || '')}">
    </div>
  `;
}
