// 用地址或車站名稱查位置（OpenStreetMap，經過 netlify/functions/geocode.mjs）

/* eslint-disable no-unused-vars */

// 送出前整理：門牌號碼和樓層不送出去（可能是使用者的住家，而且資料裡也沒有門牌）
// → { q: 要查的文字, cut: 有沒有拿掉門牌 }
function tripGeoText(text) {
  const clean = String(text).normalize('NFKC').replace(/\s+/g, '').replace(/^\(?\d{3,6}\)?(?=\D)/, '');
  const q = clean
    .replace(/[\d-]+(之\d+)?號.*$/, '')
    .replace(/([路街段巷弄道])[一二三四五六七八九十百]+號.*$/, '$1')
    .replace(/([路街段巷弄道])\d+([-之]\d+)?$/, '$1');
  return { q: q.slice(0, 60), cut: q !== clean };
}

function tripGeoSearch(q) {
  return axios.get(`/api/geocode?q=${encodeURIComponent(q)}`, { timeout: 20000 })
    .then((res) => (Array.isArray(res.data.items) ? res.data.items : []));
}
