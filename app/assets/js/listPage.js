// 景點、美食、旅宿、活動四個列表頁共用的程式
//
// 搜尋條件放在網址（?q=關鍵字&city=縣市&class=分類&date=日期&page=頁碼），
// 所以首頁的搜尋能帶條件過來，上一頁、分享連結也都正常。
// 各頁自己的設定在 tours.js、foods.js、rooms.js、activities.js。

/* eslint-disable no-unused-vars */

function readListState() {
  const params = new URLSearchParams(window.location.search);
  const city = params.get('city') || '';
  const date = params.get('date') || '';
  return {
    q: (params.get('q') || '').trim(),
    city: cityNames()[city] ? city : '',
    allCities: city === 'All',
    class: params.get('class') || '',
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
    page: Math.max(1, parseInt(params.get('page'), 10) || 1),
  };
}

// 組查詢網址（沿用舊版格式，由 tdxTranslator.js 轉成新版）
function listQueryUrl(resource, state, extra) {
  const res = tdxResourceMap()[resource];
  const filters = [];
  // 單引號在查詢語法裡要寫兩個
  if (state.q) filters.push(`contains(${res.oldName},'${state.q.replace(/'/g, "''")}')`);
  if (state.class) filters.push(`contains(Class1,'${state.class.replace(/'/g, '')}')`);
  const params = [];
  if (filters.length) params.push(`$filter=${encodeURIComponent(filters.join(' and '))}`);
  if (extra) params.push(extra);
  params.push('$top=500', '$format=JSON');
  return `https://tdx.transportdata.tw/api/basic/v2/Tourism/${resource}${state.city ? `/${state.city}` : ''}?${params.join('&')}`;
}

// 一般列表：有照片的排前面
function loadPlaces(config, state) {
  const noCondition = !state.q && !state.city && !state.class;
  const url = noCondition && config.defaultUrl ? config.defaultUrl : listQueryUrl(config.resource, state);
  return tdxGet(url).then((res) => {
    const views = res.data.map((item) => toView(config.resource, item));
    return views.filter((view) => view.img).concat(views.filter((view) => !view.img));
  });
}

// 活動：只留還沒結束的，即將開始的在前、進行中的在後，長期項目放最後
function loadActivities(state) {
  const hasCondition = state.q || state.city || state.date;
  // TDX 不支援用日期篩選，改成「結束日期由新到舊」抓 500 筆，沒結束的都會在最前面
  const url = hasCondition
    ? listQueryUrl('Activity', { q: state.q, city: state.city }, `$orderby=${encodeURIComponent('EndTime desc')}`)
    : 'https://tdx.transportdata.tw/api/basic/v2/Tourism/Activity?%24filter=Picture%2FPictureUrl1%20ne%20null&%24orderby=EndTime%20desc&%24top=500&%24format=JSON';
  return tdxGet(url).then((res) => {
    const today = todayInTaiwan();
    const views = res.data.map((item) => toView('Activity', item))
      .filter((view) => !view.end || view.end >= today)
      .filter((view) => !state.date || (view.start <= state.date && (!view.end || view.end >= state.date)));
    const by = (key) => (a, b) => (a[key] < b[key] ? -1 : Number(a[key] > b[key]));
    const shortTerm = views.filter((view) => !isLongTerm(view));
    const sorted = shortTerm.filter((view) => view.start > today).sort(by('start'))
      .concat(shortTerm.filter((view) => view.start <= today).sort(by('end')));
    // 長期項目只在有下條件時出現，預設列表不放
    return hasCondition ? sorted.concat(views.filter(isLongTerm)) : sorted;
  });
}

// ------ 畫面

function listCardHtml(config, view) {
  const meta = config.meta(view);
  const desc = view.desc ? `<p class="list-desc">${esc(view.desc.slice(0, 120))}</p>` : '';
  const empty = config.textFirst && !view.img;
  return `<article class="list-card${empty ? ' list-card-text' : ''}">
    ${empty ? '' : photoHtml(view)}
    <div class="list-body">
      ${meta ? `<p class="list-meta">${esc(meta)}</p>` : ''}
      <h2>${detailButton(view)}</h2>
      <p class="list-place">${esc(view.place)}</p>
      ${desc}
      ${tripButtonHtml(view)}
    </div>
  </article>`;
}

