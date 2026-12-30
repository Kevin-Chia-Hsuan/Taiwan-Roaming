/* global axios */

// TDX 觀光 API 前端呼叫工具
//
// 用法：所有 TDX API 一律用 tdxGet(url) 取代 axios.get(url, {...})
// - 前端「沒有」金鑰：請求會送到自己網站的代理 /api/tdx/...（netlify/functions/tdx.mjs），
//   由代理帶上金鑰去打 TDX。金鑰設定在 Netlify 後台的環境變數。
// - 舊版觀光 API 網址會自動翻成新版網址，回傳資料也會轉回舊欄位格式（見 tdxTranslator.js）
//
// 注意：gulp 會把所有 js 合併成一支，本檔不一定最先執行，
// 所以一律只用函式宣告（會提升），不放頂層變數。

/* eslint-disable no-unused-vars */

function tdxWait(ms) {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

// 排隊送出：一次只送一支，每支間隔一點時間，避免同時打太多支撞到 TDX 額度上限（429）
function tdxEnqueue(task) {
  const run = (window.tdxQueue || Promise.resolve()).then(task);
  window.tdxQueue = run.catch(() => {}).then(() => tdxWait(300));
  return run;
}

// 實際送出請求
// 429（超過額度，觀光 API 每把金鑰每分鐘只能 5 次）：照回傳的 retry-after 秒數等待後重試，最多 2 次
function tdxRequest(url, retryCount) {
  const tried = retryCount || 0;
  return axios.get(url).catch((err) => {
    const status = err.response && err.response.status;
    if (status === 429 && tried < 2) {
      const headers = err.response.headers || {};
      const retryAfter = Math.min(parseInt(headers['retry-after'], 10) || 15, 60);
      console.warn(`TDX API 達到每分鐘次數上限，${retryAfter} 秒後自動重試…`);
      return tdxWait(retryAfter * 1000 + 500).then(() => tdxRequest(url, tried + 1));
    }
    if (status === 429) {
      console.warn('TDX API 呼叫次數已達上限（429），請稍後再試');
    }
    throw err;
  });
}

// 畫面下方的提示文字；傳空字串就是收起來
function tdxShowNotice(text) {
  let notice = document.querySelector('.tdx-notice');
  if (!notice) {
    notice = document.createElement('div');
    notice.className = 'tdx-notice';
    notice.setAttribute('role', 'status');
    document.body.appendChild(notice);
  }
  notice.textContent = text;
  notice.hidden = !text;
}

// 追蹤請求：等超過 1 秒顯示「載入中」，全部結束後收起；有失敗就提示 8 秒
function tdxTrack(promise) {
  const state = window.tdxNoticeState || { pending: 0, error: '' };
  window.tdxNoticeState = state;

  if (state.pending === 0) {
    clearTimeout(state.timer);
    state.error = '';
    tdxShowNotice('');
    state.timer = setTimeout(() => tdxShowNotice('資料載入中，請稍候…'), 1000);
  }
  state.pending += 1;

  const finish = () => {
    state.pending -= 1;
    if (state.pending > 0) return;
    clearTimeout(state.timer);
    tdxShowNotice(state.error);
    if (state.error) state.timer = setTimeout(() => tdxShowNotice(''), 8000);
  };

  return promise.then((res) => {
    finish();
    return res;
  }, (err) => {
    const status = err.response && err.response.status;
    state.error = status === 429
      ? '目前查詢人數較多，請稍後再試'
      : '資料載入失敗，請稍後再試';
    finish();
    throw err;
  });
}

// 代理回傳的是備用舊資料嗎？是的話不存進瀏覽器快取，下次才拿得到新資料
function tdxIsStale(res) {
  return Boolean(res.headers && res.headers['x-tdx-stale']);
}

// 快取：同一個查詢 1 小時內直接用存起來的資料，不重複打 API（省額度）
function tdxCacheKey(url) {
  return `tdxCache:${url}`;
}

function tdxReadCache(url) {
  try {
    const cached = JSON.parse(localStorage.getItem(tdxCacheKey(url)));
    if (cached && cached.expiresAt > Date.now()) return cached.data;
    if (cached) localStorage.removeItem(tdxCacheKey(url));
  } catch (e) {
    // 略過
  }
  return null;
}

function tdxWriteCache(url, data) {
  try {
    localStorage.setItem(tdxCacheKey(url), JSON.stringify({
      data,
      expiresAt: Date.now() + 60 * 60 * 1000,
    }));
  } catch (e) {
    // 資料太大存不下（瀏覽器上限約 5MB）就不快取
  }
}

// 打 TDX API（取代 axios.get）
function tdxGet(oldUrl) {
  const translated = tdxTranslateUrl(oldUrl);
  const { url, resource } = translated;
  const convert = (data) => (resource
    ? tdxApplyClientFilter(tdxConvertResponse(resource, data), translated)
    : data);

  const cached = tdxReadCache(url);
  if (cached) return Promise.resolve({ data: convert(cached), status: 200, fromCache: true });

  if (translated.clientImageFilter) {
    return tdxTrack(tdxFetchWithImages(translated)).then(({ items, stale }) => {
      if (!stale) tdxWriteCache(url, items);
      return { data: convert(items), status: 200 };
    });
  }

  return tdxTrack(tdxEnqueue(() => tdxRequest(url))).then((res) => {
    if (!tdxIsStale(res)) tdxWriteCache(url, res.data);
    return { ...res, data: convert(res.data) };
  });
}

// 美食、旅宿的「只要有圖片」查詢：TDX 端不支援這個篩選，改成一頁 500 筆往後抓，
// 自己挑出有圖片的，湊夠筆數就停，最多 2 頁（觀光 API 每分鐘只能打 5 次，不能抓太多頁）
function tdxFetchWithImages(translated) {
  const pageSize = 500;
  const maxPages = 2;
  const need = translated.top ? translated.skip + translated.top : Infinity;
  const joiner = translated.url.includes('?') ? '&' : '?';
  const collected = [];
  let stale = false;

  const fetchPage = (page) => tdxEnqueue(() => tdxRequest(
    `${translated.url}${joiner}$top=${pageSize}&$skip=${page * pageSize}`,
  )).then((res) => {
    if (tdxIsStale(res)) stale = true;
    const list = (res.data && res.data.value) || [];
    list.forEach((item) => {
      if (item.Images && item.Images.length) collected.push(item);
    });
    const isLastPage = list.length < pageSize;
    if (collected.length >= need || isLastPage || page + 1 >= maxPages) return { items: collected, stale };
    return fetchPage(page + 1);
  });

  return fetchPage(0);
}
