# bill-due-reminder — 帳單繳費提醒

登記水電瓦斯、信用卡、保險、訂閱等帳單，自動算下次到期日、到期前提醒、記錄繳費（2026-12-07 由 tool-scaffold 建立骨架）

- 純靜態：`index.html`（CSS）＋`data.js`（計算引擎 `window.BDR`，node 可 require）＋`app.js`（畫面）＋`watermark.js`（`TOOL_WATERMARK` 馬克老師浮水印，列印用）＋`manual.html`＋PWA。
- 本機預覽 port **8936**（`.claude/launch.json` 的 `bill-due-reminder`）。visitor-badge `m255525.billduereminder`（手冊 `.manual`）。
- **2026-12-07 已上線** <https://m255525.github.io/bill-due-reminder/>（`publish.mjs`：建 repo＋push → 開 Pages → 補 master 部署規則 → workflow_dispatch）。程式牆 `REPO_META`、github-dashboard、AI 工具導航已登記。改版後升 `service-worker.js` 的 `CACHE_NAME` 再 push。

## 規則
- 帳單 `{id,name,cat,amount,varies,cycle(m1/m2/m3/m6/y1/once),start(第一期到期日),lead(提前天數 0～60),auto,note,paused,paid:{到期日:{on,amount,note}}}`；`normBill` 整理所有輸入。
- **第 k 期一律從第一期算**（`addMonths(start, k×週期, 第一期的日)`），不累加；指定日超過該月天數用月底（31 號 → 2/28、4/30，下一期又回 31）。
- 目前一期＝最早一期沒記錄繳費的；狀態：到期日 < 今天＝逾期、＝今天、≤ lead 天＝快到期、其他＝還早。每月平均＝金額÷週期月數（只有一次不算）。
- **循環＋截止日期**（2026-12-07 加）：表單「🔁 循環繳費」勾選＝週期 m1～y1，沒勾＝`once`；`end` 截止日期（只有循環帳單有，早於 start 會清空），`dueAt` 超過 end 回 null，所以 occurrences／currentDue／agenda／ics／pushTimes 全部自動停在截止日；`periodInfo`（共幾期、最後一期）、`remaining`、`ended`；`item().last` 標最後一期；`monthlyCost(b, today)` 截止日已過或全部繳完算 0；Google 日曆 RRULE 帶 `UNTIL`。
- 預設提醒 `S.prefs`：`lead`（新增帳單帶入，「套用到全部帳單」一次改）、`time`（推播與 .ics 的提醒時間，預設 09:00）。
- 自訂付款項目 `S.cats`：`[id('c_'+亂碼), 圖示≤2字, 名稱≤12字]`，**載入資料前要先 `D.setCustomCats`**，否則 `normBill` 會把帳單類別改成 other；同名不重複；刪除時把用到的帳單改成 other。表單選單最後一項 `__new` 打開新增欄位。
- 提醒三種：① **推播**（見下）② `.ics`：未來 12 個月每期一個全天事件、UID `<id>-<YYYYMMDD>@bill-due-reminder`，VALARM 兩個（`trig(lead×1440−提醒分鐘)`，例如 3 天 09:00＝`-PT3780M`、當天＝`PT540M`），75 位元組折行；③ Google 日曆「新增活動」網址（使用者自己按儲存），29～31 號不加 RRULE。

