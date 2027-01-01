// 首頁：搜尋列、推薦景點、近期活動、旅宿

// 搜尋：把條件放進網址，帶到對應的列表頁
function initHomeSearch(form) {
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const params = new URLSearchParams();
    const q = form.elements.q.value.trim();
    const city = form.elements.city.value;
    if (q) params.set('q', q);
    // 美食頁沒帶條件時會先列臺南，所以「全部縣市」也要明確帶過去
    if (city || q) params.set('city', city || 'All');
    const query = params.toString();
    window.location.href = `${document.querySelector('#homeType').value}.html${query ? `?${query}` : ''}`;
  });
}

function renderHomeTours(region) {
  const all = homePicks();
  document.querySelector('#homeTours').innerHTML = region.picks.map((key) => {
    const view = { resource: 'ScenicSpot', ...all[key] };
    return `<article class="mosaic-item">${photoHtml(view)}<div class="mosaic-text"><h3>${detailButton(view)}</h3><p>${esc(view.place)}</p></div></article>`;
  }).join('');
}

function initHomeTours() {
  const tabs = document.querySelector('#regionTabs');
  const regions = homeRegions();
  tabs.innerHTML = regions.map((region, i) => `<button type="button" data-region="${i}" aria-pressed="${i === 0}">${region.name}</button>`).join('');
  tabs.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b === button));
    renderHomeTours(regions[button.dataset.region]);
  });
  renderHomeTours(regions[0]);
}

function renderHomeHotels() {
  const all = homePicks();
  document.querySelector('#homeHotels').innerHTML = homeHotels().map((key) => {
    const view = { resource: 'Hotel', ...all[key] };
    return `<article class="hotel">${photoHtml(view)}<h3>${detailButton(view)}</h3><p>${esc(view.place)}</p></article>`;
  }).join('');
}

// 先試載照片，失效或太小的活動就不放首頁；最多等 6 秒
function photoWorks(view, minWidth) {
  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(false), 6000);
    const done = (ok) => { clearTimeout(timer); resolve(ok); };
    img.referrerPolicy = 'no-referrer';
    img.onload = () => done(img.naturalWidth >= minWidth && img.naturalWidth >= img.naturalHeight);
    img.onerror = () => done(false);
    img.src = view.img;
  });
}

// 照順序挑出前幾個照片正常的活動；照片都不行時，就照原本的順序補滿
function pickWithPhotos(views, count, minWidth) {
  const candidates = views.filter((view) => view.img).slice(0, count + 7);
  return Promise.all(candidates.map((view) => photoWorks(view, minWidth))).then((results) => {
    const good = candidates.filter((view, i) => results[i]);
    const rest = views.filter((view) => good.indexOf(view) === -1);
    return good.concat(rest).slice(0, count);
  });
}

// 大圖優先放一到四個月的節慶（名稱有季、節、祭），而且至少還有一週才結束
function sortForBigEvent(ongoing) {
  const weekLater = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const score = (view) => {
    const days = (Date.parse(view.end) - Date.parse(view.start)) / (24 * 60 * 60 * 1000);
    return (view.end >= weekLater ? 4 : 0) + (days >= 14 && days <= 120 ? 2 : 0) + (/[季節祭]/.test(view.name) ? 1 : 0);
  };
  return ongoing.slice().sort((a, b) => score(b) - score(a) || (a.start < b.start ? 1 : -1));
}

// 不同單位會重複登錄同一個活動，首頁同名的只放一個
function uniqueByName(views) {
  const names = views.map((view) => view.name.replace(/\s/g, ''));
  return views.filter((view, i) => names.indexOf(names[i]) === i);
}

function renderHomeEvents(ongoing, upcoming) {
  const big = ongoing ? `<article class="event-big">${photoHtml(ongoing)}<p class="event-when">${esc(activityDate(ongoing))}</p><h3>${detailButton(ongoing)}</h3><p>${esc(ongoing.place)}</p></article>` : '';
  const list = upcoming.map((view) => `<article class="event-row">${photoHtml(view)}<div><p class="event-date">${esc(activityDate(view))}</p><h3>${detailButton(view)}</h3><p>${esc(view.place)}</p></div></article>`).join('');
  document.querySelector('#homeEvents').innerHTML = big || list
    ? `${big}<div class="event-list">${list}</div>`
    : '<p class="events-note">目前沒有近期活動。</p>';
}

function initHomeEvents() {
  loadActivities({}).then((views) => {
    const today = todayInTaiwan();
    const shortTerm = views.filter((view) => !isLongTerm(view));
    const ongoing = shortTerm.filter((view) => view.start <= today);
    const upcoming = uniqueByName(shortTerm.filter((view) => view.start > today));
    return Promise.all([pickWithPhotos(sortForBigEvent(ongoing), 1, 600), pickWithPhotos(upcoming, 3, 300)]);
  }).then(([big, list]) => {
    renderHomeEvents(big[0], list);
  }).catch((error) => {
    console.error(error);
    document.querySelector('#homeEvents').innerHTML = '<p class="events-note">活動資料暫時載入不了，請稍後再重新整理頁面。</p>';
  });
}

function initHome() {
  const form = document.querySelector('#homeSearch');
  if (!form) return;
  initHomeSearch(form);
  initHomeTours();
  renderHomeHotels();
  initHomeEvents();
}

initHome();
