// 分享連結的自動測試：npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const t = vm.createContext({ atob, btoa });
['tripStore.js', 'tripShare.js'].forEach((file) => {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../app/assets/js', file), 'utf8'), t);
});
const plain = (value) => JSON.parse(JSON.stringify(value));
const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64url');
const place = (id, resource, name = id) => ({
  id, resource, name, lat: 23, lon: 120.5,
});
// 假裝是 TDX：照編號回資料，gone 裡的當作已經下架
const fakeTdx = (gone = []) => {
  t.tripLookup = (resource, ids) => Promise.resolve(ids.filter((id) => !gone.includes(id)).map((id) => place(id, resource, `名稱${id}`)));
};

function sample() {
  let trip = t.tripAddDay(t.tripSet(t.tripEmpty(), { title: '臺南🍜兩天' }));
  trip = t.tripAdd(trip, place('Attraction_395000000A_000674', 'ScenicSpot'), 0);
  trip = t.tripAdd(trip, place('own_123', 'Own', '阿嬤家 <b>&"'), 0);
  trip = t.tripAdd(trip, place('Restaurant_1_2', 'Restaurant'), 1);
  trip = t.tripAdd(trip, place('OTHER-9', 'Hotel'), 1);
  return t.tripAdd(trip, place('Hotel_A_1', 'Hotel'), -1);
}

test('分享再打開，天數、順序、名稱都一樣', async () => {
  fakeTdx();
  const code = t.tripToCode(sample());
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  const { trip, missing } = await t.tripLoadShared(t.tripFromCode(code));
  assert.equal(missing, 0);
  assert.equal(trip.title, '臺南🍜兩天');
  assert.deepEqual(plain(trip.days), [['Attraction_395000000A_000674', 'own_s1'], ['Restaurant_1_2', 'OTHER-9']]);
  assert.deepEqual(plain(trip.pool), ['Hotel_A_1']);
  assert.equal(trip.places.own_s1.name, '阿嬤家 <b>&"');
});

test('日期和活動會跟著分享，出發和回程地點不會', async () => {
  fakeTdx();
  let trip = t.tripAdd(sample(), { ...place('Event_1_2', 'Activity'), start: '2027-01-10', end: '2027-01-11' }, 0);
  trip = t.tripSet(trip, { date: '2027-01-10', from: place('own_home', 'Own', '我的住家'), back: place('own_b', 'Own', '祕密基地') });
  const code = t.tripToCode(trip);
  assert.doesNotMatch(Buffer.from(code, 'base64url').toString(), /住家|祕密基地/);
  const result = (await t.tripLoadShared(t.tripFromCode(code))).trip;
  assert.equal(result.date, '2027-01-10');
  assert.equal(result.places.Event_1_2.resource, 'Activity');
  assert.equal(result.from, null);
  assert.equal(result.back, 'same');
});

test('已經下架的地點會略過，並算出有幾個', async () => {
  fakeTdx(['Restaurant_1_2', 'Hotel_A_1']);
  const { trip, missing } = await t.tripLoadShared(t.tripFromCode(t.tripToCode(sample())));
  assert.equal(missing, 2);
  assert.deepEqual(plain(trip.days[1]), ['OTHER-9']);
});

test('50 個地點的連結不會太長', () => {
  let trip = t.tripEmpty();
  for (let i = 0; i < 50; i += 1) trip = t.tripAdd(trip, place(`Attraction_395000000A_000${100 + i}`, 'ScenicSpot'), 0);
  const { length } = t.tripToCode(trip);
  assert.ok(length < 2000, String(length));
});

test('壞掉或被改過的連結不會出錯，也不能夾帶查詢語法', () => {
  ['', '!!!', 'abc', 'x'.repeat(30000), undefined].forEach((code) => assert.equal(t.tripFromCode(code), null));
  [null, 5, {}, { v: 2, d: [] }, { v: 1, d: 'x' }, { v: 1, d: [[]] }, { v: 1, d: [null, [null, 3, {}, []]] }]
    .forEach((data) => assert.equal(t.tripFromCode(encode(data)), null));

  const shared = t.tripFromCode(encode({
    v: 1,
    t: { a: 1 },
    d: [["A1') or (1 eq 1", 'A1', 'A1', 'Z9', 'a__proto__', ['東京', 35.6, 139.7], ['', 23, 120], ['好', 23, 120]]],
  }));
  assert.deepEqual(plain(shared.lookup.ScenicSpot), ['Attraction_1', '__proto__']);
  assert.deepEqual(Object.values(plain(shared.places)).map((x) => x.name), ['好']);

  const many = t.tripFromCode(encode({ v: 1, d: Array(20).fill(Array.from({ length: 60 }, (_, i) => `A${i}`)) }));
  assert.equal(many.lookup.ScenicSpot.length, 50);
  assert.equal(many.days.length, 7);
});
