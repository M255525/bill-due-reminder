/* 帳單繳費提醒：計算引擎（瀏覽器 window.BDR，node 可 require）
   純函式、不碰 DOM。改了這支檔案跑 node tools/test_engine.mjs
   日期一律用 'YYYY-MM-DD' 字串、以當地日曆日計算（不碰時區換算）。 */
(function(root){
'use strict';

/* ---------- 類別與週期 ---------- */
var CATS = [
  ['water', '💧', '水費'], ['power', '⚡', '電費'], ['gas', '🔥', '瓦斯費'], ['phone', '📱', '電信網路'],
  ['card', '💳', '信用卡'], ['insure', '🛡', '保險費'], ['home', '🏠', '房租房貸'], ['sub', '📺', '訂閱服務'],
  ['tax', '🧾', '稅費規費'], ['car', '🚗', '車輛相關'], ['edu', '🎒', '學費補習'], ['other', '📦', '其他']
];
var CYCLES = [
  ['m1', '每月', 1], ['m2', '每兩個月', 2], ['m3', '每三個月（季繳）', 3],
  ['m6', '每半年', 6], ['y1', '每年', 12], ['once', '只有一次', 0]
];
// 使用者自己新增的付款項目：[id('c_…'), 圖示, 名稱]，由畫面在載入資料前呼叫 setCustomCats 登記
var CUSTOM = [];
function setCustomCats(list){
  var seen = {};
  CUSTOM = (Array.isArray(list) ? list : []).map(cleanCat).filter(function(c){ if(!c || seen[c[0]] || seen['n' + c[2]]) return false; seen[c[0]] = seen['n' + c[2]] = 1; return true; }).slice(0, 40);
  return CUSTOM.slice();
}
function cleanCat(c){
  if(!Array.isArray(c)) return null;
  var id = String(c[0] || ''), icon = Array.from(String(c[1] || '').trim()).slice(0, 2).join('') || '🏷', name = String(c[2] || '').trim().slice(0, 12);
  if(!/^c_[a-z0-9]{2,12}$/.test(id) || !name) return null;
  return [id, icon, name];
}
function newCatId(){ return 'c_' + Math.random().toString(36).slice(2, 9); }
function allCats(){ return CATS.slice(0, -1).concat(CUSTOM, [CATS[CATS.length - 1]]); }   // 「其他」永遠放最後
function catOf(k){ var a = allCats(); for(var i = 0; i < a.length; i++) if(a[i][0] === k) return a[i]; return CATS[CATS.length - 1]; }
function cycleOf(k){ for(var i = 0; i < CYCLES.length; i++) if(CYCLES[i][0] === k) return CYCLES[i]; return CYCLES[0]; }
function months(k){ return cycleOf(k)[2]; }

/* ---------- 日期 ---------- */
function pad(n){ return (n < 10 ? '0' : '') + n; }
function isDate(s){ if(typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; var o = parse(s); return o.m >= 1 && o.m <= 12 && o.d >= 1 && o.d <= dim(o.y, o.m); }
function parse(s){ var a = String(s).split('-'); return {y:+a[0], m:+a[1], d:+a[2]}; }
function fmt(o){ return o.y + '-' + pad(o.m) + '-' + pad(o.d); }
function dim(y, m){ return new Date(Date.UTC(y, m, 0)).getUTCDate(); }          // m 為 1～12
function serial(s){ var o = parse(s); return Math.round(Date.UTC(o.y, o.m - 1, o.d) / 864e5); }
function fromSerial(n){ var d = new Date(n * 864e5); return fmt({y:d.getUTCFullYear(), m:d.getUTCMonth() + 1, d:d.getUTCDate()}); }
function addDays(s, n){ return fromSerial(serial(s) + n); }
function diffDays(a, b){ return serial(b) - serial(a); }                          // b − a
// 加 n 個月；指定日超過該月天數就用月底（31 號的帳單在 2 月變 28／29 號）
function addMonths(s, n, anchorDay){
  var o = parse(s), t = o.y * 12 + (o.m - 1) + n, y = Math.floor(t / 12), m = t - y * 12 + 1;
  var d = anchorDay || o.d;
  return fmt({y:y, m:m, d:Math.min(d, dim(y, m))});
}
function weekday(s){ return '日一二三四五六'.charAt(new Date(serial(s) * 864e5).getUTCDay()); }

/* ---------- 帳單資料整理 ---------- */
function num(v, d){ if(v === '' || v == null) return d; v = Number(v); return isFinite(v) ? v : d; }
function clamp(v, lo, hi, d){ v = num(v, d); return Math.min(hi, Math.max(lo, v)); }
function normBill(b, todayS){
  b = b || {};
  var start = isDate(b.start) ? b.start : (todayS || '2026-01-01');
  var paid = {};
  if(b.paid && typeof b.paid === 'object') Object.keys(b.paid).forEach(function(k){
    var p = b.paid[k];
    if(isDate(k) && p && typeof p === 'object') paid[k] = {on:isDate(p.on) ? p.on : k, amount:Math.round(clamp(p.amount, 0, 1e9, 0)), note:String(p.note || '').slice(0, 80)};
  });
  return {
    id:String(b.id || ('b' + Math.random().toString(36).slice(2, 9))).slice(0, 20),
    name:String(b.name || '未命名帳單').trim().slice(0, 40) || '未命名帳單',
    cat:catOf(b.cat)[0],
    amount:Math.round(clamp(b.amount, 0, 1e9, 0)),
    varies:!!b.varies,
    cycle:cycleOf(b.cycle)[0],
    start:start,
    end:cycleOf(b.cycle)[2] && isDate(b.end) && b.end >= start ? b.end : '',   // 截止日期（循環帳單才有；最後一期不會超過這天，空白＝一直循環）
    lead:Math.round(clamp(b.lead, 0, 60, 3)),
    auto:!!b.auto,
    note:String(b.note || '').slice(0, 200),
    paused:!!b.paused,
    paid:paid
  };
}

/* ---------- 到期日 ---------- */
// 第 k 期到期日：一律從第一期算（不累加），31 號的帳單不會越飄越早
function dueAt(b, k){
  var n = months(b.cycle); if(n === 0) return k === 0 ? b.start : null;
  var d = addMonths(b.start, k * n, parse(b.start).d);
  return b.end && d > b.end ? null : d;                                       // 過了截止日期就不再排
}
// 截止日期內一共幾期、最後一期哪天（沒有截止日期回 null）
function periodInfo(b){
  if(!months(b.cycle)) return {count:1, last:b.start};
  if(!b.end) return null;
  var k = 0; while(k < 2000 && dueAt(b, k)) k++;
  return {count:k, last:k ? dueAt(b, k - 1) : null};
}
// 還沒繳的期數（含逾期）；沒有截止日期的循環帳單回 null（無限）
function remaining(b){
  var p = periodInfo(b); if(!p) return null;
  var n = 0; for(var k = 0; k < p.count; k++) if(!b.paid[dueAt(b, k)]) n++;
  return n;
}
// 已結束：有截止日期（或只有一次）且每一期都繳了
function ended(b){ return remaining(b) === 0; }
// from～to（含）之間的每一期
function occurrences(b, from, to){
  var out = [];
  for(var k = 0; k < 2000; k++){
    var d = dueAt(b, k); if(!d || d > to) break;
    if(d >= from) out.push(d);
  }
  return out;
}
// 目前這一期：最早一期還沒繳的（可能已逾期）；全部繳完回 null
function currentDue(b, todayS){
  if(b.paused) return null;
  for(var k = 0; k < 2000; k++){
    var d = dueAt(b, k); if(!d) return null;
    if(!b.paid[d]) return d;
  }
  return null;
}
function overdueList(b, todayS){
  var out = []; if(b.paused) return out;
  for(var k = 0; k < 2000; k++){ var d = dueAt(b, k); if(!d || d >= todayS) break; if(!b.paid[d]) out.push(d); }
  return out;
}
// 狀態：overdue 逾期、today 今天到期、soon 進入提醒期、later 還早、done 已繳完
function status(due, todayS, lead){
  if(!due) return 'done';
  var n = diffDays(todayS, due);
  if(n < 0) return 'overdue';
  if(n === 0) return 'today';
  return n <= lead ? 'soon' : 'later';
}
var STATUS_TXT = {overdue:'已逾期', today:'今天到期', soon:'快到期', later:'還早', done:'已繳完'};
function dayText(due, todayS){
  var n = diffDays(todayS, due);
  return n < 0 ? '逾期 ' + (-n) + ' 天' : n === 0 ? '今天' : n === 1 ? '明天' : '還有 ' + n + ' 天';
}

/* ---------- 總覽 ---------- */
// 待繳清單：每張帳單的逾期各期＋目前一期，再加上 horizon 天內接下來的各期
function agenda(bills, todayS, horizon){
  horizon = horizon == null ? 45 : horizon;
  var end = addDays(todayS, horizon), out = [];
  bills.forEach(function(b){
    if(b.paused) return;
    var seen = {};
    overdueList(b, todayS).forEach(function(d){ seen[d] = 1; out.push(item(b, d, todayS)); });
    occurrences(b, todayS, end).forEach(function(d){ if(!seen[d] && !b.paid[d]){ seen[d] = 1; out.push(item(b, d, todayS)); } });
  });
  out.sort(function(a, c){ return a.due < c.due ? -1 : a.due > c.due ? 1 : a.name < c.name ? -1 : 1; });
  return out;
}
function item(b, d, todayS){ return {id:b.id, name:b.name, cat:b.cat, amount:b.amount, varies:b.varies, auto:b.auto, due:d, days:diffDays(todayS, d), st:status(d, todayS, b.lead), lead:b.lead, last:!!(b.end && months(b.cycle) && periodInfo(b).last === d)}; }
// 每月平均、一年合計（依週期換算；只有一次的帳單不算進每月平均）
function monthlyCost(b, todayS){ var n = months(b.cycle); if(!n) return 0; if(todayS && (ended(b) || (b.end && b.end < todayS))) return 0; return b.amount / n; }   // 已經截止的不算進每月平均
function summary(bills, todayS){
  var ag = agenda(bills, todayS, 30), ym = todayS.slice(0, 7);
  var mStart = ym + '-01', mEnd = ym + '-' + pad(dim(+ym.slice(0, 4), +ym.slice(5, 7)));
  var r = {overdue:0, overdueAmt:0, soon:0, soonAmt:0, next30Amt:0, monthDue:0, monthPaid:0, monthAvg:0, yearly:0, byCat:{}, count:0};
  ag.forEach(function(x){
    r.next30Amt += x.amount;
    if(x.st === 'overdue'){ r.overdue++; r.overdueAmt += x.amount; }
    if(x.st === 'today' || x.st === 'soon'){ r.soon++; r.soonAmt += x.amount; }
  });
  bills.forEach(function(b){
    if(b.paused) return;
    r.count++;
    occurrences(b, mStart, mEnd).forEach(function(d){ if(b.paid[d]) r.monthPaid += b.paid[d].amount; else r.monthDue += b.amount; });
    var mc = monthlyCost(b, todayS); r.monthAvg += mc; r.yearly += mc * 12;
    r.byCat[b.cat] = (r.byCat[b.cat] || 0) + mc * 12;
  });
  return r;
}
// 某月的月曆格子：{date: [項目…]}，包含已繳
function monthMap(bills, ym, todayS){
  var y = +ym.slice(0, 4), m = +ym.slice(5, 7), from = ym + '-01', to = ym + '-' + pad(dim(y, m)), map = {};
  bills.forEach(function(b){
    if(b.paused) return;
    occurrences(b, from, to).forEach(function(d){
      (map[d] = map[d] || []).push({id:b.id, name:b.name, cat:b.cat, amount:b.paid[d] ? b.paid[d].amount : b.amount, paid:!!b.paid[d], st:b.paid[d] ? 'paid' : status(d, todayS, b.lead)});
    });
  });
  return map;
}

/* ---------- 繳費 ---------- */
function markPaid(b, due, on, amount, note){
  var c = JSON.parse(JSON.stringify(b));
  c.paid[due] = {on:isDate(on) ? on : due, amount:Math.round(clamp(amount, 0, 1e9, b.amount)), note:String(note || '').slice(0, 80)};
  return c;
}
function unmarkPaid(b, due){ var c = JSON.parse(JSON.stringify(b)); delete c.paid[due]; return c; }
// 繳費紀錄（新到舊）
function history(bills){
  var out = [];
  bills.forEach(function(b){ Object.keys(b.paid).forEach(function(d){ var p = b.paid[d]; out.push({id:b.id, name:b.name, cat:b.cat, due:d, on:p.on, amount:p.amount, note:p.note, late:diffDays(d, p.on)}); }); });
  out.sort(function(a, c){ return a.on < c.on ? 1 : a.on > c.on ? -1 : a.due < c.due ? 1 : -1; });
  return out;
}
function csvCell(v){ v = String(v == null ? '' : v); if(/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
function historyCSV(bills){
  var rows = [['帳單', '類別', '到期日', '繳費日', '金額', '晚繳天數', '備註']];
  history(bills).forEach(function(h){ rows.push([h.name, catOf(h.cat)[2], h.due, h.on, h.amount, Math.max(0, h.late), h.note]); });
  return '\ufeff' + rows.map(function(r){ return r.map(csvCell).join(','); }).join('\r\n');
}

/* ---------- 行事曆（.ics）與 Google 日曆連結 ---------- */
function icsEsc(s){ return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function icsFold(line){ var out = '', cur = '', len = 0; for(var i = 0; i < line.length; i++){ var ch = line[i], bl = unescape(encodeURIComponent(ch)).length; if(len + bl > 73){ out += cur + '\r\n '; cur = ''; len = 1; } cur += ch; len += bl; } return out + cur; }
function ymd(s){ return s.replace(/-/g, ''); }
function billTitle(b){ return '繳費：' + b.name + (b.amount ? '（' + (b.varies ? '約 ' : '') + money(b.amount) + '）' : ''); }
// 提醒時間 'HH:MM' → 分鐘；不合法用 09:00
function hm2min(h){ var m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(h || '')); return m ? +m[1] * 60 + +m[2] : 540; }
// 全天事件的提醒是相對當天 00:00：提前 n 分鐘寫 -PTnM，之後寫 PTnM
function trig(before){ return before > 0 ? '-PT' + before + 'M' : 'PT' + (-before) + 'M'; }
// 未來 monthsAhead 個月內每一期各一個全天事件，提醒在「提前 lead 天的 hhmm」與「到期當天 hhmm」
function ics(bills, todayS, monthsAhead, stamp, hhmm){
  var mins = hm2min(hhmm);
  var end = addMonths(todayS, monthsAhead || 12), L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//bill-due-reminder//ZH-TW', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:帳單繳費提醒'];
  var st = stamp || '20260101T000000Z', count = 0;
  bills.forEach(function(b){
    if(b.paused) return;
    var ds = overdueList(b, todayS).concat(occurrences(b, todayS, end).filter(function(d){ return !b.paid[d]; }));
    ds.forEach(function(d){
      count++;
      var desc = catOf(b.cat)[2] + (b.auto ? '・自動扣繳，記得確認帳戶餘額' : '') + (b.note ? '\n' + b.note : '') + '\n（由帳單繳費提醒產生，實際期限以帳單為準）';
      L.push('BEGIN:VEVENT', 'UID:' + b.id + '-' + ymd(d) + '@bill-due-reminder', 'DTSTAMP:' + st,
        'DTSTART;VALUE=DATE:' + ymd(d), 'DTEND;VALUE=DATE:' + ymd(addDays(d, 1)),
        'SUMMARY:' + icsEsc(billTitle(b)), 'DESCRIPTION:' + icsEsc(desc), 'TRANSP:TRANSPARENT',
        'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc(billTitle(b)), 'TRIGGER:' + trig(b.lead * 1440 - mins), 'END:VALARM');
      if(b.lead) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc('今天到期：' + b.name), 'TRIGGER:' + trig(-mins), 'END:VALARM');
      L.push('END:VEVENT');
    });
  });
  L.push('END:VCALENDAR');
  return {text:L.map(icsFold).join('\r\n') + '\r\n', count:count};
}
// Google 日曆「新增活動」網址（使用者自己按儲存）；29～31 號的週期帳單不加重複規則（各家日曆對月底的算法不同）
function gcalUrl(b, todayS){
  var d = currentDue(b, todayS) || b.start, n = months(b.cycle), day = parse(b.start).d;
  var u = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(billTitle(b)) +
    '&dates=' + ymd(d) + '/' + ymd(addDays(d, 1)) +
    '&details=' + encodeURIComponent(catOf(b.cat)[2] + (b.note ? '\n' + b.note : '') + '\n（由帳單繳費提醒產生，實際期限以帳單為準）');
  var recur = n && day <= 28;
  if(recur) u += '&recur=' + encodeURIComponent('RRULE:FREQ=MONTHLY;INTERVAL=' + n + (b.end ? ';UNTIL=' + ymd(b.end) : ''));
  return {url:u, recur:recur};
}

/* ---------- 推播時間（交給伺服器的只有這些時間點，不含帳單名稱金額） ---------- */
// 每一期未繳：提前 lead 天、到期當天、到期隔天（還沒記錄繳費才叫）各一次，時間都是 hhmm。
// 時間用這台裝置的時區換算成毫秒（new Date(年,月,日,時,分)）。
function localMs(ds, mins){ var o = parse(ds); return new Date(o.y, o.m - 1, o.d, Math.floor(mins / 60), mins % 60).getTime(); }
function pushTimes(bills, nowMs, hhmm, days){
  var mins = hm2min(hhmm), d = new Date(nowMs), todayS = fmt({y:d.getFullYear(), m:d.getMonth() + 1, d:d.getDate()});
  var end = addDays(todayS, days || 120), seen = {}, out = [];
  function add(ds){ var t = localMs(ds, mins); if(t > nowMs && !seen[t]){ seen[t] = 1; out.push(t); } }
  bills.forEach(function(b){
    if(b.paused) return;
    var ds = overdueList(b, todayS).concat(occurrences(b, todayS, end).filter(function(x){ return !b.paid[x]; }));
    ds.forEach(function(due){ if(b.lead) add(addDays(due, -b.lead)); add(due); add(addDays(due, 1)); });
  });
  return out.sort(function(a, c){ return a - c; }).slice(0, 300);
}
// 推播到了以後，手機上要顯示的內容（逾期、今天、快到期的全部列出來）
function pushMessage(bills, todayS){
  var list = agenda(bills, todayS, 60).filter(function(x){ return x.st !== 'later'; });
  if(!list.length) return null;
  var od = list.filter(function(x){ return x.st === 'overdue'; }).length;
  var title = list.length === 1 ? (list[0].st === 'overdue' ? '🔴 逾期：' : list[0].st === 'today' ? '⏰ 今天到期：' : '🔔 快到期：') + list[0].name
    : '🔔 ' + list.length + ' 筆帳單要繳' + (od ? '（' + od + ' 筆逾期）' : '');
  var body = list.slice(0, 6).map(function(x){ return x.name + '・' + +x.due.slice(5, 7) + '/' + +x.due.slice(8) + ' ' + dayText(x.due, todayS) + '・' + (x.varies ? '約 ' : '') + money(x.amount); }).join('\n') + (list.length > 6 ? '\n…還有 ' + (list.length - 6) + ' 筆' : '');
  return {title:title, body:body, n:list.length};
}

/* ---------- 文字摘要（傳給家人或自己） ---------- */
function money(v){ return isFinite(v) ? 'NT$ ' + Math.round(v).toLocaleString('en-US') : '—'; }
function shareText(bills, todayS, horizon){
  var ag = agenda(bills, todayS, horizon || 30);
  if(!ag.length) return '📅 ' + todayS + ' 起 ' + (horizon || 30) + ' 天內沒有待繳帳單 👍';
  var tot = 0;
  var lines = ag.map(function(x){ tot += x.amount; return (x.st === 'overdue' ? '🔴' : x.st === 'later' ? '⚪' : '🟠') + ' ' + x.due.slice(5).replace('-', '/') + '（' + weekday(x.due) + '）' + x.name + ' ' + (x.varies ? '約 ' : '') + money(x.amount) + (x.auto ? '（自動扣繳）' : '') + '・' + dayText(x.due, todayS); });
  return '📅 待繳帳單（' + todayS + ' 起 ' + (horizon || 30) + ' 天）\n' + lines.join('\n') + '\n合計約 ' + money(tot);
}

/* ---------- 今天要通知哪些（每張帳單每期每天最多一次） ---------- */
function notifyList(bills, todayS, sent){
  sent = sent || {};
  return agenda(bills, todayS, 60).filter(function(x){ return x.st !== 'later' && !sent[x.id + '@' + x.due + '@' + todayS]; });
}

/* ---------- 範例（全部虛構） ---------- */
function sample(todayS){
  var t = parse(todayS), ym = function(off, d){ return addMonths(fmt({y:t.y, m:t.m, d:1}), off, d); };
  var list = [
    {name:'住家電費', cat:'power', amount:1850, varies:true, cycle:'m2', start:ym(0, 18), lead:5},
    {name:'自來水費', cat:'water', amount:420, varies:true, cycle:'m2', start:ym(1, 8), lead:5},
    {name:'手機月租', cat:'phone', amount:599, cycle:'m1', start:ym(0, 25), lead:3, auto:true},
    {name:'信用卡（生活卡）', cat:'card', amount:12800, varies:true, cycle:'m1', start:ym(0, 12), lead:5},
    {name:'房租', cat:'home', amount:16000, cycle:'m1', start:ym(1, 5), lead:3},
    {name:'影音串流訂閱', cat:'sub', amount:330, cycle:'m1', start:ym(0, 28), lead:2, auto:true},
    {name:'汽車保險', cat:'insure', amount:9800, cycle:'y1', start:ym(2, 31), lead:14},
    {name:'寶寶才藝課學費', cat:'edu', amount:7200, cycle:'m3', start:ym(1, 10), end:ym(10, 10), lead:7, note:'一年課程，繳 4 期'}
  ];
  return list.map(function(b, i){ b.id = 'ex' + i; return normBill(b, todayS); });
}

var API = {periodInfo:periodInfo, remaining:remaining, ended:ended, CATS:CATS, CYCLES:CYCLES, catOf:catOf, allCats:allCats, setCustomCats:setCustomCats, newCatId:newCatId, hm2min:hm2min, pushTimes:pushTimes, pushMessage:pushMessage, localMs:localMs, cycleOf:cycleOf, months:months, isDate:isDate, addDays:addDays, addMonths:addMonths, diffDays:diffDays, weekday:weekday, dim:dim,
  normBill:normBill, dueAt:dueAt, occurrences:occurrences, currentDue:currentDue, overdueList:overdueList, status:status, STATUS_TXT:STATUS_TXT, dayText:dayText,
  agenda:agenda, monthlyCost:monthlyCost, summary:summary, monthMap:monthMap, markPaid:markPaid, unmarkPaid:unmarkPaid, history:history, historyCSV:historyCSV,
  ics:ics, gcalUrl:gcalUrl, shareText:shareText, notifyList:notifyList, sample:sample, money:money};
if(typeof module !== 'undefined' && module.exports) module.exports = API; else root.BDR = API;
})(this);
