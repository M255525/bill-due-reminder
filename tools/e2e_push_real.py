# 真的推播驗證（連正式 Worker 與 Google 推播服務）：python tools/e2e_push_real.py
# 用本機 Chrome（channel='chrome'，無頭也能收推播），在 localhost:8946 開工具 → 開啟推播 → 測試推播 →
# 再排一個 1～2 分鐘後的提醒，等排程（每 5 分鐘）送出。Windows 查不到原生通知，所以靠 SW postMessage 回報。
import sys, io, os, subprocess, time, urllib.request, json, tempfile
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', line_buffering=True)
from playwright.sync_api import sync_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
PORT = 8946; BASE = 'http://localhost:%d/' % PORT
fails = []
def ok(n, c, x=''):
    print(('✓ ' if c else '✗ ') + n + ('' if c else '  ' + str(x)))
    if not c: fails.append(n)
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1', '--directory', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
try:
    with sync_playwright() as p:
        ud = tempfile.mkdtemp()
        ctx = p.chromium.launch_persistent_context(ud, channel='chrome', headless=True, permissions=['notifications'])
        ctx.route('**/visitor-badge.laobi.icu/**', lambda r: r.abort())
        ctx.route('https://script.google.com/macros/s/AKfycbw9fE*/**', lambda r: r.abort())
        pg = ctx.pages[0] if ctx.pages else ctx.new_page()
        pg.goto(BASE); pg.wait_for_timeout(1500)
        if pg.locator('#modal.show').count(): pg.click('#modalBox [data-act=close]')
        pg.click('#panel-due [data-act=sample]'); pg.wait_for_timeout(300)
        pg.reload(); pg.wait_for_timeout(1500)   # 讓 service worker 接管頁面
        ok('通知權限', pg.evaluate('Notification.permission') == 'granted')
        pg.click('[data-tab=remind]'); pg.click('#panel-remind [data-act=pushOn]')
        pg.wait_for_function('window._tool.S.push.on === true', timeout=30000)
        ok('真的訂閱成功（FCM）', 'fcm.googleapis.com' in pg.evaluate("navigator.serviceWorker.ready.then(r=>r.pushManager.getSubscription()).then(s=>s.endpoint)"))
        pg.click('#panel-remind [data-act=pushTest]')
        try: pg.wait_for_function('(window._pushes||[]).length >= 1', timeout=30000)
        except Exception: pass
        ok('測試推播送達 service worker', pg.evaluate('(window._pushes||[]).map(x=>x.bdrPush)') == ['🔔 推播測試成功'], pg.evaluate('window._pushes'))
        # 排一個下一個整分鐘＋1 分鐘的提醒，等排程送出
        at = pg.evaluate("""(()=>{ const t = Math.ceil((Date.now()+60000)/60000)*60000; return fetch('https://bill-due-reminder-push.content-workflow.workers.dev/api/sync',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:window._tool.S.push.key,times:[t]})}).then(r=>r.json()).then(j=>[t,j.count]); })()""")
        ok('排入一個提醒', at[1] == 1, at)
        wait = (at[0] - time.time() * 1000) / 1000 + 5 * 60 + 30
        print('等排程送出（最多 %.0f 秒）…' % wait)
        try: pg.wait_for_function('(window._pushes||[]).length >= 2', timeout=int(wait * 1000))
        except Exception: pass
        got = pg.evaluate('window._pushes || []')
        ok('排程推播送達，通知內容由手機端產生（範例帳單）', len(got) >= 2 and ('帳單' in got[1]['bdrPush'] or '：' in got[1]['bdrPush']), got)
        if len(got) >= 2: print('  通知標題：', got[1]['bdrPush'], '・延遲 %.0f 秒' % ((got[1]['at'] - at[0]) / 1000))
        # 收尾：關閉推播，伺服器上刪掉
        pg.click('#panel-remind [data-act=pushOff]'); pg.wait_for_timeout(1000)
        st = pg.evaluate("fetch('https://bill-due-reminder-push.content-workflow.workers.dev/api/status',{method:'POST',body:JSON.stringify({key:'%s'})}).then(r=>r.json())" % '')
        ctx.close()
finally:
    srv.terminate()
print('\n' + ('全部通過' if not fails else '失敗：' + '、'.join(fails)))
sys.exit(1 if fails else 0)
