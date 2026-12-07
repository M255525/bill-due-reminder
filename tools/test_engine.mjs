// node tools/test_engine.mjs（推播時間的測試以台北時區算，會自己設 TZ）
process.env.TZ = 'Asia/Taipei';
import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../data.js');
let n = 0, bad = 0;
function eq(name, got, want){ n++; const ok = JSON.stringify(got) === JSON.stringify(want); if(!ok){ bad++; console.log('✗', name, '\n  得到', got, '\n  應為', want); } }
function ok(name, cond, extra){ n++; if(!cond){ bad++; console.log('✗', name, extra === undefined ? '' : extra); } }
const B = (x) => M.normBill(x, '2026-12-07');

// 日期
eq('加一個月', M.addMonths('2026-01-15', 1), '2026-02-15');
eq('1/31 加一個月 → 2/28', M.addMonths('2026-01-31', 1), '2026-02-28');
eq('閏年 2/29', M.addMonths('2028-01-31', 1), '2028-02-29');
eq('跨年', M.addMonths('2026-11-30', 3), '2027-02-28');
eq('倒退', M.addMonths('2026-03-31', -1), '2026-02-28');
eq('相差天數', M.diffDays('2026-12-07', '2027-01-01'), 25);
eq('加天數跨月', M.addDays('2026-02-27', 3), '2026-03-02');
eq('星期', M.weekday('2026-12-07'), '一');
ok('日期格式檢查', M.isDate('2026-02-28') && !M.isDate('2026-02-30') && !M.isDate('2026/02/01') && !M.isDate(''));

// 31 號的帳單不會越飄越早（每期都從第一期算）
const b31 = B({name:'月底帳單', cycle:'m1', start:'2026-01-31', amount:100});
eq('31 號帳單各期', [0,1,2,3].map(k => M.dueAt(b31, k)), ['2026-01-31','2026-02-28','2026-03-31','2026-04-30']);
const bq = B({cycle:'m3', start:'2026-11-30'});
eq('季繳', M.occurrences(bq, '2026-01-01', '2027-12-31'), ['2026-11-30','2027-02-28','2027-05-30','2027-08-30','2027-11-30']);
const once = B({cycle:'once', start:'2027-03-01'});
eq('只有一次', M.occurrences(once, '2026-01-01', '2030-01-01'), ['2027-03-01']);
eq('年繳', M.occurrences(B({cycle:'y1', start:'2028-02-29'}), '2028-01-01', '2031-12-31'), ['2028-02-29','2029-02-28','2030-02-28','2031-02-28']);

// 狀態
eq('逾期', M.status('2026-12-05', '2026-12-07', 3), 'overdue');
eq('今天', M.status('2026-12-07', '2026-12-07', 3), 'today');
eq('3 天內＝快到期', M.status('2026-12-10', '2026-12-07', 3), 'soon');
eq('第 4 天＝還早', M.status('2026-12-11', '2026-12-07', 3), 'later');
eq('沒有到期日＝已繳完', M.status(null, '2026-12-07', 3), 'done');
eq('天數文字', [M.dayText('2026-12-05','2026-12-07'), M.dayText('2026-12-07','2026-12-07'), M.dayText('2026-12-08','2026-12-07'), M.dayText('2026-12-17','2026-12-07')], ['逾期 2 天','今天','明天','還有 10 天']);

// 目前一期、繳費
let card = B({id:'c', name:'信用卡', cat:'card', cycle:'m1', start:'2026-11-12', amount:5000, lead:5});
eq('上一期沒繳＝目前是逾期那期', M.currentDue(card, '2026-12-07'), '2026-11-12');
eq('逾期清單', M.overdueList(card, '2026-12-07'), ['2026-11-12']);
card = M.markPaid(card, '2026-11-12', '2026-11-20', 4870, '');
eq('繳了之後換下一期', M.currentDue(card, '2026-12-07'), '2026-12-12');
eq('實繳金額', card.paid['2026-11-12'].amount, 4870);
eq('晚繳 8 天', M.history([card])[0].late, 8);
ok('markPaid 不改原物件', !B({id:'x', start:'2026-11-12'}).paid['2026-11-12']);
eq('取消已繳', M.currentDue(M.unmarkPaid(card, '2026-11-12'), '2026-12-07'), '2026-11-12');
eq('只有一次繳完＝沒有下一期', M.currentDue(M.markPaid(once, '2027-03-01', '2027-03-01', 1), '2026-12-07'), null);
eq('暫停的帳單不提醒', M.agenda([B({cycle:'m1', start:'2026-12-08', paused:true})], '2026-12-07').length, 0);

