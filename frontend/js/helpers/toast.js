/**
 * Toast notification helper for non-blocking UI feedback.
 * Uses popover="manual" so notifications render in the Top Layer anchored to
 * the viewport bottom-right corner — above modal dialogs and backdrop blur,
 * without being trapped by dialog transforms or overflow clipping.
 */

import { escapeAttr } from './formUtils.js';

const supportsNativePopover =
  typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');

let polyfillPromise = null;
function ensurePopoverPolyfill() {
  if (supportsNativePopover || polyfillPromise) return;
  polyfillPromise = import('https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js')
    .catch(() => {
      // Offline or blocked CDN: CSS fallback class (:popover-open) keeps toasts visible.
    });
}

const dialogCloseListeners = new WeakSet();
let toastContainerEl = null;
let dialogObserver = null;

const ICON_MAP = {
  success: 'bi-check-circle-fill',
  error: 'bi-exclamation-octagon-fill',
  warning: 'bi-exclamation-triangle-fill',
  info: 'bi-info-circle-fill',
};

function getTopOpenDialog() {
  try {
    const modalDialogs = document.querySelectorAll('dialog:modal');
    if (modalDialogs.length > 0) {
      return modalDialogs[modalDialogs.length - 1];
    }
  } catch {
    // Fallback for browsers without :modal selector support
  }
  const openDialogs = document.querySelectorAll('dialog[open]');
  return openDialogs.length > 0 ? openDialogs[openDialogs.length - 1] : null;
}

function isPopoverOpen(el) {
  if (!el) return false;
  try {
    return el.matches(':popover-open');
  } catch {
    return el.classList.contains(':popover-open');
  }
}

function showContainerInTopLayer(container) {
  if (!container) return;
  if (typeof container.showPopover === 'function') {
    try {
      if (!isPopoverOpen(container)) {
        container.showPopover();
      }
      return;
    } catch {
      // Fall back to class toggle if showPopover throws
    }
  }
  container.classList.add(':popover-open');
}

function hideContainerFromTopLayer(container) {
  if (!container) return;
  if (typeof container.hidePopover === 'function') {
    try {
      if (isPopoverOpen(container)) {
        container.hidePopover();
      }
      return;
    } catch {
      // Fall back to class toggle
    }
  }
  container.classList.remove(':popover-open');
}

function stopDialogObserver() {
  if (!dialogObserver) return;
  dialogObserver.disconnect();
  dialogObserver = null;
}

function syncToastContainerHost() {
  const container = toastContainerEl || document.getElementById('toastContainer');
  if (!container) {
    stopDialogObserver();
    return;
  }

  const hasActiveToasts = Boolean(container.querySelector('.toast-item'));
  if (!hasActiveToasts) {
    stopDialogObserver();
    hideContainerFromTopLayer(container);
    if (container.parentElement !== document.body) {
      document.body.appendChild(container);
    }
    return;
  }

  const nextHost = getTopOpenDialog() || document.body;
  if (container.parentElement !== nextHost || !container.isConnected) {
    nextHost.appendChild(container);
    attachDialogCloseMigration(nextHost);
  }
  showContainerInTopLayer(container);
}

function startDialogObserver() {
  if (dialogObserver || typeof MutationObserver === 'undefined' || !document.body) return;

  dialogObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'attributes' && m.target instanceof HTMLDialogElement) {
        syncToastContainerHost();
        return;
      }
      if (m.type === 'childList') {
        for (const node of m.addedNodes) {
          if (node instanceof HTMLDialogElement && node.open) {
            syncToastContainerHost();
            return;
          }
        }
        for (const node of m.removedNodes) {
          if (
            node instanceof HTMLDialogElement
            || (toastContainerEl && (node === toastContainerEl || node.contains?.(toastContainerEl)))
          ) {
            syncToastContainerHost();
            return;
          }
        }
      }
    }
  });

  dialogObserver.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['open'],
  });
}

function attachDialogCloseMigration(dialog) {
  if (!dialog || dialog === document.body || dialogCloseListeners.has(dialog)) return;
  dialogCloseListeners.add(dialog);

  dialog.addEventListener('close', () => {
    syncToastContainerHost();
  });
}

function getOrMountToastContainer() {
  ensurePopoverPolyfill();

  const parentTarget = getTopOpenDialog() || document.body;
  let container = toastContainerEl || document.getElementById('toastContainer');

  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'toast-container';
    container.setAttribute('popover', 'manual');
    container.setAttribute('role', 'region');
    container.setAttribute('aria-label', 'Сповіщення');
  }
  toastContainerEl = container;

  if (container.parentElement !== parentTarget || !container.isConnected) {
    parentTarget.appendChild(container);
  }

  attachDialogCloseMigration(parentTarget);
  showContainerInTopLayer(container);
  startDialogObserver();
  return container;
}

