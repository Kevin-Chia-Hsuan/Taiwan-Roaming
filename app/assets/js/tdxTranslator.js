// TDX 觀光 API 翻譯層
//
// 背景：TDX 已下架舊版 api/basic/v2/Tourism/... 觀光 API，
// 改為「觀光資料庫」api/tourism/service/odata/V2/Tourism/...，網址、篩選語法、欄位格式都不同。
// 這支檔案負責：
//   1. tdxTranslateUrl()：把網站原本寫的「舊網址」翻成「新網址」
//   2. tdxToLegacy()：把新 API 回傳的資料轉回「舊欄位格式」，讓畫面程式不用改
//
// 代碼依據：交通部觀光署《觀光資料標準 V2.1》（民國 114 年 11 月）第 14、18、20 節
// 注意：gulp 會把所有 js 合併成一支，本檔一律只用函式宣告（會提升），不放頂層變數。

/* eslint-disable no-unused-vars */

// 新版網址：打自己網站的代理（netlify/functions/tdx.mjs），由代理帶金鑰去
// https://tdx.transportdata.tw/api/tourism/service/odata/V2/Tourism/ 拿資料
function tdxNewBaseUrl() {
  return '/api/tdx/';
}

// 舊資源名稱 → 新資源名稱與欄位
function tdxResourceMap() {
  return {
    ScenicSpot: {
      newName: 'Attraction', id: 'AttractionID', name: 'AttractionName', classField: 'AttractionClasses', oldId: 'ScenicSpotID', oldName: 'ScenicSpotName',
    },
    Restaurant: {
      newName: 'Restaurant', id: 'RestaurantID', name: 'RestaurantName', classField: 'CuisineClasses', oldId: 'RestaurantID', oldName: 'RestaurantName',
    },
    Hotel: {
      newName: 'Hotel', id: 'HotelID', name: 'HotelName', classField: 'HotelClasses', oldId: 'HotelID', oldName: 'HotelName',
    },
    Activity: {
      newName: 'Event', id: 'EventID', name: 'EventName', classField: 'EventClasses', oldId: 'ActivityID', oldName: 'ActivityName',
    },
  };
}

// 舊網址的英文縣市 → 新版縣市代碼（用代碼比對，避免「台／臺」寫法不一致）
function tdxCityCodeMap() {
  return {
    Taipei: '63000',
    NewTaipei: '65000',
    Taoyuan: '68000',
    Taichung: '66000',
    Tainan: '67000',
    Kaohsiung: '64000',
    Keelung: '10017',
    Hsinchu: '10018',
    HsinchuCounty: '10004',
    MiaoliCounty: '10005',
    ChanghuaCounty: '10007',
    NantouCounty: '10008',
    YunlinCounty: '10009',
    ChiayiCounty: '10010',
    Chiayi: '10020',
    PingtungCounty: '10013',
    YilanCounty: '10002',
    HualienCounty: '10015',
    TaitungCounty: '10014',
    KinmenCounty: '09020',
    PenghuCounty: '10016',
    LienchiangCounty: '09007',
  };
}

// 網站下拉選單的中文分類 → 新版分類代碼（一個舊分類可能對應多個新代碼）
function tdxClassCodeMap(resource) {
  const maps = {
    // 景點類型代碼 (AttractionClassEnum)
    ScenicSpot: {
      文化類: [1],
      生態類: [2],
      古蹟類: [3],
      廟宇類: [4],
      藝術類: [5],
      國家風景區類: [8],
      休閒農場類: [9],
      溫泉類: [10],
      自然風景類: [11],
      遊憩類: [12],
      體育健身類: [13],
      觀光工廠類: [14],
      都會公園類: [15],
      林場類: [16, 17],
      其他: [254],
    },
    // 餐飲料理類型代碼 (CuisineClassEnum)
    Restaurant: {
      中式美食: [1, 2, 3],
      異國料理: [4, 5, 96, 97, 98, 99],
      夜市小吃: [100],
      甜點冰品: [101],
      火烤料理: [105],
      地方特產: [115],
      伴手禮: [116],
      素食: [200, 201],
      其他: [254],
    },
    // 旅宿類型代碼 (HotelClassEnum)
    Hotel: {
      國際觀光旅館: [1],
      一般觀光旅館: [2],
      一般旅館: [3],
      民宿: [4],
    },
    Activity: {},
  };
  return maps[resource] || {};
}

// 把舊的 $filter 語法翻成新語法
function tdxTranslateFilter(resource, oldFilter) {
  const res = tdxResourceMap()[resource];
  let filter = oldFilter;

  // contains(Class1,'遊憩類') / contains(Class,'民宿') → AttractionClasses/any(c: c eq 12)
  filter = filter.replace(/contains\(\s*Class\d?\s*,\s*'([^']*)'\s*\)/g, (m, className) => {
    const codes = tdxClassCodeMap(resource)[className];
    // 對不到代碼的分類 → 給一個不存在的代碼，結果為空（與舊版查不到資料的行為一致）
    const list = codes && codes.length ? codes : [-1];
    return `(${list.map((code) => `${res.classField}/any(c: c eq ${code})`).join(' or ')})`;
  });

  // contains(ScenicSpotName,'xxx') → contains(AttractionName,'xxx')
  filter = filter.replace(new RegExp(`contains\\(\\s*${res.oldName}\\s*,`, 'g'), `contains(${res.name},`);

  // Picture/PictureUrl1 ne null → 有圖片
  filter = filter.replace(/Picture\/PictureUrl1\s+ne\s+null/g, 'Images/any()');

  return filter;
}

