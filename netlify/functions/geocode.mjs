// 地址查位置的代理（Netlify Function）：GET /api/geocode?q=臺南市中西區民族路二段
//
// 資料來源是 OpenStreetMap 的公用服務 Nominatim，使用規定：
//   https://operations.osmfoundation.org/policies/nominatim/
// 規定要求：全站合計每秒最多 1 次、要表明是哪個網站、要暫存結果、要標示來源、不能邊打邊查、不要送出個人資料。
// 所以一律經過這支代理；前端送來之前已經把門牌號碼拿掉，這裡再拿掉一次。
// 對方要求停用時：把環境變數 GEOCODE_OFF 設成 1 再重新部署，使用者仍可直接在地圖上點位置。

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const GAP = 1100; // 兩次查詢至少間隔的毫秒數
const MAX_WAIT = 5000; // 排隊超過這麼久就請使用者稍後再試

let nextAt = 0;

function json(body, status, cache) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cache ? 'public, max-age=86400' : 'no-store',
      // 找到的結果由 Netlify CDN 暫存 30 天，同樣的查詢不會再問一次
      ...(cache ? { 'Netlify-CDN-Cache-Control': `public, durable, s-maxage=${cache}` } : {}),
    },
  });
}

// 排隊：同一個執行環境裡，每次查詢間隔 1.1 秒
async function search(q) {
  const wait = Math.max(0, nextAt - Date.now());
  if (wait > MAX_WAIT) throw Object.assign(new Error('排隊太久'), { status: 429 });
  nextAt = Date.now() + wait + GAP;
  if (wait) await new Promise((resolve) => { setTimeout(resolve, wait); });

  const query = new URLSearchParams({
    q, format: 'jsonv2', limit: '5', countrycodes: 'tw', 'accept-language': 'zh-TW',
  });
  const res = await fetch(`${NOMINATIM}?${query}`, {
    headers: { 'User-Agent': 'TaiwanRoaming/1.0 (+https://taiwan-roaming.netlify.app)' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw Object.assign(new Error(`Nominatim 回應 HTTP ${res.status}`), { status: res.status });
  return res.json();
}

// 「赤嵌里, 中西區, 臺南市, 700, 臺灣」→「臺南市 中西區」
function areaOf(displayName) {
  const parts = String(displayName).split(',').map((part) => part.trim());
  const city = parts.find((part) => /^.{2}[市縣]$/.test(part) && !/^(竹北|苗栗|頭份|彰化|員林|南投|斗六|太保|朴子|屏東|宜蘭|花蓮|臺東|馬公)市$/.test(part));
  const town = parts.find((part) => part !== city && /^.{1,4}[區鄉鎮市]$/.test(part) && !/新板|分區|特區/.test(part));
  return [city, town].filter(Boolean).join(' ');
}

function toItems(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map((item) => ({
    name: String(item.name || String(item.display_name).split(',')[0]).slice(0, 60),
    area: areaOf(item.display_name),
    lat: Number(item.lat),
    lon: Number(item.lon),
  })).filter((item) => {
    // 同一條路常常被切成好幾段，只留第一段
    const key = `${item.name}|${item.area}`;
    if (!Number.isFinite(item.lat) || !Number.isFinite(item.lon) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export default async (req) => {
  if (req.method !== 'GET') return json({ message: 'Method Not Allowed' }, 405);
  if (process.env.GEOCODE_OFF) return json({ message: '地址查詢暫停使用' }, 503);

  const q = (new URL(req.url).searchParams.get('q') || '').trim().replace(/[\d-]+(之\d+)?號.*$/, '');
  if (q.length < 2 || q.length > 60) return json({ message: '請輸入 2 到 60 個字' }, 400);

  try {
    let items = toItems(await search(q));
    // 巷弄查不到就改查那條路
    const road = q.replace(/\d+[巷弄].*$/, '');
    if (!items.length && road !== q && road.length >= 2) items = toItems(await search(road));
    return json({ items }, 200, items.length ? 30 * 24 * 3600 : 24 * 3600);
  } catch (err) {
    console.error('地址查詢失敗', err.message); // 不記錄使用者查了什麼
    return json({ message: '地址查詢暫時無法使用' }, err.status === 429 ? 429 : 502);
  }
};

export const config = {
  path: '/api/geocode',
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