// 待繳清單
const ag = M.agenda([card, B({id:'r', name:'房租', cycle:'m1', start:'2026-12-05', amount:16000, lead:3})], '2026-12-07', 45);
eq('待繳清單依日期排序', ag.map(x => x.due + x.name), ['2026-12-05房租','2026-12-12信用卡','2027-01-05房租','2027-01-12信用卡']);
eq('待繳狀態', ag.map(x => x.st), ['overdue','soon','later','later']);

// 總覽
const s = M.summary([card, B({name:'電費', cycle:'m2', start:'2026-12-20', amount:1800}), B({name:'保險', cycle:'y1', start:'2027-06-01', amount:12000}), once], '2026-12-07');
eq('每月平均（5000＋900＋1000，一次性不算）', s.monthAvg, 6900);
eq('一年合計', s.yearly, 82800);
eq('本月待繳（信用卡 12/12＋電費 12/20）', s.monthDue, 6800);
eq('依類別', Math.round(s.byCat.card), 60000);

// 月曆
const mm = M.monthMap([card], '2026-11', '2026-12-07');
eq('月曆顯示已繳', mm['2026-11-12'][0].paid, true);
eq('月曆已繳顯示實繳金額', mm['2026-11-12'][0].amount, 4870);

// 正規化
const z = M.normBill({amount:-5, lead:999, cycle:'xx', cat:'??', start:'2026-02-31', name:'   ', paid:{'bad':{}, '2026-01-01':{amount:'abc'}}}, '2026-12-07');
eq('負金額 → 0', z.amount, 0);
eq('提前天數上限 60', z.lead, 60);
eq('未知週期 → 每月', z.cycle, 'm1');
eq('未知類別 → 其他', z.cat, 'other');
eq('不合法日期 → 今天', z.start, '2026-12-07');
eq('空白名稱', z.name, '未命名帳單');
eq('壞掉的繳費紀錄濾掉', Object.keys(z.paid), ['2026-01-01']);

// CSV：公式注入防護
const csv = M.historyCSV([M.markPaid(B({name:'=HYPERLINK("x")', start:'2026-11-01'}), '2026-11-01', '2026-11-01', 10, 'a,b')]);
ok('CSV 有 BOM', csv.charCodeAt(0) === 0xfeff);
ok('CSV 擋公式', csv.includes(`"'=HYPERLINK(""x"")"`), csv);
ok('CSV 逗號加引號', csv.includes('"a,b"'));

// ics
const ic = M.ics([B({id:'p', name:'電費;測試,一下', cycle:'m2', start:'2026-12-20', amount:1800, lead:3})], '2026-12-07', 12, '20261207T000000Z');
eq('ics 一年 6 期', ic.count, 6);
ok('ics 結構', ic.text.startsWith('BEGIN:VCALENDAR\r\n') && ic.text.trim().endsWith('END:VCALENDAR'));
ok('ics 全天事件', ic.text.includes('DTSTART;VALUE=DATE:20261220') && ic.text.includes('DTEND;VALUE=DATE:20261221'));
ok('ics 提前 3 天早上 9 點（3×1440−540 分）', ic.text.includes('TRIGGER:-PT3780M'), ic.text);
ok('ics 當天 9 點', ic.text.includes('TRIGGER:PT540M'));
const ic2 = M.ics([B({id:'q', cycle:'once', start:'2026-12-20', lead:1})], '2026-12-07', 12, 'x', '20:30');
ok('ics 自訂提醒時間 20:30（前一天）', ic2.text.includes('TRIGGER:-PT210M') && ic2.text.includes('TRIGGER:PT1230M'), ic2.text);
ok('ics 跳脫分號逗號', ic.text.includes('電費\\;測試\\,一下'));
ok('ics 每行 ≤ 75 位元組', ic.text.split('\r\n').every(l => Buffer.byteLength(l) <= 75));
ok('ics 已繳的不放', M.ics([M.markPaid(B({cycle:'once', start:'2026-12-20'}), '2026-12-20', '2026-12-20', 1)], '2026-12-07').count === 0);

// Google 日曆連結
const g = M.gcalUrl(B({name:'房租', cycle:'m1', start:'2026-12-05', amount:16000}), '2026-12-07');
ok('Google 連結日期', g.url.includes('dates=20261205/20261206') && g.recur && g.url.includes(encodeURIComponent('RRULE:FREQ=MONTHLY;INTERVAL=1')));
ok('31 號不加重複規則', M.gcalUrl(b31, '2026-12-07').recur === false);

// 文字摘要、通知
ok('摘要', M.shareText([card], '2026-12-07').includes('信用卡') && M.shareText([], '2026-12-07').includes('沒有待繳'));
const nl = M.notifyList([card], '2026-12-07', {});
eq('今天要通知（快到期）', nl.map(x => x.due), ['2026-12-12']);
eq('通知過不再通知', M.notifyList([card], '2026-12-07', {'c@2026-12-12@2026-12-07':1}).length, 0);

