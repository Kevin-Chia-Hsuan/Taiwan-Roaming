// 行程資料的自動測試：npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// 網站的 js 沒有用模組，直接把檔案放進獨立環境執行，再取出裡面的函式
function load(localStorage) {
  const context = vm.createContext({ localStorage });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../app/assets/js/tripStore.js'), 'utf8'), context);
  return context;
}
// 獨立環境產生的物件要轉成一般物件才能比對
const plain = (value) => JSON.parse(JSON.stringify(value));

const t = load();
const spot = (id, lat, lon, resource = 'ScenicSpot') => ({
  id, resource, name: `地點${id}`, lat, lon,
});
const build = (...places) => places.reduce((trip, place) => t.tripAdd(trip, place, 0), t.tripEmpty());

test('加入地點：放進指定的那天，重複加入不會變兩個', () => {
  let trip = t.tripAdd(t.tripEmpty(), spot('a', 23, 120), -1);
  trip = t.tripAdd(trip, spot('b', 23, 120.1), 0);
  trip = t.tripAdd(trip, spot('a', 23, 120), 0);
  assert.deepEqual(plain(trip.pool), ['a']);
  assert.deepEqual(plain(trip.days), [['b']]);
  assert.equal(t.tripWhere(trip, 'a'), -1);
  assert.equal(t.tripWhere(trip, 'b'), 0);
  assert.equal(t.tripWhere(trip, 'x'), null);
});

test('改動不會動到原本的行程（復原靠這個）', () => {
  const before = build(spot('a', 23, 120), spot('b', 23, 120.1), spot('c', 23, 120.2));
  const copy = plain(before);
  t.tripAdd(before, spot('d', 23, 120.3), 0);
  t.tripRemove(before, 'a');
  t.tripMove(before, 'a', -1);
  t.tripShift(before, 'a', 1);
  t.tripAddDay(before);
  t.tripSortDay(before, 0);
  assert.deepEqual(plain(before), copy);
});

test('移除、換天、插到指定位置、上下移', () => {
  let trip = t.tripAddDay(build(spot('a', 23, 120), spot('b', 23, 120.1), spot('c', 23, 120.2)));
  trip = t.tripMove(trip, 'c', 0, 'a');
  assert.deepEqual(plain(trip.days[0]), ['c', 'a', 'b']);
  trip = t.tripMove(trip, 'a', 1);
  assert.deepEqual(plain(trip.days), [['c', 'b'], ['a']]);
  trip = t.tripShift(trip, 'b', -1);
  assert.deepEqual(plain(trip.days[0]), ['b', 'c']);
  assert.equal(t.tripShift(trip, 'b', -1), trip);
  trip = t.tripRemove(trip, 'b');
  assert.equal(t.tripCount(trip), 2);
  assert.equal(trip.places.b, undefined);
});

test('最多 7 天；刪掉一天，地點會移到還沒排', () => {
  let trip = t.tripEmpty();
  for (let i = 0; i < 10; i += 1) trip = t.tripAddDay(trip);
  assert.equal(trip.days.length, 7);
  trip = t.tripSet(t.tripAdd(trip, spot('a', 23, 120), 2), { target: 2 });
  trip = t.tripRemoveDay(trip, 2);
  assert.equal(trip.days.length, 6);
  assert.deepEqual(plain(trip.pool), ['a']);
  assert.equal(trip.target, -1);
  assert.equal(t.tripRemoveDay(t.tripEmpty(), 0).days.length, 1);
});

test('地點數量有上限', () => {
  let trip = t.tripEmpty();
  for (let i = 0; i < 60; i += 1) trip = t.tripAdd(trip, spot(`p${i}`, 23, 120), -1);
  assert.equal(t.tripCount(trip), 50);
});

test('距離：赤崁樓到安平古堡約 4.3 公里', () => {
  const km = t.tripKm({ lat: 22.99722, lon: 120.20242 }, { lat: 23.00092, lon: 120.16062 });
  assert.ok(Math.abs(km - 4.3) < 0.1, String(km));
  assert.equal(t.tripKmText(0.214), '210 公尺');
  assert.equal(t.tripKmText(4.3), '4.3 公里');
  assert.equal(t.tripKmText(0), '10 公尺');
});

