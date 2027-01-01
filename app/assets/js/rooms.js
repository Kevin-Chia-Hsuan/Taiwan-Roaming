// 舒適旅宿頁
function initRooms() {
  const config = {
    page: 'rooms',
    resource: 'Hotel',
    label: '旅宿',
    defaultUrl: 'https://tdx.transportdata.tw/api/basic/v2/Tourism/Hotel?%24filter=Picture%2FPictureUrl1%20ne%20null&%24top=120&%24format=JSON',
    defaultText: (count) => `先列出 ${count} 間有照片的旅宿，用上面的條件可以找更多`,
    meta: (view) => [view.tags[0], view.grade].filter(Boolean).join('、'),
  };
  config.load = (state) => loadPlaces(config, state);
  initListPage(config);
}

initRooms();
