(() => {
  'use strict';
  const money = new Intl.NumberFormat('bg-BG', { style: 'currency', currency: 'EUR' });
  const errors = {
    batch_changed: 'Цената или наличността се промени. Опитай отново.',
    batch_unavailable: 'Комплектът не може да се добави с текущите количества в количката. Провери количката или изпрати запитване.',
    invalid_request: 'Сесията е обновена. Презареди страницата и опитай отново.',
  };

  async function request(url, data, csrf) {
    const options = { cache: 'no-store', credentials: 'same-origin' };
    if (data) {
      options.method = 'POST';
      options.headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf };
      options.body = JSON.stringify(data);
    }
    const result = await fetch(url, options);
    const body = await result.json();
    if (!result.ok) throw new Error(result.status === 401 ? 'authentication_required' : body.error);
    return body;
  }

  for (const actions of document.querySelectorAll('[data-kit-url]')) {
    const article = actions.closest('article');
    const status = article.querySelector('[data-kit-status]');
    const link = actions.dataset.kitUrl;
    const items = [...article.querySelectorAll('[data-product-id]')].map(row => ({
      id: Number(row.dataset.productId), quantity: Number(row.dataset.quantity),
    }));
    const name = (article.querySelector('h3') || document.querySelector('h1')).textContent.trim();
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'action kit-add';
    const financeInfoOnly = actions.dataset.kitFinance === 'information';
    const enquiry = financeInfoOnly ? '#oferta-za-pokriv' : '/#contact';
    add.textContent = financeInfoOnly ? 'В кошницата' : 'Добави в кошницата';
    add.setAttribute('aria-label', 'Добави в кошницата: ' + name);
    actions.prepend(add);
    const finance = document.createElement('button');
    finance.type = 'button';
    finance.className = 'action kit-add';
    finance.textContent = 'На изплащане';
    finance.setAttribute('aria-label', 'На изплащане с UniCredit: ' + name);
    if (!financeInfoOnly) actions.append(finance);
    const share = window.PDGProductShare?.(name, link, 'kit-share');
    if (share) (article.querySelector('[data-kit-share-target]') || actions).append(share);

    function showLink(message, href, label) {
      const anchor = document.createElement('a');
      anchor.href = href;
      anchor.textContent = label;
      status.replaceChildren(message + ' ', anchor);
    }

    async function addKit(financing) {
      add.disabled = true;
      finance.disabled = true;
      status.textContent = 'Проверяваме комплектовката…';
      let adding = false;
      try {
        const session = await request('/api/account-draft.php?action=session');
        if (!session.user) throw new Error('authentication_required');
        const preview = await request('/api/customer-tools.php', { action: 'preview', items }, session.csrf);
        if (!preview.can_add) {
          const unavailable = preview.items.filter(item => !item.available).map(item => item.name);
          showLink('Цена или наличност за потвърждение: ' + unavailable.join(', ') + '.', enquiry, 'Изпрати запитване');
          return;
        }
        adding = true;
        await request('/api/customer-tools.php', { action: 'add_batch', items, revision: preview.revision }, session.csrf);
        window.PDGTrack?.('cart_add');
        if (financing) {
          location.href = '/cart.html#cart-unicredit';
          return;
        }
        showLink('Комплектът е добавен · ' + money.format(preview.total_cents / 100) + ' с ДДС.', '/cart.html', 'Виж кошницата');
      } catch (error) {
        if (error.message === 'authentication_required') {
          showLink(financing ? 'Влез, за да купиш комплекта на изплащане.' : 'Влез, за да добавиш комплекта.', '/auth.html?next=' + encodeURIComponent(location.pathname), 'Вход');
        } else if (adding && !errors[error.message]) {
          showLink('Добавянето не беше потвърдено. Провери количката, преди да опиташ пак.', '/cart.html', 'Виж кошницата');
        } else {
          status.textContent = errors[error.message] || 'Магазинът временно не е достъпен. Опитай отново.';
        }
      } finally {
        add.disabled = false;
        finance.disabled = false;
      }
    }
    add.addEventListener('click', () => addKit(false));
    if (!financeInfoOnly) finance.addEventListener('click', () => addKit(true));
  }
})();
