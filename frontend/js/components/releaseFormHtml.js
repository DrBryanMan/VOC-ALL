/**
 * Release Form HTML Templates
 * Generates markup for release form tabs: General info, Participants, and Relations.
 */

import {
  getNotionReleaseStatusItem,
  QUICK_RELEASE_STATUSES,
} from '../helpers/metaOptions.js';
import { escapeAttr } from '../helpers/formUtils.js';

/**
 * Generates the HTML string for Tab 2: Teams, Voice actors, Translators.
 */
export function renderReleaseParticipantsHtml(data = {}, options = { prefix: 'rel' }) {
  const p = options.prefix || 'rel';

  return `
    <!-- Teams Section -->
    <div class="form-section">
      <div class="form-section-title">
        <i class="bi bi-people"></i>
        <span>Команди озвучення / перекладу</span>
      </div>

      <div class="form-group">
        <div class="searchable-picker" id="${p}TeamPicker">
          <div id="${p}SelectedTeamsBox" class="picker-chip-container" style="margin-bottom: 8px;"></div>
          <div class="picker-input-wrapper">
            <input type="text" id="${p}TeamSearchInput" class="ui-input" placeholder="Пошук команди для додавання...">
            <div id="${p}TeamDropdown" class="picker-dropdown is-hidden"></div>
          </div>
        </div>
      </div>
    </div>

    <!-- Voice Participants Section -->
    <div class="form-section">
      <div class="form-section-title form-section-title-split">
        <span class="form-section-title-group">
          <i class="bi bi-mic"></i>
          <span>Актори озвучення (Дабери)</span>
        </span>
        <button type="button" class="ui-btn small secondary batch-people-trigger-btn" id="${p}VoiceBatchBtn" title="Пакетне додавання зі списку">
          <i class="bi bi-list-check"></i>
          <span>Пакетно</span>
        </button>
      </div>

      <div class="form-group">
        <div class="searchable-picker" id="${p}VoicePicker">
          <div id="${p}SelectedVoiceBox" class="picker-chip-container" style="margin-bottom: 8px;"></div>
          <div class="picker-input-wrapper">
            <input type="text" id="${p}VoiceSearchInput" class="ui-input" placeholder="Пошук людини за псевдонімом або ім'ям...">
            <div id="${p}VoiceDropdown" class="picker-dropdown is-hidden"></div>
          </div>
          <div class="recent-people-strip" id="${p}VoiceRecentStrip">
            <span class="recent-people-label"><i class="bi bi-clock-history"></i> Останні додані:</span>
            <div class="recent-people-chips" id="${p}VoiceRecentChips">
              <span class="recent-people-loading"><i class="bi bi-arrow-repeat spin"></i> Завантаження...</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Translate Participants Section -->
    <div class="form-section">
      <div class="form-section-title form-section-title-split">
        <span class="form-section-title-group">
          <i class="bi bi-translate"></i>
          <span>Перекладачі</span>
        </span>
        <button type="button" class="ui-btn small secondary batch-people-trigger-btn" id="${p}TranslateBatchBtn" title="Пакетне додавання зі списку">
          <i class="bi bi-list-check"></i>
          <span>Пакетно</span>
        </button>
      </div>

      <div class="form-group">
        <div class="searchable-picker" id="${p}TranslatePicker">
          <div id="${p}SelectedTranslateBox" class="picker-chip-container" style="margin-bottom: 8px;"></div>
          <div class="picker-input-wrapper">
            <input type="text" id="${p}TranslateSearchInput" class="ui-input" placeholder="Пошук перекладача за псевдонімом або ім'ям...">
            <div id="${p}TranslateDropdown" class="picker-dropdown is-hidden"></div>
          </div>
          <div class="recent-people-strip" id="${p}TranslateRecentStrip">
            <span class="recent-people-label"><i class="bi bi-clock-history"></i> Останні додані:</span>
            <div class="recent-people-chips" id="${p}TranslateRecentChips">
              <span class="recent-people-loading"><i class="bi bi-arrow-repeat spin"></i> Завантаження...</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Other Participants & Custom Roles Section -->
    <div class="form-section" id="${p}OtherParticipantsSection">
      <div class="form-section-title">
        <span class="form-section-title-group">
          <i class="bi bi-sliders"></i>
          <span>Спеціальні ролі та інші учасники</span>
        </span>
      </div>
      <p class="form-section-hint">
        Звукорежисери, таймери, редактори, монтажери, вокалісти тощо. Оберіть популярну роль зі словника або введіть власну для цього релізу.
      </p>

      <div class="form-group" style="margin-bottom: 10px;">
        <label class="form-label form-sub-label">Швидкий вибір ролі зі словника:</label>
        <div class="other-roles-presets-strip" id="${p}OtherRolesPresetsStrip"></div>
      </div>

      <div class="other-role-add-card">
        <div class="other-role-add-row">
          <div class="other-role-field-wrap">
            <label class="form-label">Роль / Посада:</label>
            <input type="text" id="${p}OtherRoleInput" class="ui-input" placeholder="Оберіть або введіть..." list="${p}OtherRolesDatalist">
            <datalist id="${p}OtherRolesDatalist"></datalist>
          </div>

          <div class="searchable-picker other-person-field-wrap" id="${p}OtherPersonPicker">
            <label class="form-label">Людина (учасник):</label>
            <div class="picker-input-wrapper">
              <input type="text" id="${p}OtherPersonSearchInput" class="ui-input" placeholder="Пошук людини за ім'ям...">
              <div id="${p}OtherPersonDropdown" class="picker-dropdown is-hidden"></div>
            </div>
          </div>

          <div class="other-extra-field-wrap">
            <label class="form-label">Дод. інфо (опція):</label>
            <input type="text" id="${p}OtherExtraInfoInput" class="ui-input" placeholder="напр. 1-6 або примітка">
          </div>

          <div class="other-guest-field-wrap">
            <label class="form-label">Гостьова команда (опція):</label>
            <select id="${p}OtherGuestTeamSelect" class="ui-input">
              <option value="">Основна команда</option>
            </select>
          </div>

          <div class="other-add-btn-wrap">
            <button type="button" class="ui-btn secondary" id="${p}AddOtherPersonBtn">
              <i class="bi bi-person-plus-fill"></i>
              <span>Додати</span>
            </button>
          </div>
        </div>
      </div>

      <div class="form-group" style="margin-top: 14px;">
        <label class="form-label form-sub-label">Призначені учасники зі спеціальними ролями:</label>
        <div id="${p}SelectedOtherPeopleBox" class="picker-chip-container other-roles-chips-container"></div>
      </div>
    </div>
  `;
}

