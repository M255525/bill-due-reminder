/* 帳單繳費提醒：畫面
   待繳（收據夾）／月曆／我的帳單／繳費紀錄／提醒設定／說明。資料只存在 localStorage（bdr.state）。
   計算都在 data.js（window.BDR），這裡只管畫面與事件。 */
(function(){
'use strict';
var D = window.BDR, PFX = 'bdr.';
function lsGet(k){ try{ return localStorage.getItem(PFX + k); }catch(e){ return null; } }
function lsSet(k, v){ try{ localStorage.setItem(PFX + k, v); }catch(e){} }
function lsDel(k){ try{ localStorage.removeItem(PFX + k); }catch(e){} }
function lsJson(k, d){ try{ var v = JSON.parse(lsGet(k)); return v == null ? d : v; }catch(e){ return d; } }
function $(id){ return document.getElementById(id); }
function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]; }); }
// 測試可用 window.BDR_TODAY 固定今天
function today(){ if(window.BDR_TODAY) return window.BDR_TODAY; var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function md(s){ return +s.slice(5, 7) + '/' + +s.slice(8); }
function M(v){ return D.money(v); }

var COUNTER = 'https://visitor-badge.laobi.icu/badge?page_id=m255525.billduereminder';
var standalone = window.matchMedia && matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
var TABS = [['due', '🧾 待繳'], ['cal', '🗓 月曆'], ['bills', '📒 我的帳單'], ['hist', '✅ 繳費紀錄'], ['remind', '🔔 提醒'], ['about', '說明']];
var V = {tab:lsGet('tab') || 'due', ym:today().slice(0, 7), hf:''};
if(!TABS.some(function(t){ return t[0] === V.tab; })) V.tab = 'due';

/* ---------- 資料 ---------- */
// prefs：預設提前天數、提醒時間；cats：自己新增的付款項目；push：這支手機的推播狀態（key 只在手機上，伺服器存雜湊）
function defaults(){ return {bills:[], prefs:{lead:3, time:'09:00'}, cats:[], push:{on:false, key:''}}; }
function clean(s){
  s = s && typeof s === 'object' ? s : {};
  var t = today(), p = s.prefs || {};
  var cats = D.setCustomCats(s.cats);       // 要先登記自訂項目，帳單的類別才不會被改成「其他」
  var push = s.push && typeof s.push === 'object' ? s.push : {};
  return {
    bills:(Array.isArray(s.bills) ? s.bills : []).slice(0, 200).map(function(b){ return D.normBill(b, t); }),
    prefs:{lead:p.lead === '' || p.lead == null || !isFinite(Number(p.lead)) ? 3 : Math.max(0, Math.min(60, Math.round(Number(p.lead)))), time:/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time) ? p.time : '09:00'},
    cats:cats,
    push:{on:!!push.on, key:/^[A-Za-z0-9_-]{32,64}$/.test(push.key || '') ? push.key : ''}
  };
}
var S = clean(lsJson('state', null));
function save(){ lsSet('state', JSON.stringify(S)); mirror(); schedulePushSync(); }
function billById(id){ for(var i = 0; i < S.bills.length; i++) if(S.bills[i].id === id) return S.bills[i]; return null; }
function putBill(b){ var i = S.bills.findIndex(function(x){ return x.id === b.id; }); if(i >= 0) S.bills[i] = b; else S.bills.push(b); save(); }

/* ---------- 版面 ---------- */
function render(){
  var h ='<div class="print-head"><h1>帳單繳費提醒</h1><div class="small">列印日期 ' + today() + '</div></div>' +
    '<div class="bar"><h1><span class="seal">繳</span>帳單繳費提醒<small>登記帳單一次，自動算每期到期日、到期前提醒、記下繳了沒</small></h1>' +
    '<a class="ibtn noprint" href="manual.html">📖 操作手冊</a><button class="ibtn" data-act="print">🖨 列印</button><button class="ibtn" data-act="settings" aria-label="常用設定">⚙</button></div>' +
    '<p class="warn-line">到期日只依你輸入的日期推算，實際期限與金額以帳單為準；帳單資料只存在這台裝置。<button data-act="warn">⚠ 使用警語</button></p>' +
    '<nav class="tabs" role="tablist">' + TABS.map(function(t){ return '<button role="tab" data-tab="' + t[0] + '" aria-selected="' + (V.tab === t[0]) + '">' + t[1] + '<span class="tbadge" id="badge-' + t[0] + '"></span></button>'; }).join('') + '</nav>' +
    TABS.map(function(t){ return '<section class="panel" data-p="' + t[0] + '" id="panel-' + t[0] + '"' + (V.tab === t[0] ? '' : ' hidden') + '></section>'; }).join('') +
    '<footer class="foot">👤 創作者 Mark Tsai（蔡豐全）・<a href="manual.html">📖 操作手冊</a>・<a href="#" data-act="warn">⚠ 使用警語</a>' + (standalone ? '' : '・<a href="#" data-act="install">📲 加入主畫面</a>') +
    '<br><img src="' + COUNTER + '" alt="訪客次數" height="20" loading="lazy" style="vertical-align:middle;margin-top:.4rem"></footer>';
  $('app').innerHTML = h;
  $('panel-about').innerHTML = aboutHTML();
  refresh();
}
// 資料變動後重畫所有分頁內容（表單都在彈窗裡，不會吃掉焦點）
function refresh(){
  $('panel-due').innerHTML = dueHTML();
  $('panel-cal').innerHTML = calHTML();
  $('panel-bills').innerHTML = billsHTML();
  $('panel-hist').innerHTML = histHTML();
  $('panel-remind').innerHTML = remindHTML();
  var sm = D.summary(S.bills, today()), n = sm.overdue + sm.soon, bd = $('badge-due');
  if(bd){ bd.textContent = n ? n : ''; bd.className = 'tbadge' + (sm.overdue ? ' red' : n ? ' amber' : ''); }
}
function empty(){
  return '<div class="card empty"><div class="clip"></div><h3>收據夾還是空的</h3><p>先登記你每期要繳的帳單：水電瓦斯、手機網路、信用卡、房租、保險、訂閱…，之後每一期的到期日都會自動排出來。</p>' +
    '<div class="btns"><button class="btn" data-act="add">➕ 新增第一張帳單</button><button class="btn alt" data-act="sample">📂 先看範例</button></div></div>';
}
var STAMP = {overdue:'逾期', today:'今天', soon:'快到期', later:'', paid:'已繳'};

