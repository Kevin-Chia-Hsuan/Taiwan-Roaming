// 地址查詢的自動測試：npm test（不會真的連到 OpenStreetMap）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import handler from '../netlify/functions/geocode.mjs';

const t = vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('../app/assets/js/tripGeo.js', import.meta.url), 'utf8'), t);

const road = (name, extra = '中西區, 三份仔, 臺南市, 700, 臺灣') => ({
  name, display_name: `${name}, 赤嵌里, ${extra}`, lat: '23', lon: '120.2',
});
// 換掉連線，記下每次查了什麼
function mock(answer) {
  const asked = [];
  globalThis.fetch = async (url, options) => {
    const q = new URL(url).searchParams.get('q');
    asked.push({ q, at: Date.now(), agent: options.headers['User-Agent'] });
    const result = answer(q);
    return new Response(JSON.stringify(result.body ?? result), { status: result.status ?? 200 });
  };
  return asked;
}
const ask = (q) => handler(new Request(`https://x.test/api/geocode?q=${encodeURIComponent(q)}`));

test('門牌、樓層、郵遞區號不會送出去', () => {
  const cases = {
    '700 臺南市中西區民族路二段212號': '臺南市中西區民族路二段',
    '新北市板橋區文化路一段188巷5弄3之2號4樓': '新北市板橋區文化路一段188巷5弄',
    '中山路１００號': '中山路',
    '中山路100-3號': '中山路',
    '中山路十二號': '中山路',
    '民族路二段212': '民族路二段',
  };
  Object.entries(cases).forEach(([input, q]) => assert.deepEqual({ ...t.tripGeoText(input) }, { q, cut: true }, input));
  ['臺南車站', '台北101', '文化路一段188巷'].forEach((q) => assert.deepEqual({ ...t.tripGeoText(q) }, { q, cut: false }));
});

test('整理結果：同一條路只留一筆、縣市寫在前面，並且可以暫存', async () => {
  const asked = mock(() => [road('民族路二段'), road('民族路二段'), road('民族路二段', '鹿港鎮, 彰化縣, 505, 臺灣')]);
  const res = await ask('民族路二段212號');
  const { items } = await res.json();
  assert.deepEqual(items.map((x) => [x.name, x.area]), [['民族路二段', '臺南市 中西區'], ['民族路二段', '彰化縣 鹿港鎮']]);
  assert.equal(asked[0].q, '民族路二段');
  assert.match(asked[0].agent, /TaiwanRoaming/);
  assert.match(res.headers.get('Netlify-CDN-Cache-Control'), /s-maxage=2592000/);
});

test('巷弄查不到改查路，兩次查詢間隔至少 1 秒', async () => {
  const asked = mock((q) => (q === '中山路' ? [road('中山路')] : []));
  const { items } = await (await ask('中山路9巷2弄')).json();
  assert.equal(items.length, 1);
  assert.deepEqual(asked.map((x) => x.q), ['中山路9巷2弄', '中山路']);
  assert.ok(asked[1].at - asked[0].at >= 1000);
});

test('太短、太長、對方失敗或停用時，回覆錯誤而且不暫存', async () => {
  const asked = mock(() => ({ status: 503, body: {} }));
  assert.equal((await ask('路')).status, 400);
  assert.equal((await ask('路'.repeat(61))).status, 400);
  assert.equal(asked.length, 0);
  const failed = await ask('臺南車站');
  assert.equal(failed.status, 502);
  assert.equal(failed.headers.get('Cache-Control'), 'no-store');
  process.env.GEOCODE_OFF = '1';
  assert.equal((await ask('臺南車站')).status, 503);
  delete process.env.GEOCODE_OFF;
});
