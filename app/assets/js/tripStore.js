// 行程資料：加入、移除、換天、排順序、存到瀏覽器
//
// 行程的格式：
//   { title, days: [[編號, …], …], pool: [編號, …], target: 新加的放哪一天（-1 是還沒排）, places: { 編號: 地點 },
//     date: 出發日期（沒設定是空字串）, from: 出發地點或 null, back: 'same' 回到出發地點｜'none' 不用回程｜地點 }
// 地點：{ id, resource, name, place, address, img, lat, lon }；自己加的地點 resource 是 'Own'，活動另有 start、end
//
// 改動行程的函式都不會動到原本的資料，而是回傳新的一份，所以「復原」只要存回舊的那份。
// 這支檔案有自動測試（tests/tripStore.test.js），改完請跑 npm test。

/* eslint-disable no-unused-vars */

function tripLimits() {
  return { days: 7, places: 50, name: 40, title: 30 };
}

function tripEmpty() {
  return {
    title: '我的行程', days: [[]], pool: [], target: -1, places: {}, date: '', from: null, back: 'same',
  };
}

// ------ 檢查資料：瀏覽器裡的舊資料、分享連結都可能壞掉或被改過，讀進來一律先整理

function tripCleanPlace(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
  const id = text(raw.id, 80);
  const name = text(raw.name, raw.resource === 'Own' ? tripLimits().name : 100);
  const lat = Number(raw.lat);
  const lon = Number(raw.lon);
  const inTaiwan = lat > 20 && lat < 27 && lon > 116 && lon < 124;
  if (!/^[A-Za-z0-9_-]+$/.test(id) || id === '__proto__' || !name || !inTaiwan) return null;
  if (['ScenicSpot', 'Restaurant', 'Hotel', 'Activity', 'Own'].indexOf(raw.resource) === -1) return null;
  const place = {
    id,
    resource: raw.resource,
    name,
    place: text(raw.place, 40),
    address: text(raw.address, 200),
    img: /^(https?:\/\/|\.\/assets\/)/.test(raw.img) ? text(raw.img, 500) : '',
    lat,
    lon,
  };
  if (raw.resource === 'Activity') {
    place.start = tripCleanDate(raw.start);
    place.end = tripCleanDate(raw.end);
  }
  return place;
}

// 不是真的日期（例如 2027-02-30）就當作沒有
function tripCleanDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : '';
}

function tripClean(raw) {
  const limits = tripLimits();
  const trip = tripEmpty();
  if (!raw || typeof raw !== 'object') return trip;
  const source = raw.places && typeof raw.places === 'object' ? raw.places : {};
  const pick = (ids) => (Array.isArray(ids) ? ids : []).filter((id) => {
    if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(source, id)) return false;
    if (Object.prototype.hasOwnProperty.call(trip.places, id)) return false; // 重複的只留第一個
    if (Object.keys(trip.places).length >= limits.places) return false;
    const place = tripCleanPlace(source[id]);
    if (!place || place.id !== id) return false;
    trip.places[id] = place;
    return true;
  });
  if (typeof raw.title === 'string' && raw.title.trim()) trip.title = raw.title.trim().slice(0, limits.title);
  if (Array.isArray(raw.days) && raw.days.length) trip.days = raw.days.slice(0, limits.days).map(pick);
  trip.pool = pick(raw.pool);
  if (Number.isInteger(raw.target) && raw.target >= 0 && raw.target < trip.days.length) trip.target = raw.target;
  trip.date = tripCleanDate(raw.date);
  trip.from = tripCleanPlace(raw.from);
  trip.back = raw.back === 'none' ? 'none' : tripCleanPlace(raw.back) || 'same';
  return trip;
}

// ------ 查詢

function tripCount(trip) {
  return Object.keys(trip.places).length;
}

// 在第幾天（從 0 開始）；-1 是還沒排；不在行程裡回傳 null
function tripWhere(trip, id) {
  if (trip.pool.indexOf(id) !== -1) return -1;
  const day = trip.days.findIndex((ids) => ids.indexOf(id) !== -1);
  return day === -1 ? null : day;
}

function tripDayName(day) {
  return day < 0 ? '還沒排' : `第 ${day + 1} 天`;
}

