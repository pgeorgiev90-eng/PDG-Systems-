(() => {
  'use strict';
  const normalize = value => String(value || '').normalize('NFKC').toLocaleLowerCase('bg').replace(/\s+/g, ' ').trim();
  const matches = (product, query) => {
    const text = normalize([product.name, product.code, product.brand, product.category, product.description].join(' '));
    return normalize(query).split(' ').filter(Boolean).every(word => text.includes(word));
  };
  if (typeof module !== 'undefined') module.exports = { matches };
  if (typeof document === 'undefined') return;
  const search = document.getElementById('search');
  const results = document.getElementById('product-search');
  const status = document.getElementById('product-search-status');
  const grid = document.getElementById('product-search-grid');
  const more = document.getElementById('product-search-more');
  let request, data, limit = 24, timer;
  function load() {
    if (!request) {
      const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),25000);
      request = fetch('api/products.php', {cache:'no-store',signal:controller.signal}).then(r => {
      if (!r.ok) throw Error('catalog');
      return r.json();
    }).then(value => {
      if (!Array.isArray(value.products)) throw Error('catalog');
      data = value; return value;
    }).catch(error => { request = null; throw error; }).finally(()=>clearTimeout(timeout));
    }
    return request;
  }
  async function render() {
    const query = search.value.trim();
    results.hidden = !query;
    if (!query) return;
    status.textContent = 'Търсене във всички артикули…';
    more.hidden = true;
    try {
      await load();
      if (query !== search.value.trim()) return;
      const products = data.products.filter(p => matches(p, query));
      grid.replaceChildren();
      for (const p of products.slice(0, limit)) {
        const card = document.createElement('article'); card.className = 'card';
        const body = document.createElement('div'); body.className = 'body';
        const title = document.createElement('h3'), link = document.createElement('a');
        link.href = 'product.html?id=' + encodeURIComponent(p.id); link.textContent = p.name;
        title.append(link);
        if (p.imageUrl && /^(https?:\/\/|\/?assets\/)/i.test(p.imageUrl)) {
          const image = document.createElement('img'); image.src = p.imageUrl; image.alt = p.name;
          image.loading = 'lazy'; image.style.cssText = 'width:100%;height:160px;object-fit:contain;background:white';
          card.append(image);
        }
        const code = document.createElement('p'); code.textContent = p.brand + ' · Код: ' + p.code + ' · ID: #' + p.id;
        const category = document.createElement('p'); category.textContent = p.category;
        const price = document.createElement('p'); price.style.cssText = 'margin-top:14px;font-weight:750';
        price.textContent = data.prices_visible !== true ? 'Цена след регистрация' : Number(p.price) > 0 ? (Number(p.price)*1.2).toLocaleString('bg-BG', {style:'currency',currency:'EUR'}) + ' с ДДС' : 'Цена по запитване';
        const action = document.createElement('a'); action.className = 'status';
        action.href = data.prices_visible === true ? link.href : 'auth.html?next=' + encodeURIComponent('product.html?id=' + p.id);
        action.textContent = data.prices_visible === true ? 'Виж продукта →' : 'Вход / Регистрация';
        body.append(title,code,category,price,action);
        const share = window.PDGProductShare?.(p.name, link.href);
        if (share) body.append(share);
        card.append(body); grid.append(card);
      }
      status.textContent = products.length ? 'Намерени артикули: ' + products.length : 'Няма намерени артикули. Опитайте с друго име или код.';
      more.hidden = limit >= products.length;
    } catch (error) {
      if (query !== search.value.trim()) return;
      grid.replaceChildren(); status.textContent = 'Каталогът временно не е достъпен. Опитайте отново.';
    }
  }
  search.addEventListener('input', () => {limit = 24; clearTimeout(timer); timer = setTimeout(render, 150);});
  more.addEventListener('click', () => {limit += 24; render();});
  render();

  function featureProducts(catalog) {
    const section = document.getElementById('shop-featured');
    if (!section) return;
    const selected = [];
    const seenIds = new Set();
    for (const product of catalog.products) {
      const id = Number(product.id);
      if (!Number.isSafeInteger(id) || id < 1 || !product.name || seenIds.has(id)) continue;
      seenIds.add(id);
      selected.push(product);
    }
    for (let index = selected.length - 1; index > 0; index--) {
      const other = Math.floor(Math.random() * (index + 1));
      [selected[index], selected[other]] = [selected[other], selected[index]];
    }
    if (!selected.length) return;
    const cardsPerPage = 12;
    const pages = Math.ceil(selected.length / cardsPerPage);
    const track = document.getElementById('shop-featured-grid');
    const pageStatus = document.getElementById('shop-featured-page');
    const format = new Intl.NumberFormat('bg-BG', { style:'currency', currency:'EUR' });
    let page = 0;
    const render = () => {
      const products = selected.slice(page * cardsPerPage, (page + 1) * cardsPerPage);
      track.replaceChildren(...products.map(product => {
        const card = document.createElement('a');
        card.href = 'product.html?id=' + encodeURIComponent(product.id);
        const hasPhoto = /^(?:https:\/\/|\/?assets\/)/i.test(product.imageUrl || '');
        const photo = document.createElement(hasPhoto ? 'img' : 'span');
        if (hasPhoto) {
          photo.src = product.imageUrl;
          photo.alt = '';
          photo.loading = 'lazy';
          photo.decoding = 'async';
        } else {
          photo.className = 'featured-no-photo';
          photo.textContent = 'Снимка предстои';
        }
        const title = document.createElement('strong');
        title.textContent = product.name;
        const price = document.createElement('span');
        price.textContent = catalog.prices_visible && Number(product.price) > 0
          ? format.format(Number(product.price)*1.2) + ' с ДДС'
          : catalog.prices_visible ? 'Цена по запитване' : 'Цена след регистрация';
        card.append(photo, title, price);
        return card;
      }));
      pageStatus.textContent = 'Страница ' + (page + 1) + ' от ' + pages + ' · ' + selected.length + ' артикула';
      section.hidden = Boolean(search.value.trim());
    };
    const step = delta => { page = (page + delta + pages) % pages; render(); };
    section.querySelector('[data-featured-previous]').addEventListener('click', () => step(-1));
    section.querySelector('[data-featured-next]').addEventListener('click', () => step(1));
    search.addEventListener('input', () => { section.hidden = Boolean(search.value.trim()); });
    section.querySelector('.featured-controls').hidden = pages <= 1;
    render();
  }
  const featured=document.getElementById('shop-featured');
  if(featured){
    const status=document.getElementById('shop-featured-page');
    const retry=document.createElement('button');retry.type='button';retry.textContent='Опитай отново';retry.hidden=true;status.after(retry);
    const refresh=()=>{featured.hidden=Boolean(search.value.trim());status.textContent='Зареждане на артикули…';retry.hidden=true;featured.querySelector('.featured-controls').hidden=true;
      load().then(catalog=>{if(!catalog.products.length){status.textContent='В момента няма публикувани артикули.';return;}featureProducts(catalog);}).catch(()=>{status.textContent='Каталогът временно не е достъпен.';retry.hidden=false;});};
    retry.onclick=refresh;
    search.addEventListener('input',()=>{featured.hidden=Boolean(search.value.trim());});
    refresh();
  }
})();