// 推播時間（node 以 TZ=Asia/Taipei 執行，見檔尾說明）
const now0 = new Date(2026, 11, 7, 10, 0).getTime();
const pt = M.pushTimes([B({cycle:'once', start:'2026-12-12', lead:3})], now0, '09:00', 120).map(t => new Date(t));
eq('推播：提前 3 天、當天、隔天各一次', pt.map(d => (d.getMonth() + 1) + '/' + d.getDate() + ' ' + d.getHours() + ':' + d.getMinutes()), ['12/9 9:0','12/12 9:0','12/13 9:0']);
eq('推播：已過的時間不排', M.pushTimes([B({cycle:'once', start:'2026-12-07', lead:0})], now0, '09:00').map(t => new Date(t).getDate()), [8]);
eq('推播：逾期的隔天也排（還沒繳）', M.pushTimes([B({cycle:'once', start:'2026-12-06', lead:0})], now0, '09:00').length, 0);
eq('推播：已繳的不排', M.pushTimes([M.markPaid(B({cycle:'once', start:'2026-12-12', lead:3}), '2026-12-12', '2026-12-08', 1)], now0, '09:00').length, 0);
eq('推播：暫停的不排', M.pushTimes([B({cycle:'m1', start:'2026-12-12', paused:true})], now0, '09:00').length, 0);
const pd = M.pushTimes([B({cycle:'m1', start:'2026-12-12', lead:3}), B({cycle:'m1', start:'2026-12-12', lead:3})], now0, '21:15', 120);
ok('推播：同一時間合併、遞增', pd.every((t, i) => i === 0 || t > pd[i - 1]) && pd.length === 12, pd.length);
ok('推播：時間是 21:15', pd.every(t => new Date(t).getHours() === 21 && new Date(t).getMinutes() === 15));
ok('推播：上限 300 個', M.pushTimes(Array.from({length:40}, (_, i) => B({id:'z' + i, cycle:'m1', start:'2026-12-' + String(8 + (i % 20)).padStart(2, '0'), lead:i % 9})), now0, '09:00', 120).length <= 300);
const pm = M.pushMessage([card, B({id:'r2', name:'房租', cycle:'m1', start:'2026-12-05', amount:16000})], '2026-12-07');
eq('推播內容：標題', pm.title, '🔔 2 筆帳單要繳（1 筆逾期）');
ok('推播內容：列出名稱與天數', pm.body.includes('房租・12/5 逾期 2 天') && pm.body.includes('信用卡・12/12 還有 5 天'), pm.body);
eq('推播內容：只有一筆', M.pushMessage([card], '2026-12-07').title, '🔔 快到期：信用卡');
eq('推播內容：沒有要繳的', M.pushMessage([card], '2026-12-01'), null);

// 自訂付款項目
eq('自訂項目登記', M.setCustomCats([['c_abc12', '🐶', '寵物保險'], ['c_bad', '', ''], ['xx', '🐱', '貓'], ['c_abc12', '🐶', '重複'], ['c_dup99', '🐾', '寵物保險']]).length, 1);
eq('自訂項目查得到', M.catOf('c_abc12'), ['c_abc12', '🐶', '寵物保險']);
ok('自訂項目排在「其他」前面', M.allCats().slice(-2).map(c => c[0]).join() === 'c_abc12,other');
eq('帳單用自訂項目不會被改成其他', B({cat:'c_abc12'}).cat, 'c_abc12');
eq('圖示最多 2 字、名稱最多 12 字', M.setCustomCats([['c_x1', '🐶🐱🐭', '一二三四五六七八九十一二三']])[0], ['c_x1', '🐶🐱', '一二三四五六七八九十一二']);
M.setCustomCats([]);
eq('項目刪掉後顯示成其他', M.catOf('c_abc12')[0], 'other');
ok('新項目 id 格式', /^c_[a-z0-9]{2,12}$/.test(M.newCatId()));

// 範例
const ex = M.sample('2026-12-07');
ok('範例 8 張', ex.length === 8 && ex.every(b => M.isDate(b.start)));

