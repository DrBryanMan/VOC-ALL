/**
 * Theme Switcher (Light/Dark mode)
 */

const THEME_STORAGE_KEY = 'voc_all_theme';

export function initTheme() {
  const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
  const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const initialTheme = savedTheme || (systemPrefersDark ? 'dark' : 'light');

  setTheme(initialTheme);

  const themeBtn = document.getElementById('themeSwitchBtn');
  if (themeBtn) {
    themeBtn.addEventListener('click', toggleTheme);
  }

  const mobileThemeBtn = document.getElementById('mobileThemeSwitchBtn');
  if (mobileThemeBtn) {
    mobileThemeBtn.addEventListener('click', toggleTheme);
  }

  // Listen for system theme changes if user hasn't explicitly set preference
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    if (!localStorage.getItem(THEME_STORAGE_KEY)) {
      setTheme(e.matches ? 'dark' : 'light');
    }
  });
}

export function setTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(THEME_STORAGE_KEY, theme);

  const themeBtn = document.getElementById('themeSwitchBtn');
  if (themeBtn) {
    themeBtn.innerHTML = theme === 'dark' 
      ? '<i class="bi bi-sun"></i>' 
      : '<i class="bi bi-moon-stars"></i>';
    themeBtn.setAttribute('title', theme === 'dark' ? 'Увімкнути світлу тему' : 'Увімкнути темну тему');
  }

  const mobileThemeBtn = document.getElementById('mobileThemeSwitchBtn');
  if (mobileThemeBtn) {
    const icon = mobileThemeBtn.querySelector('.mobile-nav-link-icon i');
    if (icon) {
      icon.className = theme === 'dark' ? 'bi bi-sun' : 'bi bi-moon-stars';
    }
    const desc = document.getElementById('mobileThemeDesc');
    if (desc) {
      desc.textContent = theme === 'dark' ? 'Увімкнути світлу тему' : 'Увімкнути темну тему';
    }
  }
}

export function toggleTheme() {
  const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
  const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
  setTheme(newTheme);
}
