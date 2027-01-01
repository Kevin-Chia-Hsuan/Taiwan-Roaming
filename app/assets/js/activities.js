// 節慶活動頁
function initActivities() {
  initListPage({
    page: 'activities',
    resource: 'Activity',
    label: '活動',
    defaultText: (count) => `接下來有 ${count} 個活動`,
    meta: activityDate,
    load: loadActivities,
  });
}

initActivities();
