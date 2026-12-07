# 端對端測試：python tools/e2e_bdr.py [截圖資料夾]
# 自己在 port 8946 起靜態伺服器（不佔用正式預覽的 8936）
# 範本產生的部分只驗標準配備；這個工具自己的功能測試加在「主功能」那段。
import sys, io, os, json, subprocess, time, urllib.request
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', line_buffering=True)
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SHOTS = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'tools', '_shots')
os.makedirs(SHOTS, exist_ok=True)
PORT = 8946
BASE = 'http://127.0.0.1:%d/' % PORT
fails = []
def ok(name, cond, extra=''):
    print(('✓ ' if cond else '✗ ') + name + (('  ' + str(extra)) if extra and not cond else ''))
    if not cond: fails.append(name)

srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1', '--directory', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
for _ in range(40):
    try: urllib.request.urlopen(BASE, timeout=1); break
    except Exception: time.sleep(.25)
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 1280, 'height': 900})
        # 擋掉訪客計數器，測試不灌「工具使用分析」的數字
        ctx.route('**/visitor-badge.laobi.icu/**', lambda r: r.abort())
        # 擋掉意見回饋後端（測試不寫進使用者回饋收集箱）
        ctx.route('https://script.google.com/macros/s/AKfycbw9fE*/**', lambda r: r.abort())
        # 外部資源（字型、跑馬燈、計數器）一律擋掉，網路慢時才不會卡住；只放行本機
        ctx.route(lambda u: not (u.startswith('http://127.0.0.1') or u.startswith('http://localhost')), lambda r: r.abort())
        ctx.add_init_script("window.BDR_TODAY = '2026-12-07'")
        # 無頭瀏覽器一律拒絕通知、也拿不到真的推播訂閱：用假的 Notification 與 PushManager，
        # 後端打本機 wrangler dev（port 8956，有開才測推播；真的推播用 tools/e2e_push_real.py 另外驗）
        ctx.add_init_script("""(function(){ var F = function(t, o){ (window._notes = window._notes || []).push(t); }; F.permission = 'default';
          F.requestPermission = function(){ F.permission = 'granted'; return Promise.resolve('granted'); }; window.Notification = F;
          if(window.PushManager){ var fake = {endpoint:'http://127.0.0.1:8957/e2e', toJSON:function(){ return {endpoint:this.endpoint, keys:{p256dh:'BOr2Z0jWW0xY9oXFn0d6yq0a3j2Q1ZbqgF0sJ8l9wZ1J8Zt9d0w1QeQyq5c8yZ0m1n2b3v4c5x6z7a8s9d0f1g2', auth:'abcdefghijklmnop'}}; }, unsubscribe:function(){ return Promise.resolve(true); }};
            PushManager.prototype.subscribe = function(){ return Promise.resolve(fake); }; PushManager.prototype.getSubscription = function(){ return Promise.resolve(null); }; }
          window.BDR_API = 'http://127.0.0.1:8956'; })();""")
        pg = ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(BASE); pg.wait_for_timeout(700)

        # ---------- 標準配備 ----------
        ok('首次造訪跳出警語', pg.locator('#modal.show').count() == 1 and '使用警語' in pg.inner_text('#modalBox'))
        pg.click('#modalBox [data-act=close]')
        ok('重新整理不再跳警語', (pg.reload(), pg.wait_for_timeout(500), pg.locator('#modal.show').count() == 0)[2])
        ok('沒有 JS 錯誤', not errs, errs)
        ok('頁面上看得到警語入口', pg.locator('.warn-line [data-act=warn]').count() == 1)
        ok('頁尾有創作者、手冊、計數器', '創作者' in pg.inner_text('.foot') and pg.locator('.foot a[href="manual.html"]').count() == 1 and pg.locator('.foot img[src*="page_id=m255525.billduereminder"]').count() == 1)
        ok('跑馬燈存在且沒有關閉鈕', pg.locator('#marqueeBar #marqueeTrack').count() == 1 and pg.locator('#marqueeBar button').count() == 0)
        css = pg.evaluate("Array.from(document.styleSheets).map(s=>{try{return Array.from(s.cssRules).map(r=>r.cssText).join('\\n')}catch(e){return ''}}).join('\\n')")
        ok('跑馬燈滑鼠移入暫停', 'paused' in css and '#marqueeBar:hover' in css)
        ok('[hidden] 有 !important', '[hidden] { display: none !important; }' in css)

        pg.click('[data-act=settings]')
        ok('⚙ 常用設定是收合式', pg.locator('#modalBox details.set-sec').count() >= 3 and pg.locator('#modalBox details.set-sec[open]').count() == 0)
        ok('設定裡沒有跑馬燈開關', '跑馬燈' not in pg.inner_text('#modalBox'))
        pg.click('#modalBox details[data-sec=about] > summary')
        about = pg.inner_text('#modalBox details[data-sec=about]')
        ok('關於本工具集中五項入口', all(k in about for k in ('創作者', '操作手冊', '使用警語', '加入主畫面', '訪客數')), about)
        pg.click('[data-act=close]'); pg.click('[data-act=settings]')
        ok('記住展開狀態', pg.locator('#modalBox details[data-sec=about][open]').count() == 1)
        pg.click('#modalBox details[data-sec=view] > summary'); pg.click('[data-fontsize=xl]')
        ok('大字', pg.evaluate("document.documentElement.dataset.fsize") == 'xl')
        pg.click('[data-fontsize=m]'); pg.click('[data-act=close]')

        # ---------- 主功能 ----------
        ok('空的時候有引導', pg.locator('#panel-due .empty [data-act=add]').count() == 1)
        # 新增帳單：常見按鈕帶入
        pg.click('#panel-due [data-act=add]')
        pg.click('.chipq:has-text("房租")')
        ok('常見帳單帶入名稱類別週期', pg.input_value('#billForm [name=name]') == '房租' and pg.input_value('#billForm [name=cat]') == 'home' and pg.input_value('#billForm [name=cycle]') == 'm1')
        pg.fill('#billForm [name=amount]', '16000'); pg.fill('#billForm [name=start]', '2026-12-05'); pg.fill('#billForm [name=lead]', '3')
        pg.click('[data-act=saveBill]'); pg.wait_for_timeout(200)
        ok('新增後出現收據', pg.locator('#panel-due .slip').count() >= 2)
        # 自己新增付款項目
        pg.click('#panel-due .bar.sub [data-act=add]')
        pg.select_option('#billForm [name=cat]', '__new')
        ok('選「新增付款項目」出現欄位', pg.locator('#newCat').is_visible())
        pg.click('#newCat [data-act=ncPick][data-e="🏢"]'); pg.fill('#ncName', '管理費'); pg.click('[data-act=catAdd]')
        cv = pg.input_value('#billForm [name=cat]')
        ok('新增後自動選好、出現在選單', cv.startswith('c_') and '🏢 管理費' in pg.inner_text('#billForm [name=cat]') and not pg.locator('#newCat').is_visible(), cv)
        ok('新項目也出現在常見帳單按鈕', pg.locator('#quickBox .chipq:has-text("管理費")').count() == 1)
        pg.fill('#billForm [name=name]', '大樓管理費'); pg.fill('#billForm [name=amount]', '2400'); pg.fill('#billForm [name=start]', '2026-12-20')
        pg.click('[data-act=saveBill]'); pg.wait_for_timeout(200)
        ok('用自訂項目的帳單顯示圖示與名稱', '🏢' in pg.inner_text('#panel-due .slip:has-text("大樓管理費")') and '管理費' in pg.inner_text('#panel-due .slip:has-text("大樓管理費")'))
        pg.reload(); pg.wait_for_timeout(400)
        ok('重新整理後自訂項目還在', pg.evaluate("window._tool.S.bills.filter(b=>b.name==='大樓管理費')[0].cat").startswith('c_'))
        pg.click('#panel-due .bar.sub [data-act=add]'); pg.select_option('#billForm [name=cat]', '__new'); pg.fill('#ncName', '管理費'); pg.click('[data-act=catAdd]')
        ok('同名項目不重複新增', pg.evaluate("window._tool.S.cats.length") == 1)
        pg.select_option('#billForm [name=cat]', '__new'); pg.click('[data-act=catCancel]')
        ok('取消新增會回到原本選的', pg.input_value('#billForm [name=cat]').startswith('c_'))
        pg.click('#modalBox [data-act=close]')
        # 預設提醒天數
        pg.click('[data-tab=remind]')
        pg.fill('[data-pref=lead]', '5'); pg.press('[data-pref=lead]', 'Tab'); pg.wait_for_timeout(150)
        ok('預設天數存起來', pg.evaluate("window._tool.S.prefs.lead") == 5)
        pg.fill('[data-pref=time]', '20:30'); pg.press('[data-pref=time]', 'Tab'); pg.wait_for_timeout(150)
        ok('提醒時間存起來', pg.evaluate("window._tool.S.prefs.time") == '20:30')
        pg.click('[data-tab=due]'); pg.click('#panel-due .bar.sub [data-act=add]')
        ok('新增帳單帶入預設天數', pg.input_value('#billForm [name=lead]') == '5')
        pg.fill('#billForm [name=name]', '亂填'); pg.fill('#billForm [name=amount]', '999'); pg.fill('#billForm [name=lead]', '9'); pg.click('#modalBox [data-act=clearForm]')
        ok('🧹 清空欄位', pg.input_value('#billForm [name=name]') == '' and pg.input_value('#billForm [name=amount]') == '' and pg.input_value('#billForm [name=lead]') == '5' and pg.locator('#modal.show').count() == 1)
        # 循環勾選＋截止日期
        ok('預設勾循環、看得到週期與截止日期', pg.is_checked('#billForm [name=recur]') and pg.locator('#billForm [name=cycle]').is_visible() and pg.locator('#billForm [name=end]').is_visible())
        ok('截止日期空白提示一直循環', '一直循環' in pg.inner_text('#endHint'))
        pg.uncheck('#billForm [name=recur]')
        ok('取消循環藏起週期與截止日期', not pg.locator('#billForm [name=cycle]').is_visible() and not pg.locator('#billForm [name=end]').is_visible() and pg.inner_text('#startLbl') == '到期日')
        pg.check('#billForm [name=recur]')
        pg.fill('#billForm [name=start]', '2026-12-20'); pg.select_option('#billForm [name=cycle]', 'm1'); pg.fill('#billForm [name=end]', '2027-05-31'); pg.dispatch_event('#billForm [name=end]', 'change')
        ok('即時算出期數與最後一期', '共 6 期' in pg.inner_text('#endHint') and '2027-05-20' in pg.inner_text('#endHint'), pg.inner_text('#endHint'))
        pg.fill('#billForm [name=end]', '2026-12-01'); pg.dispatch_event('#billForm [name=end]', 'change')
        ok('截止日期太早有提示', '之後' in pg.inner_text('#endHint'))
        pg.fill('#billForm [name=name]', '手機分期'); pg.fill('#billForm [name=amount]', '1200'); pg.click('[data-act=saveBill]')
        ok('截止太早不能存', pg.locator('#modal.show #billForm').count() == 1)
        pg.fill('#billForm [name=end]', '2027-05-31'); pg.click('[data-act=saveBill]'); pg.wait_for_timeout(150)
        ok('存下截止日期', pg.evaluate("window._tool.S.bills.filter(b=>b.name==='手機分期')[0].end") == '2027-05-31')
        pg.click('[data-tab=bills]')
        row = pg.inner_text('#panel-bills .brow:has-text("手機分期")')
        ok('我的帳單顯示循環、截止、剩幾期', '🔁 每月' in row and '2027-05-31 截止' in row and '還剩 6 期' in row, row)
        pg.click('#panel-bills .brow:has-text("手機分期") [data-act=edit]')
        ok('修改時帶回截止日期', pg.input_value('#billForm [name=end]') == '2027-05-31' and pg.is_checked('#billForm [name=recur]'))
        pg.uncheck('#billForm [name=recur]'); pg.click('[data-act=saveBill]'); pg.wait_for_timeout(150)
        ok('改成只有一次會清掉截止日期', pg.evaluate("JSON.stringify(window._tool.S.bills.filter(b=>b.name==='手機分期').map(b=>[b.cycle,b.end])[0])") == '["once",""]')
        pg.click('#panel-bills .brow:has-text("手機分期") [data-act=edit]'); pg.click('[data-act=delAsk]'); pg.click('[data-act=delYes]'); pg.wait_for_timeout(150)
        pg.click('[data-tab=due]')
        pg.click('[data-tab=remind]'); pg.click('[data-act=leadAll]'); pg.wait_for_timeout(150)
        ok('套用到全部帳單', pg.evaluate("window._tool.S.bills.every(b=>b.lead===5)"))
        pg.click('[data-tab=due]')
        first = pg.locator('#panel-due .slip').first
        ok('12/5 的房租標逾期', 'st-overdue' in first.get_attribute('class') and '逾期 2 天' in first.inner_text(), first.inner_text())
        ok('待繳分頁徽章紅色', pg.locator('#badge-due.red').count() == 1 and pg.inner_text('#badge-due') == '1')
        ok('逾期警示', pg.locator('#panel-due .alarm').count() == 1)
        # 名稱空白擋下
        pg.click('#panel-due .bar.sub [data-act=add]'); pg.click('[data-act=saveBill]')
        ok('沒填名稱不能存', pg.locator('#modal.show #billForm').count() == 1); pg.click('#modalBox [data-act=close]')
        # 記錄繳費
        pg.click('#panel-due .slip[data-due="2026-12-05"] [data-act=pay]')
        pg.fill('#payForm [name=amount]', '15800'); pg.fill('#payForm [name=on]', '2026-12-06')
        pg.click('[data-act=payYes]'); pg.wait_for_timeout(200)
        ok('繳了之後換下一期', pg.locator('#panel-due .slip[data-due="2026-12-05"]').count() == 0 and pg.locator('#panel-due .slip[data-due="2027-01-05"]').count() == 1)
        ok('逾期歸零', pg.locator('#panel-due .alarm').count() == 0)
        # 繳費紀錄
        pg.click('[data-tab=hist]')
        ok('紀錄一筆、晚繳 1 天', pg.locator('#panel-hist tbody tr').count() == 1 and '晚 1 天' in pg.inner_text('#panel-hist') and '15,800' in pg.inner_text('#panel-hist'))
        with pg.expect_download() as dl: pg.click('#panel-hist [data-act=csv]')
        cpath = os.path.join(SHOTS, 'hist.csv'); dl.value.save_as(cpath)
        ok('CSV 有紀錄', '房租' in open(cpath, encoding='utf-8-sig').read())
        # 月曆
        pg.click('[data-tab=cal]')
        ok('月曆本月', '2026 年 12 月' in pg.inner_text('#panel-cal') and pg.locator('#panel-cal .chip.st-paid').count() == 1)
        pg.click('#panel-cal [data-act=mnext]')
        ok('下個月有房租', '2027 年 1 月' in pg.inner_text('#panel-cal') and pg.locator('#panel-cal .chip:has-text("房租")').count() == 1)
        pg.click('#panel-cal [data-act=mnow]')
        # 取消紀錄
        pg.click('#panel-cal .chip.st-paid'); pg.click('[data-act=unpayYes]'); pg.wait_for_timeout(150)
        ok('取消紀錄後回到逾期', pg.locator('#panel-cal .chip.st-overdue').count() == 1)
        # 範例
        pg.click('[data-act=settings]')
        if pg.locator('#modalBox details[data-sec=data][open]').count() == 0: pg.click('#modalBox details[data-sec=data] > summary')
        pg.click('#modalBox [data-act=sample]'); pg.click('[data-act=sampleYes]'); pg.wait_for_timeout(200)
        pg.click('[data-tab=bills]')
        ok('範例 8 張帳單', pg.locator('#panel-bills .brow').count() == 8)
        ok('一年花費長條', pg.locator('#panel-bills .bars .br').count() >= 5)
        ok('Google 日曆連結', 'calendar.google.com/calendar/render' in (pg.locator('#panel-bills .brow a').first.get_attribute('href') or ''))
        # 清除全部帳單＋復原
        cats0 = pg.evaluate("window._tool.S.cats.length")
        pg.click('#panel-bills [data-act=clearBills]')
        ok('清除前要確認', pg.locator('#modal.show').count() == 1 and '8' in pg.inner_text('#modalBox'))
        pg.click('#modalBox [data-act=close]')
        ok('取消不會清掉', pg.locator('#panel-bills .brow').count() == 8)
        pg.click('#panel-bills [data-act=clearBills]'); pg.click('#modalBox [data-act=clearBillsYes]'); pg.wait_for_timeout(200)
        ok('🗑 清除全部帳單', pg.evaluate("window._tool.S.bills.length") == 0 and pg.locator('#panel-bills .brow').count() == 0)
        ok('清除後保留預設與付款項目', pg.evaluate("window._tool.S.prefs.lead") == 5 and pg.evaluate("window._tool.S.cats.length") == cats0)
        pg.click('.toast [data-act=undoClear]'); pg.wait_for_timeout(200)
        ok('↩ 復原', pg.locator('#panel-bills .brow').count() == 8)
        pg.reload(); pg.wait_for_timeout(400); pg.click('[data-tab=bills]')
        ok('復原後重新整理還在', pg.locator('#panel-bills .brow').count() == 8)
        # 修改＋暫停
        pg.click('#panel-bills .brow:has-text("影音串流訂閱") [data-act=edit]')
        pg.check('#billForm [name=paused]'); pg.click('[data-act=saveBill]'); pg.wait_for_timeout(150)
        ok('暫停的帳單標示', '暫停中' in pg.inner_text('#panel-bills .brow:has-text("影音串流訂閱")'))
        # 刪除
        pg.click('#panel-bills .brow:has-text("影音串流訂閱") [data-act=edit]'); pg.click('[data-act=delAsk]'); pg.click('[data-act=delYes]'); pg.wait_for_timeout(150)
        ok('刪除', pg.locator('#panel-bills .brow').count() == 7)
        # 提醒：ics、通知
        pg.click('[data-tab=remind]')
        with pg.expect_download() as dl: pg.click('#panel-remind [data-act=ics]')
        ipath = os.path.join(SHOTS, 'bills.ics'); dl.value.save_as(ipath)
        itxt = open(ipath, encoding='utf-8').read()
        ok('行事曆檔', itxt.startswith('BEGIN:VCALENDAR') and itxt.count('BEGIN:VEVENT') > 20 and 'BEGIN:VALARM' in itxt)
        ok('行事曆檔用設定的提醒時間 20:30（前一天）', 'TRIGGER:-PT7110M' in itxt or 'TRIGGER:PT1230M' in itxt)
        try: urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8956/api/config', data=b'{}', method='POST'), timeout=2); worker = True
        except Exception: worker = False
        if not worker: print('（略過推播：本機 wrangler dev 沒開在 8956）')
        else:
            pg.click('#panel-remind [data-act=pushOn]'); pg.wait_for_timeout(1500)
            ok('開啟推播', pg.evaluate("window._tool.S.push.on") is True and '已開啟' in pg.inner_text('#panel-remind'), pg.inner_text('#pstate'))
            n0 = pg.evaluate("window._tool.times().length")
            ok('排好的提醒數量和伺服器一致', ('已排好 %d 個' % n0) in pg.inner_text('#panel-remind') and n0 > 10, n0)
            ok('裝置金鑰只在本機、備份不含', len(pg.evaluate("window._tool.S.push.key")) >= 32)
            idb = pg.evaluate("""new Promise(r=>{const q=indexedDB.open('bdr',1);q.onsuccess=()=>{const g=q.result.transaction('kv').objectStore('kv').get('state');g.onsuccess=()=>r(g.result)}})""")
            ok('帳單同步一份到 IndexedDB 給 service worker', idb and len(idb['bills']) == 7 and idb['push']['on'] and idb['api'] == 'http://127.0.0.1:8956')
            # 繳了一期 → 自動重新同步，提醒變少
            pg.click('[data-tab=due]'); pg.click('#panel-due .slip >> nth=0 >> [data-act=pay]'); pg.click('[data-act=payYes]'); pg.wait_for_timeout(2200)
            n1 = pg.evaluate("window._tool.times().length")
            pg.click('[data-tab=remind]')
            ok('繳費後自動重新排提醒', n1 < n0 and ('已排好 %d 個' % n1) in pg.inner_text('#panel-remind'), (n0, n1, pg.inner_text('#pstate')))
            pg.click('#panel-remind [data-act=pushOff]'); pg.wait_for_timeout(600)
            ok('關閉推播', pg.evaluate("window._tool.S.push.on") is False and '還沒開啟' in pg.inner_text('#panel-remind'))
        pg.reload(); pg.wait_for_timeout(400)
        ok('重新整理後資料還在', pg.evaluate("window._tool.S.bills.length") == 7)

        # 備份還原
        pg.click('[data-act=settings]')
        if pg.locator('#modalBox details[data-sec=data][open]').count() == 0: pg.click('#modalBox details[data-sec=data] > summary')
        with pg.expect_download() as dl: pg.click('[data-act=backup]')
        path = os.path.join(SHOTS, 'backup.json'); dl.value.save_as(path)
        j = json.load(open(path, encoding='utf-8'))
        ok('備份檔格式（不含推播金鑰）', j.get('app') == 'bill-due-reminder' and len(j['state']['bills']) == 7 and 'push' not in j['state'] and j['state']['prefs']['lead'] == 5 and len(j['state']['cats']) == 1)
        pg.click('[data-act=wipe]'); pg.click('[data-act=wipeYes]')
        ok('清除後是空的', pg.evaluate("window._tool.S.bills.length") == 0)
        pg.click('[data-act=settings]')
        if pg.locator('#modalBox details[data-sec=data][open]').count() == 0: pg.click('#modalBox details[data-sec=data] > summary')
        pg.set_input_files('#restoreFile', path); pg.wait_for_timeout(300)
        ok('從備份還原', pg.evaluate("window._tool.S.bills.length") == 7)
        pg.click('[data-tab=due]')

        # ---------- PWA、手冊、列印 ----------
        pg.wait_for_timeout(800)
        ok('service worker 已註冊', pg.evaluate("navigator.serviceWorker.getRegistration().then(r=>!!r)"))
        mf = json.loads(urllib.request.urlopen(BASE + 'manifest.json').read().decode('utf-8'))
        ok('manifest 圖示', len(mf.get('icons', [])) == 3 and all(os.path.exists(os.path.join(ROOT, i['src'])) for i in mf['icons']))
        sw = open(os.path.join(ROOT, 'service-worker.js'), encoding='utf-8').read()
        ok('SW 只刪自己前綴的快取', "k.indexOf(CACHE_NAME.replace(" in sw)
        pg.emulate_media(media='print')
        ok('列印有浮水印', pg.evaluate("getComputedStyle(document.getElementById('pdfWatermark')).display") == 'flex')
        pg.emulate_media(media='screen')
        mp = ctx.new_page(); mp.goto(BASE + 'manual.html')
        ok('手冊有完整版創作者資料', mp.locator('#creator .mk-creator').count() == 1 and len(mp.inner_text('#creator')) > 400)
        ok('手冊有手冊計數器', mp.locator('img[src*="m255525.billduereminder.manual"]').count() == 1)
        mp.close()

        # ---------- 手機寬度 ----------
        pg.set_viewport_size({'width': 390, 'height': 800}); pg.wait_for_timeout(200)
        for t in ('due', 'cal', 'bills', 'hist', 'remind'):
            pg.click('[data-tab=%s]' % t); pg.wait_for_timeout(100)
            ok('390px 不橫向捲動（%s）' % t, pg.evaluate("document.documentElement.scrollWidth <= 391"))
            pg.screenshot(path=os.path.join(SHOTS, 'mobile-%s.png' % t), full_page=True)
        pg.click('[data-tab=due]')
        pg.set_viewport_size({'width': 1280, 'height': 900})
        for t in ('due', 'cal', 'bills'):
            pg.click('[data-tab=%s]' % t); pg.wait_for_timeout(100); pg.screenshot(path=os.path.join(SHOTS, 'desktop-%s.png' % t), full_page=True)
        ok('全程沒有 JS 錯誤', not errs, errs)
        b.close()
finally:
    srv.terminate()

print('\n' + ('全部通過' if not fails else '失敗 %d 項：%s' % (len(fails), '、'.join(fails))))
sys.exit(1 if fails else 0)
