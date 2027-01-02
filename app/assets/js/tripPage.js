// 行程頁：每天的清單、地圖、加地點視窗、自己加地點

/* global L */
/* eslint-disable no-unused-vars */

// 跟 _trip.scss 的 $trip-colors 是同一組，改顏色要兩邊一起改
function tripColors() {
  return ['#5f6f68', '#0c7f60', '#b24a17', '#2a5ca6', '#7a3f92', '#836500', '#a82a5b', '#0b6f88'];
}

function tripTypeText(place) {
  const type = {
    ScenicSpot: '景點', Restaurant: '美食', Hotel: '旅宿', Own: '自己加的地點',
  }[place.resource];
  return [type, place.place].filter(Boolean).join('，');
}

function tripThumb(place) {
  return place.img ? `<div class="photo"><img src="${esc(place.img)}" alt="" loading="lazy" referrerpolicy="no-referrer"></div>` : '';
}

function tripStopHtml(trip, id, index, day, total) {
  const place = trip.places[id];
  const name = esc(place.name);
  const options = trip.days.map((ids, i) => i).concat(-1)
    .map((i) => `<option value="${i}"${i === day ? ' selected' : ''}>${tripDayName(i)}</option>`).join('');
  return `<li class="trip-stop" draggable="true" data-id="${id}">
    <span class="trip-dot">${day < 0 ? '' : index + 1}</span>
    ${tripThumb(place)}
    <div class="trip-stop-text"><h3>${name}</h3><p>${esc(tripTypeText(place))}</p></div>
    <div class="trip-stop-tools">
      <button type="button" data-shift="-1" aria-label="${name}往前移"${index === 0 ? ' disabled' : ''}>↑</button>
      <button type="button" data-shift="1" aria-label="${name}往後移"${index === total - 1 ? ' disabled' : ''}>↓</button>
      <select aria-label="把${name}移到">${options}<option value="remove">移除</option></select>
    </div>
  </li>`;
}

function tripDayHtml(trip, day) {
  const ids = day < 0 ? trip.pool : trip.days[day];
  const km = tripRouteKm(trip, ids);
  const stops = ids.map((id, i) => {
    const leg = day >= 0 && i > 0
      ? `<li class="trip-leg">${tripKmText(tripKm(trip.places[ids[i - 1]], trip.places[id]))}</li>` : '';
    return leg + tripStopHtml(trip, id, i, day, ids.length);
  }).join('');
  let summary = '先收著，之後再決定哪一天去';
  if (day >= 0) summary = ids.length ? `${ids.length} 個地點${ids.length > 1 ? `，直線共 ${tripKmText(km)}` : ''}` : '還沒有地點';
  const tools = day < 0 ? '' : `<div class="trip-day-tools">
      ${ids.length > 2 ? '<button type="button" class="trip-text-button" data-sort>依距離排順序</button>' : ''}
      ${trip.days.length > 1 ? '<button type="button" class="trip-text-button is-quiet" data-remove-day>刪除這天</button>' : ''}
    </div>`;
  return `<section class="trip-day trip-c${day + 1}" data-day="${day}">
    <div class="trip-day-head"><div><h2>${tripDayName(day)}</h2><p>${summary}</p></div>${tools}</div>
    ${ids.length ? `<ol>${stops}</ol>` : ''}
    ${day < 0 && !ids.length ? '<p class="trip-pool-empty">沒有待排的地點</p>' : ''}
    ${day < 0 ? '' : `<button type="button" class="trip-more" data-add-to="${day}">加地點到${tripDayName(day)}</button>`}
  </section>`;
}

function tripPickHtml(place, index, trip) {
  const day = tripWhere(trip, place.id);
  const state = day === null || day < 0 ? '加入' : `已在${tripDayName(day)}`;
  return `<button type="button" class="trip-pick" data-pick="${index}"${day !== null && day >= 0 ? ' disabled' : ''}>
    ${tripThumb(place) || '<div class="photo"></div>'}
    <span><b>${esc(place.name)}</b><small>${esc(tripTypeText(place))}</small></span><em>${state}</em></button>`;
}