/**
 * Generates the HTML string for Tab 3: Relations (Subtitles/Dubbed & Absorption/Restoration).
 */
export function renderReleaseRelationsHtml(data = {}, options = { prefix: 'rel' }) {
  const p = options.prefix || 'rel';

  return `
    <!-- Section 1: Subtitles / Dubbed relation -->
    <div class="form-section">
      <div class="form-section-title">
        <i class="bi bi-badge-cc"></i>
        <span>Озвучення та субтитри (Зв'язок релізів)</span>
      </div>
      <p class="form-section-hint">
        Пов'язує цей реліз із відповідною роздачею субтитрів або озвучки.
      </p>

      <div class="form-group">
        <div id="${p}SubtitlesReleaseBox" class="picker-chip-container" style="margin-bottom: 8px;"></div>
        <div class="picker-input-wrapper">
          <input type="text" id="${p}SubtitlesReleaseSearchInput" class="ui-input" placeholder="Пошук релізу для зв'язку (за назвою або ID)...">
          <div id="${p}SubtitlesReleaseDropdown" class="picker-dropdown is-hidden"></div>
        </div>
      </div>
    </div>

    <!-- Section 2: Absorbed & Restored (Поглинання та відновлення) -->
    <div class="form-section">
      <div class="form-section-title">
        <i class="bi bi-arrow-repeat"></i>
        <span>Поглинання та відновлення роздач</span>
      </div>
      <p class="form-section-hint">
        Вкажіть, чи замінює цей реліз інші (закинуті/втрачені) роздачі, або ж чи сам він був поглинутий новішим релізом.
      </p>

      <!-- Role Segmented Control -->
      <div class="segmented-control release-relations-segmented" id="${p}AbsorptionSegmentedControl">
        <button type="button" class="segmented-btn active" data-role="none">
          <i class="bi bi-slash-circle"></i>
          <span>Звичайний реліз</span>
        </button>
        <button type="button" class="segmented-btn" data-role="absorbed">
          <i class="bi bi-box-arrow-in-down"></i>
          <span>Поглинув інші роздачі</span>
        </button>
        <button type="button" class="segmented-btn" data-role="restored">
          <i class="bi bi-arrow-up-right-circle"></i>
          <span>Поглинуто / Відновлено в іншому</span>
        </button>
      </div>

      <!-- Mode: Absorbed (This release absorbed other releases) -->
      <div id="${p}AbsorbedModePanel" class="absorption-mode-panel is-hidden">
        <div class="form-group link-type-group">
          <label class="form-label">Тип взаємодії з попередніми роздачами:</label>
          <div class="segmented-control link-type-segmented" id="${p}LinkTypeSegmentedControl">
            <button type="button" class="segmented-btn active" data-type="absorption" title="Серії попереднього релізу збережено / доозвучено нові">
              <i class="bi bi-box-arrow-in-down"></i>
              <span>Доозвучення</span>
            </button>
            <button type="button" class="segmented-btn" data-type="redub" title="Перші серії переозвучено заново з новим/зміненим складом">
              <i class="bi bi-arrow-repeat"></i>
              <span>Переозвучення</span>
            </button>
            <button type="button" class="segmented-btn" data-type="remaster" title="Той самий склад, але оновлено аудіо або репак роздачі">
              <i class="bi bi-stars"></i>
              <span>Ремастер</span>
            </button>
          </div>
          <p class="form-section-hint" id="${p}LinkTypeHint">
            <strong>Доозвучення:</strong> поточний реліз продовжив незавершений реліз, використавши раніше озвучені серії.
          </p>
        </div>

        <label class="form-label">Попередні роздачі, які увібрав або замінив цей реліз:</label>
        <div id="${p}AbsorbedReleasesBox" class="picker-chip-container" style="margin-bottom: 8px;"></div>
        <div class="picker-input-wrapper">
          <input type="text" id="${p}AbsorbedSearchInput" class="ui-input" placeholder="Пошук релізу для додавання до поглинутих...">
          <div id="${p}AbsorbedDropdown" class="picker-dropdown is-hidden"></div>
        </div>
      </div>

      <!-- Mode: Restored (This release was absorbed by another release) -->
      <div id="${p}RestoredModePanel" class="absorption-mode-panel is-hidden">
        <label class="ui-label">Новий реліз, який замінив / відновив цей реліз (Відновлено в):</label>
        <div id="${p}RestoredReleaseBox" class="picker-chip-container" style="margin-bottom: 8px;"></div>
        <div class="picker-input-wrapper">
          <input type="text" id="${p}RestoredSearchInput" class="ui-input" placeholder="Пошук актуального релізу, який поглинув цей...">
          <div id="${p}RestoredDropdown" class="picker-dropdown is-hidden"></div>
        </div>
      </div>
    </div>
  `;
}