/* ---------- 待繳 ---------- */
function dueHTML(){
  if(!S.bills.length) return empty();
  var t = today(), sm = D.summary(S.bills, t), ag = D.agenda(S.bills, t, 45);
  var h = '<div class="stats">' +
    stat('bad', '已逾期', sm.overdue + ' 筆', sm.overdue ? M(sm.overdueAmt) : '沒有 👍') +
    stat('warn', '快到期', sm.soon + ' 筆', sm.soon ? M(sm.soonAmt) : '—') +
    stat('', '本月還要繳', M(sm.monthDue), '已繳 ' + M(sm.monthPaid)) +
    stat('', '每月平均', M(sm.monthAvg), '一年約 ' + M(sm.yearly)) + '</div>';
  if(sm.overdue) h += '<div class="alarm">🔴 有 ' + sm.overdue + ' 筆帳單過了到期日還沒記錄繳費。如果其實已經繳了，按「✅ 繳了」補記；還沒繳請盡快處理，以免產生滯納金或影響信用。</div>';
  h += '<div class="bar sub"><h2>接下來 45 天</h2><button class="ibtn" data-act="share">📋 複製清單</button><button class="ibtn" data-act="ics">📅 加到手機行事曆</button><button class="ibtn" data-act="add">➕ 新增帳單</button></div>';
  if(!ag.length) h += '<div class="card"><p>45 天內沒有待繳的帳單 🎉</p></div>';
  else h += '<div class="slips">' + ag.map(slip).join('') + '</div>';
  return h;
}
function stat(cls, label, big, sub){ return '<div class="stat ' + cls + '"><div class="sl">' + label + '</div><div class="sb num">' + esc(big) + '</div><div class="ss">' + esc(sub) + '</div></div>'; }
function slip(x){
  var c = D.catOf(x.cat);
  return '<article class="slip st-' + x.st + '" data-due="' + x.due + '" data-id="' + esc(x.id) + '">' +
    (STAMP[x.st] ? '<span class="stamp">' + STAMP[x.st] + '</span>' : '') +
    '<div class="sd"><span class="sm">' + md(x.due) + '</span><span class="sw">週' + D.weekday(x.due) + '</span></div>' +
    '<div class="sx"><div class="sn">' + c[1] + ' ' + esc(x.name) + '</div>' +
    '<div class="sk">' + c[2] + (x.auto ? '・<span class="auto">自動扣繳</span>' : '') + (x.last ? '・<span class="auto">最後一期</span>' : '') + '・<b class="dt">' + D.dayText(x.due, today()) + '</b></div></div>' +
    '<div class="sa num">' + (x.varies ? '<small>約</small>' : '') + M(x.amount) + '</div>' +
    '<div class="sbtn"><button class="btn sm" data-act="pay" data-id="' + esc(x.id) + '" data-due="' + x.due + '">✅ 繳了</button><button class="ibtn sm" data-act="edit" data-id="' + esc(x.id) + '" aria-label="修改 ' + esc(x.name) + '">✏️</button></div></article>';
}

/* ---------- 月曆 ---------- */
function calHTML(){
  var t = today(), ym = V.ym, y = +ym.slice(0, 4), m = +ym.slice(5, 7), map = D.monthMap(S.bills, ym, t);
  var first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), n = D.dim(y, m), tot = 0, paid = 0;
  Object.keys(map).forEach(function(d){ map[d].forEach(function(x){ tot += x.amount; if(x.paid) paid += x.amount; }); });
  var h = '<div class="bar sub"><button class="ibtn" data-act="mprev" aria-label="上個月">◀</button><h2 class="calt">' + y + ' 年 ' + m + ' 月</h2><button class="ibtn" data-act="mnext" aria-label="下個月">▶</button><button class="ibtn" data-act="mnow">本月</button></div>' +
    '<p class="small">這個月合計 <b class="num">' + M(tot) + '</b>，已繳 <b class="num">' + M(paid) + '</b>。點帳單可以記錄繳費。</p>' +
    '<div class="cal"><div class="cw">日</div><div class="cw">一</div><div class="cw">二</div><div class="cw">三</div><div class="cw">四</div><div class="cw">五</div><div class="cw">六</div>';
  for(var i = 0; i < first; i++) h += '<div class="cd blank"></div>';
  for(var d = 1; d <= n; d++){
    var ds = ym + '-' + (d < 10 ? '0' : '') + d, it = map[ds] || [];
    h += '<div class="cd' + (ds === t ? ' now' : '') + '"><span class="cn">' + d + '</span>' + it.map(function(x){
      return '<button class="chip st-' + x.st + '" data-act="' + (x.paid ? 'unpayAsk' : 'pay') + '" data-id="' + esc(x.id) + '" data-due="' + ds + '" title="' + esc(x.name + ' ' + M(x.amount)) + '">' + D.catOf(x.cat)[1] + '<span>' + esc(x.name) + '</span></button>';
    }).join('') + '</div>';
  }
  h += '</div><p class="legend small"><span class="lg st-overdue">逾期</span><span class="lg st-soon">快到期</span><span class="lg st-later">還沒到</span><span class="lg st-paid">已繳</span></p>';
  return h;
}

/* ---------- 我的帳單 ---------- */
function billsHTML(){
  if(!S.bills.length) return empty();
  var t = today(), sm = D.summary(S.bills, t);
  var h = '<div class="bar sub"><h2>' + S.bills.length + ' 張帳單</h2><button class="btn" data-act="add">➕ 新增帳單</button><button class="ibtn danger" data-act="clearBills"' + (S.bills.length ? '' : ' disabled') + '>🗑 清除全部帳單</button></div><div class="blist">';
  S.bills.slice().sort(function(a, b){ var x = D.currentDue(a, t) || '9', y = D.currentDue(b, t) || '9'; return a.paused - b.paused || (x < y ? -1 : x > y ? 1 : 0); }).forEach(function(b){
    var c = D.catOf(b.cat), cur = D.currentDue(b, t), st = b.paused ? 'paused' : D.status(cur, t, b.lead);
    h += '<div class="brow st-' + st + '"><div class="bi">' + c[1] + '</div><div class="bx"><div class="sn">' + esc(b.name) + (b.paused ? ' <span class="tag">暫停中</span>' : '') + (b.auto ? ' <span class="tag auto">自動扣繳</span>' : '') + '</div>' +
      '<div class="sk">' + (b.cycle === 'once' ? '只有一次' : '🔁 ' + D.cycleOf(b.cycle)[1] + (b.end ? '・到 ' + b.end + ' 截止' : '')) + '・' + (b.varies ? '約 ' : '') + M(b.amount) + '・提前 ' + b.lead + ' 天提醒' + (b.note ? '・' + esc(b.note) : '') + '</div>' +
      '<div class="sk">' + (b.paused ? '暫停中，不提醒' : cur ? '下一期 <b>' + cur + '（週' + D.weekday(cur) + '）</b>・' + D.dayText(cur, t) + (D.remaining(b) != null && b.cycle !== 'once' ? '・還剩 ' + D.remaining(b) + ' 期' : '') : (b.end ? '✅ 已到截止日期，全部繳完' : '已全部繳完')) + '</div></div>' +
      '<div class="bb"><button class="ibtn sm" data-act="edit" data-id="' + esc(b.id) + '">✏️ 修改</button><a class="ibtn sm" target="_blank" rel="noopener" href="' + esc(D.gcalUrl(b, t).url) + '">＋Google 日曆</a></div></div>';
  });
  h += '</div><div class="card"><h3>一年大約花多少</h3><p class="small">依週期換算（每兩個月 1,800 元＝每年 10,800 元）；「只有一次」的不算。金額不固定的帳單用你填的大約金額。</p>' + catBars(sm) + '</div>';
  return h;
}
function catBars(sm){
  var ks = Object.keys(sm.byCat).filter(function(k){ return sm.byCat[k] > 0; }).sort(function(a, b){ return sm.byCat[b] - sm.byCat[a]; });
  if(!ks.length) return '<p>—</p>';
  var mx = sm.byCat[ks[0]];
  return '<div class="bars">' + ks.map(function(k){ var c = D.catOf(k); return '<div class="br"><span class="bl">' + c[1] + ' ' + c[2] + '</span><span class="bt"><i style="width:' + Math.max(2, sm.byCat[k] / mx * 100).toFixed(1) + '%"></i></span><span class="bv num">' + M(sm.byCat[k]) + '</span></div>'; }).join('') +
    '<div class="br tot"><span class="bl">合計</span><span class="bt"></span><span class="bv num">' + M(sm.yearly) + '</span></div></div>';
}