// 循環＋截止日期
{
  const L = B({start:'2026-01-31', cycle:'m1', end:'2026-06-30', amount:3000});
  eq('截止日期保留', L.end, '2026-06-30');
  eq('截止內的每一期', M.occurrences(L, '2026-01-01', '2027-12-31'), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-30']);
  eq('期數與最後一期', M.periodInfo(L), {count:6, last:'2026-06-30'});
  eq('還沒繳 6 期', M.remaining(L), 6);
  let P = L; M.occurrences(L, '2026-01-01', '2026-12-31').forEach(d => { P = M.markPaid(P, d, d, 3000, ''); });
  eq('全部繳完目前一期是 null', M.currentDue(P, '2026-12-07'), null);
  ok('全部繳完＝已結束', M.ended(P) && M.remaining(P) === 0);
  eq('已結束不算每月平均', M.monthlyCost(P, '2026-12-07'), 0);
  eq('截止日早於今天、還有未繳：仍列逾期', M.overdueList(M.markPaid(L, '2026-01-31', '2026-01-31', 3000, ''), '2026-12-07').length, 5);
  eq('截止日已過不算每月平均', M.monthlyCost(L, '2026-12-07'), 0);
  const F = B({start:'2026-12-15', cycle:'m3', end:'2027-07-01', amount:900});
  eq('季繳截止 7/1：3 期', M.periodInfo(F), {count:3, last:'2027-06-15'});
  eq('還在期間內算每月平均', M.monthlyCost(F, '2026-12-07'), 300);
  eq('截止日早於第一期 → 清掉', B({start:'2026-12-15', cycle:'m1', end:'2026-12-01'}).end, '');
  eq('只有一次不留截止日', B({start:'2026-12-15', cycle:'once', end:'2027-12-01'}).end, '');
  eq('只有一次的期數', M.periodInfo(B({start:'2026-12-15', cycle:'once'})), {count:1, last:'2026-12-15'});
  eq('沒有截止日期 → 無限', M.periodInfo(B({start:'2026-12-15', cycle:'m1'})), null);
  eq('沒有截止日期 remaining null', M.remaining(B({start:'2026-12-15', cycle:'m1'})), null);
  eq('截止日當天剛好一期', M.periodInfo(B({start:'2026-12-15', cycle:'y1', end:'2027-12-15'})), {count:2, last:'2027-12-15'});
  ok('Google 日曆帶 UNTIL', decodeURIComponent(M.gcalUrl(F, '2026-12-07').url).includes('RRULE:FREQ=MONTHLY;INTERVAL=3;UNTIL=20270701'));
  ok('沒截止日期不帶 UNTIL', !decodeURIComponent(M.gcalUrl(B({start:'2026-12-15', cycle:'m1'}), '2026-12-07').url).includes('UNTIL'));
  const ag = M.agenda([F], '2027-06-20', 400);
  eq('截止後不再出現在待繳', ag.map(x => x.due), ['2026-12-15', '2027-03-15', '2027-06-15']);
  eq('最後一期標記', ag.map(x => x.last), [false, false, true]);
  eq('沒截止日期不標最後一期', M.agenda([B({start:'2026-12-15', cycle:'m1'})], '2026-12-07', 60).map(x => x.last), [false, false]);
  eq('月底帳單最後一期標記', M.agenda([L], '2026-12-07', 10).map(x => x.last), [false, false, false, false, false, true]);
  const ic = M.ics([F], '2026-12-07', 24, '', '09:00');
  eq('ics 只排截止內的', ic.count, 3);
  const pt = M.pushTimes([F], new Date(2026, 11, 7, 10).getTime(), '09:00', 400);
  eq('推播只排截止內的（每期 3 次）', pt.length, 9);
}

// 亂數：到期日永遠合法、遞增、不重複；summary 不出 NaN
const cyc = M.CYCLES.map(c => c[0]);
for(let i = 0; i < 2000; i++){
  const y = 2024 + Math.floor(Math.random() * 6), m = 1 + Math.floor(Math.random() * 12), d = 1 + Math.floor(Math.random() * M.dim(y, m));
  const st = y + '-' + String(m).padStart(2,'0') + '-' + String(d).padStart(2,'0');
  const end = i % 3 ? M.addDays(st, Math.floor(Math.random() * 1500) - 30) : '';
  const b = B({cycle:cyc[i % cyc.length], start:st, end, amount:Math.random() * 1e5, lead:Math.random() * 30});
  ok('亂數 #' + i + ' 不超過截止日期', !b.end || M.occurrences(b, '2020-01-01', '2032-12-31').every(x => x <= b.end), [st, b.end]);
  const pi = M.periodInfo(b);
  ok('亂數 #' + i + ' 期數一致', !pi || M.occurrences(b, '2000-01-01', '2099-12-31').length === pi.count, [st, b.cycle, b.end]);
  const occ = M.occurrences(b, '2020-01-01', '2032-12-31');
  ok('亂數 #' + i + ' 日期合法遞增', occ.every((x, j) => M.isDate(x) && (j === 0 || x > occ[j - 1])), [st, b.cycle]);
  ok('亂數 #' + i + ' 日期不超過指定日', occ.every(x => +x.slice(8) <= d), [st, b.cycle]);
  const sm = M.summary([b], '2026-12-07');
  ok('亂數 #' + i + ' 總覽是數字', isFinite(sm.monthAvg) && isFinite(sm.yearly) && isFinite(sm.monthDue));
}

console.log((bad ? '✗ ' : '✓ ') + (n - bad) + '/' + n + ' 通過');
process.exit(bad ? 1 : 0);
