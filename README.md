# 漫遊台灣·Tai Roaming

👉 線上網站：<https://taiwan-roaming.netlify.app>

## 作品說明

網站設計者：張嘉軒

漫遊台灣·Tai Roaming 網站為參與 THE F2E 精神時光屋活動主題「台灣旅遊景點導覽」之非商用設計面試作品。

「觀光資訊」之部份資料，取自「中華民國交通部 TDX 運輸資料流通服務平臺」，其他網站相關之文字、圖片均屬來源作者所有。

## 架構

```
訪客瀏覽器 ──→ /api/tdx/...（Netlify Function，金鑰放在環境變數）──→ TDX 觀光資料庫 API
```

- **前端**：Gulp 編譯 SCSS、JavaScript、ejs 版型，輸出到 `dist`
- **TDX 代理**：`netlify/functions/tdx.mjs`。TDX 金鑰只存在 Netlify 環境變數，前端程式碼裡沒有金鑰
- **快取**：代理的回應由 Netlify CDN 快取 1 小時、所有訪客共用；瀏覽器端另外快取 1 小時
- **翻譯層**：`app/assets/js/tdxTranslator.js` 把舊版觀光 API 的網址與欄位轉成新版「觀光資料庫」API，畫面程式不用改

## 部署（Netlify）

push 到 GitHub 的 `main` 分支後，Netlify 會自動編譯並上線，不需要手動部署。

編譯設定寫在 `netlify.toml`：

| 項目 | 設定 |
|---|---|
| Build command | `npm run build` |
| Publish directory | `dist` |
| Functions directory | `netlify/functions` |
| Node 版本 | 20 |

### 環境變數

在 Netlify 後台 **Site configuration → Environment variables** 設定（建議勾選 Contains secret values）：

| Key | 說明 |
|---|---|
| `TDX_CLIENT_ID` | TDX 會員中心 → API 金鑰的 Client Id |
| `TDX_CLIENT_SECRET` | TDX 會員中心 → API 金鑰的 Client Secret |

> 修改環境變數後，要到 **Deploys → Trigger deploy** 重新部署才會生效。

## 本機開發

### 安裝套件

```bash
npm install
```

### 只改畫面（不需要 TDX 資料）

```bash
npx gulp
```

開啟 `http://localhost:8080/`。這個模式**沒有** TDX 代理，所以畫面上不會有景點、美食等資料。

### 需要 TDX 資料（含代理）

1. 安裝 Netlify CLI：`npm install -g netlify-cli`
2. 在專案根目錄建立 `.env`（已列在 `.gitignore`，不會被推上 GitHub）：

   ```
   TDX_CLIENT_ID=你的 Client Id
   TDX_CLIENT_SECRET=你的 Client Secret
   ```

3. 執行 `netlify dev`，開啟 `http://localhost:8888/`

`netlify dev` 會自動啟動 Gulp 開發模式，並把 `/api/tdx/...` 接到代理程式。

### 其他指令

- `npm test`：行程資料與分享連結的自動測試（改 `tripStore.js`、`tripShare.js` 後要跑）
- `npm run build`：正式版編譯（不會開啟瀏覽器），結果在 `dist`
- `npx gulp clean`：清除 `dist` 資料夾

## 畫面設計（2027-01 改版）

- 搜尋條件放在網址，例如 `tours.html?q=老街&city=NewTaipei`，首頁搜尋就是把條件帶到對應的列表頁
- 首頁推薦景點與旅宿是固定清單（`homePicks.js`），照片放在 `app/assets/images/home`，不耗用 TDX 額度；要換景點就改這份清單
- 首頁近期活動是即時資料：只放還沒結束的，排除長期項目（結束日在兩年以後）
- 美食資料大多沒有照片，所以美食頁用文字卡片，預設先列臺南

## 行程功能（2027-01 新增）

在景點、美食、旅宿、活動頁把地點加入行程，再到「我的行程」（`trip.html`）排每天的順序、看地圖、分享給朋友。不用登入。

