/**
 * Main Application Bootstrap
 */

import { Router } from './router.js';
import { Api } from './api.js';
import { initTheme } from './components/theme.js';
import { initSearchModal, openSearchModal } from './components/searchModal.js';
import { isAdminAuthenticated, initAdminAuthModal, promptAdminLogin, clearAdminToken } from './components/adminAuth.js';
import { renderHomeView } from './views/homeView.js';
import { renderAnimeCatalogView } from './views/animeCatalogView.js';
import { renderReleasesCatalogView } from './views/releasesCatalogView.js';
import { renderTeamsCatalogView } from './views/teamsCatalogView.js';
import { renderPeopleCatalogView } from './views/peopleCatalogView.js';
import { renderAnimeDetailView } from './views/animeDetailView.js';
import { renderReleaseDetailView } from './views/releaseDetailView.js';
import { renderTeamDetailView } from './views/teamDetailView.js';
import { renderPersonDetailView } from './views/personDetailView.js';
import { renderUpdatesView } from './views/updatesView.js';
import { renderPostersCatalogView } from './views/postersCatalogView.js';
import { renderBookmarksView } from './views/bookmarksView.js';
import { renderAdminView } from './views/adminView.js';
import { initRandomModal, openRandomModal } from './components/randomModal.js';
import { initMonthEventsModal } from './components/monthEventsModal.js';
import { initQuickActions } from './components/quickViewModal.js';
import { initFallbackModal, openFallbackModal } from './components/fallbackModal.js';
import { getFallbackSnapshotDate, isOfflineMode, onOfflineModeChange, setOfflineMode, syncFallbackCache } from './helpers/fallbackClient.js';
import { APP_BASE_PATH, isStaticFallbackHost, withBase } from './helpers/basePath.js';
import { getBookmarksCount } from './helpers/bookmarksStore.js';