function initTripPage() {
  const page = document.querySelector('#tripPage');
  if (!page) return;
  const $ = (selector) => document.querySelector(selector);
  const list = $('#tripDays');
  const dialog = $('#tripDialog');
  const search = $('#tripSearch');
  const isNarrow = () => window.matchMedia('(max-width: 860px)').matches;

  let focusDay = -1; // 地圖只看哪一天，-1 是全部
  let map = null;
  let layer = null;
  let markers = {};
  let shownIds = '';
  let addTo = 0; // 加地點視窗要加到哪一天
  let results = null; // 搜尋結果；null 是還沒搜尋
  let picks = [];
  let searchNo = 0;
  let placingName = '';
  let dragId = null;

  const stopOf = (id) => list.querySelector(`.trip-stop[data-id="${id}"]`);

  function showStop(id) {
    const stop = stopOf(id);
    if (!stop) return;
    stop.scrollIntoView({ block: 'center', behavior: 'smooth' });
    stop.classList.add('is-hot');
    setTimeout(() => stop.classList.remove('is-hot'), 1600);
  }

  // ------ 地圖

  function initMap() {
    if (typeof L === 'undefined') {
      $('#tripMap').innerHTML = '<p class="trip-map-error">地圖載入不了，行程還是可以照常編輯。</p>';
      return;
    }
    map = L.map('tripMap').fitBounds([[21.9, 119.9], [25.3, 122]]);
    L.tileLayer('https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/{z}/{y}/{x}', {
      maxZoom: 19, attribution: '地圖：內政部國土測繪中心',
    }).addTo(map);
    layer = L.layerGroup().addTo(map);
    map.on('click', (e) => {
      if (placingName) addOwnPlace(e.latlng);
    });
    // 只用鍵盤時：方向鍵移動地圖，按 Enter 放在正中央
    map.getContainer().addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !placingName || e.target !== map.getContainer()) return;
      e.preventDefault();
      addOwnPlace(map.getCenter());
    });
  }

  function renderMap(trip, forceFit) {
    if (!map) return;
    const colors = tripColors();
    layer.clearLayers();
    markers = {};
    const points = [];
    trip.days.forEach((ids, day) => {
      if (focusDay >= 0 && focusDay !== day) return;
      const line = ids.map((id) => [trip.places[id].lat, trip.places[id].lon]);
      points.push(...line);
      L.polyline(line, {
        color: colors[day + 1], weight: 3, opacity: 0.8, dashArray: '2 8', interactive: false,
      }).addTo(layer);
      ids.forEach((id, i) => {
        markers[id] = L.marker(line[i], {
          keyboard: false,
          icon: L.divIcon({ className: '', html: `<div class="trip-pin trip-c${day + 1}">${i + 1}</div>`, iconSize: [32, 32] }),
        }).bindTooltip(esc(trip.places[id].name), { direction: 'top', offset: [0, -14] })
          .on('click', () => { if (!placingName) showStop(id); })
          .addTo(layer);
      });
    });
    if (focusDay < 0) {
      trip.pool.forEach((id) => {
        const point = [trip.places[id].lat, trip.places[id].lon];
        points.push(point);
        L.circleMarker(point, {
          radius: 7, color: '#fff', weight: 2, fillColor: colors[0], fillOpacity: 1,
        }).bindTooltip(esc(`${trip.places[id].name}（還沒排）`)).addTo(layer);
      });
    }
    // 地點有增減才重新調整地圖範圍；只換順序就不動，免得畫面一直跳
    const ids = `${focusDay}:${points.map((point) => point.join()).sort().join(' ')}`;
    if (points.length && (forceFit || ids !== shownIds)) map.fitBounds(points, { padding: [56, 56], maxZoom: 16 });
    shownIds = ids;
  }

  // ------ 清單

  function render(forceFit) {
    const trip = tripLoad();
    const count = tripCount(trip);
    if (focusDay >= trip.days.length) focusDay = -1;
    if (document.activeElement !== $('#tripTitle')) $('#tripTitle').value = trip.title;
    $('#tripSum').textContent = `${trip.days.length} 天，${count} 個地點`;
    $('#tripAddDay').disabled = trip.days.length >= tripLimits().days;
    $('#tripClear').hidden = !count;
    const days = trip.days.map((ids, day) => day);
    const welcome = count ? '' : '<p class="trip-welcome">還沒有地點。按下面的按鈕搜尋，或到<a href="tours.html">探索景點</a>邊看照片邊加。</p>';
    list.innerHTML = welcome + days.concat(-1).map((day) => tripDayHtml(trip, day)).join('');
    $('#tripMapTabs').innerHTML = [-1].concat(days)
      .map((day) => `<button type="button" data-focus="${day}" aria-pressed="${day === focusDay}">${day < 0 ? '全部' : tripDayName(day)}</button>`).join('');
    renderMap(trip, forceFit);
    if (dialog.open) renderPicks();
  }

  list.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    const { dataset } = button;
    const day = Number(button.closest('.trip-day').dataset.day);
    const stop = button.closest('.trip-stop');
    if (dataset.shift) {
      const { id } = stop.dataset;
      tripUpdate((trip) => tripShift(trip, id, Number(dataset.shift)));
      // 重畫後讓焦點留在同一個按鈕，方便連續按
      const again = stopOf(id).querySelector(`[data-shift="${dataset.shift}"]:not(:disabled)`) || stopOf(id).querySelector('[data-shift]:not(:disabled)');
      if (again) again.focus();
    }
    if ('sort' in dataset) {
      const before = tripLoad();
      const saved = tripRouteKm(before, before.days[day]) - tripRouteKm(before, tripSortDay(before, day).days[day]);
      if (saved < 0.01) tripToast('現在的順序已經是最短的了');
      else tripUpdate((trip) => tripSortDay(trip, day), `${tripDayName(day)}重新排好了，直線距離少 ${tripKmText(saved)}`);
    }
    if ('removeDay' in dataset) {
      const hasPlaces = tripLoad().days[day].length > 0;
      tripUpdate((trip) => tripRemoveDay(trip, day), `已刪除${tripDayName(day)}${hasPlaces ? '，地點移到「還沒排」' : ''}`);
    }
    if (dataset.addTo) openDialog(Number(dataset.addTo));
  });

  list.addEventListener('change', (e) => {
    const stop = e.target.closest('.trip-stop');
    if (!stop) return;
    const { id } = stop.dataset;
    const { name } = tripLoad().places[id];
    const { value } = e.target;
    if (value === 'remove') tripUpdate((trip) => tripRemove(trip, id), `已移除「${name}」`);
    else tripUpdate((trip) => tripMove(trip, id, Number(value)), `「${name}」移到${tripDayName(Number(value))}`);
  });

  // 拖曳：放在某個地點上就插在它前面，放在那天的空白處就排最後
  const clearDrag = () => list.querySelectorAll('.is-drag, .is-over').forEach((el) => el.classList.remove('is-drag', 'is-over'));
  list.addEventListener('dragstart', (e) => {
    const stop = e.target.closest && e.target.closest('.trip-stop');
    if (!stop) return;
    dragId = stop.dataset.id;
    stop.classList.add('is-drag');
    e.dataTransfer.setData('text/plain', dragId);
    e.dataTransfer.effectAllowed = 'move';
  });
  list.addEventListener('dragover', (e) => {
    const day = e.target.closest('.trip-day');
    if (!dragId || !day) return;
    e.preventDefault();
    list.querySelectorAll('.is-over').forEach((el) => el.classList.remove('is-over'));
    (e.target.closest('.trip-stop') || day).classList.add('is-over');
  });
  list.addEventListener('drop', (e) => {
    const day = e.target.closest('.trip-day');
    if (!dragId || !day) return;
    e.preventDefault();
    const id = dragId;
    const before = e.target.closest('.trip-stop');
    const { name } = tripLoad().places[id] || {};
    clearDrag();
    tripUpdate((trip) => tripMove(trip, id, Number(day.dataset.day), before ? before.dataset.id : ''), `「${name}」換好位置了`);
  });
  list.addEventListener('dragend', () => { dragId = null; clearDrag(); });

  // 滑到清單的地點，地圖上的編號會放大
  ['mouseover', 'mouseout'].forEach((type) => list.addEventListener(type, (e) => {
    const stop = e.target.closest('.trip-stop');
    const marker = stop && markers[stop.dataset.id];
    const element = marker && marker.getElement();
    if (element) element.firstElementChild.classList.toggle('is-hot', type === 'mouseover');
  }));

  $('#tripMapTabs').addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    focusDay = Number(button.dataset.focus);
    render(true);
    $(`#tripMapTabs [data-focus="${focusDay}"]`).focus({ preventScroll: true });
    if (focusDay < 0) return;
    const top = list.querySelector(`[data-day="${focusDay}"]`).getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top - (isNarrow() ? window.innerHeight * 0.38 : 0) - 16, behavior: 'smooth' });
  });

  $('#tripTitle').addEventListener('change', (e) => {
    tripUpdate((trip) => tripSet(trip, { title: e.target.value.trim() || tripEmpty().title }));
    e.target.value = tripLoad().title;
  });
  $('#tripTitle').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  $('#tripAddDay').addEventListener('click', () => {
    tripUpdate(tripAddDay, `多了${tripDayName(tripLoad().days.length)}`);
    const button = list.querySelector(`[data-add-to="${tripLoad().days.length - 1}"]`);
    button.scrollIntoView({ block: 'center', behavior: 'smooth' });
    button.focus({ preventScroll: true });
  });
  $('#tripClear').addEventListener('click', () => tripUpdate(() => tripEmpty(), '行程已清空'));

  // ------ 加地點視窗

  function openDialog(day) {
    addTo = day;
    $('#tripDialogTitle').textContent = `加地點到${tripDayName(day)}`;
    results = null;
    search.elements.q.value = '';
    showOwnForm(false);
    renderPicks();
    dialog.showModal();
    search.elements.q.focus();
  }

  function renderPicks() {
    const trip = tripLoad();
    const box = $('#tripPicks');
    const waiting = trip.pool.map((id) => trip.places[id]);
    const found = Array.isArray(results) ? results.slice(0, 30) : [];
    picks = waiting.concat(found);
    let html = waiting.length ? `<h3>還沒排的</h3>${waiting.map((place, i) => tripPickHtml(place, i, trip)).join('')}` : '';
    if (results === null) html += '<p class="trip-picks-note">輸入名稱或選縣市，再按搜尋。</p>';
    else if (results === 'loading') html += '<p class="trip-picks-note">搜尋中…</p>';
    else if (results === 'error') html += '<p class="trip-picks-note">資料暫時載入不了，可能是同時查詢的人太多，等一分鐘再試一次。</p>';
    else if (!results.length) html += '<p class="trip-picks-note">找不到。換個關鍵字，或用最下面的按鈕自己加。</p>';
    else {
      html += `<h3>搜尋結果${results.length > 30 ? `（先列 30 筆，共 ${results.length}${results.length >= 500 ? ' 筆以上' : ' 筆'}，加上條件可以縮小範圍）` : ''}</h3>`;
      html += found.map((place, i) => tripPickHtml(place, waiting.length + i, trip)).join('');
    }
    const { scrollTop } = box;
    box.innerHTML = html;
    box.scrollTop = scrollTop;
  }

  search.addEventListener('submit', (e) => {
    e.preventDefault();
    const state = { q: search.elements.q.value.trim(), city: search.elements.city.value };
    if (!state.q && !state.city) {
      search.elements.q.focus();
      return;
    }
    searchNo += 1;
    const thisSearch = searchNo;
    results = 'loading';
    renderPicks();
    loadPlaces({ resource: search.elements.resource.value }, state).then((views) => {
      if (thisSearch !== searchNo) return;
      results = views.map(tripCleanPlace).filter(Boolean);
      renderPicks();
      $('#tripPicks').scrollTop = 0;
    }).catch((error) => {
      console.error(error);
      if (thisSearch !== searchNo) return;
      results = 'error';
      renderPicks();
    });
  });

  const tooMany = () => {
    if (tripCount(tripLoad()) < tripLimits().places) return false;
    tripToast(`行程最多放 ${tripLimits().places} 個地點，先移除一些再加`);
    return true;
  };

  $('#tripPicks').addEventListener('click', (e) => {
    const button = e.target.closest('[data-pick]');
    if (!button) return;
    const place = picks[button.dataset.pick];
    const inTrip = tripWhere(tripLoad(), place.id) !== null;
    if (!inTrip && tooMany()) return;
    tripUpdate((trip) => (inTrip ? tripMove(trip, place.id, addTo) : tripAdd(trip, place, addTo)));
    (button.isConnected ? button : dialog.querySelector('[data-close]')).focus();
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog || e.target.closest('[data-close]')) dialog.close();
  });

  // ------ 自己加地點：輸入名稱，再到地圖上點位置

  function setPlacing(name) {
    placingName = name;
    $('#tripPlacing').hidden = !name;
    $('#tripPlacing span').textContent = `在地圖上點一下「${name}」的位置`;
    $('#tripMap').classList.toggle('is-placing', Boolean(name));
  }

  function addOwnPlace({ lat, lng }) {
    const id = `own_${Date.now()}`;
    const name = placingName;
    const day = Math.min(addTo, tripLoad().days.length - 1);
    const place = tripCleanPlace({
      id, resource: 'Own', name, lat, lon: lng,
    });
    if (!place) {
      tripToast('這個位置不在台灣範圍內，請再點一次');
      return;
    }
    setPlacing('');
    tripUpdate((trip) => tripAdd(trip, place, day), `「${name}」加到${tripDayName(day)}`);
    showStop(id);
  }

  function showOwnForm(open) {
    $('#tripOwn').hidden = open;
    $('#tripOwnForm').hidden = !open;
  }

  $('#tripOwn').addEventListener('click', () => {
    if (!map) {
      tripToast('地圖載入不了，暫時不能自己加地點');
      return;
    }
    if (tooMany()) return;
    showOwnForm(true);
    // 剛剛搜尋過的字先帶過來，不用重打
    $('#tripOwnName').value = search.elements.q.value.trim();
    $('#tripOwnName').focus();
  });
  $('#tripOwnForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#tripOwnName').value.trim();
    if (!name) {
      $('#tripOwnName').value = '';
      $('#tripOwnForm').reportValidity();
      return;
    }
    dialog.close();
    setPlacing(name);
    map.getContainer().focus({ preventScroll: true });
    if (isNarrow()) window.scrollTo({ top: page.offsetTop, behavior: 'smooth' });
  });
  $('#tripPlacing button').addEventListener('click', () => setPlacing(''));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && placingName) setPlacing(''); });

  document.addEventListener('tripchange', () => render());
  initMap();
  render(true);
}

initTripPage();
