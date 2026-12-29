// TDX 觀光 API 代理（Netlify Function）
//
// 用途：把 TDX 金鑰藏在伺服器端，前端只打 /api/tdx/...，看不到金鑰。
//   前端：GET /api/tdx/Attraction?$filter=...&$top=6
//   代理：帶上 token 去打 https://tdx.transportdata.tw/api/tourism/service/odata/V2/Tourism/Attraction?...
//
// 金鑰設定：Netlify 後台 → Site configuration → Environment variables
//   TDX_CLIENT_ID、TDX_CLIENT_SECRET
//
// 快取：成功的回應交給 Netlify CDN 快取 1 小時，所有訪客共用，
// 大幅減少打到 TDX 的次數（TDX 觀光 API 每把金鑰每分鐘只能 5 次）。

const TOKEN_URL = 'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token';
const TDX_BASE = 'https://tdx.transportdata.tw/api/tourism/service/odata/V2/Tourism/';

// 只開放網站用得到的 4 種資料，避免代理被拿去查其他東西
const ALLOWED_RESOURCES = ['Attraction', 'Restaurant', 'Hotel', 'Event'];
// 只轉送這些查詢參數
const ALLOWED_PARAMS = ['$filter', '$orderby', '$top', '$skip', '$select', '$format'];

// token 暫存在記憶體：同一個 Function 實例還活著時可以重複使用
let cachedToken = null;
let cachedTokenExpiresAt = 0;

async function getToken(forceRefresh = false) {
  if (!forceRefresh && cachedToken && Date.now() < cachedTokenExpiresAt - 60 * 1000) {
    return cachedToken;
  }

  const clientId = process.env.TDX_CLIENT_ID;
  const clientSecret = process.env.TDX_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('尚未設定環境變數 TDX_CLIENT_ID / TDX_CLIENT_SECRET');
  }

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
  if (!res.ok) {
    throw new Error(`取得 TDX token 失敗（HTTP ${res.status}）`);
  }

  const data = await res.json();
  cachedToken = data.access_token;
  cachedTokenExpiresAt = Date.now() + (data.expires_in || 3600) * 1000;
  return cachedToken;
}

function json(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export default async (req) => {
  if (req.method !== 'GET') {
    return json({ message: 'Method Not Allowed' }, 405);
  }

  const url = new URL(req.url);
  const resource = url.pathname.replace(/^\/api\/tdx\/?/, '').split('/')[0];
  if (!ALLOWED_RESOURCES.includes(resource)) {
    return json({ message: `不支援的資料類型：${resource || '(空)'}` }, 404);
  }

  // 只保留允許的參數
  const query = new URLSearchParams();
  ALLOWED_PARAMS.forEach((key) => {
    const value = url.searchParams.get(key);
    if (value !== null) query.set(key, value);
  });
  query.set('$format', 'JSON');
  const upstreamUrl = `${TDX_BASE}${resource}?${query.toString()}`;

  try {
    let token = await getToken();
    let upstream = await fetch(upstreamUrl, { headers: { Authorization: `Bearer ${token}` } });

    // token 過期 → 重拿一次再試
    if (upstream.status === 401) {
      token = await getToken(true);
      upstream = await fetch(upstreamUrl, { headers: { Authorization: `Bearer ${token}` } });
    }

    const body = await upstream.text();

    if (!upstream.ok) {
      // 錯誤不快取；429 時把 TDX 建議的等待秒數傳回給前端
      const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
      const retryAfter = upstream.headers.get('retry-after');
      if (retryAfter) headers['Retry-After'] = retryAfter;
      return new Response(body || JSON.stringify({ message: `TDX 回應 HTTP ${upstream.status}` }), {
        status: upstream.status,
        headers,
      });
    }

    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        // 瀏覽器端每次都向 CDN 確認（前端另有自己的 1 小時快取）
        'Cache-Control': 'public, max-age=0, must-revalidate',
        // Netlify CDN 快取 1 小時，所有訪客共用；過期後 10 分鐘內先給舊資料、背景更新
        'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=3600, stale-while-revalidate=600',
      },
    });
  } catch (err) {
    console.error(err);
    return json({ message: err.message }, 500);
  }
};

export const config = {
  path: '/api/tdx/*',
};
