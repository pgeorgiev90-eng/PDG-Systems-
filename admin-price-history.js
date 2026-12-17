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
  let catalog = [];
  let overview = null;
  const pageSize = 8;
  let currentPage = 0;
  let csrf = '';
  let starting = false;
  const startOne = byId('price-start-one');
  const startAll = byId('price-start-all');
  const restartAll = byId('price-restart-all');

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

  function duration(seconds) {
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    if (minutes < 60) return 'около ' + minutes + ' мин';
    return 'около ' + Math.floor(minutes / 60) + ' ч ' + (minutes % 60) + ' мин';
  }

  function renderEstimate() {
    const run = overview?.run;
    const busy = Boolean(run && (Number(run.waiting) || Number(run.running)));
    startOne.disabled = starting || busy || !overview || !product.value;
    startAll.disabled = starting || busy || !overview || !Number(overview.active_products);
    restartAll.disabled = starting || !busy || !overview || !Number(overview.active_products);
    if (!overview) return;
    const seconds = Number(overview.seconds_per_item) || 40;
    const count = Number(overview.active_products);
    const basis = overview.seconds_per_item ? 'По последните измерени задачи.' : 'Начална оценка от 40 сек. на артикул.';
    byId('price-estimate').textContent = 'Избран артикул · ' + duration(seconds)
      + ' | Целият каталог (' + count + ') · ' + duration(seconds * Math.ceil(count / 2))
      + ' при двама асистенти. ' + basis;
    if (busy) {
      const remaining = Number(run.waiting) + Number(run.running);
      byId('price-run-status').textContent += ' · Остават ' + duration(seconds * Math.ceil(remaining / 2));
    }
  }

  async function startCrawl(scope, restartRun = null) {
    if (starting) return;
    starting = true;
    startOne.disabled = true;
    startAll.disabled = true;
    restartAll.disabled = true;
    const notice = byId('price-launch-status');
    notice.textContent = 'Изпращане на задачата…';
    try {
      const response = await fetch('api/admin-price-history.php?view=start', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify({ scope, product_id: product.value, ...(restartRun ? {restart_run_id:restartRun} : {}) }),
      });
      if (response.status === 409) {
        notice.textContent = 'Вече има започнат обход.';
      } else if (!response.ok) {
        throw new Error(String(response.status));
      } else {
        const run = await response.json();
        notice.textContent = 'Обход № ' + run.run_id + ' е добавен в опашката · ' + run.total + ' артикула.'
            + (run.stopped ? ' Прекратени задачи от предишния обход: ' + run.stopped + '.' : '');
      }
      await loadOverview();
    } catch {
      notice.textContent = 'Обходът не можа да стартира. Опитай отново.';
    } finally {
      starting = false;
      if (overview) renderProgress(overview);
      renderEstimate();
    }
  }

  function renderProgress(data) {
    const run = data.run;
    const message = !run ? 'В момента няма активен обход.'
      : Number(run.running) ? 'Асистентите обхождат каталога.'
      : Number(run.waiting) ? 'Има чакащи задачи. В момента няма отчетен активен асистент.'
      : 'Последният обход приключи.';
    const counts = run ? ' Готови ' + run.completed + ' от ' + run.total + ' · Чакат ' + run.waiting
      + ' · В ход ' + run.running + ' · Грешки ' + run.failed : '';
    byId('price-run-status').textContent = message + counts;
    const workers = byId('price-workers');
    workers.replaceChildren();
    for (const worker of data.workers) {
      const item = document.createElement('li');
      item.textContent = worker.assigned_to + ' · Проверява ' + worker.product;
      workers.append(item);
    }
    if (!data.workers.length) {
      const item = document.createElement('li');
      item.textContent = 'Асистент 1 и Асистент 2 · Няма отчетени активни задачи';
      workers.append(item);
    }
    if (data.pilot) {
      byId('price-last-pilot').textContent = 'Пилотен обход · ' + time(data.pilot.checked_at)
        + ' · ' + data.pilot.products + ' артикула · ' + data.pilot.candidates + ' кандидата.';
    }
  }

  function renderPositions() {
    if (!overview) return;
    const ranks = new Map(overview.positions.map(row => [String(row.product_id), row]));
    const checked = new Map((overview.checked || []).map((row, index) => [String(row.product_id), { ...row, index }]));
    const first = overview.positions.filter(row => Number(row.position) === 1).length;
    const tied = overview.positions.filter(row => Number(row.position) === 1 && Number(row.tied) > 0).length;
    byId('price-market-summary').textContent = ranks.size
      ? 'С позиция ' + ranks.size + ' от ' + catalog.length + ' · № 1 при ' + first
        + ' · Споделено първо място при ' + tied
      : 'Все още няма потвърдени сравними цени. Позицията ще се появи след проверка на офертите.';
    const search = byId('price-search').value.trim().toLocaleLowerCase('bg');
    const mode = byId('price-check-filter').value;
    const matched = catalog.filter(item => {
      const result = checked.get(String(item.id));
      return (item.name + ' ' + (item.code || '')).toLocaleLowerCase('bg').includes(search)
        && (mode==='all' || (mode==='done' && result?.status==='done') || (mode==='failed' && result?.status==='failed'));
    });
    matched.sort((a, b) => {
      const first = checked.get(String(a.id));
      const second = checked.get(String(b.id));
      if (first || second) return (first?.index ?? Infinity) - (second?.index ?? Infinity);
      return Number(ranks.has(String(b.id))) - Number(ranks.has(String(a.id)));
    });
    const lastPage = Math.max(0, Math.ceil(matched.length / pageSize) - 1);
    currentPage = Math.min(Math.max(0, currentPage), lastPage);
    const start = currentPage * pageSize;
    const shown = matched.slice(start, start + pageSize);
    const tbody = byId('price-ranks');
    tbody.replaceChildren();
    for (const item of shown) {
      const rank = ranks.get(String(item.id));
      const row = tbody.insertRow();
      const link = document.createElement('a');
      link.href = '#price-panel';
      link.textContent = item.name + (item.code ? ' · ' + item.code : '');
      link.addEventListener('click', () => {
        product.value = String(item.id);
        load();
      });
      row.insertCell().append(link);
      const result = checked.get(String(item.id));
      row.insertCell().textContent = !result ? 'Без резултат в този обход' : result.status==='failed' ? 'Грешка при проверка'
        : Number(result.comparable) ? 'Проверен · Сравнима цена'
        : Number(result.candidates) ? 'Проверен · '+result.candidates+' за преглед' : 'Проверен · Без намерени оферти';
      row.insertCell().textContent = money(item.price ?? null, 'EUR');
      row.insertCell().textContent = rank ? money(rank.competitor_price, rank.currency) : '—';
      row.insertCell().textContent = rank ? '№ ' + rank.position + ' от ' + (Number(rank.competitors) + 1)
        + (Number(rank.tied) ? ' · Равна цена' : '') : 'За сравнение';
    }
    byId('price-ranks-count').textContent = shown.length
      ? (start + 1) + '–' + (start + shown.length) + ' от ' + matched.length + ' артикула'
      : 'Няма артикули по избраните филтри.';
    byId('price-prev').disabled = currentPage === 0;
    byId('price-next').disabled = currentPage === lastPage;
  }

  async function loadOverview() {
    try {
      const next = await get('api/admin-price-history.php?view=overview');
      const positionsChanged = !overview || JSON.stringify(overview.positions) !== JSON.stringify(next.positions)
          || JSON.stringify(overview.checked) !== JSON.stringify(next.checked);
      const jobsFinished = overview?.run && next.run && (overview.run.completed !== next.run.completed
        || overview.run.failed !== next.run.failed);
      overview = next;
      renderProgress(overview);
      if (positionsChanged) renderPositions();
      renderEstimate();
      if (jobsFinished) load();
    } catch {
      overview = null;
      byId('price-run-status').textContent = 'Състоянието на обхода временно е недостъпно.';
      byId('price-market-summary').textContent = 'Ценовите позиции временно са недостъпни.';
      renderEstimate();
    }
  }

  function renderHistory(history) {
    for (const entry of [...history].reverse()) {
      const row = observations.insertRow();
      const compared = entry.own_price !== null && entry.competitor_price !== null;
      const difference = compared ? Number(entry.competitor_price) - Number(entry.own_price) : null;
      const found = entry.found_price == null ? '—' :
        money(entry.found_price, entry.found_currency) +
        (entry.found_availability === 'out_of_stock' ? ' · Изчерпана' :
          entry.found_status === 'confirmed' && entry.found_availability === 'in_stock' ? ' · Потвърдена' : ' · За проверка');
      for (const value of [time(entry.checked_at), money(entry.own_price, entry.currency), found,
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
      item.append(link, ' · ' + money(offer.price, offer.currency) + ' · ' + time(offer.observed_at) + ' · ' + delivery + ' · '
        + availability[offer.availability] + ' · ' + labels[offer.match_status] + ' · ' + offer.evidence);
      offers.append(item);
    }
  }

  function renderPilot(pilot, latest) {
    if (latest?.error_text) {
      pilotStatus.textContent = 'Последната проверка завърши с грешка · ' + time(latest.checked_at) + ' · ' + latest.error_text;
      return;
    }
    if (latest) pilot = { ...latest, model: 'Последен обход' };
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
      renderPilot(data.pilot, data.latest);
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
      csrf = session.csrf;
      document.querySelector('.pdg-admin-nav').hidden = false;
      const data = await get('api/admin-products-draft.php');
      catalog = data.products.filter(item => Number(item.active) === 1);
      byId('price-progress').hidden = false;
      byId('price-positions').hidden = false;
      setInterval(() => { if (!document.hidden) loadOverview(); }, 15000);
      for (const item of catalog) {
        product.add(new Option(item.name + (item.code ? ' · ' + item.code : ''), item.id));
      }
      if ([...product.options].some(option => option.value === '859')) product.value = '859';
      loadOverview();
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
  product.addEventListener('change', () => { if (overview) renderProgress(overview); renderEstimate(); });
  startOne.addEventListener('click', () => startCrawl('one'));
  startAll.addEventListener('click', () => startCrawl('all'));
  restartAll.addEventListener('click', () => {
    if (overview?.run && confirm('Да прекратя ли текущия обход и да започна нов за целия каталог? Готовите резултати остават в историята.')) {
      startCrawl('all', Number(overview.run.id));
    }
  });
  byId('price-check-filter').addEventListener('change', () => { currentPage = 0; renderPositions(); });
  byId('price-search').addEventListener('input', () => {
    currentPage = 0;
    renderPositions();
  });
  byId('price-prev').addEventListener('click', () => {
    currentPage -= 1;
    renderPositions();
  });
  byId('price-next').addEventListener('click', () => {
    currentPage += 1;
    renderPositions();
  });
  start();
})();
