/**
 * Admin Module: Text Processing / Nickname Cleaner Tool
 * Modern ECMAScript module.
 */

import { extractNicknamesArray, extractNicknames } from '../../helpers/nicknameCleaner.js';
import { escapeHtml } from '../../helpers/html.js';

export function renderTextCleanerTab(container, { showAlert } = {}) {
  container.innerHTML = `
    <div class="admin-section-header">
      <h2 class="admin-section-title">Обробка тексту: вилучення нікнеймів</h2>
      <p class="admin-section-desc">Інструмент для автоматичного вилучення чистих унікальних нікнеймів із сирого тексту: титрів, дописів Telegram, переліків ролей з емодзі, markdown-посилань тощо.</p>
    </div>

    <div class="cleaner-workspace-grid">
      <!-- Input Card -->
      <div class="cleaner-card">
        <div class="cleaner-card-header">
          <div class="cleaner-card-title-box">
            <i class="bi bi-file-text-fill"></i>
            <h3 class="cleaner-card-title">Вхідний текст</h3>
          </div>
          <div class="cleaner-card-header-actions">
            <button type="button" class="btn small secondary" id="cleanerSample1Btn" title="Вставити приклад з markdown-посиланнями">
              <i class="bi bi-link-45deg"></i>
              <span>Приклад 1</span>
            </button>
            <button type="button" class="btn small secondary" id="cleanerSample2Btn" title="Вставити приклад з персонажами та емодзі">
              <i class="bi bi-emoji-smile"></i>
              <span>Приклад 2</span>
            </button>
            <button type="button" class="btn small secondary" id="cleanerClearInputBtn" title="Очистити поле вводу">
              <i class="bi bi-trash3"></i>
              <span>Очистити</span>
            </button>
          </div>
        </div>

        <div class="cleaner-card-body">
          <textarea
            id="cleanerInputArea"
            class="cleaner-textarea"
            placeholder="Вставте сирий текст тут...&#10;&#10;Наприклад:&#10;Котик, Куся, [Lomaev,](http://t.me/melvoice) Keten&#10;&#10;або:&#10;😶Ферн - [LinLin](https://t.me/meinkeller)&#10;🤪Штарк - [matvii_orchestra](https://t.me/matviimaycry)&#10;🙂Гіммель - Con_Artist"
            rows="10"
            spellcheck="false"
          ></textarea>
        </div>

        <div class="cleaner-card-footer">
          <label class="cleaner-toggle-label">
            <input type="checkbox" id="cleanerLiveToggle" checked />
            <span>Оновлювати автоматично під час вводу</span>
          </label>
          <button type="button" class="btn primary" id="cleanerProcessBtn">
            <i class="bi bi-stars"></i>
            <span>Обробити текст</span>
          </button>
        </div>
      </div>

      <!-- Output Card -->
      <div class="cleaner-card">
        <div class="cleaner-card-header">
          <div class="cleaner-card-title-box">
            <i class="bi bi-check-circle-fill"></i>
            <h3 class="cleaner-card-title">Результат (лише унікальні ніки)</h3>
          </div>
          <div class="cleaner-card-header-actions">
            <span class="cleaner-count-badge">
              Знайдено: <strong id="cleanerCountDisplay" class="mono-num">0</strong>
            </span>
            <button type="button" class="btn small primary" id="cleanerCopyBtn" title="Копіювати результат у буфер обміну">
              <i class="bi bi-clipboard"></i>
              <span id="cleanerCopyBtnText">Копіювати</span>
            </button>
          </div>
        </div>

        <div class="cleaner-card-body">
          <textarea
            id="cleanerOutputArea"
            class="cleaner-textarea cleaner-output-textarea"
            placeholder="Очищений рядок з ніками з'явиться тут через кому..."
            rows="6"
            readonly
            spellcheck="false"
          ></textarea>

          <div class="cleaner-chips-section" id="cleanerChipsSection" style="display: none;">
            <div class="cleaner-chips-header">
              <span class="cleaner-chips-title">Список учасників по окремо (клікніть для копіювання):</span>
            </div>
            <div class="cleaner-chips-wrap" id="cleanerChipsWrap"></div>
          </div>
        </div>

        <div class="cleaner-card-footer">
          <div class="cleaner-footer-hint">
            <i class="bi bi-info-circle"></i>
            <span>Повтори видалено без урахування регістру, посилання, ролі та емодзі відфільтровано.</span>
          </div>
          <div class="cleaner-footer-actions">
            <button type="button" class="btn small secondary" id="cleanerCopyListBtn" title="Копіювати кожен нікнейм з нового рядка">
              <i class="bi bi-list-ul"></i>
              <span>Копіювати списком</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  // DOM Elements
  const inputEl = container.querySelector('#cleanerInputArea');
  const outputEl = container.querySelector('#cleanerOutputArea');
  const countEl = container.querySelector('#cleanerCountDisplay');
  const liveToggle = container.querySelector('#cleanerLiveToggle');
  const processBtn = container.querySelector('#cleanerProcessBtn');
  const copyBtn = container.querySelector('#cleanerCopyBtn');
  const copyBtnText = container.querySelector('#cleanerCopyBtnText');
  const copyListBtn = container.querySelector('#cleanerCopyListBtn');
  const clearInputBtn = container.querySelector('#cleanerClearInputBtn');
  const sample1Btn = container.querySelector('#cleanerSample1Btn');
  const sample2Btn = container.querySelector('#cleanerSample2Btn');
  const chipsSection = container.querySelector('#cleanerChipsSection');
  const chipsWrap = container.querySelector('#cleanerChipsWrap');

  let currentNicknames = [];

  function doProcess() {
    const raw = inputEl ? inputEl.value : '';
    currentNicknames = extractNicknamesArray(raw);
    const formatted = currentNicknames.join(', ');

    if (outputEl) {
      outputEl.value = formatted;
    }
    if (countEl) {
      countEl.textContent = String(currentNicknames.length);
    }

    renderChips(currentNicknames);
  }

  function renderChips(names) {
    if (!chipsSection || !chipsWrap) return;

    if (!names || names.length === 0) {
      chipsSection.style.display = 'none';
      chipsWrap.innerHTML = '';
      return;
    }

    chipsSection.style.display = 'block';
    chipsWrap.innerHTML = names.map((name) => `
      <button type="button" class="cleaner-chip" data-name="${escapeHtml(name)}" title="Клікніть, щоб скопіювати «${escapeHtml(name)}»">
        <span>${escapeHtml(name)}</span>
        <i class="bi bi-copy"></i>
      </button>
    `).join('');

    chipsWrap.querySelectorAll('.cleaner-chip').forEach((chipBtn) => {
      chipBtn.addEventListener('click', async () => {
        const nameToCopy = chipBtn.getAttribute('data-name');
        if (!nameToCopy) return;
        try {
          await navigator.clipboard.writeText(nameToCopy);
          chipBtn.classList.add('copied');
          const icon = chipBtn.querySelector('i');
          if (icon) icon.className = 'bi bi-check-lg';
          if (showAlert) {
            showAlert(`Нік «${nameToCopy}» скопійовано!`, 'success');
          }
          setTimeout(() => {
            chipBtn.classList.remove('copied');
            if (icon) icon.className = 'bi bi-copy';
          }, 1500);
        } catch (_) {
          if (showAlert) showAlert('Не вдалося скопіювати в буфер', 'danger');
        }
      });
    });
  }

  // Live input listener
  if (inputEl) {
    inputEl.addEventListener('input', () => {
      if (liveToggle && liveToggle.checked) {
        doProcess();
      }
    });
  }

  if (processBtn) {
    processBtn.addEventListener('click', () => {
      doProcess();
      if (showAlert) {
        if (currentNicknames.length > 0) {
          showAlert(`Оброблено! Знайдено ${currentNicknames.length} унікальних нікнеймів.`, 'success');
        } else {
          showAlert('Нікнеймів не знайдено або поле порожнє', 'info');
        }
      }
    });
  }

  // Copy comma-separated result
  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      const textToCopy = outputEl ? outputEl.value.trim() : '';
      if (!textToCopy) {
        if (showAlert) showAlert('Немає результату для копіювання', 'info');
        return;
      }

      try {
        await navigator.clipboard.writeText(textToCopy);
        const icon = copyBtn.querySelector('i');
        if (icon) icon.className = 'bi bi-check-lg';
        if (copyBtnText) copyBtnText.textContent = 'Скопійовано!';
        copyBtn.classList.add('copied-btn');

        if (showAlert) {
          showAlert(`Скопійовано ${currentNicknames.length} нікнеймів!`, 'success');
        }

        setTimeout(() => {
          if (icon) icon.className = 'bi bi-clipboard';
          if (copyBtnText) copyBtnText.textContent = 'Копіювати';
          copyBtn.classList.remove('copied-btn');
        }, 1800);
      } catch (_) {
        if (showAlert) showAlert('Не вдалося скопіювати текст', 'danger');
      }
    });
  }

  // Copy as newline-separated list
  if (copyListBtn) {
    copyListBtn.addEventListener('click', async () => {
      if (!currentNicknames || currentNicknames.length === 0) {
        if (showAlert) showAlert('Немає результату для копіювання', 'info');
        return;
      }
      const listText = currentNicknames.join('\n');
      try {
        await navigator.clipboard.writeText(listText);
        if (showAlert) {
          showAlert('Скопійовано списком (з нового рядка)!', 'success');
        }
      } catch (_) {
        if (showAlert) showAlert('Не вдалося скопіювати текст', 'danger');
      }
    });
  }

  // Clear Input
  if (clearInputBtn) {
    clearInputBtn.addEventListener('click', () => {
      if (inputEl) {
        inputEl.value = '';
        inputEl.focus();
      }
      doProcess();
    });
  }

  // Sample 1
  if (sample1Btn) {
    sample1Btn.addEventListener('click', () => {
      if (inputEl) {
        inputEl.value = 'Котик, Куся, [Lomaev,](http://t.me/melvoice) Keten';
        doProcess();
        inputEl.focus();
      }
    });
  }

  // Sample 2
  if (sample2Btn) {
    sample2Btn.addEventListener('click', () => {
      if (inputEl) {
        inputEl.value = `😶Ферн - [LinLin](https://t.me/meinkeller)\n🤪Штарк - [matvii_orchestra](https://t.me/matviimaycry)\n🙂Гіммель - Con_Artist`;
        doProcess();
        inputEl.focus();
      }
    });
  }

  // Select all on output click
  if (outputEl) {
    outputEl.addEventListener('click', () => {
      if (outputEl.value) {
        outputEl.select();
      }
    });
  }

  // Initial run in case of prefilled text
  doProcess();
}