test('依距離排順序：第一站不動、旅宿最後', () => {
  const trip = build(
    spot('a', 23, 120), spot('hotel', 23, 120.05, 'Hotel'), spot('d', 23, 120.3), spot('b', 23, 120.1), spot('c', 23, 120.2),
  );
  const sorted = t.tripSortDay(trip, 0);
  assert.deepEqual(plain(sorted.days[0]), ['a', 'd', 'c', 'b', 'hotel']);
  assert.equal(t.tripSortDay(sorted, 0), sorted);
});

test('排出來跟逐一比對全部順序的最短結果一樣', () => {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const permute = (list) => (list.length < 2 ? [list]
    : list.flatMap((x) => permute(list.filter((y) => y !== x)).map((rest) => [x, ...rest])));
  for (let round = 0; round < 20; round += 1) {
    const trip = build(...['a', 'b', 'c', 'd', 'e', 'f'].map((id) => spot(id, 23 + random(), 120 + random())));
    const shortest = Math.min(...permute(['b', 'c', 'd', 'e', 'f']).map((rest) => t.tripRouteKm(trip, ['a', ...rest])));
    assert.ok(Math.abs(t.tripRouteKm(trip, t.tripSortDay(trip, 0).days[0]) - shortest) < 1e-6);
  }
});

test('一天排很多地點也能很快排完，而且不會變長', () => {
  const places = Array.from({ length: 50 }, (_, i) => spot(`p${i}`, 23 + ((i * 37) % 50) / 100, 120 + ((i * 17) % 50) / 100));
  const trip = build(...places);
  const start = Date.now();
  const sorted = t.tripSortDay(trip, 0);
  assert.ok(Date.now() - start < 2000, `${Date.now() - start}ms`);
  assert.ok(t.tripRouteKm(sorted, sorted.days[0]) < t.tripRouteKm(trip, trip.days[0]));
  assert.equal(new Set(sorted.days[0]).size, 50);
});

test('壞掉或被改過的資料會被整理，不會讓網頁出錯', () => {
  [null, 'x', 5, [], {}, { days: 'x' }, { days: [null, 3], places: null }].forEach((raw) => {
    assert.ok(t.tripClean(raw).days.length >= 1);
  });
  const trip = t.tripClean(JSON.parse(`{
    "title": "${'長'.repeat(99)}", "target": 99,
    "days": [["a", "a", "沒有", "bad", "far", "__proto__", "constructor"], ["a"]],
    "places": {
      "a": {"id":"a","resource":"Own","name":"家","lat":"23","lon":120,"img":"javascript:alert(1)"},
      "bad": {"id":"bad","resource":"Script","name":"x","lat":23,"lon":120},
      "far": {"id":"far","resource":"Own","name":"東京","lat":35.6,"lon":139.7},
      "__proto__": {"id":"__proto__","resource":"Own","name":"x","lat":23,"lon":120}
    }}`));
  assert.deepEqual(plain(trip.days), [['a'], []]);
  assert.equal(trip.title.length, 30);
  assert.equal(trip.target, -1);
  assert.equal(trip.places.a.img, '');
  assert.equal(trip.places.a.lat, 23);
});

test('存取：空間不夠時清掉 TDX 快取再存，行程不會不見', () => {
  const fake = (limit) => {
    const store = {};
    const hide = (name, value) => Object.defineProperty(store, name, { value, enumerable: false });
    hide('getItem', (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null));
    hide('removeItem', (k) => { delete store[k]; });
    hide('setItem', (k, v) => {
      const used = Object.keys(store).filter((x) => x !== k).reduce((sum, x) => sum + store[x].length, 0);
      if (used + v.length > limit) throw new Error('QuotaExceededError');
      store[k] = v;
    });
    return store;
  };
  const storage = fake(1000);
  storage.setItem('tdxCache:/api/x', 'x'.repeat(900));
  storage.setItem('其他資料', 'keep');
  const s = load(storage);
  const trip = s.tripAdd(s.tripEmpty(), spot('a', 23, 120), 0);
  assert.equal(s.tripSave(trip), true);
  assert.deepEqual(plain(s.tripLoad()), plain(trip));
  assert.equal(storage.getItem('其他資料'), 'keep');
  assert.equal(storage.getItem('tdxCache:/api/x'), null);
  assert.equal(load(fake(10)).tripSave(trip), false);
  storage.setItem('taiwanRoamingTrip', '{壞掉');
  assert.equal(s.tripCount(s.tripLoad()), 0);
});
