// 全站共用：文字處理、卡片、詳情視窗、縣市選單、頁尾年份
//
// gulp 會把所有 js 合併成一支，每一頁都會執行全部程式，
// 所以各檔只放函式宣告，並先確認頁面上有對應的區塊才動作。

/* eslint-disable no-unused-vars */

// ------ 文字處理

// API 的文字一律先轉義才放進畫面，避免資料裡的符號或標籤影響網頁
function esc(text) {
  return String(text === undefined || text === null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 有些資料的介紹帶有 HTML 標籤，轉成純文字並保留換行
function plainText(html) {
  const withBreaks = String(html || '').replace(/<(br|\/p|\/div|\/li)[^>]*>/gi, '\n');
  const doc = new DOMParser().parseFromString(withBreaks, 'text/html');
  return doc.body.textContent.replace(/\r/g, '\n').replace(/[ \t\u3000]*\n\s*/g, '\n').trim();
}

// 有些資料沒有內容時填「無」，當作沒填
function cleanText(html) {
  const text = plainText(html);
  return /^(無|無。|-|NA|N\/A)$/i.test(text) ? '' : text;
}

// 有些縣市沒有照片時會給一張「not-found」預設圖，當作沒有照片
function photoUrl(picture) {
  const url = safeUrl(picture && picture.PictureUrl1);
  return url.indexOf('/not-found/') === -1 ? url : '';
}

function safeUrl(url) {
  return /^https?:\/\//i.test(url || '') ? url : '';
}

// ------ 日期（一律以台灣時間計算，格式 2027-01-02）

function todayInTaiwan(addYears) {
  const now = new Date(Date.now() + 8 * 60 * 60 * 1000);
  if (addYears) now.setUTCFullYear(now.getUTCFullYear() + addYears);
  return now.toISOString().slice(0, 10);
}

function shortDate(date) {
  const parts = date.split('-');
  const monthDay = `${Number(parts[1])}/${Number(parts[2])}`;
  return parts[0] === todayInTaiwan().slice(0, 4) ? monthDay : `${parts[0]}/${monthDay}`;
}

function dateRange(start, end) {
  if (!start && !end) return '';
  if (!end || start === end) return shortDate(start || end);
  if (!start) return `到 ${shortDate(end)} 為止`;
  return `${shortDate(start)} － ${shortDate(end)}`;
}

// 結束日在兩年以後的，視為長期項目（來源資料有些直接填 2126 年）
function isLongTerm(view) {
  return !view.end || view.end > todayInTaiwan(2);
}

function activityDate(view) {
  const today = todayInTaiwan();
  if (isLongTerm(view)) return view.start > today ? `${shortDate(view.start)} 開始` : '長期活動';
  if (view.start && view.start <= today) return `進行中，到 ${shortDate(view.end)} 為止`;
  return dateRange(view.start, view.end);
}

// ------ 資料整理：把 API 的一筆資料整理成畫面要用的欄位

function toView(resource, item) {
  const res = tdxResourceMap()[resource];
  const address = item.PostalAddress || {};
  const codes = item[res.classField] || [];
  const classMap = tdxClassCodeMap(resource);
  return {
    id: item[res.oldId],
    resource,
    name: item[res.oldName] || '',
    place: [address.City, address.Town].filter(Boolean).join(' '),
    desc: cleanText(item.Description),
    img: photoUrl(item.Picture),
    address: item.Address || '',
    phone: item.Phone || '',
    site: safeUrl(item.WebsiteUrl),
    time: cleanText(item.OpenTime),
    grade: item.Grade || '',
    tags: Object.keys(classMap).filter((name) => name !== '其他'
      && classMap[name].some((code) => codes.indexOf(code) !== -1)),
    start: (item.StartTime || '').slice(0, 10),
    end: (item.EndTime || '').slice(0, 10),
    lat: item.Position && item.Position.PositionLat,
    lon: item.Position && item.Position.PositionLon,
  };
}

// ------ 照片：沒有照片或照片失效時，換成淺綠色底

function photoHtml(view, alt) {
  if (!view.img) return '<div class="photo photo-empty"></div>';
  return `<div class="photo"><img src="${esc(view.img)}" alt="${esc(alt || '')}" loading="lazy" referrerpolicy="no-referrer"></div>`;
}

function initPhotoFallback() {
  // 圖片的 error 事件不會往上傳，要在捕捉階段攔
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img.tagName !== 'IMG' || !img.parentElement || !img.parentElement.classList.contains('photo')) return;
    img.parentElement.classList.add('photo-empty');
    img.remove();
  }, true);
}