// 舊網址 → 新網址
function tdxTranslateUrl(oldUrl) {
  const match = oldUrl.match(/\/api\/basic\/v2\/Tourism\/(ScenicSpot|Restaurant|Hotel|Activity)(?:\/([A-Za-z]+))?\/?(?:\?(.*))?$/);
  if (!match) return { url: oldUrl, resource: null }; // 不是舊觀光 API，原樣送出

  const resource = match[1];
  const city = match[2];
  const res = tdxResourceMap()[resource];

  // 解析舊網址的參數（舊網址有的有編碼 %24、有的直接寫 $，統一解碼）
  const params = {};
  (match[3] || '').split('&').filter(Boolean).forEach((pair) => {
    const idx = pair.indexOf('=');
    const key = decodeURIComponent(idx === -1 ? pair : pair.slice(0, idx));
    const value = idx === -1 ? '' : decodeURIComponent(pair.slice(idx + 1));
    params[key] = value;
  });

  const filters = [];
  if (city) {
    const cityCode = tdxCityCodeMap()[city];
    filters.push(`PostalAddress/CityCode eq '${cityCode || city}'`);
  }

  // 美食、旅宿的 API 不支援「有圖片」篩選（TDX 端回 500），
  // 改成多抓一些資料回來，由網站自己濾掉沒圖片的（clientImageFilter）
  let clientImageFilter = false;
  const imageOnly = /^\s*Picture\/PictureUrl1\s+ne\s+null\s*$/;
  if (params.$filter && imageOnly.test(params.$filter) && (resource === 'Restaurant' || resource === 'Hotel')) {
    clientImageFilter = true;
  } else if (params.$filter) {
    filters.push(`(${tdxTranslateFilter(resource, params.$filter)})`);
  }

  const top = params.$top ? parseInt(params.$top, 10) : null;
  const skip = params.$skip ? parseInt(params.$skip, 10) : 0;

  const newParams = [];
  if (filters.length) newParams.push(`$filter=${encodeURIComponent(filters.join(' and '))}`);
  if (params.$orderby) {
    // 新版不能用長文字欄位（Description）排序，會回 500 → 改用 ID 排序
    // 活動的 StartTime／EndTime 新版改名為 StartDateTime／EndDateTime
    const orderby = /Description/.test(params.$orderby)
      ? res.id
      : params.$orderby
        .replace(res.oldId, res.id)
        .replace(/\bStartTime\b/g, 'StartDateTime')
        .replace(/\bEndTime\b/g, 'EndDateTime');
    newParams.push(`$orderby=${encodeURIComponent(orderby)}`);
  }
  if (!clientImageFilter) {
    if (top) newParams.push(`$top=${top}`);
    if (skip) newParams.push(`$skip=${skip}`);
  }
  newParams.push('$format=JSON');

  return {
    url: `${tdxNewBaseUrl()}${res.newName}?${newParams.join('&')}`,
    resource,
    clientImageFilter,
    top,
    skip,
  };
}

// 網站端補做「有圖片」篩選，再套用原本的 skip／top
function tdxApplyClientFilter(list, translated) {
  if (!translated.clientImageFilter) return list;
  const withImages = list.filter((item) => item.Picture && item.Picture.PictureUrl1);
  if (!translated.top) return withImages;
  // 有圖片的資料不夠多時，從頭取，避免整區空白
  const start = withImages.length > translated.skip ? translated.skip : 0;
  return withImages.slice(start, start + translated.top);
}

// 組地址：有些資料的街道地址已經含縣市鄉鎮，就不重複加
function tdxFormatAddress(address) {
  const city = address.City || '';
  const town = address.Town || '';
  const street = address.StreetAddress || '';
  if (city && street.startsWith(city)) return street;
  if (town && street.startsWith(town)) return `${city}${street}`;
  return `${city}${town}${street}`;
}

// 新版旅宿星級 → 舊版 Grade 文字
function tdxStarsToGrade(stars) {
  if (!stars) return undefined; // 沒資料 → 讓畫面顯示「未提供星級資料」
  return stars === 6 ? '卓越五星級' : `${stars}星級`;
}

// 新資料 → 舊欄位格式
function tdxToLegacy(resource, item) {
  const res = tdxResourceMap()[resource];
  const address = item.PostalAddress || {};
  const images = item.Images || [];
  const firstImage = images[0];
  const telephones = item.Telephones || [];

  const legacy = {
    ...item,
    [res.oldId]: item[res.id],
    [res.oldName]: item[res.name],
    Description: item.Description || '',
    DescriptionDetail: item.Description || '',
    Address: tdxFormatAddress(address),
    City: address.City || '',
    ZipCode: address.ZipCode || '',
    Phone: telephones.length ? telephones[0].Tel : '',
    OpenTime: item.ServiceTimeInfo || '',
    WebsiteUrl: item.WebsiteUrl || '',
    Position: { PositionLat: item.PositionLat, PositionLon: item.PositionLon },
    // 舊版沒有圖片時是空物件 {}
    Picture: firstImage ? {
      PictureUrl1: firstImage.URL,
      PictureDescription1: firstImage.Name || firstImage.Description || '',
    } : {},
  };

  if (resource === 'Activity') {
    legacy.StartTime = item.StartDateTime;
    legacy.EndTime = item.EndDateTime;
  }
  if (resource === 'Hotel') {
    legacy.Grade = tdxStarsToGrade(item.HotelStars);
  }
  return legacy;
}

// 把整包回應轉成舊格式（舊版回傳陣列，新版回傳 { value: [...] }）
function tdxConvertResponse(resource, data) {
  const list = Array.isArray(data) ? data : ((data && data.value) || []);
  return list.map((item) => tdxToLegacy(resource, item));
}
