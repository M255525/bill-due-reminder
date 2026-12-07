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
        ctx.add_init_script("window.BDR_TODAY = '2026-12-07'")
        # 無頭瀏覽器一律拒絕通知，改用假的 Notification 驗流程
        ctx.add_init_script("""(function(){ var F = function(t, o){ (window._notes = window._notes || []).push(t); }; F.permission = 'default';
          F.requestPermission = function(){ F.permission = 'granted'; return Promise.resolve('granted'); }; window.Notification = F; })();""")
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
        ok('下個月有房租', '2027 年 1 月' in pg.inner_text('#panel-cal') and pg.locator('#panel-cal .chip').count() == 1)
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
        pg.click('#panel-remind [data-act=notifyOn]'); pg.wait_for_timeout(400)
        ok('開啟通知', pg.evaluate("window._tool.S.notify") is True and '已開啟' in pg.inner_text('#nstate'))
        ok('今天的通知已記錄、不重發', pg.evaluate("Object.keys(window._tool.S.sent).length") > 0 and pg.evaluate("window._tool.runNotify()") == 0)
        pg.reload(); pg.wait_for_timeout(400)
        ok('重新整理後資料還在', pg.evaluate("window._tool.S.bills.length") == 7)

        # 備份還原
        pg.click('[data-act=settings]')
        if pg.locator('#modalBox details[data-sec=data][open]').count() == 0: pg.click('#modalBox details[data-sec=data] > summary')
        with pg.expect_download() as dl: pg.click('[data-act=backup]')
        path = os.path.join(SHOTS, 'backup.json'); dl.value.save_as(path)
        j = json.load(open(path, encoding='utf-8'))
        ok('備份檔格式', j.get('app') == 'bill-due-reminder' and len(j['state']['bills']) == 7)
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