// ------ 詳情視窗

// 卡片上的按鈕：點整張卡片都會打開詳情
function detailButton(view) {
  window.detailViews = window.detailViews || [];
  window.detailViews.push(view);
  return `<button type="button" class="card-button" data-bs-toggle="modal" data-bs-target="#detailModal" data-view="${window.detailViews.length - 1}">${esc(view.name)}</button>`;
}

function detailRow(label, html) {
  return html ? `<div><dt>${label}</dt><dd>${html}</dd></div>` : '';
}

// top：放在照片下面的按鈕，預設是「加入行程」
function showDetail(view, top) {
  const map = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${view.name} ${view.address}`)}`;
  const tel = view.phone.replace(/[^\d+#-]/g, '');
  document.querySelector('#detailTitle').textContent = view.name;
  document.querySelector('#detailBody').innerHTML = `
    ${view.img ? photoHtml(view, view.name) : ''}
    ${top === undefined ? tripButtonHtml(view) : top}
    <dl class="detail-list">
      ${detailRow('活動日期', view.resource === 'Activity' ? esc(isLongTerm(view) ? activityDate(view) : dateRange(view.start, view.end)) : '')}
      ${detailRow('類型', esc((view.tags || []).join('、')))}
      ${detailRow('星級', esc(view.grade))}
      ${detailRow('開放時間', esc(view.time))}
      ${detailRow('地址', view.address ? `<a href="${esc(map)}" target="_blank" rel="noopener">${esc(view.address)}</a>` : '')}
      ${detailRow('電話', view.phone ? `<a href="tel:${esc(tel)}">${esc(view.phone)}</a>` : '')}
      ${detailRow('網站', view.site ? `<a href="${esc(view.site)}" target="_blank" rel="noopener">前往官方網站</a>` : '')}
    </dl>
    ${view.desc ? `<p class="detail-desc">${esc(view.desc)}</p>` : ''}`;
}

function initDetailModal() {
  document.querySelector('#detailModal').addEventListener('show.bs.modal', (e) => {
    const view = e.relatedTarget && (window.detailViews || [])[e.relatedTarget.dataset.view];
    if (view) showDetail(view);
  });
}

// ------ 縣市選單（首頁與四個列表頁共用）

function cityNames() {
  return {
    Taipei: '臺北市',
    NewTaipei: '新北市',
    Keelung: '基隆市',
    Taoyuan: '桃園市',
    Hsinchu: '新竹市',
    HsinchuCounty: '新竹縣',
    YilanCounty: '宜蘭縣',
    MiaoliCounty: '苗栗縣',
    Taichung: '臺中市',
    ChanghuaCounty: '彰化縣',
    NantouCounty: '南投縣',
    YunlinCounty: '雲林縣',
    Chiayi: '嘉義市',
    ChiayiCounty: '嘉義縣',
    Tainan: '臺南市',
    Kaohsiung: '高雄市',
    PingtungCounty: '屏東縣',
    HualienCounty: '花蓮縣',
    TaitungCounty: '臺東縣',
    PenghuCounty: '澎湖縣',
    KinmenCounty: '金門縣',
    LienchiangCounty: '連江縣（馬祖）',
  };
}

function initCitySelects() {
  const names = cityNames();
  const options = Object.keys(names).map((key) => `<option value="${key}">${names[key]}</option>`).join('');
  document.querySelectorAll('[data-cities]').forEach((select) => {
    select.innerHTML = `<option value="">全部縣市</option>${options}`;
  });
}

function initCommon() {
  document.querySelector('[data-year]').textContent = todayInTaiwan().slice(0, 4);
  initCitySelects();
  initPhotoFallback();
  initDetailModal();
}

initCommon();
