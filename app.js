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
function defaults(){ return {bills:[], sent:{}, notify:false}; }
function clean(s){
  s = s && typeof s === 'object' ? s : {};
  var t = today();
  return {bills:(Array.isArray(s.bills) ? s.bills : []).slice(0, 200).map(function(b){ return D.normBill(b, t); }), sent:s.sent && typeof s.sent === 'object' ? s.sent : {}, notify:!!s.notify};
}
var S = clean(lsJson('state', null));
function save(){ lsSet('state', JSON.stringify(S)); }
function billById(id){ for(var i = 0; i < S.bills.length; i++) if(S.bills[i].id === id) return S.bills[i]; return null; }
function putBill(b){ var i = S.bills.findIndex(function(x){ return x.id === b.id; }); if(i >= 0) S.bills[i] = b; else S.bills.push(b); save(); }

/* ---------- 版面 ---------- */
function render(){
  var h ='<div class="print-head"><h1>帳單繳費提醒</h1><div class="small">列印日期 ' + today() + '</div></div>' +
    '<div class="bar"><h1><span class="seal">繳</span>帳單繳費提醒<small>登記帳單一次，自動算每期到期日、到期前提醒、記下繳了沒</small></h1>' +
    '<a class="ibtn noprint" href="manual.html">📖 操作手冊</a><button class="ibtn" data-act="print">🖨 列印</button><button class="ibtn" data-act="settings" aria-label="常用設定">⚙</button></div>' +
    '<p class="warn-line">到期日只依你輸入的日期推算，實際期限與金額以帳單為準；資料只存在這台裝置。<button data-act="warn">⚠ 使用警語</button></p>' +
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
    '<div class="sk">' + c[2] + (x.auto ? '・<span class="auto">自動扣繳</span>' : '') + '・<b class="dt">' + D.dayText(x.due, today()) + '</b></div></div>' +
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
  var h = '<div class="bar sub"><h2>' + S.bills.length + ' 張帳單</h2><button class="btn" data-act="add">➕ 新增帳單</button></div><div class="blist">';
  S.bills.slice().sort(function(a, b){ var x = D.currentDue(a, t) || '9', y = D.currentDue(b, t) || '9'; return a.paused - b.paused || (x < y ? -1 : x > y ? 1 : 0); }).forEach(function(b){
    var c = D.catOf(b.cat), cur = D.currentDue(b, t), st = b.paused ? 'paused' : D.status(cur, t, b.lead);
    h += '<div class="brow st-' + st + '"><div class="bi">' + c[1] + '</div><div class="bx"><div class="sn">' + esc(b.name) + (b.paused ? ' <span class="tag">暫停中</span>' : '') + (b.auto ? ' <span class="tag auto">自動扣繳</span>' : '') + '</div>' +
      '<div class="sk">' + D.cycleOf(b.cycle)[1] + '・' + (b.varies ? '約 ' : '') + M(b.amount) + '・提前 ' + b.lead + ' 天提醒' + (b.note ? '・' + esc(b.note) : '') + '</div>' +
      '<div class="sk">' + (b.paused ? '暫停中，不提醒' : cur ? '下一期 <b>' + cur + '（週' + D.weekday(cur) + '）</b>・' + D.dayText(cur, t) : '已全部繳完') + '</div></div>' +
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
function notifState(){ if(!('Notification' in window)) return 'none'; return Notification.permission; }
function remindHTML(){
  var ns = notifState();
  var nsTxt = ns === 'none' ? '這個瀏覽器不支援通知' : ns === 'denied' ? '已被封鎖（要到瀏覽器網站設定裡改成允許）' : ns === 'granted' ? (S.notify ? '已開啟' : '已允許，但目前關閉') : '還沒開啟';
  return '<div class="card tip"><h3>先說清楚：網頁沒開就不會叫</h3><p>這是一個不用註冊、資料不上傳的網頁工具，<b>沒有伺服器幫你在背景發通知</b>。要確保關掉網頁也會被提醒，請用下面第 ① 種：把到期日放進手機或電腦內建的行事曆，由行事曆在到期前叫你。</p></div>' +
    '<div class="card"><h3>① 加到手機行事曆（最推薦）</h3><p>下載一個 .ics 行事曆檔，裡面是未來 12 個月每一期的到期日，每期有兩個提醒：<b>提前 N 天早上 9 點</b>（N 是每張帳單自己設的天數）和<b>到期當天早上 9 點</b>。</p>' +
      '<ul class="small"><li>iPhone：下載後點開檔案 →「加入全部」。</li><li>Android／電腦：用 Google 日曆網頁版「設定 → 匯入」選這個檔案，或用 Outlook 直接開啟。</li><li>改了帳單或繳費後，可以再下載一次；同一期重複匯入會沿用同一個識別碼，多數行事曆會更新而不是重複新增。</li></ul>' +
      '<div class="btns"><button class="btn" data-act="ics"' + (S.bills.length ? '' : ' disabled') + '>📅 下載行事曆檔（.ics）</button></div>' +
      '<p class="small">也可以在「📒 我的帳單」每一張旁邊按「＋Google 日曆」，一次加一張（每月重複；29～31 號的帳單只加一次，因為各家行事曆對「月底」的算法不同）。</p></div>' +
    '<div class="card"><h3>② 打開網頁時跳通知</h3><p>開著這個網頁（或從主畫面打開）時，快到期、今天到期和逾期的帳單會跳出系統通知，每張帳單每天最多一次。</p><p>目前狀態：<b id="nstate">' + nsTxt + '</b></p>' +
      '<div class="btns">' + (ns === 'none' || ns === 'denied' ? '' : S.notify && ns === 'granted' ? '<button class="btn alt" data-act="notifyOff">關閉通知</button><button class="btn alt" data-act="notifyTest">試發一則</button>' : '<button class="btn" data-act="notifyOn">🔔 開啟通知</button>') + '</div></div>' +
    '<div class="card"><h3>③ 傳給自己或家人</h3><p>把接下來 30 天的待繳清單複製成文字，貼到 LINE、記事本或傳給幫忙繳費的家人。</p><div class="btns"><button class="btn alt" data-act="share">📋 複製待繳清單</button></div></div>';
}

function aboutHTML(){
  return '<div class="card"><h3>這是什麼</h3><p>把每期都要繳的帳單登記一次（金額、週期、第一期到期日、要提前幾天提醒），工具會自動排出每一期的到期日，告訴你哪些逾期、哪些快到了、這個月還要繳多少、一年大概花多少；繳了就按一下記下來。</p>' +
    '<h3>到期日怎麼算</h3><ul><li>每一期都從「第一期到期日」往後加週期（每月、每兩個月、每季、每半年、每年），不會一期一期累加誤差。</li><li>指定日超過那個月的天數就用月底：31 號的帳單在 4 月是 30 號、2 月是 28 號（閏年 29 號）。</li><li>提醒天數內＝「快到期」；過了到期日還沒記錄繳費＝「逾期」。</li><li>金額不固定的帳單（電費、信用卡）填大約金額，繳費時再填實際金額。</li></ul>' +
    '<p class="small">實際的繳費期限、金額、遇假日是否順延，以帳單與發卡、收費機構的通知為準。詳細步驟請看 <a href="manual.html">📖 操作手冊</a>。</p></div>';
}

/* ---------- 新增／修改帳單 ---------- */
var QUICK = [['電費', 'power', 'm2'], ['水費', 'water', 'm2'], ['瓦斯費', 'gas', 'm2'], ['手機月租', 'phone', 'm1'], ['網路費', 'phone', 'm1'], ['信用卡', 'card', 'm1'], ['房租', 'home', 'm1'], ['房貸', 'home', 'm1'], ['保險費', 'insure', 'y1'], ['訂閱服務', 'sub', 'm1'], ['學費', 'edu', 'm6']];
function editBill(id){
  var t = today(), b = id ? billById(id) : D.normBill({name:'', lead:3, start:t}, t), isNew = !id;
  if(!b) return;
  var opt = function(list, v){ return list.map(function(x){ return '<option value="' + x[0] + '"' + (x[0] === v ? ' selected' : '') + '>' + (x.length > 2 && typeof x[2] === 'string' ? x[1] + ' ' + x[2] : x[1]) + '</option>'; }).join(''); };
  openModal('<h2>' + (isNew ? '➕ 新增帳單' : '✏️ 修改帳單') + '</h2>' +
    (isNew ? '<p class="small">常見帳單（週期只是常見情形，請以你的帳單為準）：</p><div class="quick">' + QUICK.map(function(q, i){ return '<button class="chipq" data-act="quick" data-i="' + i + '">' + D.catOf(q[1])[1] + ' ' + q[0] + '</button>'; }).join('') + '</div>' : '') +
    '<form id="billForm" class="row f2" autocomplete="off">' +
    '<label class="fld">帳單名稱<input name="name" maxlength="40" required value="' + esc(isNew ? '' : b.name) + '" placeholder="例如：住家電費"></label>' +
    '<label class="fld">類別<select name="cat">' + opt(D.CATS, b.cat) + '</select></label>' +
    '<label class="fld">每期金額（元）<input name="amount" type="number" inputmode="numeric" min="0" step="1" value="' + (isNew ? '' : b.amount) + '" placeholder="0"><small>不固定就填大約金額</small></label>' +
    '<label class="fld chk"><input type="checkbox" name="varies"' + (b.varies ? ' checked' : '') + '> 每期金額不固定（顯示「約」）</label>' +
    '<label class="fld">繳費週期<select name="cycle">' + opt(D.CYCLES, b.cycle) + '</select></label>' +
    '<label class="fld">' + (isNew ? '下一次（第一期）到期日' : '第一期到期日') + '<input name="start" type="date" required value="' + b.start + '"><small>之後每一期都從這天往後算；31 號遇小月用月底</small></label>' +
    '<label class="fld">提前幾天提醒<input name="lead" type="number" inputmode="numeric" min="0" max="60" step="1" value="' + b.lead + '"><small>0～60 天</small></label>' +
    '<label class="fld chk"><input type="checkbox" name="auto"' + (b.auto ? ' checked' : '') + '> 自動扣繳（提醒你確認帳戶餘額）</label>' +
    '<label class="fld wide">備註<input name="note" maxlength="200" value="' + esc(b.note) + '" placeholder="例如：用哪張卡繳、繳費方式（不要填卡號或密碼）"></label>' +
    (isNew ? '' : '<label class="fld chk wide"><input type="checkbox" name="paused"' + (b.paused ? ' checked' : '') + '> 暫停這張帳單（例如解約、停用，不再提醒但保留紀錄）</label>') +
    '</form><div class="vstack"><button class="btn" data-act="saveBill" data-id="' + (isNew ? '' : esc(b.id)) + '">💾 儲存</button>' +
    (isNew ? '' : '<button class="btn red" data-act="delAsk" data-id="' + esc(b.id) + '">🗑 刪除這張帳單</button>') + '<button class="btn alt" data-act="close">取消</button></div>');
  if(isNew){ var f = $('billForm').elements.name; f.focus(); }
}
function saveBill(id){
  var f = $('billForm'); if(!f) return;
  var e = f.elements, name = e.name.value.trim();
  if(!name){ e.name.focus(); toast('請填帳單名稱'); return; }
  if(!D.isDate(e.start.value)){ e.start.focus(); toast('請選到期日'); return; }
  var old = id ? billById(id) : null, t = today();
  var b = D.normBill({id:id || undefined, name:name, cat:e.cat.value, amount:e.amount.value, varies:e.varies.checked, cycle:e.cycle.value, start:e.start.value, lead:e.lead.value, auto:e.auto.checked, note:e.note.value, paused:e.paused ? e.paused.checked : false, paid:old ? old.paid : {}}, t);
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
function toast(m){ var o = document.querySelector('.toast'); if(o) o.remove(); var t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = m; document.body.appendChild(t); clearTimeout(toastT); toastT = setTimeout(function(){ t.remove(); }, 3000); }
var WARN_HTML = '<h2>⚠ 使用警語</h2><ul>' +
  '<li>到期日只依你輸入的「第一期到期日」與週期推算，<b>實際繳費期限、金額、遇假日是否順延，以帳單與發卡、收費機構的通知為準</b>。帳單日期有變動時請自己修改。</li>' +
  '<li>這是網頁工具，沒有伺服器在背景發通知：<b>網頁沒開就不會提醒</b>。要確保被提醒，請到「🔔 提醒」下載行事曆檔加進手機行事曆。</li>' +
  '<li>資料只存在這台裝置的瀏覽器，不會上傳；清除瀏覽器資料就會不見，換裝置前請先在 ⚙ 下載備份檔。</li>' +
  '<li>請不要在備註填信用卡卡號、帳號密碼、驗證碼等敏感資料。</li>' +
  '<li>範例帳單的名稱與金額都是虛構的；本工具不提供任何繳費、轉帳功能，與任何銀行、電信、水電瓦斯公司或行事曆、通訊服務（例如 Google 日曆、Apple 行事曆、Outlook、LINE）無隸屬或合作關係，這些名稱為其所有者的商標。</li></ul>';
function showWarn(){ openModal(WARN_HTML + '<div class="vstack"><button class="btn" data-act="close">我知道了</button></div>'); }
function sec(id, title, val, body){ return '<details class="set-sec" data-sec="' + id + '"><summary><span class="sst">' + title + '</span><span class="ssv">' + esc(val) + '</span></summary><div class="set-body">' + body + '</div></details>'; }
function openSettings(){
  var xl = lsGet('fsize') === 'xl';
  openModal('<div class="bar"><h2 style="flex:1 1 0">⚙ 常用設定</h2><button class="ibtn" data-act="foldall">全部展開／收合</button></div>' +
    sec('data', '資料', S.bills.length + ' 張帳單・只存在這台裝置', '<p class="small">換電腦或手機前先下載備份檔，再到新裝置還原。</p><div class="vstack"><button class="btn" data-act="backup">下載備份檔</button><button class="btn alt" data-act="restore">從備份檔還原</button><button class="btn alt" data-act="sample">載入範例帳單</button><button class="btn red" data-act="wipe">清除全部資料</button></div><input type="file" id="restoreFile" accept=".json,application/json" hidden>') +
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
    try{ var j = JSON.parse(rd.result); if(j.app !== 'bill-due-reminder' || !j.state || !Array.isArray(j.state.bills)) throw 0; S = clean(j.state); save(); closeModal(); render(); toast('已還原 ' + S.bills.length + ' 張帳單'); }
    catch(e){ toast('這不是帳單繳費提醒的備份檔'); }
  };
  rd.readAsText(f);
}
function copyText(t){
  function fb(){ var ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); try{ document.execCommand('copy'); }catch(e){} ta.remove(); }
  if(navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).catch(fb); else fb();
}
function stampNow(){ return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''); }

/* ---------- 通知（只在網頁開著時） ---------- */
function runNotify(){
  if(!S.notify || notifState() !== 'granted') return 0;
  var t = today(), list = D.notifyList(S.bills, t, S.sent);
  list.forEach(function(x){
    S.sent[x.id + '@' + x.due + '@' + t] = 1;
    var title = (x.st === 'overdue' ? '🔴 逾期：' : x.st === 'today' ? '⏰ 今天到期：' : '🔔 快到期：') + x.name;
    var body = x.due + '（週' + D.weekday(x.due) + '）' + D.dayText(x.due, t) + '・' + (x.varies ? '約 ' : '') + M(x.amount) + (x.auto ? '・自動扣繳，請確認餘額' : '');
    var opt = {body:body, tag:'bdr-' + x.id + '-' + x.due, icon:'icons/icon-192.png'};
    if(navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then(function(r){ return r.showNotification(title, opt); }).catch(function(){});
    else try{ new Notification(title, opt); }catch(e){}
  });
  // 只留最近 90 天的已通知紀錄
  var cut = D.addDays(t, -90);
  Object.keys(S.sent).forEach(function(k){ if(k.slice(-10) < cut) delete S.sent[k]; });
  save();
  return list.length;
}

/* ---------- 事件 ---------- */
var ACT = {
  settings:openSettings, close:closeModal, warn:showWarn, print:function(){ window.print(); },
  foldall:function(){ var d = document.querySelectorAll('.set-sec'), any = Array.prototype.some.call(d, function(x){ return !x.open; }); d.forEach(function(x){ x.open = any; }); saveFold(); },
  add:function(){ editBill(null); },
  edit:function(ds){ editBill(ds.id); },
  quick:function(ds){ var q = QUICK[+ds.i], e = $('billForm').elements; e.name.value = q[0]; e.cat.value = q[1]; e.cycle.value = q[2]; e.amount.focus(); },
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
  ics:function(){ if(!S.bills.length){ toast('還沒有帳單'); return; } var r = D.ics(S.bills, today(), 12, stampNow()); download('帳單到期日-' + today() + '.ics', r.text, 'text/calendar'); toast('已下載 ' + r.count + ' 個到期日（未來 12 個月）'); },
  csv:function(){ download('繳費紀錄-' + today() + '.csv', D.historyCSV(S.bills), 'text/csv'); },
  sample:function(){
    var go = function(){ S.bills = D.sample(today()); save(); closeModal(); refresh(); toast('已載入 8 張範例帳單（虛構）'); };
    if(S.bills.length) openModal('<h2>載入範例？</h2><p>會換掉你現在的 ' + S.bills.length + ' 張帳單。建議先在 ⚙ 下載備份檔。</p><div class="vstack"><button class="btn red" data-act="sampleYes">換成範例</button><button class="btn alt" data-act="close">取消</button></div>');
    else go();
    ACT.sampleYes = go;
  },
  notifyOn:function(){
    if(!('Notification' in window)) return;
    Notification.requestPermission().then(function(p){ if(p === 'granted'){ S.notify = true; save(); refresh(); var n = runNotify(); toast(n ? '已開啟，現在有 ' + n + ' 則提醒' : '已開啟通知'); } else { refresh(); toast('沒有允許通知'); } });
  },
  notifyOff:function(){ S.notify = false; save(); refresh(); toast('已關閉通知'); },
  notifyTest:function(){ try{ var o = {body:'到期前會這樣提醒你', icon:'icons/icon-192.png', tag:'bdr-test'}; if(navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then(function(r){ return r.showNotification('🔔 帳單繳費提醒', o); }).catch(function(){ toast('這個瀏覽器發不出通知'); }); else new Notification('🔔 帳單繳費提醒', o); }catch(e){ toast('這個瀏覽器發不出通知'); } },
  backup:function(){ download('帳單繳費提醒備份-' + today() + '.json', JSON.stringify({app:'bill-due-reminder', v:1, saved:new Date().toISOString(), state:S}, null, 1), 'application/json'); },
  restore:function(){ $('restoreFile').click(); },
  wipe:function(){ openModal('<h2>清除全部資料？</h2><p>這台裝置上的帳單與繳費紀錄都會刪掉，無法復原。建議先下載備份檔。</p><div class="vstack"><button class="btn red" data-act="wipeYes">確定清除</button><button class="btn alt" data-act="close">取消</button></div>'); },
  wipeYes:function(){ lsDel('state'); S = defaults(); closeModal(); render(); toast('已清除'); },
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
document.addEventListener('change', function(ev){ var t = ev.target; if(t.dataset.actChange === 'hf'){ V.hf = t.value; refresh(); } });
document.addEventListener('submit', function(ev){ ev.preventDefault(); var b = $('modalBox').querySelector('[data-act=saveBill],[data-act=payYes]'); if(b) b.click(); });
document.addEventListener('keydown', function(e){ if(e.key === 'Escape' && $('modal').classList.contains('show')) closeModal(); });
// 跨日或切回網頁時重算（到期天數會變）
var lastDay = today();
function wake(){ if(today() !== lastDay){ lastDay = today(); refresh(); } runNotify(); }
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
window.addEventListener('beforeinstallprompt', function(e){ e.preventDefault(); window._dp = e; });
if('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('service-worker.js').catch(function(){});
(function(){ if(!window.TOOL_WATERMARK) return; var w = document.createElement('div'); w.id = 'pdfWatermark'; w.setAttribute('aria-hidden', 'true'); w.innerHTML = '<img alt="" src="' + window.TOOL_WATERMARK + '">'; document.body.appendChild(w); })();
applyView(); render(); initMarquee(); runNotify();
if(!lsGet('warnSeen')){ lsSet('warnSeen', '1'); showWarn(); }
// 測試掛鉤
window._tool = {render:render, refresh:refresh, runNotify:runNotify, get S(){ return S; }, get V(){ return V; }};
})();