// 分頁按鈕：只列第一頁、最後一頁和目前頁的前後，其餘用「…」
function pagerHtml(page, total) {
  if (total < 2) return '';
  const button = (target, label, name, current) => `<li><button type="button" data-page="${target}" aria-label="${name}"${current ? ' aria-current="page"' : ''}${target < 1 || target > total ? ' disabled' : ''}>${label}</button></li>`;
  let html = button(page - 1, '‹', '上一頁');
  let last = 0;
  for (let i = 1; i <= total; i += 1) {
    if (i === 1 || i === total || Math.abs(i - page) <= 1) {
      if (i - last > 1) html += '<li class="pager-gap">…</li>';
      html += button(i, i, `第 ${i} 頁`, i === page);
      last = i;
    }
  }
  return html + button(page + 1, '›', '下一頁');
}

function initListPage(config) {
  const grid = document.querySelector(`.list-${config.page}`);
  if (!grid) return;
  const form = document.querySelector('#listSearch');
  const count = document.querySelector('#listCount');
  const pager = document.querySelector('#listPager');
  const pageSize = 12;
  let views = [];
  let requestNo = 0;

  function currentState() {
    const state = readListState();
    const bare = !state.q && !state.city && !state.class && !state.date && !state.allCities;
    if (bare && config.defaultCity) state.city = config.defaultCity;
    return state;
  }

  function fillForm(state) {
    form.elements.q.value = state.q;
    form.elements.city.value = state.city;
    if (form.elements.class) form.elements.class.value = state.class;
    if (form.elements.date) form.elements.date.value = state.date;
  }

  function renderPage(state) {
    const total = Math.ceil(views.length / pageSize);
    const page = Math.min(state.page, Math.max(total, 1));
    window.detailViews = [];
    if (!views.length) {
      count.textContent = '';
      grid.innerHTML = `<div class="list-message"><p>找不到符合條件的${config.label}。</p><p>換個關鍵字，或放寬縣市試試看。</p><a class="more-link" href="${config.page}.html">清除條件</a></div>`;
      pager.innerHTML = '';
      return;
    }
    const isDefault = !state.q && !state.city && !state.class && !state.date;
    if (isDefault && config.defaultText) count.textContent = config.defaultText(views.length);
    else if (views.length >= 500) count.textContent = `符合的超過 500 筆，先列出 500 筆，加上條件可以縮小範圍`;
    else count.textContent = `共 ${views.length} 筆`;
    grid.innerHTML = views.slice((page - 1) * pageSize, page * pageSize).map((view) => listCardHtml(config, view)).join('');
    pager.innerHTML = pagerHtml(page, total);
  }

  function load() {
    const state = currentState();
    requestNo += 1;
    const thisRequest = requestNo;
    fillForm(state);
    count.textContent = '資料載入中…';
    pager.innerHTML = '';
    grid.innerHTML = '<div class="list-card list-skeleton"><div class="photo photo-empty"></div></div>'.repeat(6);
    config.load(state).then((result) => {
      // 等待時又換了條件，就丟掉舊的結果
      if (thisRequest !== requestNo) return;
      views = result;
      renderPage(currentState());
    }).catch((error) => {
      console.error(error);
      if (thisRequest !== requestNo) return;
      count.textContent = '';
      grid.innerHTML = '<div class="list-message"><p>資料暫時載入不了。</p><p>可能是同時查詢的人太多，等一分鐘再試一次。</p><button type="button" class="more-link" data-retry>重新載入</button></div>';
    });
  }

  function setUrl(params) {
    const query = params.toString();
    window.history.pushState(null, '', query ? `?${query}` : window.location.pathname);
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const params = new URLSearchParams();
    ['q', 'class', 'date'].forEach((key) => {
      const value = form.elements[key] ? form.elements[key].value.trim() : '';
      if (value) params.set(key, value);
    });
    if (form.elements.city.value) params.set('city', form.elements.city.value);
    else if (config.defaultCity) params.set('city', 'All');
    setUrl(params);
    load();
  });

  pager.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const params = new URLSearchParams(window.location.search);
    params.set('page', button.dataset.page);
    setUrl(params);
    renderPage(currentState());
    form.scrollIntoView({ block: 'start' });
    const current = pager.querySelector('[aria-current]');
    if (current) current.focus({ preventScroll: true });
  });

  grid.addEventListener('click', (e) => {
    if (e.target.closest('[data-retry]')) load();
  });

  window.addEventListener('popstate', load);
  if (form.elements.date) form.elements.date.min = todayInTaiwan();
  load();
}