## 推播（2026-12-07 加，使用者要求）
- 後端 Cloudflare Worker **`bill-due-reminder-push`**（`worker/`，**不隨 git push 部署**，改完 `cd worker && node <wrangler.js> deploy`；wrangler 用 npm 快取裡的 4.164.0：`C:/Users/mark_/AppData/Local/npm-cache/_npx/c943b712072b77c4/node_modules/wrangler/bin/wrangler.js`）＋D1 `bill-due-reminder-push`＋排程每 5 分鐘。網址 <https://bill-due-reminder-push.content-workflow.workers.dev>。CORS 只放 Pages 與 localhost／127.0.0.1 的 8936、8946。
- Web Push（RFC 8291＋VAPID）照抄「我很好」每日報平安 `worker/src/index.js`，不依賴套件。公鑰在 `wrangler.toml`，私鑰是 secret `VAPID_PRIVATE`，本機備份 `worker/vapid.secret.json`（gitignore）；**換金鑰所有訂閱失效**。訂閱網址限 FCM／Apple／Mozilla／Windows（防 SSRF），本機測試 `.dev.vars` 的 `ALLOW_LOCAL_PUSH=1`。
- **隱私設計：伺服器只存提醒時間點（`fires.at`）與推播位址**，帳單名稱金額不上傳。推播內容只有 `{at}`；SW（`service-worker.js` 的 `onPush`）`importScripts('./data.js')`，讀 IndexedDB `bdr/kv/state`（app 的 `mirror()` 每次 save 同步一份：bills、cats、prefs、push、api）用 `D.pushMessage` 自己組標題內文，再 `D.pushTimes` 重排並 POST `/api/sync`（網頁很久沒開也不斷）。
- 身分：手機自己產生 32 字 `S.push.key`，伺服器只存 SHA-256；**備份檔不含 push**，還原時保留本機的 push（同一把 key 在兩支手機會互相蓋掉訂閱）。
- 提醒時間 `D.pushTimes(bills, now, time, 120)`：每期未繳的「提前 lead 天、當天、隔天」各一次（本機時區），去重、上限 300；Worker `cleanTimes` 對齊分鐘、只收 130 天內。save() 後 1.2 秒 `pushSync`；打開網頁也同步一次。
- 排程 `sendDue`：每支手機一輪只送一則（同時間多個提醒合併，手機端會列出全部到期帳單），一輪最多 15 支（免費方案 50 次對外請求），**先刪再送**不重送，晚 12 小時以上不補送；404／410 整支手機刪除；台北凌晨 3 點清 180 天沒用的裝置與 rate。
- 推播一定要 showNotification（`userVisibleOnly`）：沒有要繳的就顯示「目前沒有快到期的帳單 👍」。SW 收到推播會 `postMessage({bdrPush})` 給開著的頁面（畫面 toast；測試靠它，Windows 查不到原生通知）。
- iPhone 要 iOS 16.4＋加入主畫面才收得到；LINE／FB 內建瀏覽器收不到（提醒分頁與手冊都有寫）。**未驗：iPhone 真機**。
- CSV 擋公式注入（`=+-@` 開頭加 `'`）。範例 8 張全部虛構。改了 `data.js` 跑 `node tools/test_engine.mjs`。

## 架構
- localStorage 前綴 `bdr.`：`state`（`{bills,prefs,cats,push}`）、`tab`、`fold`、`fsize`、`warnSeen`、`marquee`。
- 六分頁：🧾 待繳（四格統計＋45 天收據）／🗓 月曆／📒 我的帳單（＋一年花費類別長條）／✅ 繳費紀錄／🔔 提醒／說明。表單都在彈窗，`refresh()` 重畫全部分頁。
- 測試可用 `window.BDR_TODAY` 固定今天。
- 清除：📒 我的帳單「🗑 清除全部帳單」只清 bills（保留 prefs、cats、push，推播會同步成空），toast「↩ 復原」10 秒內可救回（`V.undoBills`）；新增帳單表單「🧹 清空欄位」；⚙ 資料裡的「清除全部資料」才會連設定與推播一起清。
- 備份 JSON `app:'bill-due-reminder'`。測試掛鉤 `window._tool`。
- 畫風：繳費收據夾——帳簿橫線桌墊（綠灰）、左側打孔的收據條、紅色斜蓋「逾期」雙線章、帳簿深青綠主色。圖示（收據＋紅「繳」章）由 `tools/make_icons.py` 程式自繪。

## 標準配備
跑馬燈（工作區公告 GAS，滑鼠移入暫停，不可關）、⚙ 常用設定（收合式：資料／顯示／關於本工具）、首訪警語＋頁面入口、`manual.html#creator` 完整版（改 `tools/manual_body.html` 後跑 `python tools/build_manual.py`，創作者區塊從賞鳥地圖範本複製）、PWA、訪客計數器、列印浮水印。

## 測試
- `node tools/test_engine.mjs`：日期（月底、閏年、跨年）、各週期、狀態、繳費換期、總覽、月曆、正規化、CSV、ics（跳脫、折行、提醒時間）、Google 連結、通知去重＋2000 組亂數（6060 項）。
- Worker：`worker/` 先 `d1 execute bill-due-reminder-push --local --file=schema.sql`、`.dev.vars`（`ALLOW_LOCAL_PUSH=1`＋`VAPID_PRIVATE`），`wrangler dev --port 8956 --ip 127.0.0.1 --test-scheduled`，再 `node tools/test_worker.mjs`（假推播伺服器 8957 實際解密＋驗 VAPID，16 項，約 2 分鐘）。
- 真的推播：`python tools/e2e_push_real.py`（本機 Chrome `channel='chrome'`→正式 Worker→FCM→SW，含等排程最多 7 分鐘；結束會關閉推播）。2026-12-07 通過：測試推播與排程推播都送達，通知標題由手機端產生。新部署的 Worker 排程可能要幾分鐘才生效。
- `python tools/e2e_bdr.py [截圖資料夾]`（Playwright，自己在 port 8946 起伺服器）：標準配備（警語、跑馬燈、收合設定、關於本工具、大字、備份還原、SW、manifest、手冊創作者、列印浮水印、390px）＋主功能（新增／常見帳單帶入／逾期／繳費換期／紀錄 CSV／月曆／取消紀錄／範例／暫停刪除／ics／自訂付款項目／預設提醒天數與時間／推播開關與同步（假 Notification＋假 PushManager，wrangler dev 有開在 8956 才測）／備份還原、五個分頁 390px）。
