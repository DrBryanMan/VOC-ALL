/**
 * Admin Authentication & Session Management
 * Modern ECMAScript standard module.
 */

import { Api } from '../api.js';
import { isOfflineMode } from '../helpers/fallbackClient.js';

const TOKEN_KEY = 'voc_admin_token';
let authResolver = null;
let activeLoginApi = null;
let adminModalInstance = null;

export function getAdminToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAdminToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function clearAdminToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export function isAdminAuthenticated() {
  if (isOfflineMode()) return false;
  return Boolean(getAdminToken());
}

function getOrCreateAdminAuthModal() {
  if (adminModalInstance && document.body.contains(adminModalInstance)) {
    return adminModalInstance;
  }

  let modal = document.getElementById('adminAuthModal');
  if (modal) {
    adminModalInstance = modal;
    return modal;
  }

  modal = document.createElement('dialog');
  modal.id = 'adminAuthModal';
  modal.className = 'ui-dialog admin-auth-dialog';
  modal.innerHTML = `
    <div class="admin-auth-header">
      <div class="admin-auth-icon"><i class="bi bi-shield-lock-fill"></i></div>
      <h2 class="admin-auth-title">Доступ адміністратора</h2>
      <p class="admin-auth-desc">Введіть пароль для входу в панель керування</p>
    </div>
    <form id="adminAuthForm" class="admin-auth-form" method="dialog">
      <div class="admin-auth-field">
        <input type="password" id="adminPasswordInput" class="ui-input admin-password-input" placeholder="Пароль адміністратора..." autocomplete="current-password" required>
      </div>
      <div id="adminAuthError" class="admin-auth-error is-hidden"></div>
      <div class="admin-auth-actions">
        <button type="button" id="closeAdminAuthBtn" class="ui-btn">Скасувати</button>
        <button type="submit" id="submitAdminAuthBtn" class="ui-btn primary">Увійти</button>
      </div>
    </form>
  `;

  document.body.appendChild(modal);
  adminModalInstance = modal;

  const form = modal.querySelector('#adminAuthForm');
  const passwordInput = modal.querySelector('#adminPasswordInput');
  const errorBox = modal.querySelector('#adminAuthError');
  const closeBtn = modal.querySelector('#closeAdminAuthBtn');

  function closeModal(success = false) {
    modal.close();
    if (passwordInput) passwordInput.value = '';
    if (errorBox) {
      errorBox.textContent = '';
      errorBox.classList.add('is-hidden');
    }
    if (authResolver) {
      authResolver(success);
      authResolver = null;
    }
  }

  // Cancel button
  if (closeBtn) {
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      closeModal(false);
    });
  }

  // Backdrop click to cancel
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      closeModal(false);
    }
  });

  // Native cancel (Esc key)
  modal.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeModal(false);
  });

  // Submit password form
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = passwordInput?.value?.trim() || '';
    if (!password) return;

    const submitBtn = modal.querySelector('#submitAdminAuthBtn');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Перевірка...';
    }
    if (errorBox) {
      errorBox.textContent = '';
      errorBox.classList.add('is-hidden');
    }

    try {
      const loginFn = activeLoginApi || Api.adminLogin;
      const res = await loginFn(password);
      if (res && res.token) {
        setAdminToken(res.token);
        closeModal(true);
      } else {
        throw new Error('Не отримано токен авторизації');
      }
    } catch (err) {
      if (errorBox) {
        errorBox.textContent = err.message || 'Невірний пароль';
        errorBox.classList.remove('is-hidden');
      }
      if (passwordInput) {
        passwordInput.focus();
        passwordInput.select();
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Увійти';
      }
    }
  });

  return modal;
}

/**
 * Initializes dialog listeners or configures login function for the admin auth modal.
 * @param {Function} [loginApiCall] - async function(password) that calls API
 */
export function initAdminAuthModal(loginApiCall) {
  if (loginApiCall) {
    activeLoginApi = loginApiCall;
  }
}

/**
 * Prompts user for admin password via modal dialog.
 * Resolves with true if login successful, false if cancelled.
 */
export function promptAdminLogin() {
  const modal = getOrCreateAdminAuthModal();
  const passwordInput = modal.querySelector('#adminPasswordInput');
  const errorBox = modal.querySelector('#adminAuthError');

  if (errorBox) {
    errorBox.textContent = '';
    errorBox.classList.add('is-hidden');
  }
  if (passwordInput) {
    passwordInput.value = '';
  }

  return new Promise((resolve) => {
    authResolver = resolve;
    modal.showModal();
    if (passwordInput) {
      setTimeout(() => passwordInput.focus(), 50);
    }
  });
}
