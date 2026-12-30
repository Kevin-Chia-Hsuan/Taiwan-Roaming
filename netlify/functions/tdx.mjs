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
//
// 備用資料：每種查詢最近一次成功的結果會存進 Netlify Blobs。
// TDX 回 429、5xx 或連不上時，改回傳 7 天內的備用資料（標頭帶 X-TDX-Stale: 1）。

import { createHash } from 'node:crypto';
import { getStore } from '@netlify/blobs';

const TOKEN_URL = 'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token';
const TDX_BASE = 'https://tdx.transportdata.tw/api/tourism/service/odata/V2/Tourism/';

// 只開放網站用得到的 4 種資料，避免代理被拿去查其他東西
const ALLOWED_RESOURCES = ['Attraction', 'Restaurant', 'Hotel', 'Event'];
// 只轉送這些查詢參數
const ALLOWED_PARAMS = ['$filter', '$orderby', '$top', '$skip', '$select', '$format'];

const BACKUP_STORE = 'tdx-backup';
const BACKUP_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const UPSTREAM_TIMEOUT = 20 * 1000;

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
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT),
  });
  if (!res.ok) {
    const err = new Error(`取得 TDX token 失敗（HTTP ${res.status}）`);
    err.status = res.status;
    throw err;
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

// TDX 暫時性的問題（流量超限、伺服器錯誤）才用備用資料；
// 金鑰錯誤、查詢語法錯誤要照實回報，不能被舊資料蓋住
function isTemporary(status) {
  return status === 429 || status >= 500;
}

function fetchTdx(url, token) {
  return fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT),
  });
}

function backupKey(resource, query) {
  return `${resource}/${createHash('sha256').update(query.toString()).digest('hex')}`;
}

// 存備用資料。倉庫出問題只記錄，不影響網站
async function saveBackup(key, body) {
  try {
    const data = JSON.parse(body);
    // 空結果不存，避免 TDX 異常時把好的備用資料蓋掉
    if (!Array.isArray(data.value) || data.value.length === 0) return;
    await getStore(BACKUP_STORE).set(key, body, { metadata: { savedAt: Date.now() } });
  } catch (err) {
    console.error('備用資料寫入失敗', err);
  }
}

// 讀備用資料；沒有、過期或倉庫出問題都回傳 null
async function readBackup(key) {
  try {
    const backup = await getStore(BACKUP_STORE).getWithMetadata(key);
    if (!backup || !(Date.now() - backup.metadata.savedAt < BACKUP_MAX_AGE)) return null;
    return new Response(backup.data, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=0, must-revalidate',
        // 舊資料只快取 1 分鐘，讓網站盡快換回新資料
        'Netlify-CDN-Cache-Control': 'public, durable, s-maxage=60',
        'X-TDX-Stale': '1',
      },
    });
  } catch (err) {
    console.error('備用資料讀取失敗', err);
    return null;
  }
}

export default async (req, context) => {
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

  const key = backupKey(resource, query);

  try {
    let token = await getToken();
    let upstream = await fetchTdx(upstreamUrl, token);

    // token 過期 → 重拿一次再試
    if (upstream.status === 401) {
      token = await getToken(true);
      upstream = await fetchTdx(upstreamUrl, token);
    }

    const body = await upstream.text();

    if (!upstream.ok) {
      if (isTemporary(upstream.status)) {
        console.warn(`TDX 回應 HTTP ${upstream.status}，改用備用資料`);
        const backup = await readBackup(key);
        if (backup) return backup;
      }
      // 錯誤不快取；429 時把 TDX 建議的等待秒數傳回給前端
      const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
      const retryAfter = upstream.headers.get('retry-after');
      if (retryAfter) headers['Retry-After'] = retryAfter;
      return new Response(body || JSON.stringify({ message: `TDX 回應 HTTP ${upstream.status}` }), {
        status: upstream.status,
        headers,
      });
    }

    // 回應送出後才在背景存備用資料，訪客不用等
    const saving = saveBackup(key, body);
    if (context && context.waitUntil) context.waitUntil(saving);
    else await saving;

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
    // fetch 連線失敗是 TypeError，逾時是 TimeoutError
    if (isTemporary(err.status) || err.name === 'TypeError' || err.name === 'TimeoutError') {
      const backup = await readBackup(key);
      if (backup) return backup;
    }
    return json({ message: err.message }, 500);
  }
};

export const config = {
  path: '/api/tdx/*',
};