// 第幾天是幾月幾日；沒設定出發日期就是空字串
function tripDayDate(trip, day) {
  if (!trip.date || day < 0) return '';
  const date = new Date(`${trip.date}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + day);
  return date.toISOString().slice(0, 10);
}

function tripDateText(date) {
  if (!date) return '';
  const week = '日一二三四五六'.charAt(new Date(`${date}T00:00:00Z`).getUTCDay());
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8))}（${week}）`;
}

// 排在這天，但活動那天沒有舉辦
function tripIsOffDay(trip, id, day) {
  const date = tripDayDate(trip, day);
  const { resource, start, end } = trip.places[id];
  return Boolean(date && resource === 'Activity' && ((start && date < start) || (end && date > end)));
}

function tripBackPlace(trip) {
  if (trip.back === 'none') return null;
  return trip.back === 'same' ? trip.from : trip.back;
}

// 一天實際走的路線：第一天從出發地點開始，最後一天回到回程地點。那天沒排地點就是空的
function tripDayPath(trip, day) {
  const ids = trip.days[day] || [];
  if (!ids.length) return [];
  const from = day === 0 ? trip.from : null;
  const back = day === trip.days.length - 1 ? tripBackPlace(trip) : null;
  return [from].concat(ids.map((id) => trip.places[id]), back).filter(Boolean);
}

// ------ 改動

function tripCopy(trip) {
  return {
    ...trip, days: trip.days.map((ids) => ids.slice()), pool: trip.pool.slice(), places: { ...trip.places },
  };
}

function tripListOf(trip, day) {
  return day < 0 || !trip.days[day] ? trip.pool : trip.days[day];
}

function tripTakeOut(trip, id) {
  const next = tripCopy(trip);
  next.days = next.days.map((ids) => ids.filter((x) => x !== id));
  next.pool = next.pool.filter((x) => x !== id);
  return next;
}

// 已經在行程裡，或超過數量上限，就原樣傳回
function tripAdd(trip, rawPlace, day) {
  const place = tripCleanPlace(rawPlace);
  if (!place || tripWhere(trip, place.id) !== null || tripCount(trip) >= tripLimits().places) return trip;
  const next = tripCopy(trip);
  next.places[place.id] = place;
  tripListOf(next, day).push(place.id);
  return next;
}

function tripRemove(trip, id) {
  const next = tripTakeOut(trip, id);
  delete next.places[id];
  return next;
}

// 移到某一天；beforeId 是要插在誰前面，沒給就放最後
function tripMove(trip, id, day, beforeId) {
  if (tripWhere(trip, id) === null || beforeId === id) return trip;
  const next = tripTakeOut(trip, id);
  const list = tripListOf(next, day);
  const index = beforeId ? list.indexOf(beforeId) : -1;
  list.splice(index === -1 ? list.length : index, 0, id);
  return next;
}

// 同一天裡往前（-1）或往後（1）一格
function tripShift(trip, id, step) {
  const day = tripWhere(trip, id);
  if (day === null) return trip;
  const next = tripCopy(trip);
  const list = tripListOf(next, day);
  const from = list.indexOf(id);
  const to = from + step;
  if (to < 0 || to >= list.length) return trip;
  [list[from], list[to]] = [list[to], list[from]];
  return next;
}

function tripAddDay(trip) {
  if (trip.days.length >= tripLimits().days) return trip;
  const next = tripCopy(trip);
  next.days.push([]);
  return next;
}

// 刪掉一天；那天的地點移到「還沒排」，不會跟著消失
function tripRemoveDay(trip, day) {
  if (trip.days.length <= 1 || !trip.days[day]) return trip;
  const next = tripCopy(trip);
  next.pool = next.pool.concat(next.days[day]);
  next.days.splice(day, 1);
  if (next.target === day) next.target = -1;
  else if (next.target > day) next.target -= 1;
  return next;
}

function tripSet(trip, changes) {
  return tripClean({ ...trip, ...changes });
}

// ------ 距離與排順序（都是直線距離，單位公里）

function tripKm(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

function tripPathKm(places) {
  return places.slice(1).reduce((sum, place, i) => sum + tripKm(places[i], place), 0);
}

function tripKmText(km) {
  if (km < 1) return `${Math.max(10, Math.round(km * 100) * 10)} 公尺`;
  return `${km.toFixed(1)} 公里`;
}

// 旅宿放最後，其餘排成總距離最短的順序。
// 有出發地點就從那裡開始算；沒有的話，第一站不動
function tripSortDay(trip, day) {
  const ids = trip.days[day] || [];
  const isHotel = (id) => trip.places[id].resource === 'Hotel';
  const start = day === 0 ? trip.from : null;
  const fixed = start ? [] : ids.slice(0, 1);
  const rest = ids.slice(fixed.length);
  if (rest.length < 2) return trip;
  const middle = rest.filter((id) => !isHotel(id));
  const hotels = rest.filter(isHotel);
  const withDay = (order) => {
    const next = tripCopy(trip);
    next.days[day] = fixed.concat(order, hotels);
    return next;
  };
  const total = (order) => tripPathKm(tripDayPath(withDay(order), day));

  let best = middle;
  let bestKm = total(middle);
  if (middle.length <= 8) {
    // 地點不多：每一種順序都試，已經比目前最短的還長就不往下試
    const tryNext = (done, left, km) => {
      if (km >= bestKm) return;
      if (!left.length) {
        const all = total(done);
        if (all < bestKm - 1e-9) { best = done; bestKm = all; }
        return;
      }
      const last = done.length ? trip.places[done[done.length - 1]] : start || trip.places[fixed[0]];
      left.forEach((id) => tryNext(done.concat(id), left.filter((x) => x !== id), km + tripKm(last, trip.places[id])));
    };
    tryNext([], middle, 0);
  } else {
    // 地點太多：反覆把一小段倒過來，只要變短就保留，直到不能再短
    let improved = true;
    while (improved) {
      improved = false;
      for (let i = 0; i < best.length - 1; i += 1) {
        for (let j = i + 1; j < best.length; j += 1) {
          const order = best.slice(0, i).concat(best.slice(i, j + 1).reverse(), best.slice(j + 1));
          const km = total(order);
          if (km < bestKm - 1e-9) { best = order; bestKm = km; improved = true; }
        }
      }
    }
  }

  // 旅宿本來就放中間時，移到最後可能會變長；那就維持原樣
  return bestKm < tripPathKm(tripDayPath(trip, day)) - 1e-9 ? withDay(best) : trip;
}

// ------ Google 地圖連結（一般網址，不用金鑰）

function tripPoint(place) {
  return `${Number(place.lat.toFixed(6))},${Number(place.lon.toFixed(6))}`;
}

// 從使用者目前的位置導航到某個地點
function tripGoUrl(place) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(tripPoint(place))}`;
}

// 一天的路線。Google 限制中途點數量（手機瀏覽器 3 個、其他 9 個），站數超過 maxStops 就分段，
// 下一段從上一段的最後一站接著走 → [網址, …]
function tripRouteLinks(places, maxStops) {
  const links = [];
  for (let start = 0; start < places.length - 1; start += maxStops - 1) {
    const points = places.slice(start, start + maxStops).map(tripPoint);
    const middle = points.slice(1, -1);
    links.push(`https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(points[0])}&destination=${encodeURIComponent(points[points.length - 1])}${middle.length ? `&waypoints=${encodeURIComponent(middle.join('|'))}` : ''}`);
  }
  return links;
}

// ------ 存到瀏覽器

function tripStorageKey() {
  return 'taiwanRoamingTrip';
}

function tripLoad() {
  try {
    return tripClean(JSON.parse(localStorage.getItem(tripStorageKey())));
  } catch (e) {
    return tripEmpty();
  }
}

// TDX 的查詢快取也存在同一個地方（上限約 5MB），放不下時先清掉快取再試一次
function tripSave(trip) {
  const text = JSON.stringify(trip);
  try {
    localStorage.setItem(tripStorageKey(), text);
    return true;
  } catch (e) {
    try {
      Object.keys(localStorage)
        .filter((key) => key.indexOf('tdxCache:') === 0)
        .forEach((key) => localStorage.removeItem(key));
      localStorage.setItem(tripStorageKey(), text);
      return true;
    } catch (e2) {
      return false;
    }
  }
}
