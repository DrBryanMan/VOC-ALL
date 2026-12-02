/**
 * Lightweight Vanilla SPA Router
 * Zero dependencies, modern ECMAScript standards.
 */

export class Router {
  constructor(routes = []) {
    this.routes = routes;
    this.currentRoute = null;
    this._navSeq = 0;
    this._navController = null;

    window.addEventListener('hashchange', () => this.resolve());
  }

  addRoute(pattern, handler) {
    this.routes.push({ pattern, handler });
    return this;
  }

  resolve() {
    if (this._navController) {
      this._navController.abort();
    }
    this._navSeq += 1;
    const seq = this._navSeq;
    const controller = new AbortController();
    this._navController = controller;
    const isStale = () => seq !== this._navSeq;

    const hash = window.location.hash.slice(1) || '/';
    const [path, queryString] = hash.split('?');
    const queryParams = Object.fromEntries(new URLSearchParams(queryString));

    for (const route of this.routes) {
      const match = this.matchRoute(route.pattern, path);
      if (match) {
        const isSamePath = this.currentRoute && this.currentRoute.path === path;
        this.currentRoute = { path, params: match.params, query: queryParams };
        this.updateNavLinks(path);
        if (!isSamePath) {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        route.handler(match.params, queryParams, {
          isSamePath,
          signal: controller.signal,
          isStale,
        });
        return;
      }
    }

    // 404 fallback
    this.renderNotFound();
  }

  matchRoute(pattern, path) {
    const patternParts = pattern.split('/').filter(Boolean);
    const pathParts = path.split('/').filter(Boolean);

    if (patternParts.length !== pathParts.length) return null;

    const params = {};
    for (let i = 0; i < patternParts.length; i++) {
      if (patternParts[i].startsWith(':')) {
        params[patternParts[i].slice(1)] = pathParts[i];
      } else if (patternParts[i] !== pathParts[i]) {
        return null;
      }
    }
    return { params };
  }

  updateNavLinks(currentPath) {
    const baseCurrent = currentPath.split('/')[1] || '';
    const isCatalogSection = ['animes', 'anime', 'releases', 'release', 'teams', 'team', 'people', 'person'].includes(baseCurrent);

    const catalogDropdownBtn = document.getElementById('catalogDropdownBtn');
    if (catalogDropdownBtn) {
      if (isCatalogSection) {
        catalogDropdownBtn.classList.add('active');
      } else {
        catalogDropdownBtn.classList.remove('active');
      }
    }

    const adminBtn = document.getElementById('adminBtn');
    const mobileAdminBtn = document.getElementById('mobileAdminBtn');
    if (adminBtn) {
      if (baseCurrent === 'admin') {
        adminBtn.classList.add('active');
      } else {
        adminBtn.classList.remove('active');
      }
    }
    if (mobileAdminBtn) {
      if (baseCurrent === 'admin') {
        mobileAdminBtn.classList.add('active');
      } else {
        mobileAdminBtn.classList.remove('active');
      }
    }

    document.querySelectorAll('.nav-dropdown-link').forEach((link) => {
      const route = link.getAttribute('data-route');
      if (route && (baseCurrent === route || (route === 'animes' && baseCurrent === 'anime') || (route === 'releases' && baseCurrent === 'release') || (route === 'teams' && baseCurrent === 'team') || (route === 'people' && baseCurrent === 'person'))) {
        link.classList.add('active');
      } else {
        link.classList.remove('active');
      }
    });

    document.querySelectorAll('.mobile-nav-link').forEach((link) => {
      const route = link.getAttribute('data-route');
      if (route && (baseCurrent === route || (route === 'animes' && baseCurrent === 'anime') || (route === 'releases' && baseCurrent === 'release') || (route === 'teams' && baseCurrent === 'team') || (route === 'people' && baseCurrent === 'person'))) {
        link.classList.add('active');
      } else {
        link.classList.remove('active');
      }
    });

    document.querySelectorAll('.nav-link[data-route]').forEach((link) => {
      const route = link.getAttribute('data-route');
      if (route && baseCurrent === route) {
        link.classList.add('active');
      } else {
        link.classList.remove('active');
      }
    });
  }

  renderNotFound() {
    const app = document.getElementById('app');
    if (app) {
      app.innerHTML = `
        <div class="empty-state-container">
          <h1 class="not-found-title">404</h1>
          <p class="not-found-desc">Сторінку не знайдено</p>
          <a href="#/" class="ui-btn primary not-found-btn">На головну</a>
        </div>
      `;
    }
  }

  navigate(url) {
    window.location.hash = url.startsWith('/') ? url : `/${url}`;
  }
}
