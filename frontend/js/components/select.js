/**
 * Custom Select Dropdown Component
 * Modern accessible dropdown replacement matching the design system.
 */

export function createCustomSelect({
  container,
  id,
  options = [],
  value = '',
  onChange,
  placeholder = 'Оберіть...',
  multiple = false,
  multiLabel = '',
  searchable = false,
  searchPlaceholder = 'Фільтр...',
}) {
  if (!container) return null;

  container.classList.add('custom-select-wrap');

  const trigger = document.createElement('button');
  trigger.className = 'custom-select-trigger';
  trigger.type = 'button';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  if (id) trigger.id = `${id}Trigger`;

  const labelSpan = document.createElement('span');
  labelSpan.className = 'custom-select-label';

  const iconSpan = document.createElement('span');
  iconSpan.className = 'custom-select-icon';
  iconSpan.innerHTML = '<i class="bi bi-chevron-down"></i>';

  trigger.append(labelSpan, iconSpan);

  const panel = document.createElement('div');
  panel.className = 'custom-select-panel';
  panel.setAttribute('role', 'listbox');
  if (multiple) {
    panel.setAttribute('aria-multiselectable', 'true');
  }
  panel.hidden = true;
  if (id) panel.id = `${id}Panel`;

  let searchInput = null;
  if (searchable) {
    const searchWrap = document.createElement('div');
    searchWrap.className = 'custom-select-search-wrap';
    searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.className = 'custom-select-search-input';
    searchInput.placeholder = searchPlaceholder;
    searchInput.addEventListener('input', () => {
      const q = searchInput.value.trim().toLowerCase();
      panel.querySelectorAll('.custom-select-option').forEach((btn) => {
        const text = (btn.dataset.label || '').toLowerCase();
        const isResetOpt = btn.dataset.value === '';
        btn.hidden = Boolean(q && !isResetOpt && !text.includes(q));
      });
    });
    searchInput.addEventListener('click', (e) => e.stopPropagation());
    searchWrap.append(searchInput);
    panel.append(searchWrap);
  }

  const optionsWrap = document.createElement('div');
  optionsWrap.className = 'custom-select-options';
  panel.append(optionsWrap);

  container.replaceChildren(trigger, panel);

  let currentOptions = [...options];
  let currentValue = value !== undefined && value !== null ? String(value) : '';
  let selectedSet = new Set(
    multiple
      ? currentValue.split(',').map((s) => s.trim()).filter(Boolean)
      : []
  );

  function syncMultiCurrentValue() {
    currentValue = Array.from(selectedSet).join(',');
  }

  function isOptSelected(optVal) {
    const sVal = String(optVal);
    if (!multiple) return sVal === String(currentValue);
    if (sVal === '') return selectedSet.size === 0;
    return selectedSet.has(sVal);
  }

  function renderOptions() {
    optionsWrap.replaceChildren();

    for (const opt of currentOptions) {
      const optionBtn = document.createElement('button');
      optionBtn.className = 'custom-select-option';
      optionBtn.type = 'button';
      optionBtn.setAttribute('role', 'option');
      optionBtn.dataset.value = String(opt.value);
      optionBtn.dataset.label = String(opt.label);

      const isSelected = isOptSelected(opt.value);
      optionBtn.setAttribute('aria-selected', String(isSelected));
      if (isSelected) {
        optionBtn.classList.add('selected');
      }

      const optLabel = document.createElement('span');
      optLabel.className = 'custom-select-option-label';
      if (opt.icon) {
        const optIcon = document.createElement('i');
        optIcon.className = `bi ${opt.icon} custom-select-opt-icon`;
        optIcon.setAttribute('aria-hidden', 'true');
        optLabel.append(optIcon);
      }
      optLabel.append(document.createTextNode(opt.label));

      const optCheck = document.createElement('span');
      optCheck.className = 'custom-select-option-check';
      optCheck.innerHTML = '<i class="bi bi-check2"></i>';

      optionBtn.append(optLabel, optCheck);

      optionBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (multiple) {
          const clickedVal = String(opt.value);
          if (clickedVal === '') {
            selectedSet.clear();
          } else if (selectedSet.has(clickedVal)) {
            selectedSet.delete(clickedVal);
          } else {
            selectedSet.add(clickedVal);
          }
          syncMultiCurrentValue();
          refreshOptionStates();
          updateTriggerLabel();
          if (typeof onChange === 'function') {
            onChange(currentValue);
          }
          return;
        }
        selectValue(opt.value);
        closePanel();
        trigger.focus();
      });

      optionsWrap.append(optionBtn);
    }

    updateTriggerLabel();
  }

  function refreshOptionStates() {
    for (const optBtn of optionsWrap.querySelectorAll('.custom-select-option')) {
      const isSelected = isOptSelected(optBtn.dataset.value);
      optBtn.setAttribute('aria-selected', String(isSelected));
      optBtn.classList.toggle('selected', isSelected);
    }
  }

  function updateTriggerLabel() {
    if (multiple) {
      if (selectedSet.size === 0) {
        labelSpan.textContent = currentOptions.find((o) => String(o.value) === '')?.label || placeholder;
      } else if (selectedSet.size === 1) {
        const single = Array.from(selectedSet)[0];
        const found = currentOptions.find((o) => String(o.value) === single);
        labelSpan.textContent = found ? found.label : single;
      } else {
        labelSpan.textContent = multiLabel ? `${multiLabel} (${selectedSet.size})` : `Обрано: ${selectedSet.size}`;
      }
      return;
    }
    const selectedOpt = currentOptions.find((opt) => String(opt.value) === String(currentValue));
    const displayOpt = selectedOpt || currentOptions[0];
    labelSpan.replaceChildren();
    if (displayOpt?.icon) {
      const lblIcon = document.createElement('i');
      lblIcon.className = `bi ${displayOpt.icon} custom-select-opt-icon`;
      lblIcon.setAttribute('aria-hidden', 'true');
      labelSpan.append(lblIcon);
    }
    labelSpan.append(document.createTextNode(displayOpt ? displayOpt.label : placeholder));
  }

  function selectValue(newValue, notify = true) {
    const strVal = newValue !== undefined && newValue !== null ? String(newValue) : '';
    if (multiple) {
      selectedSet = new Set(strVal.split(',').map((s) => s.trim()).filter(Boolean));
      syncMultiCurrentValue();
      refreshOptionStates();
      updateTriggerLabel();
      if (notify && typeof onChange === 'function') {
        onChange(currentValue);
      }
      return;
    }

    if (currentValue === strVal && !notify) return;

    currentValue = strVal;
    refreshOptionStates();
    updateTriggerLabel();

    if (notify && typeof onChange === 'function') {
      onChange(currentValue);
    }
  }

  function openPanel() {
    // Close any other open select panels
    document.querySelectorAll('.custom-select-panel:not([hidden])').forEach((el) => {
      if (el !== panel) {
        el.hidden = true;
        el.previousElementSibling?.setAttribute('aria-expanded', 'false');
      }
    });

    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');

    if (searchInput) {
      searchInput.value = '';
      optionsWrap.querySelectorAll('.custom-select-option').forEach((b) => { b.hidden = false; });
      searchInput.focus();
      return;
    }

    const selectedEl = optionsWrap.querySelector('.custom-select-option.selected') || optionsWrap.querySelector('.custom-select-option');
    if (selectedEl) selectedEl.focus();
  }

  function closePanel() {
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    panel.hidden ? openPanel() : closePanel();
  });

  const onDocClick = (e) => {
    if (!container.isConnected) {
      document.removeEventListener('click', onDocClick);
      return;
    }
    if (!panel.hidden && !container.contains(e.target)) {
      closePanel();
    }
  };
  document.addEventListener('click', onDocClick);

  const onKeyDown = (e) => {
    if (panel.hidden) {
      if (document.activeElement === trigger && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        openPanel();
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      closePanel();
      trigger.focus();
      return;
    }

    const optionsList = Array.from(optionsWrap.querySelectorAll('.custom-select-option:not([hidden])'));
    const currentIndex = optionsList.indexOf(document.activeElement);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIndex = currentIndex < optionsList.length - 1 ? currentIndex + 1 : 0;
      optionsList[nextIndex]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIndex = currentIndex > 0 ? currentIndex - 1 : optionsList.length - 1;
      optionsList[prevIndex]?.focus();
    } else if (e.key === 'Tab') {
      closePanel();
    }
  };
  container.addEventListener('keydown', onKeyDown);

  renderOptions();

  return {
    getValue: () => currentValue,
    setValue: (val, notify = false) => selectValue(val, notify),
    setOptions: (newOptions) => {
      currentOptions = [...newOptions];
      renderOptions();
    },
    destroy: () => {
      document.removeEventListener('click', onDocClick);
      container.removeEventListener('keydown', onKeyDown);
    }
  };
}
