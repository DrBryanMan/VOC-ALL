/**
 * Modal utilities for managing dialog lifecycles, dismiss events, and memory cleanup cleanly.
 */

/**
 * Creates or resets a dialog element with the given id and class name.
 * Any existing dialog with the same id is safely closed and removed from DOM first.
 * @param {string} id
 * @param {string} [className]
 * @returns {HTMLDialogElement}
 */
export function createManagedModal(id, className = 'ui-dialog') {
  const existing = document.getElementById(id);
  if (existing) {
    try {
      if (typeof existing.close === 'function' && existing.open) existing.close();
    } catch { /* ignore */ }
    existing.remove();
  }

  const modal = document.createElement('dialog');
  modal.id = id;
  if (className) modal.className = className;
  document.body.appendChild(modal);
  return modal;
}

/**
 * Safely closes and removes a modal element from the DOM.
 * @param {HTMLDialogElement} modal
 */
export function closeAndRemoveModal(modal) {
  if (!modal) return;
  try {
    if (typeof modal.close === 'function' && modal.open) {
      modal.close();
    } else {
      modal.removeAttribute('open');
    }
  } catch { /* ignore */ }
  modal.remove();
}

/**
 * Sets up backdrop click and Escape cancellation with a single dismiss handler.
 * Prevents re-entrancy / double triggers while an async dismiss handler is in flight.
 * @param {HTMLDialogElement} modal
 * @param {Object} options
 * @param {() => Promise<boolean|void>|boolean|void} [options.onDismiss] - Handler invoked when user attempts to dismiss. Return false to cancel.
 * @param {Array<HTMLElement|string>} [options.closeButtons] - Button elements or selector strings inside modal that trigger dismiss.
 * @returns {{ forceClose: () => void, isDismissing: () => boolean, signal: AbortSignal }}
 */
export function setupModalDismiss(modal, { onDismiss, closeButtons = [] } = {}) {
  const abortController = new AbortController();
  const { signal } = abortController;
  let isDismissing = false;

  const forceClose = () => {
    abortController.abort();
    closeAndRemoveModal(modal);
  };

  const handleDismiss = async () => {
    if (isDismissing) return;
    isDismissing = true;
    try {
      if (typeof onDismiss === 'function') {
        const canDismiss = await onDismiss();
        if (canDismiss === false) return;
      }
      forceClose();
    } catch (err) {
      console.error('Error in modal dismiss handler:', err);
    } finally {
      isDismissing = false;
    }
  };

  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      handleDismiss();
    }
  }, { signal });

  modal.addEventListener('cancel', (e) => {
    e?.preventDefault?.();
    handleDismiss();
  }, { signal });

  closeButtons.forEach(btnOrSelector => {
    const btn = typeof btnOrSelector === 'string' ? modal.querySelector(btnOrSelector) : btnOrSelector;
    if (btn) {
      btn.addEventListener('click', (e) => {
        e?.preventDefault?.();
        handleDismiss();
      }, { signal });
    }
  });

  return {
    forceClose,
    isDismissing: () => isDismissing,
    signal,
  };
}