/* ---------- 繳費紀錄 ---------- */
function histHTML(){
  var all = D.history(S.bills), hs = V.hf ? all.filter(function(x){ return x.id === V.hf; }) : all, tot = 0;
  hs.forEach(function(x){ tot += x.amount; });
  var h = '<div class="bar sub"><h2>繳費紀錄</h2><label class="fld inl">只看<select data-act-change="hf"><option value="">全部帳單</option>' + S.bills.map(function(b){ return '<option value="' + esc(b.id) + '"' + (V.hf === b.id ? ' selected' : '') + '>' + esc(b.name) + '</option>'; }).join('') + '</select></label><button class="ibtn" data-act="csv"' + (all.length ? '' : ' disabled') + '>⬇ 下載 CSV</button></div>';
  if(!hs.length) return h + '<div class="card"><p>還沒有繳費紀錄。在「🧾 待繳」按「✅ 繳了」就會記在這裡。</p></div>';
  h += '<p class="small">共 ' + hs.length + ' 筆，合計 <b class="num">' + M(tot) + '</b>。</p><div class="tbl"><table><thead><tr><th>繳費日</th><th>帳單</th><th>到期日</th><th class="r">金額</th><th>備註</th><th></th></tr></thead><tbody>' +
    hs.map(function(x){ return '<tr><td class="num">' + x.on + '</td><td>' + D.catOf(x.cat)[1] + ' ' + esc(x.name) + '</td><td class="num">' + x.due + (x.late > 0 ? ' <span class="late">晚 ' + x.late + ' 天</span>' : '') + '</td><td class="r num">' + M(x.amount) + '</td><td>' + esc(x.note) + '</td><td><button class="ibtn sm" data-act="unpayAsk" data-id="' + esc(x.id) + '" data-due="' + x.due + '" aria-label="取消這筆紀錄">↩</button></td></tr>'; }).join('') +
    '</tbody></table></div>';
  return h;
}

