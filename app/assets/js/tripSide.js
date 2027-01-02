// 列表頁的行程側欄、「加入行程」按鈕、畫面下方的提示
//
// 電腦版固定在列表右邊；手機版收在畫面最下面，點開才展開。
// 行程改變時會發出 tripchange 事件，所有按鈕和側欄各自更新。

/* eslint-disable no-unused-vars */

// ------ 改行程：一律走這裡，才會存檔、更新畫面、可以復原

function tripCommit(trip) {
  const saved = tripSave(trip);
  if (saved) document.dispatchEvent(new CustomEvent('tripchange'));
  else tripToast('瀏覽器存不下行程，可能是無痕模式或空間不足');
  return saved;
}

// change 收到目前的行程，回傳新的；message 可以是文字，或用新舊行程組出文字的函式
function tripUpdate(change, message) {
  const before = tripLoad();
  const after = change(before);
  if (after === before || !tripCommit(after)) return false;
  if (message) tripToast(message, '復原', () => tripCommit(before));
  return true;
}

function tripToast(message, actionLabel, action) {
  let toast = document.querySelector('.trip-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'trip-toast';
    toast.setAttribute('role', 'status');
  }
  // 視窗開著時要放進視窗裡，不然會被視窗蓋住
  const parent = document.querySelector('dialog[open]') || document.body;
  if (toast.parentNode !== parent) parent.appendChild(toast);
  clearTimeout(window.tripToastTimer);
  toast.innerHTML = `<span>${esc(message)}</span>${actionLabel ? `<button type="button">${esc(actionLabel)}</button>` : ''}`;
  toast.hidden = false;
  if (actionLabel) {
    toast.querySelector('button').addEventListener('click', () => {
      toast.hidden = true;
      action();
    });
  }
  window.tripToastTimer = setTimeout(() => { toast.hidden = true; }, 6000);
}

// ------ 加入行程按鈕（卡片與詳情視窗共用）

function tripCanAdd(view) {
  return Boolean(tripCleanPlace(view));
}

function tripButtonText(trip, id) {
  const day = tripWhere(trip, id);
  if (day === null) return trip.target < 0 ? '加入行程' : `加到${tripDayName(trip.target)}`;
  return day < 0 ? '已加入，還沒排' : `已在${tripDayName(day)}`;
}

function tripButtonHtml(view) {
  if (!tripCanAdd(view)) return '';
  const trip = tripLoad();
  const index = window.detailViews.indexOf(view);
  const added = tripWhere(trip, view.id) !== null;
  return `<button type="button" class="trip-add" data-trip-add="${index}" aria-pressed="${added}" aria-label="${esc(`${tripButtonText(trip, view.id)}：${view.name}`)}">${tripButtonText(trip, view.id)}</button>`;
}

function tripRefreshButtons() {
  const trip = tripLoad();
  document.querySelectorAll('[data-trip-add]').forEach((button) => {
    const view = window.detailViews[button.dataset.tripAdd];
    if (!view) return;
    const text = tripButtonText(trip, view.id);
    button.textContent = text;
    button.setAttribute('aria-label', `${text}：${view.name}`);
    button.setAttribute('aria-pressed', tripWhere(trip, view.id) !== null);
  });
}

function tripToggle(view) {
  const trip = tripLoad();
  if (tripWhere(trip, view.id) !== null) {
    tripUpdate((old) => tripRemove(old, view.id), `已從行程移除「${view.name}」`);
    return;
  }
  if (tripCount(trip) >= tripLimits().places) {
    tripToast(`行程最多放 ${tripLimits().places} 個地點，先移除一些再加`);
    return;
  }
  window.tripFresh = view.id;
  const next = tripAdd(trip, view, trip.target);
  let message = trip.target < 0 ? `「${view.name}」加入行程了，還沒排哪一天` : `「${view.name}」加到${tripDayName(trip.target)}`;
  if (tripIsOffDay(next, view.id, trip.target)) message += `，但 ${tripDateText(tripDayDate(trip, trip.target))}沒有這個活動`;
  tripUpdate(() => next, message);
}

// ------ 側欄

function tripSideSection(trip, day) {
  const ids = day < 0 ? trip.pool : trip.days[day];
  const items = ids.map((id, i) => {
    const { name } = trip.places[id];
    return `<li data-id="${id}"${id === window.tripFresh ? ' class="is-new"' : ''}><span class="trip-dot">${day < 0 ? '' : i + 1}</span><span>${esc(name)}${tripIsOffDay(trip, id, day) ? '<small class="trip-off">這天沒有這個活動</small>' : ''}</span><button type="button" data-trip-remove="${id}" aria-label="移除${esc(name)}">×</button></li>`;
  }).join('');
  return `<section class="trip-c${day < 0 ? '0' : day + 1}"><h3>${tripDayName(day)} ${tripDateText(tripDayDate(trip, day))}</h3>${items ? `<ol>${items}</ol>` : '<p>還沒有地點</p>'}</section>`;
}

