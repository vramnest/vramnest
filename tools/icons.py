"""Makes every logo file from tools/chipnest-1024.png (the 3D Chipnest render, transparent):
site/img/logo-*.png, favicons, apple-touch-icon, the X/Telegram profile picture and site/site.webmanifest."""
import os, json
from PIL import Image, ImageDraw, ImageFilter
BG = (18, 19, 22, 255)
src = Image.open('tools/chipnest-1024.png').convert('RGBA')
src = src.crop(src.getbbox())                       # tight around the chip
def square(im, pad):                                # centre on a transparent square with pad (fraction) around
    s = int(max(im.size) * (1 + 2 * pad)); out = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    out.paste(im, ((s - im.width) // 2, (s - im.height) // 2), im); return out
def size(im, n, sharpen=False):
    r = im.resize((n, n), Image.LANCZOS)
    return r.filter(ImageFilter.UnsharpMask(radius=.6, percent=60, threshold=0)) if sharpen else r
def on_bg(im, n, pad, radius=0):
    out = Image.new('RGBA', (n, n), (0, 0, 0, 0)); m = Image.new('L', (n, n), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, n - 1, n - 1), radius=radius, fill=255); out.paste(Image.new('RGBA', (n, n), BG), (0, 0), m)
    lg = size(square(src, 0), int(n * (1 - 2 * pad))); out.alpha_composite(lg, ((n - lg.width) // 2, (n - lg.height) // 2)); return out
os.makedirs('site/img', exist_ok=True)
tight, roomy = square(src, .02), square(src, .06)
for n in (512, 192, 96, 64): size(roomy, n).save(f'site/img/logo-{n}.png', optimize=True)
size(tight, 32, True).save('site/img/favicon-32.png', optimize=True)
size(tight, 16, True).save('site/img/favicon-16.png', optimize=True)
size(tight, 256).save('site/favicon.ico', sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
on_bg(src, 180, .12).convert('RGB').save('site/img/apple-touch-icon.png', optimize=True)   # iOS rounds the corners itself
on_bg(src, 400, .14).convert('RGB').save('site/img/profile-400.png', optimize=True)          # X and Telegram crop it to a circle
on_bg(src, 512, .14, 96).save('site/img/icon-512-bg.png', optimize=True)
json.dump({'name': 'Vramnest', 'short_name': 'Vramnest', 'start_url': '/', 'display': 'standalone', 'background_color': '#121316', 'theme_color': '#121316',
           'icons': [{'src': '/img/logo-192.png', 'sizes': '192x192', 'type': 'image/png'}, {'src': '/img/icon-512-bg.png', 'sizes': '512x512', 'type': 'image/png'}]},
          open('site/site.webmanifest', 'w', newline='\n'), indent=1)
print('icons written')