/* ---------- 提醒 ---------- */
function pushSupport(){ return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && location.protocol !== 'file:'; }
function fmtTime(ms){ var d = new Date(ms); return (d.getMonth() + 1) + '/' + d.getDate() + '（週' + '日一二三四五六'.charAt(d.getDay()) + '）' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
function remindHTML(){
  var p = S.prefs, sup = pushSupport(), denied = sup && Notification.permission === 'denied';
  var st = V.push || {};
  var pushBody;
  if(!sup) pushBody = '<p class="alarm">這個瀏覽器收不到推播。' + (ios ? '<b>iPhone／iPad 要先「加入主畫面」（iOS 16.4 以上），再從主畫面的圖示打開這個工具</b>，才能開啟推播。' : '請改用 Chrome、Edge、Firefox 或 Samsung 網際網路瀏覽器開啟。') + 'LINE、Facebook 裡面開的網頁也收不到，請用「以瀏覽器開啟」。</p>';
  else if(denied) pushBody = '<p class="alarm">通知權限被封鎖了。請到瀏覽器的網站設定，把這個網站的「通知」改成允許，再回來按開啟。</p>';
  else if(S.push.on) pushBody = '<p>狀態：<b class="ok-txt" id="pstate">✅ 已開啟</b>' + (st.count != null ? '・已排好 <b>' + st.count + '</b> 個提醒' + (st.next ? '，下一次 <b>' + fmtTime(st.next) + '</b>' : '') : '') + '</p>' +
    '<div class="btns"><button class="btn alt" data-act="pushTest">📨 傳一則測試推播</button><button class="btn alt" data-act="pushSyncNow">🔄 重新同步</button><button class="btn alt" data-act="pushOff">關閉推播</button></div>';
  else pushBody = '<p>狀態：<b id="pstate">還沒開啟</b></p><div class="btns"><button class="btn" data-act="pushOn">🔔 開啟推播</button></div>';
  return '<div class="card"><h3>⏰ 預設提醒</h3><div class="row f2">' +
      '<label class="fld">預設提前幾天提醒<input type="number" inputmode="numeric" min="0" max="60" step="1" data-pref="lead" value="' + p.lead + '"><small>新增帳單時自動帶入，每張帳單還是可以自己改（0＝只在到期當天提醒）</small></label>' +
      '<label class="fld">提醒時間<input type="time" data-pref="time" value="' + p.time + '"><small>推播與行事曆檔都在這個時間提醒</small></label></div>' +
      '<div class="btns"><button class="btn alt" data-act="leadAll"' + (S.bills.length ? '' : ' disabled') + '>把 ' + p.lead + ' 天套用到全部 ' + S.bills.length + ' 張帳單</button></div></div>' +
    '<div class="card"><h3>🔔 推播通知（網頁關著也會叫）</h3>' +
      '<p>開啟後，每一期還沒繳的帳單會在 <b>提前 N 天</b>、<b>到期當天</b>、<b>到期隔天（還沒記錄繳費才叫）</b>的 <b>' + p.time + '</b> 推播到這支手機或電腦。記錄繳費、修改帳單後會自動更新。</p>' +
      pushBody +
      '<p class="small">🔒 只有「哪些時間要提醒」和這台裝置的推播位址會存到推播伺服器（Cloudflare）；<b>帳單名稱、金額都不上傳</b>，通知內容是推播到了以後由這台裝置自己讀帳單產生的。每台裝置要各自開啟。180 天沒有使用會自動刪除。</p>' +
      '<p class="small">推播會經過瀏覽器的推播服務（Google、Apple、Mozilla、Microsoft），手機省電模式、關閉通知或瀏覽器被清除時可能收不到，<b>不保證一定送達</b>；重要的帳單建議同時加到行事曆。</p></div>' +
    '<div class="card"><h3>📅 加到手機行事曆</h3><p>下載 .ics 行事曆檔：未來 12 個月每一期的到期日，各有兩個提醒（提前 N 天的 ' + p.time + '、到期當天 ' + p.time + '）。</p>' +
      '<ul class="small"><li>iPhone：下載後點開檔案 →「加入全部」。</li><li>Android／電腦：用 Google 日曆網頁版「設定 → 匯入」選這個檔案，或用 Outlook 直接開啟。</li><li>改了帳單或繳費後，可以再下載一次；同一期沿用同一個識別碼，多數行事曆會更新而不是重複新增。</li></ul>' +
      '<div class="btns"><button class="btn alt" data-act="ics"' + (S.bills.length ? '' : ' disabled') + '>📅 下載行事曆檔（.ics）</button></div>' +
      '<p class="small">也可以在「📒 我的帳單」每一張旁邊按「＋Google 日曆」，一次加一張（每月重複；29～31 號的帳單只加一次，因為各家行事曆對「月底」的算法不同）。</p></div>' +
    '<div class="card"><h3>📋 傳給自己或家人</h3><p>把接下來 30 天的待繳清單複製成文字，貼到 LINE、記事本或傳給幫忙繳費的家人。</p><div class="btns"><button class="btn alt" data-act="share">📋 複製待繳清單</button></div></div>';
}

function aboutHTML(){
  return '<div class="card"><h3>這是什麼</h3><p>把每期都要繳的帳單登記一次（金額、週期、第一期到期日、要提前幾天提醒），工具會自動排出每一期的到期日，告訴你哪些逾期、哪些快到了、這個月還要繳多少、一年大概花多少；繳了就按一下記下來。</p>' +
    '<h3>到期日怎麼算</h3><ul><li>每一期都從「第一期到期日」往後加週期（每月、每兩個月、每季、每半年、每年），不會一期一期累加誤差。</li><li>指定日超過那個月的天數就用月底：31 號的帳單在 4 月是 30 號、2 月是 28 號（閏年 29 號）。</li><li>提醒天數內＝「快到期」；過了到期日還沒記錄繳費＝「逾期」。</li><li>金額不固定的帳單（電費、信用卡）填大約金額，繳費時再填實際金額。</li></ul>' +
    '<p class="small">實際的繳費期限、金額、遇假日是否順延，以帳單與發卡、收費機構的通知為準。詳細步驟請看 <a href="manual.html">📖 操作手冊</a>。</p></div>';
}

/* ---------- 新增／修改帳單 ---------- */
var QUICK = [['電費', 'power', 'm2'], ['水費', 'water', 'm2'], ['瓦斯費', 'gas', 'm2'], ['手機月租', 'phone', 'm1'], ['網路費', 'phone', 'm1'], ['信用卡', 'card', 'm1'], ['房租', 'home', 'm1'], ['房貸', 'home', 'm1'], ['保險費', 'insure', 'y1'], ['訂閱服務', 'sub', 'm1'], ['學費', 'edu', 'm6']];
function quickList(){ return QUICK.concat(S.cats.map(function(c){ return [c[2], c[0], 'm1']; })); }
function catOptions(v){
  return D.allCats().map(function(c){ return '<option value="' + esc(c[0]) + '"' + (c[0] === v ? ' selected' : '') + '>' + esc(c[1] + ' ' + c[2]) + '</option>'; }).join('') +
    '<option value="__new">➕ 新增付款項目…</option>';
}
function editBill(id){
  var t = today(), b = id ? billById(id) : D.normBill({name:'', lead:S.prefs.lead, start:t}, t), isNew = !id;
  if(!b) return;
  var opt = function(list, v){ return list.map(function(x){ return '<option value="' + x[0] + '"' + (x[0] === v ? ' selected' : '') + '>' + x[1] + '</option>'; }).join(''); };
  openModal('<h2>' + (isNew ? '➕ 新增帳單' : '✏️ 修改帳單') + '</h2>' +
    (isNew ? '<p class="small">常見帳單（週期只是常見情形，請以你的帳單為準）：</p><div class="quick" id="quickBox">' + quickHTML() + '</div>' : '') +
    '<form id="billForm" class="row f2" autocomplete="off">' +
    '<label class="fld">帳單名稱<input name="name" maxlength="40" required value="' + esc(isNew ? '' : b.name) + '" placeholder="例如：住家電費"></label>' +
    '<label class="fld">付款項目<select name="cat">' + catOptions(b.cat) + '</select><small>沒有合適的？選最下面「➕ 新增付款項目」</small></label>' +
    '<div class="newcat wide" id="newCat" hidden><b>➕ 新增付款項目</b><div class="nc-row"><label class="fld">圖示<input id="ncIcon" maxlength="4" value="🏷" aria-label="圖示（一個表情符號）"></label><label class="fld">項目名稱<input id="ncName" maxlength="12" placeholder="例如：寵物保險、管理費"></label><button type="button" class="btn" data-act="catAdd">新增</button><button type="button" class="btn alt" data-act="catCancel">取消</button></div><div class="emo">' +
      ['🏷', '🐶', '🏢', '🅿️', '💊', '🏋️', '🎓', '🍼', '📰', '☁️', '💡', '🧹', '🎁', '🙏', '✈️', '📦'].map(function(e){ return '<button type="button" class="chipq" data-act="ncPick" data-e="' + e + '">' + e + '</button>'; }).join('') + '</div></div>' +
    '<label class="fld">每期金額（元）<input name="amount" type="number" inputmode="numeric" min="0" step="1" value="' + (isNew ? '' : b.amount) + '" placeholder="0"><small>不固定就填大約金額</small></label>' +
    '<label class="fld chk"><input type="checkbox" name="varies"' + (b.varies ? ' checked' : '') + '> 每期金額不固定（顯示「約」）</label>' +
    '<label class="fld chk wide recur"><input type="checkbox" name="recur"' + (b.cycle !== 'once' ? ' checked' : '') + '> 🔁 循環繳費（每一期繳完自動排下一期）</label>' +
    '<label class="fld recur-on">繳費週期<select name="cycle">' + opt(D.CYCLES.filter(function(c){ return c[2]; }), b.cycle === 'once' ? 'm1' : b.cycle) + '</select></label>' +
    '<label class="fld"><span id="startLbl">' + startLabel(b.cycle !== 'once', isNew) + '</span><input name="start" type="date" required value="' + b.start + '"><small class="recur-on">之後每一期都從這天往後算；31 號遇小月用月底</small></label>' +
    '<label class="fld recur-on">截止日期（選填）<input name="end" type="date" value="' + esc(b.end || '') + '"><small id="endHint"></small></label>' +
    '<label class="fld">提前幾天提醒<input name="lead" type="number" inputmode="numeric" min="0" max="60" step="1" value="' + b.lead + '"><small>預設 ' + S.prefs.lead + ' 天（在「🔔 提醒」改），0～60 天</small></label>' +
    '<label class="fld chk"><input type="checkbox" name="auto"' + (b.auto ? ' checked' : '') + '> 自動扣繳（提醒你確認帳戶餘額）</label>' +
    '<label class="fld wide">備註<input name="note" maxlength="200" value="' + esc(b.note) + '" placeholder="例如：用哪張卡繳、繳費方式（不要填卡號或密碼）"></label>' +
    (isNew ? '' : '<label class="fld chk wide"><input type="checkbox" name="paused"' + (b.paused ? ' checked' : '') + '> 暫停這張帳單（例如解約、停用，不再提醒但保留紀錄）</label>') +
    '</form><div class="vstack"><button class="btn" data-act="saveBill" data-id="' + (isNew ? '' : esc(b.id)) + '">💾 儲存</button>' +
    (isNew ? '<button class="btn alt" data-act="clearForm">🧹 清空欄位</button>' : '<button class="btn red" data-act="delAsk" data-id="' + esc(b.id) + '">🗑 刪除這張帳單</button>') + '<button class="btn alt" data-act="close">取消</button></div>');
  V.lastCat = b.cat;
  recurUI();
  if(isNew){ var f = $('billForm').elements.name; f.focus(); }
}
function startLabel(recur, isNew){ return recur ? (isNew ? '下一次（第一期）到期日' : '第一期到期日') : '到期日'; }
// 循環勾選：沒勾＝只有一次，藏起週期與截止日期；有勾就即時算「共幾期、最後一期」
function recurUI(){
  var f = $('billForm'); if(!f) return;
  var e = f.elements, on = e.recur.checked;
  f.querySelectorAll('.recur-on').forEach(function(x){ x.hidden = !on; });
  $('startLbl').textContent = startLabel(on, !f.closest('#modalBox').querySelector('[data-act=delAsk]'));
  var h = $('endHint'); if(!h) return;
  var t = D.normBill({cycle:on ? e.cycle.value : 'once', start:e.start.value, end:e.end.value}, today());
  if(!on) h.textContent = '';
  else if(e.end.value && !t.end) h.innerHTML = '<span class="bad-txt">截止日期要在第一期到期日之後</span>';
  else if(!t.end) h.textContent = '不填＝一直循環。合約、分期、學期這類有結束日的帳單再填。';
  else { var pi = D.periodInfo(t); h.innerHTML = '截止前共 <b>' + pi.count + '</b> 期，最後一期 <b>' + pi.last + '</b>（週' + D.weekday(pi.last) + '）'; }
}
function quickHTML(){ return quickList().map(function(q, i){ return '<button class="chipq" data-act="quick" data-i="' + i + '">' + esc(D.catOf(q[1])[1] + ' ' + q[0]) + '</button>'; }).join(''); }
// 新增付款項目（表單裡選「➕ 新增付款項目…」）
function addCat(){
  var name = $('ncName').value.trim().slice(0, 12), icon = Array.from($('ncIcon').value.trim()).slice(0, 2).join('') || '🏷';
  if(!name){ $('ncName').focus(); toast('請填項目名稱'); return; }
  var same = D.allCats().filter(function(c){ return c[2] === name; })[0];
  var id = same ? same[0] : D.newCatId();
  if(!same){ S.cats = D.setCustomCats(S.cats.concat([[id, icon, name]])); save(); }
  var sel = $('billForm').elements.cat; sel.innerHTML = catOptions(id); sel.value = id; V.lastCat = id;
  $('newCat').hidden = true; if($('quickBox')) $('quickBox').innerHTML = quickHTML();
  toast(same ? '已經有「' + name + '」，幫你選好了' : '已新增付款項目「' + icon + ' ' + name + '」');
}
function saveBill(id){
  var f = $('billForm'); if(!f) return;
  var e = f.elements, name = e.name.value.trim();
  if(!name){ e.name.focus(); toast('請填帳單名稱'); return; }
  if(e.cat.value === '__new'){ $('ncName').focus(); toast('請先新增付款項目，或選一個現有的'); return; }
  if(!D.isDate(e.start.value)){ e.start.focus(); toast('請選到期日'); return; }
  if(e.recur.checked && e.end.value && e.end.value < e.start.value){ e.end.focus(); toast('截止日期要在第一期到期日之後'); return; }
  var old = id ? billById(id) : null, t = today();
  var b = D.normBill({id:id || undefined, name:name, cat:e.cat.value, amount:e.amount.value, varies:e.varies.checked, cycle:e.recur.checked ? e.cycle.value : 'once', start:e.start.value, end:e.recur.checked ? e.end.value : '', lead:e.lead.value, auto:e.auto.checked, note:e.note.value, paused:e.paused ? e.paused.checked : false, paid:old ? old.paid : {}}, t);
  putBill(b); closeModal(); refresh(); toast(id ? '已更新「' + b.name + '」' : '已新增「' + b.name + '」，下一期 ' + (D.currentDue(b, t) || b.start));
}

/* ---------- 記錄繳費 ---------- */
function payBill(id, due){
  var b = billById(id); if(!b) return;
  openModal('<h2>✅ 記錄繳費</h2><p><b>' + D.catOf(b.cat)[1] + ' ' + esc(b.name) + '</b><br>這一期到期日 ' + due + '（週' + D.weekday(due) + '）</p>' +
    '<form id="payForm" class="row f2"><label class="fld">繳費日<input name="on" type="date" value="' + today() + '"></label>' +
    '<label class="fld">實際金額（元）<input name="amount" type="number" inputmode="numeric" min="0" step="1" value="' + b.amount + '"></label>' +
    '<label class="fld wide">備註（選填）<input name="note" maxlength="80" placeholder="例如：超商繳、轉帳"></label></form>' +
    '<div class="vstack"><button class="btn" data-act="payYes" data-id="' + esc(id) + '" data-due="' + due + '">✅ 記下來</button><button class="btn alt" data-act="close">取消</button></div>');
}
function payYes(id, due){
  var b = billById(id), e = $('payForm').elements; if(!b) return;
  var nb = D.markPaid(b, due, e.on.value, e.amount.value, e.note.value);
  putBill(nb); closeModal(); refresh();
  var nx = D.currentDue(nb, today());
  toast('已記錄「' + b.name + '」' + (nx ? '，下一期 ' + nx : ''));
}

/* ---------- 彈窗、警語、設定 ---------- */
function openModal(h){ $('modalBox').innerHTML = h; $('modal').classList.add('show'); $('modalBox').scrollTop = 0; var f = $('modalBox').querySelector('button,a,input'); if(f) f.focus(); }
function closeModal(){ $('modal').classList.remove('show'); }
var toastT;
// btn／act：toast 上的動作按鈕（例如「復原」），有按鈕時多停留到 10 秒
function toast(m, btn, act){ var o = document.querySelector('.toast'); if(o) o.remove(); var t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = m; if(btn){ var k = document.createElement('button'); k.className = 'tbtn'; k.setAttribute('data-act', act); k.textContent = btn; t.appendChild(k); } document.body.appendChild(t); clearTimeout(toastT); toastT = setTimeout(function(){ t.remove(); }, btn ? 10000 : 3000); }
var WARN_HTML = '<h2>⚠ 使用警語</h2><ul>' +
  '<li>到期日只依你輸入的「第一期到期日」與週期推算，<b>實際繳費期限、金額、遇假日是否順延，以帳單與發卡、收費機構的通知為準</b>。帳單日期有變動時請自己修改。</li>' +
  '<li>到「🔔 提醒」開啟<b>推播</b>後，網頁關著也會提醒；推播經過瀏覽器的推播服務，手機省電、關閉通知或瀏覽器資料被清除時可能收不到，<b>不保證一定送達</b>。重要帳單建議同時下載行事曆檔加進手機行事曆。iPhone 要先加入主畫面才能收推播。</li>' +
  '<li>帳單資料只存在這台裝置的瀏覽器，不會上傳；開啟推播時，只有「提醒的時間點」和推播位址存到推播伺服器（Cloudflare），帳單名稱與金額不上傳，關閉推播就刪除。清除瀏覽器資料帳單就會不見，換裝置前請先在 ⚙ 下載備份檔。</li>' +
  '<li>請不要在備註填信用卡卡號、帳號密碼、驗證碼等敏感資料。</li>' +
  '<li>範例帳單的名稱與金額都是虛構的；本工具不提供任何繳費、轉帳功能，與任何銀行、電信、水電瓦斯公司或行事曆、通訊服務（例如 Google 日曆、Apple 行事曆、Outlook、LINE）無隸屬或合作關係，這些名稱為其所有者的商標。</li></ul>';
function showWarn(){ openModal(WARN_HTML + '<div class="vstack"><button class="btn" data-act="close">我知道了</button></div>'); }
function sec(id, title, val, body){ return '<details class="set-sec" data-sec="' + id + '"><summary><span class="sst">' + title + '</span><span class="ssv">' + esc(val) + '</span></summary><div class="set-body">' + body + '</div></details>'; }
function openSettings(){
  var xl = lsGet('fsize') === 'xl';
  openModal('<div class="bar"><h2 style="flex:1 1 0">⚙ 常用設定</h2><button class="ibtn" data-act="foldall">全部展開／收合</button></div>' +
    sec('data', '資料', S.bills.length + ' 張帳單・只存在這台裝置', '<p class="small">換電腦或手機前先下載備份檔，再到新裝置還原。</p><div class="vstack"><button class="btn" data-act="backup">下載備份檔</button><button class="btn alt" data-act="restore">從備份檔還原</button><button class="btn alt" data-act="sample">載入範例帳單</button><button class="btn red" data-act="wipe">清除全部資料</button></div><input type="file" id="restoreFile" accept=".json,application/json" hidden>') +
    sec('cats', '我新增的付款項目', S.cats.length + ' 個', S.cats.length ? '<div class="vstack">' + S.cats.map(function(c){ var n = S.bills.filter(function(b){ return b.cat === c[0]; }).length; return '<div class="catrow"><span>' + esc(c[1] + ' ' + c[2]) + '<small>' + (n ? n + ' 張帳單使用中' : '沒有帳單使用') + '</small></span><button class="ibtn sm" data-act="catDel" data-id="' + esc(c[0]) + '">刪除</button></div>'; }).join('') + '</div><p class="small">刪除後，使用這個項目的帳單會改成「其他」。</p>' : '<p class="small">新增帳單時，在「付款項目」選最下面的「➕ 新增付款項目…」就能加自己的項目（例如管理費、寵物保險）。</p>') +
    sec('view', '顯示', xl ? '大字' : '標準字', '<div class="vstack"><button class="btn' + (xl ? ' alt' : '') + '" data-fontsize="m">標準字</button><button class="btn' + (xl ? '' : ' alt') + '" data-fontsize="xl">大字</button></div>') +
    sec('about', '關於本工具', '', '<p>👤 創作者 Mark Tsai（蔡豐全）<br><a href="manual.html#creator">創作者資料與聯絡方式</a></p><div class="vstack"><a class="btn alt" href="manual.html">📖 操作手冊</a><button class="btn alt" data-act="warn">⚠ 使用警語</button>' +
      (standalone ? '' : '<button class="btn alt" data-act="install">📲 加入主畫面</button>') + '</div><p class="small" style="margin-top:.5rem">訪客數 <img src="' + COUNTER + '" alt="訪客次數" height="20" loading="lazy" style="vertical-align:middle"></p>') +
    '<div class="vstack"><button class="btn" data-act="close">關閉</button></div>');
  var open = lsJson('fold', []);
  document.querySelectorAll('.set-sec').forEach(function(d){ d.open = open.indexOf(d.dataset.sec) >= 0; d.addEventListener('toggle', saveFold); });
  $('restoreFile').addEventListener('change', restoreFile);
}
function saveFold(){ var o = []; document.querySelectorAll('.set-sec').forEach(function(d){ if(d.open) o.push(d.dataset.sec); }); lsSet('fold', JSON.stringify(o)); }
function applyView(){ document.documentElement.dataset.fsize = lsGet('fsize') === 'xl' ? 'xl' : 'm'; }

/* ---------- 檔案 ---------- */
function download(name, text, type){ var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type:type})); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 500); }
function restoreFile(ev){
  var f = ev.target.files[0]; if(!f) return;
  var rd = new FileReader();
  rd.onload = function(){
    try{ var j = JSON.parse(rd.result); if(j.app !== 'bill-due-reminder' || !j.state || !Array.isArray(j.state.bills)) throw 0; var keep = S.push; S = clean(j.state); S.push = keep; save(); closeModal(); render(); toast('已還原 ' + S.bills.length + ' 張帳單'); }
    catch(e){ toast('這不是帳單繳費提醒的備份檔'); }
  };
  rd.readAsText(f);
}
function copyText(t){
  function fb(){ var ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try{ document.execCommand('copy'); }catch(e){} ta.remove(); }
  if(navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).catch(fb); else fb();
}
function stampNow(){ return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''); }