function renderTripSide() {
  const side = document.querySelector('#tripSide');
  if (!side) return;
  const trip = tripLoad();
  const count = tripCount(trip);
  const open = side.classList.contains('is-open');
  const oldList = side.querySelector('.trip-side-list');
  const scrollTop = oldList ? oldList.scrollTop : 0;

  // 重畫後焦點會不見，先記住目前停在哪個按鈕
  const active = side.contains(document.activeElement) ? document.activeElement : null;
  const focusKey = active && ['tripTarget', 'tripAddDay', 'tripOpen'].find((key) => key in active.dataset);
  const focusValue = focusKey && active.dataset[focusKey];

  const days = trip.days.map((ids, day) => day);
  const list = count
    ? days.map((day) => tripSideSection(trip, day)).join('') + tripSideSection(trip, -1)
    : '<p class="trip-side-empty">看到喜歡的，按「加入行程」就會出現在這裡。換搜尋條件或換頁，行程都會留著。</p>';
  side.innerHTML = `
    <button type="button" class="trip-side-head" data-trip-open aria-expanded="${open}">
      <span><b>${esc(trip.title)}</b><small>${count ? `${count} 個地點` : '還沒有地點'}<span class="trip-side-target">，新加的放：${tripDayName(trip.target)}</span></small></span>
      <i>${open ? '收起' : '展開'}</i>
    </button>
    <div class="trip-side-body">
      <div class="trip-target" role="group" aria-label="新加的地點放到哪一天">
        <p>新加的地點放到</p>
        ${[-1].concat(days).map((day) => `<button type="button" class="trip-c${day + 1}" data-trip-target="${day}" aria-pressed="${day === trip.target}">${tripDayName(day)}</button>`).join('')}
        ${trip.days.length < tripLimits().days ? '<button type="button" class="trip-more-day" data-trip-add-day>多一天</button>' : ''}
      </div>
      <div class="trip-side-list">${list}</div>
      ${count ? '<a class="trip-side-go" href="trip.html">排順序、看地圖</a>' : ''}
    </div>`;

  const newList = side.querySelector('.trip-side-list');
  newList.scrollTop = scrollTop;
  const fresh = newList.querySelector('.is-new');
  if (fresh) {
    const box = newList.getBoundingClientRect();
    const row = fresh.getBoundingClientRect();
    if (row.top < box.top || row.bottom > box.bottom) newList.scrollTop += row.top - box.top - box.height / 2;
  }
  window.tripFresh = null;

  if (active) {
    const attribute = { tripTarget: 'data-trip-target', tripAddDay: 'data-trip-add-day', tripOpen: 'data-trip-open' }[focusKey];
    const again = attribute && side.querySelector(focusValue ? `[${attribute}="${focusValue}"]` : `[${attribute}]`);
    (again || side.querySelector('.trip-side-head')).focus({ preventScroll: true });
  }
}

function tripOpenSide(open) {
  const side = document.querySelector('#tripSide');
  side.classList.toggle('is-open', open);
  side.querySelector('.trip-side-head').setAttribute('aria-expanded', open);
  side.querySelector('.trip-side-head i').textContent = open ? '收起' : '展開';
}

// 選單「我的行程」旁邊的數量
function renderTripCount() {
  const count = tripCount(tripLoad());
  const badge = document.querySelector('[data-trip-count]');
  badge.textContent = count;
  badge.hidden = !count;
}

function initTripSide() {
  renderTripCount();
  document.addEventListener('click', (e) => {
    const add = e.target.closest('[data-trip-add]');
    if (add) tripToggle(window.detailViews[add.dataset.tripAdd]);
  });
  document.addEventListener('tripchange', () => {
    tripRefreshButtons();
    renderTripCount();
    renderTripSide();
  });
  // 另一個分頁改了行程，這裡也跟著更新
  window.addEventListener('storage', (e) => {
    if (e.key === tripStorageKey() || e.key === null) document.dispatchEvent(new CustomEvent('tripchange'));
  });

  const side = document.querySelector('#tripSide');
  if (!side) return;
  side.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const data = button.dataset;
    if ('tripOpen' in data) tripOpenSide(!side.classList.contains('is-open'));
    if (data.tripTarget) tripUpdate((trip) => tripSet(trip, { target: Number(data.tripTarget) }));
    if ('tripAddDay' in data) {
      // 多一天之後，新加的地點就直接放那天
      tripUpdate((trip) => {
        const next = tripAddDay(trip);
        return tripSet(next, { target: next.days.length - 1 });
      }, `多了${tripDayName(tripLoad().days.length)}，新加的地點會放這天`);
    }
    if (data.tripRemove) {
      const { name } = tripLoad().places[data.tripRemove] || {};
      tripUpdate((trip) => tripRemove(trip, data.tripRemove), `已從行程移除「${name}」`);
    }
  });
  side.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && side.classList.contains('is-open')) tripOpenSide(false);
  });
  renderTripSide();
}

initTripSide();
