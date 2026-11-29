(() => {
  const byId = id => document.getElementById(id);
  const status = byId('price-status');
  const product = byId('price-product');
  const observations = byId('price-observations');
  const offers = byId('price-offers');
  const candidates = byId('price-candidates');
  const pilotStatus = byId('price-pilot-status');
  const summary = byId('price-summary');
  const date = new Intl.DateTimeFormat('bg-BG', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Sofia',
  });
  let request = 0;

  async function get(url) {
    const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  }

  function money(value, currency) {
    if (value === null) return '—';
    return new Intl.NumberFormat('bg-BG', { style: 'currency', currency }).format(Number(value));
  }

  function time(value) {
    return date.format(new Date(value.replace(' ', 'T') + 'Z'));
  }

  function renderHistory(history) {
    for (const entry of [...history].reverse()) {
      const row = observations.insertRow();
      const compared = entry.own_price !== null && entry.competitor_price !== null;
      const difference = compared ? Number(entry.competitor_price) - Number(entry.own_price) : null;
      for (const value of [time(entry.checked_at), money(entry.own_price, entry.currency),
        money(entry.competitor_price, entry.currency), money(difference, entry.currency)]) {
        row.insertCell().textContent = value;
      }
    }
    const comparable = history.filter(entry => entry.own_price !== null && entry.competitor_price !== null);
    const lower = comparable.filter(entry => Number(entry.competitor_price) < Number(entry.own_price)).length;
    summary.textContent = history.length ? 'По-евтина оферта при ' + lower + ' от ' + comparable.length
      + ' сравними обхода. Общо завършени обходи в периода: ' + history.length + '.'
      : 'Все още няма завършени обходи за този артикул.';
  }

  function renderOffers(items) {
    for (const offer of items) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.textContent = offer.merchant;
      try {
        const url = new URL(offer.source_url);
        if (url.protocol === 'https:' || url.protocol === 'http:') link.href = url.href;
      } catch { /* Keep the merchant label if an older record has an invalid URL. */ }
      const labels = { confirmed: 'Потвърдена', review: 'За преглед', rejected: 'Отхвърлена' };
      const delivery = offer.delivery === null ? 'Неизвестна доставка' : 'Доставка ' + money(offer.delivery, offer.currency);
      const availability = { in_stock: 'В наличност', out_of_stock: 'Изчерпана', unknown: 'Неизвестна наличност' };
      item.append(link, ' · ' + money(offer.price, offer.currency) + ' · ' + delivery + ' · '
        + availability[offer.availability] + ' · ' + labels[offer.match_status] + ' · ' + offer.evidence);
      offers.append(item);
    }
  }

  function renderPilot(pilot) {
    if (!pilot) {
      pilotStatus.textContent = 'Този артикул не е включен в пилотния обход.';
      return;
    }
    pilotStatus.textContent = time(pilot.checked_at) + ' · ' + pilot.model + ' · '
      + pilot.candidates.length + ' резултата за проверка. Тези страници още не участват в ценовата статистика.';
    for (const candidate of pilot.candidates) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.textContent = candidate.title || candidate.domain;
      try {
        const url = new URL(candidate.source_url);
        if (url.protocol === 'https:') link.href = url.href;
      } catch { /* Keep the title visible when a link is unavailable. */ }
      item.append(link, ' · ' + candidate.domain);
      candidates.append(item);
    }
  }

  async function load() {
    const serial = ++request;
    observations.replaceChildren();
    offers.replaceChildren();
    candidates.replaceChildren();
    pilotStatus.textContent = '';
    summary.textContent = '';
    if (!product.value) return;
    status.textContent = 'Зареждане на историята…';
    try {
      const data = await get('api/admin-price-history.php?product_id=' + encodeURIComponent(product.value));
      if (serial !== request) return;
      renderHistory(data.history);
      renderOffers(data.offers);
      renderPilot(data.pilot);
      status.textContent = '';
    } catch {
      if (serial === request) status.textContent = 'Историята временно е недостъпна.';
    }
  }

  async function start() {
    try {
      const session = await get('api/account-draft.php?action=session');
      if (!session.user || session.user.role !== 'admin') {
        status.textContent = 'Необходим е администраторски вход.';
        return;
      }
      document.querySelector('.pdg-admin-nav').hidden = false;
      const data = await get('api/admin-products-draft.php');
      for (const item of data.products.filter(item => Number(item.active) === 1)) {
        product.add(new Option(item.name + (item.code ? ' · ' + item.code : ''), item.id));
      }
      if ([...product.options].some(option => option.value === '859')) product.value = '859';
      if (!product.options.length) {
        status.textContent = 'Няма активни артикули в каталога.';
        return;
      }
      byId('price-panel').hidden = false;
      await load();
    } catch {
      status.textContent = 'Разделът временно е недостъпен.';
    }
  }

  product.addEventListener('change', load);
  start();
})();
