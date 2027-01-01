// 探索景點頁
function initTours() {
  const config = {
    page: 'tours',
    resource: 'ScenicSpot',
    label: '景點',
    defaultUrl: 'https://tdx.transportdata.tw/api/basic/v2/Tourism/ScenicSpot?%24filter=Picture%2FPictureUrl1%20ne%20null&%24top=120&%24format=JSON',
    defaultText: (count) => `先列出 ${count} 個有照片的景點，用上面的條件可以找更多`,
    meta: (view) => view.tags.slice(0, 2).join('、'),
  };
  config.load = (state) => loadPlaces(config, state);
  initListPage(config);
}

initTours();