/* ---------- 推播（Web Push，後端 worker/：只存提醒時間點） ---------- */
var API = window.BDR_API || 'https://bill-due-reminder-push.content-workflow.workers.dev';
function api(name, body){
  return fetch(API + '/api/' + name, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body || {})})
    .then(function(r){ return r.json().catch(function(){ return {}; }).then(function(j){ if(!r.ok) throw new Error(j.error || '連線失敗（' + r.status + '）'); return j; }); });
}
function newKey(){ var a = new Uint8Array(24); crypto.getRandomValues(a); return btoa(String.fromCharCode.apply(null, a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function times(){ return D.pushTimes(S.bills, Date.now(), S.prefs.time, 120); }
function urlB64(s){ s = s.replace(/-/g, '+').replace(/_/g, '/'); while(s.length % 4) s += '='; var r = atob(s), o = new Uint8Array(r.length); for(var i = 0; i < r.length; i++) o[i] = r.charCodeAt(i); return o; }
// service worker 收到推播時要讀帳單自己組通知，所以把狀態同步一份到 IndexedDB（SW 讀不到 localStorage）
function idb(){ return new Promise(function(res, rej){ var q = indexedDB.open('bdr', 1); q.onupgradeneeded = function(){ q.result.createObjectStore('kv'); }; q.onsuccess = function(){ res(q.result); }; q.onerror = function(){ rej(q.error); }; }); }
function mirror(){
  if(!window.indexedDB) return Promise.resolve();
  var v = {bills:S.bills, cats:S.cats, prefs:S.prefs, push:{on:S.push.on, key:S.push.key}, api:API};
  return idb().then(function(db){ return new Promise(function(res){ var tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(JSON.parse(JSON.stringify(v)), 'state'); tx.oncomplete = function(){ db.close(); res(); }; tx.onerror = function(){ db.close(); res(); }; }); }).catch(function(){});
}
var syncT = null;
function schedulePushSync(){ if(!S.push.on) return; clearTimeout(syncT); syncT = setTimeout(pushSync, 1200); }
function pushSync(){
  clearTimeout(syncT);
  if(!S.push.on || !S.push.key) return Promise.resolve();
  return api('sync', {key:S.push.key, times:times()}).then(function(r){ V.push = r; V.pushErr = ''; updatePushState(); return r; })
    .catch(function(e){ V.pushErr = e.message; if(/重新開啟/.test(e.message)){ S.push.on = false; lsSet('state', JSON.stringify(S)); mirror(); refresh(); } updatePushState(); });
}
function updatePushState(){
  var el = $('pstate'); if(!el || !S.push.on) return;
  var st = V.push || {};
  el.textContent = V.pushErr ? '⚠ 同步失敗：' + V.pushErr : '✅ 已開啟';
  if(!V.pushErr && st.count != null){ var p = el.parentNode; p.innerHTML = '狀態：<b class="ok-txt" id="pstate">✅ 已開啟</b>・已排好 <b>' + st.count + '</b> 個提醒' + (st.next ? '，下一次 <b>' + fmtTime(st.next) + '</b>' : ''); }
}
function pushOn(){
  if(!pushSupport()){ refresh(); return; }
  toast('正在開啟推播…');
  Notification.requestPermission().then(function(p){
    if(p !== 'granted') throw new Error('沒有允許通知');
    return Promise.all([navigator.serviceWorker.register('service-worker.js').then(function(){ return navigator.serviceWorker.ready; }), api('config')]);
  }).then(function(a){
    var reg = a[0], vapid = a[1].vapid;
    return reg.pushManager.getSubscription().then(function(old){ return old || reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:urlB64(vapid)}); });
  }).then(function(sub){
    if(!S.push.key) S.push.key = newKey();
    return api('subscribe', {key:S.push.key, subscription:sub.toJSON(), times:times()});
  }).then(function(r){
    S.push.on = true; V.push = r; V.pushErr = ''; lsSet('state', JSON.stringify(S)); mirror(); refresh();
    toast('已開啟推播，排好 ' + r.count + ' 個提醒');
  }).catch(function(e){ refresh(); toast('沒有開成：' + e.message); });
}
function pushOff(){
  var k = S.push.key;
  S.push.on = false; lsSet('state', JSON.stringify(S)); mirror(); refresh();
  api('unsubscribe', {key:k}).catch(function(){});
  if(navigator.serviceWorker) navigator.serviceWorker.getRegistration().then(function(r){ return r && r.pushManager.getSubscription(); }).then(function(s){ if(s) s.unsubscribe(); }).catch(function(){});
  toast('已關閉推播，伺服器上的提醒時間也刪掉了');
}
function pushTest(){
  api('test', {key:S.push.key}).then(function(r){ toast(r.sent ? '已送出，幾秒內會跳出通知' : '推播服務沒有收下，請關閉再重新開啟推播'); }).catch(function(e){ toast(e.message); });
}

/* ---------- 事件 ---------- */
var ACT = {
  settings:openSettings, close:closeModal, warn:showWarn, print:function(){ window.print(); },
  foldall:function(){ var d = document.querySelectorAll('.set-sec'), any = Array.prototype.some.call(d, function(x){ return !x.open; }); d.forEach(function(x){ x.open = any; }); saveFold(); },
  add:function(){ editBill(null); },
  edit:function(ds){ editBill(ds.id); },
  quick:function(ds){ var q = quickList()[+ds.i], e = $('billForm').elements; e.name.value = q[0]; e.cat.value = q[1]; V.lastCat = q[1]; e.recur.checked = q[2] !== 'once'; if(q[2] !== 'once') e.cycle.value = q[2]; $('newCat').hidden = true; recurUI(); e.amount.focus(); },
  saveBill:function(ds){ saveBill(ds.id); },
  delAsk:function(ds){ var b = billById(ds.id); if(!b) return; openModal('<h2>刪除「' + esc(b.name) + '」？</h2><p>這張帳單和它的 ' + Object.keys(b.paid).length + ' 筆繳費紀錄都會刪掉。如果只是不用了、想保留紀錄，可以改成「暫停」。</p><div class="vstack"><button class="btn red" data-act="delYes" data-id="' + esc(b.id) + '">確定刪除</button><button class="btn alt" data-act="edit" data-id="' + esc(b.id) + '">回去修改</button></div>'); },
  delYes:function(ds){ S.bills = S.bills.filter(function(b){ return b.id !== ds.id; }); save(); closeModal(); refresh(); toast('已刪除'); },
  pay:function(ds){ payBill(ds.id, ds.due); },
  payYes:function(ds){ payYes(ds.id, ds.due); },
  unpayAsk:function(ds){ var b = billById(ds.id); if(!b || !b.paid[ds.due]) return; var p = b.paid[ds.due]; openModal('<h2>取消這筆繳費紀錄？</h2><p>' + esc(b.name) + '・到期日 ' + ds.due + '<br>' + p.on + ' 繳 ' + M(p.amount) + '</p><p class="small">取消後這一期會回到「待繳」。</p><div class="vstack"><button class="btn red" data-act="unpayYes" data-id="' + esc(b.id) + '" data-due="' + ds.due + '">取消這筆紀錄</button><button class="btn alt" data-act="close">不要動</button></div>'); },
  unpayYes:function(ds){ var b = billById(ds.id); if(!b) return; putBill(D.unmarkPaid(b, ds.due)); closeModal(); refresh(); toast('已取消，這一期回到待繳'); },
  mprev:function(){ V.ym = D.addMonths(V.ym + '-01', -1).slice(0, 7); refresh(); },
  mnext:function(){ V.ym = D.addMonths(V.ym + '-01', 1).slice(0, 7); refresh(); },
  mnow:function(){ V.ym = today().slice(0, 7); refresh(); },
  share:function(){ copyText(D.shareText(S.bills, today(), 30)); toast('已複製接下來 30 天的待繳清單'); },
  ics:function(){ if(!S.bills.length){ toast('還沒有帳單'); return; } var r = D.ics(S.bills, today(), 12, stampNow(), S.prefs.time); download('帳單到期日-' + today() + '.ics', r.text, 'text/calendar'); toast('已下載 ' + r.count + ' 個到期日（未來 12 個月）'); },
  csv:function(){ download('繳費紀錄-' + today() + '.csv', D.historyCSV(S.bills), 'text/csv'); },
  sample:function(){
    var go = function(){ S.bills = D.sample(today()); save(); closeModal(); refresh(); toast('已載入 8 張範例帳單（虛構）'); };
    if(S.bills.length) openModal('<h2>載入範例？</h2><p>會換掉你現在的 ' + S.bills.length + ' 張帳單。建議先在 ⚙ 下載備份檔。</p><div class="vstack"><button class="btn red" data-act="sampleYes">換成範例</button><button class="btn alt" data-act="close">取消</button></div>');
    else go();
    ACT.sampleYes = go;
  },
  pushOn:pushOn, pushOff:pushOff, pushTest:pushTest,
  pushSyncNow:function(){ pushSync().then(function(){ if(!V.pushErr) toast('已同步'); }); },
  leadAll:function(){ var n = S.prefs.lead; S.bills = S.bills.map(function(b){ var c = JSON.parse(JSON.stringify(b)); c.lead = n; return c; }); save(); refresh(); toast('全部帳單都改成提前 ' + n + ' 天提醒'); },
  catAdd:addCat,
  catCancel:function(){ $('newCat').hidden = true; $('billForm').elements.cat.value = V.lastCat || 'other'; },
  ncPick:function(ds){ $('ncIcon').value = ds.e; $('ncName').focus(); },
  catDel:function(ds){ var used = S.bills.filter(function(b){ return b.cat === ds.id; }).length; S.cats = D.setCustomCats(S.cats.filter(function(c){ return c[0] !== ds.id; })); if(used) S.bills = S.bills.map(function(b){ if(b.cat !== ds.id) return b; var c = JSON.parse(JSON.stringify(b)); c.cat = 'other'; return c; }); save(); refresh(); openSettings(); toast(used ? '已刪除，' + used + ' 張帳單改成「其他」' : '已刪除'); },
  backup:function(){ download('帳單繳費提醒備份-' + today() + '.json', JSON.stringify({app:'bill-due-reminder', v:2, saved:new Date().toISOString(), state:{bills:S.bills, prefs:S.prefs, cats:S.cats}}, null, 1), 'application/json'); },
  restore:function(){ $('restoreFile').click(); },
  clearBills:function(){ if(!S.bills.length) return; var paid = D.history(S.bills).length; openModal('<h2>🗑 清除全部帳單？</h2><p>會刪掉這台裝置上的 <b>' + S.bills.length + '</b> 張帳單' + (paid ? '和 <b>' + paid + '</b> 筆繳費紀錄' : '') + '。預設提醒、自己新增的付款項目和推播設定會保留' + (S.push.on ? '（伺服器上的提醒時間也會一起清掉）' : '') + '。</p><p class="small">刪掉之後 10 秒內可以按「復原」救回來；想留著的話先下載備份檔。</p><div class="vstack"><button class="btn red" data-act="clearBillsYes">確定清除</button><button class="btn alt" data-act="backup">⬇ 先下載備份檔</button><button class="btn alt" data-act="close">取消</button></div>'); },
  clearBillsYes:function(){ var old = S.bills; V.undoBills = old; clearTimeout(V.undoT); V.undoT = setTimeout(function(){ V.undoBills = null; }, 10000); S.bills = []; save(); closeModal(); refresh(); toast('已清除 ' + old.length + ' 張帳單', '↩ 復原', 'undoClear'); },
  undoClear:function(){ if(!V.undoBills) return toast('已經超過 10 秒，不能復原了'); S.bills = V.undoBills; V.undoBills = null; save(); refresh(); toast('已復原 ' + S.bills.length + ' 張帳單'); },
  clearForm:function(){ var f = $('billForm'); if(!f) return; var e = f.elements; e.name.value = ''; e.amount.value = ''; e.varies.checked = false; e.auto.checked = false; e.note.value = ''; e.cycle.value = 'm1'; e.recur.checked = true; e.end.value = ''; e.cat.value = 'other'; V.lastCat = 'other'; e.start.value = today(); e.lead.value = S.prefs.lead; if($('newCat')) $('newCat').hidden = true; e.name.focus(); toast('已清空，可以重新填'); },
  wipe:function(){ openModal('<h2>清除全部資料？</h2><p>這台裝置上的帳單與繳費紀錄都會刪掉，無法復原。建議先下載備份檔。</p><div class="vstack"><button class="btn red" data-act="wipeYes">確定清除</button><button class="btn alt" data-act="close">取消</button></div>'); },
  wipeYes:function(){ if(S.push.on) pushOff(); lsDel('state'); S = defaults(); D.setCustomCats([]); mirror(); closeModal(); render(); toast('已清除'); },
  install:function(){
    var m = ios ? '請按 Safari 下方的「分享」圖示，選「加入主畫面」。' : '請按瀏覽器網址列右側的安裝圖示，或右上角選單的「安裝應用程式／加到主畫面」。';
    if(window._dp){ window._dp.prompt(); window._dp.userChoice.then(function(){ window._dp = null; }); }
    else openModal('<h2>📲 加入主畫面</h2><p>' + m + '</p><div class="vstack"><button class="btn" data-act="close">知道了</button></div>');
  }
};
document.addEventListener('click', function(ev){
  var el = ev.target.closest('[data-act],[data-tab],[data-fontsize]');
  if(!el){ if(ev.target.id === 'modal') closeModal(); return; }
  var ds = el.dataset;
  if(ds.act){ if(el.tagName === 'A' || el.tagName === 'BUTTON') ev.preventDefault(); if(ACT[ds.act]) ACT[ds.act](ds); return; }
  if(ds.tab){ V.tab = ds.tab; lsSet('tab', V.tab); document.querySelectorAll('.tabs button').forEach(function(b){ b.setAttribute('aria-selected', b.dataset.tab === V.tab); }); document.querySelectorAll('.panel').forEach(function(s){ s.hidden = s.dataset.p !== V.tab; }); return; }
  if(ds.fontsize){ lsSet('fsize', ds.fontsize); applyView(); openSettings(); return; }
});
document.addEventListener('change', function(ev){
  var t = ev.target;
  if(t.dataset.actChange === 'hf'){ V.hf = t.value; refresh(); return; }
  if(t.name === 'cat' && t.form && t.form.id === 'billForm'){ if(t.value === '__new'){ $('newCat').hidden = false; $('ncName').focus(); } else { V.lastCat = t.value; $('newCat').hidden = true; } return; }
  if(t.form && t.form.id === 'billForm' && /^(recur|cycle|start|end)$/.test(t.name)){ recurUI(); return; }
  if(t.dataset.pref === 'lead'){ var n = Math.round(Number(t.value)); S.prefs.lead = t.value === '' || !isFinite(n) ? 3 : Math.max(0, Math.min(60, n)); save(); refresh(); return; }
  if(t.dataset.pref === 'time'){ if(/^([01]\d|2[0-3]):[0-5]\d$/.test(t.value)){ S.prefs.time = t.value; save(); refresh(); } return; }
});
document.addEventListener('keydown', function(e){ if(e.key === 'Enter' && e.target.id === 'ncName'){ e.preventDefault(); addCat(); } });
document.addEventListener('submit', function(ev){ ev.preventDefault(); var b = $('modalBox').querySelector('[data-act=saveBill],[data-act=payYes]'); if(b) b.click(); });
document.addEventListener('keydown', function(e){ if(e.key === 'Escape' && $('modal').classList.contains('show')) closeModal(); });
// 跨日或切回網頁時重算（到期天數會變）
var lastDay = today();
function wake(){ if(today() !== lastDay){ lastDay = today(); refresh(); } }
document.addEventListener('visibilitychange', function(){ if(!document.hidden) wake(); });
setInterval(wake, 30 * 60 * 1000);

/* ---------- 跑馬燈（工作區共用公告，不可關） ---------- */
function initMarquee(){
  var URL_ = "https://script.google.com/macros/s/AKfycbwKX0DNNbY8y4nf90BFTHtxgfqJcHHcZasRrgycl4QAe52_hkjMWSkYk4xOsqU-JPCROw/exec";
  var REFRESH = 20 * 60 * 1000, bar = $('marqueeBar'), track = $('marqueeTrack'), lastKey = null;
  function appendText(c, text){ var re = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, li = 0, m; while((m = re.exec(text))){ if(m.index > li) c.appendChild(document.createTextNode(text.slice(li, m.index))); var a = document.createElement('a'); a.href = m[2]; a.textContent = m[1]; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.style.color = 'inherit'; a.style.textDecoration = 'underline'; c.appendChild(a); li = re.lastIndex; } if(li < text.length) c.appendChild(document.createTextNode(text.slice(li))); }
  function renderM(items){
    if(!items || !items.length) return;
    var k = JSON.stringify(items); if(k === lastKey) return; lastKey = k; track.innerHTML = '';
    var fr = document.createDocumentFragment();
    function pass(){ items.forEach(function(it, i){ if(i > 0) fr.appendChild(document.createTextNode('　★　')); appendText(fr, String(it)); }); }
    pass(); fr.appendChild(document.createTextNode('　★　')); pass(); track.appendChild(fr);
    bar.classList.add('show'); document.body.classList.add('has-marquee');
    track.style.animationDuration = Math.max(track.scrollWidth / 2 / 60, 12) + 's';
  }
  function fetchM(){ fetch(URL_, {method:'POST', body:JSON.stringify({serial:''})}).then(function(r){ return r.json(); }).then(function(d){ if(d && Array.isArray(d.marquee) && d.marquee.length){ lsSet('marquee', JSON.stringify(d.marquee)); renderM(d.marquee); } }).catch(function(){}); }
  renderM(lsJson('marquee', [])); fetchM(); setInterval(fetchM, REFRESH);
}

/* ---------- 啟動 ---------- */
if(navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', function(e){ if(e.data && e.data.bdrPush){ (window._pushes = window._pushes || []).push(e.data); toast('📨 收到推播：' + e.data.bdrPush); } });
window.addEventListener('beforeinstallprompt', function(e){ e.preventDefault(); window._dp = e; });
if('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('service-worker.js').catch(function(){});
(function(){ if(!window.TOOL_WATERMARK) return; var w = document.createElement('div'); w.id = 'pdfWatermark'; w.setAttribute('aria-hidden', 'true'); w.innerHTML = '<img alt="" src="' + window.TOOL_WATERMARK + '">'; document.body.appendChild(w); })();
applyView(); render(); initMarquee(); mirror();
// 每次打開都把未來 120 天的提醒時間重新排一次（時間窗往後延）
if(S.push.on) pushSync();
if(!lsGet('warnSeen')){ lsSet('warnSeen', '1'); showWarn(); }
// 測試掛鉤
window._tool = {render:render, refresh:refresh, pushSync:pushSync, times:times, get S(){ return S; }, get V(){ return V; }};
})();
