// 品嘗美食頁
//
// TDX 的美食資料大多沒有照片（2027-01 查證：前 500 筆 0 張，臺南 500 筆 0 張），
// 所以這頁以文字為主，有照片的才放照片；沒帶條件時先列介紹最完整的臺南。
function initFoods() {
  const config = {
    page: 'foods',
    resource: 'Restaurant',
    label: '美食',
    textFirst: true,
    defaultCity: 'Tainan',
    meta: (view) => view.tags.slice(0, 2).join('、'),
  };
  config.load = (state) => loadPlaces(config, state);
  initListPage(config);
}

initFoods();
