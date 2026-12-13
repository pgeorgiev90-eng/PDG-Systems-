(() => {
  'use strict';

  window.PDGProductShare = function productShare(title, href, className = '') {
    const url = new URL(href, location.origin);
    url.hash = '';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = 'Сподели';
    button.setAttribute('aria-label', 'Сподели ' + title);
    let feedback;

    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        if (typeof navigator.share === 'function') {
          try {
            await navigator.share({ title, url: url.href });
            return;
          } catch (error) {
            if (error.name === 'AbortError') return;
          }
        }
        try {
          await navigator.clipboard.writeText(url.href);
          button.textContent = 'Копирано';
          button.setAttribute('aria-label', 'Връзката е копирана');
          clearTimeout(feedback);
          feedback = setTimeout(() => {
            button.textContent = 'Сподели';
            button.setAttribute('aria-label', 'Сподели ' + title);
          }, 2400);
        } catch {
          window.prompt('Копирай връзката към продукта', url.href);
        }
      } finally {
        button.disabled = false;
      }
    });
    return button;
  };
})();