- **存放位置**：行程存在使用者自己的瀏覽器（localStorage），換裝置或清除瀏覽資料就不見；要帶走可以用分享連結
- **上限**：7 天、50 個地點，寫在 `tripStore.js` 的 `tripLimits()`
- **依距離排順序**：旅宿放最後，其餘排成直線總距離較短的順序；沒設定出發地點時，第一站不動。算的是直線距離，不是實際路程
- **自己加地點**：TDX 沒有的地點，取名後用地址、車站或路名查位置，再到地圖上確認；也可以不查，直接在地圖上點
- **地址查詢**：資料來自 OpenStreetMap 的公用服務 Nominatim，經過 `netlify/functions/geocode.mjs`。台灣資料大多沒有門牌，只查得到路段
  - 要遵守[使用規定](https://operations.osmfoundation.org/policies/nominatim/)：全站合計每秒最多 1 次、要暫存結果、要標示來源、不能邊打邊查、不要送出個人資料（所以門牌號碼在送出前就拿掉）
  - 對方可以隨時要求停用：把環境變數 `GEOCODE_OFF` 設成 `1` 再重新部署即可；流量變大時要換成付費服務
- **分享連結**：行程放在網址的 `#` 後面，不會送到伺服器。TDX 的地點只放編號，打開時再查；自己加的地點會放名稱和座標，分享前會提醒。打開別人的連結只能看，另存後才會取代自己的行程
- **地點詳情**：點行程裡的地點，會用編號查電話、開放時間和介紹；同類型的地點一次查完，省 TDX 額度
- **Google 地圖路線**：只是一般連結，不用金鑰。Google 限制中途點數量，所以手機每 5 站、電腦每 11 站分一段
- **地圖**：內政部國土測繪中心「臺灣通用電子地圖」，免金鑰；用 Leaflet 1.9.4 顯示，只有行程頁會載入
- **出發日期**：設定後每天會顯示幾月幾日；活動排在沒有舉辦的那天會標出來，加地點視窗選「活動」可以直接列出那天有的活動
- **出發與回程地點**：算進第一天和最後一天的路線、距離和排順序。常常是住家，所以分享連結不會帶

## TDX 觀光 API 注意事項

- 使用的是「觀光資料庫」API：`https://tdx.transportdata.tw/api/tourism/service/odata/V2/Tourism/`，舊版 `api/basic/v2/Tourism` 已下架
- 每把金鑰**每分鐘只能呼叫 5 次**，超過會回 429。前端會依 `retry-after` 自動等待重試
- 單次查詢最多 500 筆
- 用編號一次查多筆要寫 `AttractionID in ('…','…')`；用一長串 `or`，20 筆就會超過查詢長度限制
- 美食（Restaurant）、旅宿（Hotel）不支援「有圖片」篩選（`Images/any()` 會回 500），改由前端自行篩選
- 活動（Event）不支援日期篩選，但支援日期排序
- 分類代碼依據交通部觀光署《觀光資料標準 V2.1》，對照表在 `tdxTranslator.js`

## 資料夾結構

- app # 原始碼
  - assets # 靜態資源放置處
    - images # 圖片放置處
    - js # JavaScript 放置處
      - all.js # 全站共用：卡片、詳情視窗、縣市選單、日期
      - home.js # 首頁（搜尋列、推薦景點、近期活動、旅宿）
      - homePicks.js # 首頁推薦景點與旅宿的固定清單
      - listPage.js # 四個列表頁共用（搜尋、分頁、網址條件）
      - tours.js、foods.js、rooms.js、activities.js # 各列表頁自己的設定
      - tripStore.js # 行程資料：加入、換天、排順序、存檔（有自動測試）
      - tripShare.js # 分享連結的編碼、還原與查詢（有自動測試）
      - tripGeo.js # 地址查詢：拿掉門牌再送出（有自動測試）
      - tripSide.js # 列表頁的行程側欄、「加入行程」按鈕、畫面下方提示
      - tripPage.js # 行程頁：清單、地圖、加地點、分享視窗
      - tdxClient.js # 呼叫 TDX 代理（排隊、429 重試、快取）
      - tdxTranslator.js # 舊版 API 網址與欄位 → 新版的翻譯層
    - style # 樣式放置處
  - index.html # 首頁 HTML
  - trip.html # 我的行程
  - layout.ejs # Layout ejs
- gulpfile.js # Gulp 原始碼
  - envOptions.js # Gulp 路徑變數
  - index.js # Gulp 核心原始碼
- netlify # Netlify 相關
  - functions/tdx.mjs # TDX 代理（藏金鑰）
  - functions/geocode.mjs # 地址查詢代理（限流、暫存）
- netlify.toml # Netlify 部署設定
- tests # 自動測試（Node 內建測試工具，不用另外安裝）

### Gulp 注意事項

- `assets` 底下的資料夾名稱（`style`、`js`、`images`）建議不要任意修改，Gulp 預設監聽這幾個路徑，改名可能導致監聽失效
- 若需要調整路徑參數，可在 `gulpfile.js/envOptions.js` 中調整
- Gulp 開發模式需要持續開著終端機，關閉後就會失去監聽與自動更新效果
- 支援 HTML、ejs、JavaScript、Images、SCSS 監聽並自動重新整理