/**
 * Generates the HTML string for the release form fields.
 */
export function renderReleaseFormHtml(data = {}, options = { prefix: 'rel', isModal: false }) {
  const p = options.prefix || 'rel';
  const isModal = Boolean(options.isModal);
  const isCreate = !data.id;
  const titleEpisodes = data.anime_title?.episodes
    || (Array.isArray(data.anime_titles) && data.anime_titles[0]?.episodes)
    || '';
  const isSingleEpisode = String(titleEpisodes || data.episodes || '').trim() === '1';

  let statusVal = data.status || 'В процесі';
  if (isCreate && isSingleEpisode && (!data.status || data.status === 'В процесі')) {
    statusVal = 'Завершено';
  }
  const statusItem = getNotionReleaseStatusItem(statusVal);
  const episodesVal = data.episodes || (isCreate && isSingleEpisode ? '1' : '');
  const episodesSubVal = data.episodes_sub || '';

  const dubInfoStr = Array.isArray(data.dub_info)
    ? data.dub_info.join(', ')
    : (data.dub_info || '');

  const subInfoStr = Array.isArray(data.sub_info)
    ? data.sub_info.join(', ')
    : (data.sub_info || '');

  return `
    <div class="form-section">
      <div class="form-section-title">
        <i class="bi bi-film"></i>
        <span>Прив'язка до тайтлу</span>
      </div>

      <div class="form-group">
        <label class="form-label">Прив'язані аніме-тайтли<span class="form-label-required">*</span></label>
        <div class="searchable-picker" id="${p}TitlePicker">
          <div id="${p}SelectedTitleBox" class="picker-chip-container" style="display:none; margin-bottom: 8px;"></div>
          <div class="picker-input-wrapper">
            <input type="text" id="${p}TitleSearchInput" class="ui-input" placeholder="Пошук тайтлу для додавання (можна обрати декілька)...">
            <div id="${p}TitleDropdown" class="picker-dropdown is-hidden"></div>
          </div>
        </div>
      </div>
    </div>

    <!-- Release Poster Section -->
    <div class="form-section" id="${p}PosterSection">
      <div class="form-section-title">
        <i class="bi bi-image"></i>
        <span>Постер релізу</span>
      </div>

      <div class="release-form-poster-row">
        <div class="release-form-poster-preview-wrap">
          <img id="${p}PosterPreviewImg" class="release-form-poster-preview" src="" alt="Постер релізу" style="display:none;">
          <div id="${p}PosterPlaceholder" class="release-form-poster-placeholder">
            <i class="bi bi-card-image"></i>
            <span>Немає постера</span>
          </div>
        </div>
        <div class="release-form-poster-controls">
          <div class="release-form-poster-status" id="${p}PosterStatusBadge">
            <span class="ui-badge blue" id="${p}PosterStatusPill">Постер тайтлу (за замовчуванням)</span>
          </div>
          <p class="release-form-poster-hint" id="${p}PosterHint">
            За замовчуванням для релізу відображається постер тайтлу. Ви можете обрати власний постер з колекції постерів тайтлу.
          </p>
          <div class="release-form-poster-btns">
            <button type="button" class="ui-btn secondary small" id="${p}ChoosePosterBtn" title="Обрати постер з постерів тайтлу">
              <i class="bi bi-images"></i>
              <span>Обрати з постерів тайтлу</span>
            </button>
            <button type="button" class="ui-btn secondary small" id="${p}UploadPosterBtn" title="Завантажити новий локалізований постер для цього релізу">
              <i class="bi bi-cloud-arrow-up"></i>
              <span>Завантажити новий</span>
            </button>
            <button type="button" class="ui-btn secondary small" id="${p}SetReleaseMainPosterBtn" title="Зробити цей постер фолбек-основним для тайтлу" style="display:none;">
              <i class="bi bi-star"></i>
              <span>Фолбек тайтлу</span>
            </button>
            <button type="button" class="ui-btn text-danger small" id="${p}ResetPosterBtn" title="Скинути до дефолтного постера тайтлу" style="display:none;">
              <i class="bi bi-arrow-counterclockwise"></i>
              <span>Скинути до дефолтного</span>
            </button>
          </div>
          <input type="hidden" id="${p}PosterInput" value="${escapeAttr(data.poster || '')}">
          <input type="hidden" id="${p}PosterIdInput" value="">
        </div>
      </div>
    </div>

    <div class="form-section">
      <div class="form-section-title">
        <i class="bi bi-card-heading"></i>
        <span>Основні відомості релізу</span>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="${p}Title">Назва релізу<span class="form-label-required">*</span></label>
          <input type="text" id="${p}Title" class="ui-input" required value="${escapeAttr(data.title || '')}" placeholder="Наприклад: Проводжальниця Фрірен [DVO]">
        </div>
        <div class="form-group">
          <label class="form-label" for="${p}StatusTrigger">Статус релізу</label>
          <div class="notion-status-picker" id="${p}NotionStatusPicker">
            <button type="button" class="notion-status-trigger" id="${p}StatusTrigger" aria-haspopup="listbox" aria-expanded="false">
              <span class="notion-status-pill notion-color-${statusItem.color}" id="${p}StatusPill">
                <span class="notion-status-dot"></span>
                <span id="${p}StatusLabel">${escapeAttr(statusItem.label)}</span>
              </span>
              <i class="bi bi-chevron-down"></i>
            </button>
            <div class="notion-status-dropdown is-hidden" id="${p}StatusDropdown" role="listbox"></div>
          </div>
          <div class="quick-status-bar" id="${p}QuickStatusBar" role="toolbar" focusgroup="toolbar wrap" aria-label="Швидкий вибір статусу" aria-controls="${p}StatusTrigger">
            ${QUICK_RELEASE_STATUSES.map(q => {
              const isSelected = q.value.toLowerCase() === (statusItem.value || '').toLowerCase();
              return `
                <button type="button" class="quick-status-btn quick-status-${q.variant}" data-status="${escapeAttr(q.value)}" aria-label="${escapeAttr(q.label)}" aria-pressed="${isSelected ? 'true' : 'false'}" title="${escapeAttr(q.label)}">
                  <i class="bi ${q.icon}" aria-hidden="true"></i>
                </button>
              `;
            }).join('')}
          </div>
          <input type="hidden" id="${p}Status" value="${escapeAttr(statusItem.value)}">
        </div>
      </div>

      <!-- Release Versioning Row -->
      <div class="form-row release-version-row">
        <div class="form-group">
          <label class="form-label" for="${p}VersionName">
            <span>Назва версії</span>
            <span class="form-label-hint">(напр. v1 (старий склад), v2 (переозвучення), Ремастер)</span>
          </label>
          <input type="text" id="${p}VersionName" class="ui-input" value="${escapeAttr(data.version_name || '')}" placeholder="Залиште порожнім, якщо версія єдина">
        </div>
        <div class="form-group release-primary-checkbox-group">
          <label class="checkbox-container" title="Якщо вимкнено — цей реліз вважається архівним/попереднім і не дублюється на передньому плані каталогу">
            <input type="checkbox" id="${p}IsPrimaryVersion" ${data.is_primary_version !== false ? 'checked' : ''}>
            <span class="checkbox-custom"></span>
            <span class="checkbox-label">Основна (актуальна) версія</span>
          </label>
        </div>
      </div>

      ${!isModal ? `
      <!-- Teams Picker (displayed directly when not in a tabbed modal) -->
      <div class="form-group">
        <label class="form-label">Команди озвучення / перекладу</label>
        <div class="searchable-picker" id="${p}TeamPicker">
          <div id="${p}SelectedTeamsBox" class="picker-chip-container" style="margin-bottom: 8px;"></div>
          <div class="picker-input-wrapper">
            <input type="text" id="${p}TeamSearchInput" class="ui-input" placeholder="Пошук команди для додавання...">
            <div id="${p}TeamDropdown" class="picker-dropdown is-hidden"></div>
          </div>
        </div>
      </div>
      ` : ''}

      <div class="form-row three-col">
        <div class="form-group">
          <label class="form-label" for="${p}Episodes">Озвучено серій (епізоди)</label>
          <div class="episodes-input-container">
            <input type="text" id="${p}Episodes" class="ui-input" value="${escapeAttr(episodesVal)}" placeholder="Наприклад: 12">
            <div class="episodes-input-actions">
              <button type="button" class="episodes-quick-increment-btn mono-num" id="${p}IncrementEpisodesBtn" title="Додати +1 серію" aria-label="Додати +1 озвучену серію">+1</button>
              <button type="button" class="episodes-quick-apply-btn" id="${p}ApplyEpisodesBtn" title="Підставити кількість з тайтлу" style="${titleEpisodes ? '' : 'display:none;'}">
                <i class="bi bi-arrow-down-left"></i>
              </button>
            </div>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="${p}EpisodesSub">Субтитровано серій</label>
          <div class="episodes-input-container">
            <input type="text" id="${p}EpisodesSub" class="ui-input" value="${escapeAttr(data.episodes_sub || '')}" placeholder="Наприклад: 12">
            <div class="episodes-input-actions">
              <button type="button" class="episodes-quick-increment-btn mono-num" id="${p}IncrementEpisodesSubBtn" title="Додати +1 серію субтитрів" aria-label="Додати +1 субтитровану серію">+1</button>
              <button type="button" class="episodes-quick-apply-btn" id="${p}ApplyEpisodesSubBtn" title="Підставити кількість з тайтлу" style="${titleEpisodes ? '' : 'display:none;'}">
                <i class="bi bi-arrow-down-left"></i>
              </button>
            </div>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="${p}TitleEpisodesRollup">
            <i class="bi bi-collection-play" style="font-size: 13px;"></i>
            <span>Загально у тайтлі (роллап)</span>
          </label>
          <div class="rollup-badge-container" id="${p}TitleEpisodesRollupBox" title="Кількість епізодів з прив'язаного аніме-тайтлу">
            <div class="rollup-badge-content">
              <i class="bi bi-film"></i>
              <span class="mono-num rollup-badge-num" id="${p}TitleEpisodesRollupVal">${escapeAttr(titleEpisodes || '—')}</span>
              <span class="rollup-badge-unit" id="${p}TitleEpisodesRollupUnit">${titleEpisodes ? 'серій' : ''}</span>
            </div>
            <button type="button" class="ui-btn small secondary rollup-apply-btn" id="${p}RollupApplyAllBtn" title="Заповнити поля епізодів значенням з тайтлу" style="${titleEpisodes ? '' : 'display:none;'}">
              <i class="bi bi-arrow-down-left"></i>
              <span>Застосувати</span>
            </button>
          </div>
        </div>
      </div>

      <div class="form-row" style="align-items: flex-start;">
        <div class="form-group">
          <label class="form-label"><i class="bi bi-mic" style="margin-right: 4px;"></i>Тип озвучення</label>
          <div id="${p}AutoVoiceCountBadge" class="auto-voice-badge"></div>
          <div class="chips-preset-wrapper">
            <div id="${p}DubInfoPresetsStrip" class="chips-preset-strip"></div>
          </div>
          <div class="chips-custom-add-row">
            <input type="text" id="${p}CustomDubInfoInput" class="ui-input" placeholder="Додати інший тип озвучення...">
            <button type="button" id="${p}AddCustomDubInfoBtn" class="ui-btn small" title="Додати тип озвучення">
              <i class="bi bi-plus-lg"></i>
            </button>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label"><i class="bi bi-chat-left-text" style="margin-right: 4px;"></i>Тип субтитрів</label>
          <div class="chips-preset-wrapper">
            <div id="${p}SubInfoPresetsStrip" class="chips-preset-strip"></div>
          </div>
          <div class="chips-custom-add-row">
            <input type="text" id="${p}CustomSubInfoInput" class="ui-input" placeholder="Додати інший тип субтитрів...">
            <button type="button" id="${p}AddCustomSubInfoBtn" class="ui-btn small" title="Додати тип субтитрів">
              <i class="bi bi-plus-lg"></i>
            </button>
          </div>
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="${p}StartDate">
            <span>Дата початку</span>
            <span class="form-label-actions">
              <button type="button" class="form-label-quick-btn" id="${p}StartDateQuickToday" title="Встановити поточну дату (${new Date().getFullYear()})">Сьогодні</button>
            </span>
          </label>
          <input type="date" id="${p}StartDate" class="ui-input" value="${escapeAttr((data.start_date || '').slice(0, 10))}">
        </div>
        <div class="form-group">
          <label class="form-label" for="${p}EndDate">
            <span>Дата завершення</span>
            <span class="form-label-actions">
              <button type="button" class="form-label-quick-btn" id="${p}EndDateQuickToday" title="Встановити поточну дату (${new Date().getFullYear()})">Сьогодні</button>
            </span>
          </label>
          <input type="date" id="${p}EndDate" class="ui-input" value="${escapeAttr((data.end_date || '').slice(0, 10))}">
        </div>
        <div class="form-group ${(statusItem.value || '').toLowerCase().trim() === 'закинуто' ? '' : 'is-hidden'}" id="${p}DroppedDateGroup">
          <label class="form-label" for="${p}DroppedDate">
            <span>Коли закинуто <span class="form-label-hint">(1-ше число, якщо день невідомий)</span></span>
            <span class="form-label-actions">
              <button type="button" class="form-label-quick-btn" id="${p}DroppedDateQuickToday" title="Встановити поточну дату (${new Date().getFullYear()})">Сьогодні</button>
            </span>
          </label>
          <input type="date" id="${p}DroppedDate" class="ui-input" value="${escapeAttr((data.dropped_date || '').slice(0, 10))}" title="Коли реліз закинуто (вкажіть 1-ше число місяця, якщо точний день невідомий)">
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="${p}Sitelink">Сайт релізу / Команди</label>
          <input type="url" id="${p}Sitelink" class="ui-input" value="${escapeAttr(data.sitelink || '')}" placeholder="https://...">
        </div>
        <div class="form-group">
          <label class="form-label" for="${p}Fexlink">Посилання FEX.NET / Толока</label>
          <input type="url" id="${p}Fexlink" class="ui-input" value="${escapeAttr(data.fexlink || '')}" placeholder="https://...">
        </div>
      </div>
    </div>

    <!-- Online Watch Platforms Section -->
    <div class="form-section">
      <div class="form-section-title">
        <i class="bi bi-play-circle-fill"></i>
        <span>Онлайн-джерела (Де дивитися)</span>
      </div>
      <div class="form-group">
        <div class="chips-preset-wrapper">
          <label class="chips-preset-label">Популярні платформи (клікніть для вибору):</label>
          <div id="${p}WatchPresetsStrip" class="chips-preset-strip"></div>
        </div>
        <div class="custom-platform-add-block">
          <label class="chips-preset-label">Додати іншу платформу:</label>
          <div class="custom-platform-inputs">
            <input type="text" id="${p}CustomWatchInput" class="ui-input custom-watch-input" placeholder="Назва платформи...">
            <div class="platform-color-picker" id="${p}CustomWatchColorPicker" title="Обрати колір платформи">
              <span class="color-swatch-dot color-blue" data-color="blue" title="Синій"></span>
              <span class="color-swatch-dot color-green" data-color="green" title="Зелений"></span>
              <span class="color-swatch-dot color-yellow" data-color="yellow" title="Жовтий"></span>
              <span class="color-swatch-dot color-purple is-active" data-color="purple" title="Фіолетовий"></span>
              <span class="color-swatch-dot color-pink" data-color="pink" title="Рожевий"></span>
              <span class="color-swatch-dot color-gray" data-color="gray" title="Сірий"></span>
              <span class="color-swatch-dot color-red" data-color="red" title="Червоний"></span>
            </div>
            <button type="button" id="${p}AddCustomWatchBtn" class="ui-btn small" style="white-space:nowrap;">
              <i class="bi bi-plus-lg"></i> Додати
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Dynamic Torrents Section -->
    <div class="form-section">
      <div class="form-section-title form-section-title-split">
        <span><i class="bi bi-download"></i> Торент-посилання</span>
        <button type="button" id="${p}AddTorrentBtn" class="ui-btn small" title="Додати торент-роздачу">
          <i class="bi bi-plus-lg"></i> Додати торент
        </button>
      </div>
      <div id="${p}TorrentsContainer" class="dynamic-rows-container"></div>
    </div>
  `;
}

