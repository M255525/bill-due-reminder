# bill-due-reminder — 帳單繳費提醒

登記水電瓦斯、信用卡、保險、訂閱等帳單，自動算下次到期日、到期前提醒、記錄繳費（2026-12-07 由 tool-scaffold 建立骨架）

- 純靜態：`index.html`（CSS）＋`data.js`（計算引擎 `window.BDR`，node 可 require）＋`app.js`（畫面）＋`watermark.js`（`TOOL_WATERMARK` 馬克老師浮水印，列印用）＋`manual.html`＋PWA。
- 本機預覽 port **8936**（`.claude/launch.json` 的 `bill-due-reminder`）。visitor-badge `m255525.billduereminder`（手冊 `.manual`）。
- **2026-12-07 已上線** <https://m255525.github.io/bill-due-reminder/>（`publish.mjs`：建 repo＋push → 開 Pages → 補 master 部署規則 → workflow_dispatch）。程式牆 `REPO_META`、github-dashboard、AI 工具導航已登記。改版後升 `service-worker.js` 的 `CACHE_NAME` 再 push。

## 規則
- 帳單 `{id,name,cat,amount,varies,cycle(m1/m2/m3/m6/y1/once),start(第一期到期日),lead(提前天數 0～60),auto,note,paused,paid:{到期日:{on,amount,note}}}`；`normBill` 整理所有輸入。
- **第 k 期一律從第一期算**（`addMonths(start, k×週期, 第一期的日)`），不累加；指定日超過該月天數用月底（31 號 → 2/28、4/30，下一期又回 31）。
- 目前一期＝最早一期沒記錄繳費的；狀態：到期日 < 今天＝逾期、＝今天、≤ lead 天＝快到期、其他＝還早。每月平均＝金額÷週期月數（只有一次不算）。
- 提醒：**沒有後端，網頁沒開就不會叫**（警語與提醒分頁都要講清楚）。① `.ics`：未來 12 個月每期一個全天事件、UID `<id>-<YYYYMMDD>@bill-due-reminder`，VALARM 兩個（`-P(lead−1)DT15H`＝提前 lead 天早上 9 點、`PT9H`＝當天 9 點），75 位元組折行；② Google 日曆「新增活動」網址（使用者自己按儲存），29～31 號不加 RRULE；③ 開著網頁時 Notification（有 SW 用 `registration.showNotification`），`sent` 記 `id@到期日@今天`、留 90 天。
- CSV 擋公式注入（`=+-@` 開頭加 `'`）。範例 8 張全部虛構。改了 `data.js` 跑 `node tools/test_engine.mjs`。

## 架構
- localStorage 前綴 `bdr.`：`state`（`{bills,sent,notify}`）、`tab`、`fold`、`fsize`、`warnSeen`、`marquee`。
- 六分頁：🧾 待繳（四格統計＋45 天收據）／🗓 月曆／📒 我的帳單（＋一年花費類別長條）／✅ 繳費紀錄／🔔 提醒／說明。表單都在彈窗，`refresh()` 重畫全部分頁。
- 測試可用 `window.BDR_TODAY` 固定今天。
- 備份 JSON `app:'bill-due-reminder'`。測試掛鉤 `window._tool`。
- 畫風：繳費收據夾——帳簿橫線桌墊（綠灰）、左側打孔的收據條、紅色斜蓋「逾期」雙線章、帳簿深青綠主色。圖示（收據＋紅「繳」章）由 `tools/make_icons.py` 程式自繪。

## 標準配備
跑馬燈（工作區公告 GAS，滑鼠移入暫停，不可關）、⚙ 常用設定（收合式：資料／顯示／關於本工具）、首訪警語＋頁面入口、`manual.html#creator` 完整版（改 `tools/manual_body.html` 後跑 `python tools/build_manual.py`，創作者區塊從賞鳥地圖範本複製）、PWA、訪客計數器、列印浮水印。

## 測試
- `node tools/test_engine.mjs`：日期（月底、閏年、跨年）、各週期、狀態、繳費換期、總覽、月曆、正規化、CSV、ics（跳脫、折行、提醒時間）、Google 連結、通知去重＋2000 組亂數（6060 項）。
- `python tools/e2e_bdr.py [截圖資料夾]`（Playwright，自己在 port 8946 起伺服器）：標準配備（警語、跑馬燈、收合設定、關於本工具、大字、備份還原、SW、manifest、手冊創作者、列印浮水印、390px）＋主功能（新增／常見帳單帶入／逾期／繳費換期／紀錄 CSV／月曆／取消紀錄／範例／暫停刪除／ics／通知（無頭瀏覽器會拒絕通知，用假 Notification）／備份還原、五個分頁 390px）。
