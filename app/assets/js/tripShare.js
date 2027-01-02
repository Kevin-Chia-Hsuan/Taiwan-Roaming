// 分享連結：把行程變成網址後面的一串代碼，打開時再還原
//
// 代碼放在網址的 # 後面，瀏覽器不會把這段送給伺服器。
// 出發和回程地點常常是自己家，所以不會放進連結。
// 資料庫裡的地點只放編號，打開時再用編號查名稱和照片；自己加的地點放名稱和座標。
// 連結可能被任何人改過，還原時每個欄位都要檢查（最後還會再經過 tripClean）。

/* eslint-disable no-unused-vars */

function tripCodeTypes() {
  return {
    A: { resource: 'ScenicSpot', prefix: 'Attraction_' },
    R: { resource: 'Restaurant', prefix: 'Restaurant_' },
    H: { resource: 'Hotel', prefix: 'Hotel_' },
    E: { resource: 'Activity', prefix: 'Event_' },
  };
}

// 行程 → 代碼
function tripToCode(trip) {
  const types = tripCodeTypes();
  const pack = (id) => {
    const place = trip.places[id];
    if (place.resource === 'Own') return [place.name, Number(place.lat.toFixed(5)), Number(place.lon.toFixed(5))];
    const letter = Object.keys(types).find((key) => types[key].resource === place.resource);
    const { prefix } = types[letter];
    // 編號開頭都一樣，省略掉讓網址短一點；開頭不一樣的用小寫字母表示沒有省略
    return id.indexOf(prefix) === 0 ? letter + id.slice(prefix.length) : letter.toLowerCase() + id;
  };
  const text = JSON.stringify({
    v: 1, t: trip.title, d: trip.days.map((ids) => ids.map(pack)), p: trip.pool.map(pack), s: trip.date,
  });
  const bytes = encodeURIComponent(text).replace(/%([0-9A-F]{2})/g, (m, hex) => String.fromCharCode(parseInt(hex, 16)));
  return btoa(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// 代碼 → { title, date, days, pool, places（只有自己加的地點）, lookup（每種類型要查的編號） }；看不懂就回傳 null
function tripFromCode(code) {
  if (typeof code !== 'string' || code.length > 20000) return null;
  let raw;
  try {
    const bytes = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    raw = JSON.parse(decodeURIComponent(bytes.split('').map((c) => `%${`0${c.charCodeAt(0).toString(16)}`.slice(-2)}`).join('')));
  } catch (e) {
    return null;
  }
  if (!raw || raw.v !== 1 || !Array.isArray(raw.d)) return null;

  const limits = tripLimits();
  const types = tripCodeTypes();
  const places = {};
  const lookup = {
    ScenicSpot: [], Restaurant: [], Hotel: [], Activity: [],
  };
  const seen = [];
  const unpack = (list) => (Array.isArray(list) ? list : []).map((entry) => {
    if (seen.length >= limits.places) return null;
    if (Array.isArray(entry)) {
      const place = tripCleanPlace({
        id: `own_s${seen.length}`, resource: 'Own', name: entry[0], lat: entry[1], lon: entry[2],
      });
      if (!place) return null;
      places[place.id] = place;
      seen.push(place.id);
      return place.id;
    }
    if (typeof entry !== 'string') return null;
    const letter = entry.charAt(0);
    const type = types[letter.toUpperCase()];
    const id = type && (letter === letter.toUpperCase() ? type.prefix : '') + entry.slice(1);
    // 編號會放進查詢條件，只准英數字、底線和減號
    if (!type || !/^[A-Za-z0-9_-]{1,80}$/.test(id) || seen.indexOf(id) !== -1) return null;
    lookup[type.resource].push(id);
    seen.push(id);
    return id;
  }).filter(Boolean);

  const days = raw.d.slice(0, limits.days).map(unpack);
  const pool = unpack(raw.p);
  if (!seen.length) return null;
  return {
    title: typeof raw.t === 'string' ? raw.t : '', date: raw.s, days, pool, places, lookup,
  };
}

// 用編號查地點。一種類型查一次（TDX 每分鐘只能查 5 次）；用 in 是因為一長串 or 會被 TDX 拒絕。
// 編號先排序，同一批地點不管順序怎麼換，都用得到之前的快取
function tripLookup(resource, ids) {
  if (!ids.length) return Promise.resolve([]);
  const filter = `${tdxResourceMap()[resource].id} in (${ids.slice().sort().map((id) => `'${id}'`).join(',')})`;
  return tdxGet(`https://tdx.transportdata.tw/api/basic/v2/Tourism/${resource}?%24filter=${encodeURIComponent(filter)}&%24top=${ids.length}&%24format=JSON`)
    .then((res) => res.data.map((item) => toView(resource, item)));
}

// 把還原的代碼補上地點資料 → { trip, missing }；missing 是已經查不到資料的地點數
function tripLoadShared(shared) {
  const resources = Object.keys(shared.lookup);
  return Promise.all(resources.map((resource) => tripLookup(resource, shared.lookup[resource]))).then((lists) => {
    const places = { ...shared.places };
    lists.forEach((views) => views.forEach((view) => { places[view.id] = view; }));
    const trip = tripClean({ ...shared, places });
    const wanted = Object.keys(shared.places).length
      + resources.reduce((sum, resource) => sum + shared.lookup[resource].length, 0);
    return { trip, missing: wanted - tripCount(trip) };
  });
}
