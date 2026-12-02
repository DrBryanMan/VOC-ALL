/**
 * Interactive Tag / Badge Input Component
 */

export function initTagInput(containerEl, initialTags = [], placeholder = 'Введіть синонім і натисніть Enter...') {
  if (!containerEl) {
    return {
      getTags: () => [],
      setTags: () => {},
    };
  }

  let tags = Array.isArray(initialTags) ? [...initialTags] : [];

  function render() {
    containerEl.innerHTML = '';

    tags.forEach((tag, index) => {
      const badge = document.createElement('span');
      badge.className = 'tag-badge';

      const textSpan = document.createElement('span');
      textSpan.className = 'tag-badge-text';
      textSpan.textContent = tag;
      textSpan.title = tag;

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'tag-badge-remove';
      removeBtn.innerHTML = '&times;';
      removeBtn.title = 'Видалити';
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        tags.splice(index, 1);
        render();
        const inp = containerEl.querySelector('.tag-input-field');
        if (inp) inp.focus();
      });

      badge.appendChild(textSpan);
      badge.appendChild(removeBtn);
      containerEl.appendChild(badge);
    });

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'tag-input-field';
    input.placeholder = tags.length === 0 ? placeholder : 'Ще синонім...';

    input.addEventListener('keydown', (e) => {
      // Don't intercept Ctrl+Enter or Cmd+Enter so it bubbles to form submission
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        return;
      }

      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        const val = input.value.trim().replace(/^,|,$/g, '');
        if (val && !tags.includes(val)) {
          tags.push(val);
          render();
          containerEl.querySelector('.tag-input-field')?.focus();
        } else if (val) {
          input.value = '';
        }
      } else if (e.key === 'Backspace' && !input.value && tags.length > 0) {
        e.preventDefault();
        tags.pop();
        render();
        containerEl.querySelector('.tag-input-field')?.focus();
      }
    });

    input.addEventListener('paste', (e) => {
      const pasteData = (e.clipboardData || window.clipboardData)?.getData('text');
      if (pasteData && (pasteData.includes(',') || pasteData.includes('\n'))) {
        e.preventDefault();
        const newItems = pasteData
          .split(/[\n,]+/)
          .map(s => s.trim())
          .filter(s => s && !tags.includes(s));
        if (newItems.length > 0) {
          tags.push(...newItems);
          render();
          containerEl.querySelector('.tag-input-field')?.focus();
        }
      }
    });

    containerEl.appendChild(input);
  }

  containerEl.addEventListener('click', (e) => {
    if (e.target === containerEl) {
      const inp = containerEl.querySelector('.tag-input-field');
      if (inp) inp.focus();
    }
  });

  render();

  return {
    getTags: () => [...tags],
    setTags: (newTags) => {
      tags = Array.isArray(newTags) ? [...newTags] : [];
      render();
    },
  };
}