document.addEventListener('DOMContentLoaded', () => {
  const isStaticHost = isStaticFallbackHost();
  if (isStaticHost) {
    document.documentElement.classList.add('is-static-host');
  }

  // Initialize Theme, Global Search Modal, Admin Auth Modal, Feature Modals, and Fallback Modal
  initTheme();
  initSearchModal();
  initAdminAuthModal(Api.adminLogin);
  initRandomModal();
  initMonthEventsModal();
  initQuickActions();
  initFallbackModal();

  const footerFallbackBtn = document.getElementById('footerFallbackBtn');
  if (footerFallbackBtn) {
    footerFallbackBtn.addEventListener('click', () => openFallbackModal());
  }

  const footerModeBadge = document.getElementById('footerModeBadge');
  const footerModeText = document.getElementById('footerModeText');
  const footerSnapshotMeta = document.getElementById('footerSnapshotMeta');
  const footerSnapshotDate = document.getElementById('footerSnapshotDate');

  const formatSnapshotDate = (isoStr) => {
    if (!isoStr) return null;
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleString('uk-UA', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  let snapshotDateLoaded = false;
  const loadFooterSnapshotDate = async () => {
    if (snapshotDateLoaded || !footerSnapshotMeta || !footerSnapshotDate) return;
    snapshotDateLoaded = true;
    const rawDate = await getFallbackSnapshotDate();
    const formatted = formatSnapshotDate(rawDate);
    if (formatted) {
      footerSnapshotDate.textContent = formatted;
      footerSnapshotMeta.classList.remove('footer-hidden');
    } else {
      snapshotDateLoaded = false;
    }
  };

  const syncFooterModeBadge = (offline) => {
    const isOffline = Boolean(offline);
    document.documentElement.classList.toggle('is-offline-mode', isOffline);
    if (!footerModeBadge || !footerModeText) return;
    footerModeBadge.classList.toggle('is-offline', isOffline);
    footerModeText.textContent = isOffline
      ? (isStaticHost ? 'Автономний • GitHub Pages' : 'Офлайн • JSON')
      : 'Онлайн • БД';
    if (isOffline) {
      loadFooterSnapshotDate();
    } else if (footerSnapshotMeta) {
      footerSnapshotMeta.classList.add('footer-hidden');
    }
  };
  syncFooterModeBadge(isOfflineMode());
  onOfflineModeChange(syncFooterModeBadge);
  if (footerModeBadge) {
    footerModeBadge.addEventListener('click', () => openFallbackModal());
  }

  const footerApiDocsLink = document.getElementById('footerApiDocsLink');
  if (footerApiDocsLink && isStaticHost) {
    footerApiDocsLink.classList.add('footer-hidden');
  }

  const footerSearchBtn = document.getElementById('footerSearchBtn');
  if (footerSearchBtn) {
    footerSearchBtn.addEventListener('click', () => openSearchModal());
  }

  const footerRandomBtn = document.getElementById('footerRandomBtn');
  if (footerRandomBtn) {
    footerRandomBtn.addEventListener('click', () => openRandomModal());
  }

  const footerScrollTopBtn = document.getElementById('footerScrollTopBtn');
  if (footerScrollTopBtn) {
    footerScrollTopBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  // Global modal scroll lock observer (locks background scroll when any dialog or mobile nav is open)
  const syncModalScrollLock = () => {
    const mobileNavDrawerEl = document.getElementById('mobileNavDrawer');
    const isLocked = document.querySelector('dialog[open]') !== null
      || (mobileNavDrawerEl && mobileNavDrawerEl.classList.contains('is-open'));
    document.documentElement.classList.toggle('modal-open', isLocked);
    document.body.classList.toggle('modal-open', isLocked);
  };

  const dialogObserver = new MutationObserver(syncModalScrollLock);
  dialogObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
  window.addEventListener('close', syncModalScrollLock, true);

  // Admin Route Handler with Authentication Guard
  const handleAdminRoute = async (params, query) => {
    if (isStaticHost || isOfflineMode()) {
      window.location.hash = '#/';
      return;
    }
    if (isAdminAuthenticated()) {
      try {
        await Api.adminVerify();
        renderAdminView(params, query);
        return;
      } catch (e) {
        clearAdminToken();
      }
    }

    const success = await promptAdminLogin();
    if (success) {
      renderAdminView(params, query);
    } else {
      window.location.hash = '#/';
    }
  };

  // Initialize SPA Router
  const router = new Router();

  router
    .addRoute('/', renderHomeView)
    .addRoute('/animes', renderAnimeCatalogView)
    .addRoute('/anime/:id', renderAnimeDetailView)
    .addRoute('/releases', renderReleasesCatalogView)
    .addRoute('/release/:id', renderReleaseDetailView)
    .addRoute('/teams', renderTeamsCatalogView)
    .addRoute('/team/:id', renderTeamDetailView)
    .addRoute('/people', renderPeopleCatalogView)
    .addRoute('/person/:id', renderPersonDetailView)
    .addRoute('/people/:id', renderPersonDetailView)
    .addRoute('/posters', renderPostersCatalogView)
    .addRoute('/bookmarks', renderBookmarksView)
    .addRoute('/updates', renderUpdatesView)
    .addRoute('/admin', handleAdminRoute);

  const syncBookmarksBadge = () => {
    const badge = document.getElementById('navBookmarksBadge');
    if (!badge) return;
    const count = getBookmarksCount();
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.hidden = count === 0;
  };
  syncBookmarksBadge();
  window.addEventListener('voc:bookmarks-changed', syncBookmarksBadge);


  // Initialize Navbar and Mobile Admin Button
  const handleAdminClick = async () => {
    if (isStaticHost || isOfflineMode()) return;
    if (window.location.hash.startsWith('#/admin')) return;

    if (isAdminAuthenticated()) {
      try {
        await Api.adminVerify();
        window.location.hash = '#/admin';
        return;
      } catch (e) {
        clearAdminToken();
      }
    }

    const success = await promptAdminLogin();
    if (success) {
      window.location.hash = '#/admin';
    }
  };

  const adminBtn = document.getElementById('adminBtn');
  if (adminBtn) {
    adminBtn.addEventListener('click', handleAdminClick);
  }

  const mobileAdminBtn = document.getElementById('mobileAdminBtn');
  if (mobileAdminBtn) {
    mobileAdminBtn.addEventListener('click', handleAdminClick);
  }

  // Initialize Dropdown click interactions
  const catalogDropdown = document.getElementById('catalogNavDropdown');
  const catalogDropdownBtn = document.getElementById('catalogDropdownBtn');
  if (catalogDropdown && catalogDropdownBtn) {
    catalogDropdownBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      catalogDropdown.classList.toggle('is-open');
    });

    document.addEventListener('click', (e) => {
      if (!catalogDropdown.contains(e.target)) {
        catalogDropdown.classList.remove('is-open');
      }
    });

    catalogDropdown.querySelectorAll('.nav-dropdown-link').forEach((link) => {
      link.addEventListener('click', () => {
        catalogDropdown.classList.remove('is-open');
      });
    });
  }

  // Initialize Mobile Navigation Drawer interactions
  const mobileNavToggleBtn = document.getElementById('mobileNavToggleBtn');
  const mobileNavCloseBtn = document.getElementById('mobileNavCloseBtn');
  const mobileNavDrawer = document.getElementById('mobileNavDrawer');
  const mobileNavBackdrop = document.getElementById('mobileNavBackdrop');

  const openMobileNav = () => {
    if (mobileNavDrawer && mobileNavBackdrop) {
      mobileNavDrawer.classList.add('is-open');
      mobileNavBackdrop.classList.add('is-open');
      mobileNavDrawer.setAttribute('aria-hidden', 'false');
      mobileNavToggleBtn?.setAttribute('aria-expanded', 'true');
      syncModalScrollLock();
    }
  };

  const closeMobileNav = () => {
    if (mobileNavDrawer && mobileNavBackdrop) {
      mobileNavDrawer.classList.remove('is-open');
      mobileNavBackdrop.classList.remove('is-open');
      mobileNavDrawer.setAttribute('aria-hidden', 'true');
      mobileNavToggleBtn?.setAttribute('aria-expanded', 'false');
      syncModalScrollLock();
    }
  };

  if (mobileNavToggleBtn) {
    mobileNavToggleBtn.addEventListener('click', () => {
      const isOpen = mobileNavDrawer?.classList.contains('is-open');
      if (isOpen) {
        closeMobileNav();
      } else {
        openMobileNav();
      }
    });
  }

  mobileNavCloseBtn?.addEventListener('click', closeMobileNav);
  mobileNavBackdrop?.addEventListener('click', closeMobileNav);

  mobileNavDrawer?.querySelectorAll('.mobile-nav-link').forEach((link) => {
    link.addEventListener('click', closeMobileNav);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && mobileNavDrawer?.classList.contains('is-open')) {
      closeMobileNav();
    }
  });

  // Normalize clean SSR share URLs (e.g. /anime/42 -> #/anime/42) when hash is absent
  if (!window.location.hash && window.location.pathname) {
    const relPath = APP_BASE_PATH !== '/' && window.location.pathname.startsWith(APP_BASE_PATH)
      ? `/${window.location.pathname.slice(APP_BASE_PATH.length)}`
      : window.location.pathname;
    if (relPath && relPath !== '/' && /^\/(anime|release|team|person|people|animes|releases|teams|posters|updates|bookmarks|admin)(\/|$)/.test(relPath)) {
      window.location.hash = `#${relPath}${window.location.search || ''}`;
    }
  }

  if (isStaticFallbackHost()) {
    setOfflineMode(true);
  }

  // Register Service Worker for offline shell caching & warm up fallback JSON cache
  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    navigator.serviceWorker.register(withBase('sw.js')).catch(() => {});
  }

  const scheduleFallbackCacheSync = () => {
    const runSync = () => syncFallbackCache('all').catch(() => undefined);
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(runSync, { timeout: 4000 });
    } else {
      window.setTimeout(runSync, 2500);
    }
  };
  if (document.readyState === 'complete') {
    scheduleFallbackCacheSync();
  } else {
    window.addEventListener('load', scheduleFallbackCacheSync, { once: true });
  }

  // Resolve initial route
  router.resolve();
});