function announceToast(message, type, hasAction, host) {
  const announcement = hasAction ? `${message}. Доступна дія` : message;

  if (typeof document.ariaNotify === 'function') {
    try {
      document.ariaNotify(announcement, {
        priority: type === 'error' ? 'high' : 'normal',
      });
      return;
    } catch {
      // Fall back to ARIA live region
    }
  }

  let liveRegion = document.getElementById('toastLiveRegion');
  if (!liveRegion) {
    liveRegion = document.createElement('div');
    liveRegion.id = 'toastLiveRegion';
    liveRegion.className = 'toast-live-region';
    liveRegion.setAttribute('aria-live', 'polite');
    liveRegion.setAttribute('aria-atomic', 'true');
  }

  const targetHost = host || document.body;
  if (liveRegion.parentElement !== targetHost) {
    targetHost.appendChild(liveRegion);
  }

  liveRegion.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
  liveRegion.textContent = '';
  requestAnimationFrame(() => {
    liveRegion.textContent = announcement;
  });
}

/**
 * Show a temporary toast notification in the bottom-right corner of the viewport.
 * Mounts inside the top-most open <dialog> when one is active (so controls remain
 * interactive instead of inert) and promotes via popover="manual" into the Top Layer
 * so it stays anchored to the viewport above modal backdrop blur.
 */
export function showToast(message, type = 'success', link = null, duration = null) {
  const container = getOrMountToastContainer();
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const toast = document.createElement('div');
  toast.className = `toast-item toast-${type} toast-entering`;

  const hasAction = Boolean(link && link.url && link.text);
  const actionHtml = hasAction
    ? `<a href="${escapeAttr(link.url)}" class="toast-action-btn">${escapeAttr(link.text)}</a>`
    : '';

  toast.innerHTML = `
    <i class="bi ${ICON_MAP[type] || 'bi-info-circle-fill'}" aria-hidden="true"></i>
    <span class="toast-message">${escapeAttr(message)}</span>
    ${actionHtml}
    <button type="button" class="toast-close" title="Закрити" aria-label="Закрити сповіщення">&times;</button>
  `;

  toast.addEventListener('animationend', () => {
    toast.classList.remove('toast-entering');
  }, { once: true });

  const autoDismissDelay = duration || (type === 'error' ? 9000 : 6000);
  let remainingMs = autoDismissDelay;
  let timerStartedAt = 0;
  let timerId = null;
  let isDismissed = false;
  let isHovered = false;
  let isFocused = false;

  const clearTimer = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const pauseTimer = () => {
    if (timerId === null) return;
    const elapsed = Date.now() - timerStartedAt;
    remainingMs = Math.max(1000, remainingMs - elapsed);
    clearTimer();
  };

  const startTimer = () => {
    if (isDismissed || isHovered || isFocused || timerId !== null) return;
    timerStartedAt = Date.now();
    timerId = setTimeout(() => {
      timerId = null;
      dismiss(false);
    }, remainingMs);
  };

  const dismiss = (manual = false) => {
    if (isDismissed) return;
    isDismissed = true;
    clearTimer();

    const hadFocus = toast.contains(document.activeElement);
    if (manual && hadFocus) {
      const siblingToast = toast.nextElementSibling || toast.previousElementSibling;
      const nextFocusTarget = siblingToast?.querySelector('.toast-close')
        || (previousFocus?.isConnected ? previousFocus : null);
      nextFocusTarget?.focus?.();
    }

    toast.classList.remove('toast-entering');
    toast.classList.add('toast-hiding');

    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const finalizeRemoval = () => {
      if (!toast.parentElement) return;
      const hostContainer = toast.parentElement;
      toast.remove();
      if (hostContainer.id === 'toastContainer' && hostContainer.childElementCount === 0) {
        stopDialogObserver();
        hideContainerFromTopLayer(hostContainer);
        if (hostContainer.parentElement !== document.body) {
          document.body.appendChild(hostContainer);
        }
      }
    };

    if (prefersReducedMotion) {
      finalizeRemoval();
    } else {
      setTimeout(finalizeRemoval, 200);
    }
  };

  toast.addEventListener('mouseenter', () => {
    isHovered = true;
    pauseTimer();
  });

  toast.addEventListener('mouseleave', () => {
    isHovered = false;
    startTimer();
  });

  toast.addEventListener('focusin', () => {
    isFocused = true;
    pauseTimer();
  });

  toast.addEventListener('focusout', (e) => {
    if (!toast.contains(e.relatedTarget)) {
      isFocused = false;
      startTimer();
    }
  });

  toast.querySelector('.toast-close')?.addEventListener('click', () => dismiss(true));
  toast.querySelector('.toast-action-btn')?.addEventListener('click', () => dismiss(true));

  container.appendChild(toast);
  announceToast(String(message), type, hasAction, container.parentElement);
  startTimer();
}
