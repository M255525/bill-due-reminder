# 產生 PWA 圖示：帳簿綠底＋一張打孔收據＋紅色「繳」章（程式自繪）
import os
from PIL import Image, ImageDraw, ImageFont

MAIN, PAPER, INK, RED, LINE = '#1F4B55', '#FFFDF4', '#1D2A2D', '#BF3326', '#CFD9D0'
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'icons')
os.makedirs(out, exist_ok=True)
FONT = None
for f in (r'C:\Windows\Fonts\msjhbd.ttc', r'C:\Windows\Fonts\msjh.ttc'):
    if os.path.exists(f): FONT = f; break


def draw(size, pad):
    s = 4 * size
    im = Image.new('RGB', (s, s), MAIN)
    d = ImageDraw.Draw(im)
    x0, x1 = pad * s, (1 - pad) * s
    w = x1 - x0
    # 收據紙（略窄），上下鋸齒
    rx0, rx1, ry0, ry1 = x0 + w * .14, x1 - w * .14, x0 + w * .04, x1 - w * .04
    d.rectangle([rx0, ry0, rx1, ry1], fill=PAPER)
    n = 7; tw = (rx1 - rx0) / n
    for i in range(n):
        a = rx0 + i * tw
        d.polygon([(a, ry1), (a + tw / 2, ry1 - tw * .45), (a + tw, ry1)], fill=MAIN)
        d.polygon([(a, ry0), (a + tw / 2, ry0 + tw * .45), (a + tw, ry0)], fill=MAIN)
    # 收據上的橫線
    for k in range(4):
        y = ry0 + w * (.2 + k * .1)
        d.rounded_rectangle([rx0 + w * .08, y, rx1 - w * (.08 if k % 2 == 0 else .3), y + w * .035], radius=w * .015, fill=LINE)
    # 合計線
    y = ry0 + w * .66
    d.rectangle([rx0 + w * .08, y, rx1 - w * .08, y + w * .012], fill=INK)
    # 紅色方章（斜）
    st = Image.new('RGBA', (int(w * .5), int(w * .5)), (0, 0, 0, 0))
    sd = ImageDraw.Draw(st)
    e = w * .5
    sd.rounded_rectangle([e * .06, e * .06, e * .94, e * .94], radius=e * .12, outline=RED, width=int(e * .07))
    font = ImageFont.truetype(FONT, int(e * .58)) if FONT else ImageFont.load_default()
    sd.text((e / 2, e / 2), '繳', fill=RED, font=font, anchor='mm')
    st = st.rotate(14, resample=Image.BICUBIC, expand=True)
    im.paste(st, (int(rx1 - st.width * .82), int(ry1 - st.height * .9)), st)
    return im.resize((size, size), Image.LANCZOS)


draw(192, .1).save(os.path.join(out, 'icon-192.png'))
draw(512, .1).save(os.path.join(out, 'icon-512.png'))
draw(512, .2).save(os.path.join(out, 'icon-maskable-512.png'))
print('ok')
