"""Draws site/og.png (1200x630), the picture shown when a Vramnest link is shared."""
import sys
from PIL import Image, ImageDraw, ImageFont
from fontTools.ttLib import TTFont
F = sys.argv[1]  # a .ttf of the site font (Instrument Sans)
def font(sz, wght):
    f = ImageFont.truetype(F, sz)
    try: f.set_variation_by_axes([wght])
    except Exception: pass
    return f
W, H, S = 1200, 630, 2
im = Image.new('RGB', (W * S, H * S), '#121316'); d = ImageDraw.Draw(im)
s = lambda *v: [x * S for x in v]
BG, LINE, T, SUB, A = '#121316', '#31343d', '#e9ebf0', '#a9aebb', '#6b97ff'
# right: the Chipnest logo, large, with a soft blue glow behind it
from PIL import ImageFilter
chip = Image.open('tools/chipnest-1024.png').convert('RGBA'); chip = chip.crop(chip.getbbox())
glow = Image.new('RGBA', im.size, (0, 0, 0, 0)); ImageDraw.Draw(glow).ellipse(s(790, 95, 1150, 455), fill=(107, 151, 255, 70))
im.paste(Image.alpha_composite(im.convert('RGBA'), glow.filter(ImageFilter.GaussianBlur(60 * S))).convert('RGB')); d = ImageDraw.Draw(im)
big = chip.resize((330 * S, round(330 * S * chip.height / chip.width)), Image.LANCZOS); im.paste(big, (805 * S, 110 * S), big)
# left: logo, headline, line
x0 = 72
mark = chip.resize((48 * S, round(48 * S * chip.height / chip.width)), Image.LANCZOS); im.paste(mark, (x0 * S, 60 * S), mark)
d.text(s(x0 + 62, 64), 'Vramnest', font=font(36 * S, 700), fill=T)
y = 190
for line in ['Train your own AI', 'on the card you', 'already own.']:
    d.text(s(x0, y), line, font=font(72 * S, 600), fill=T); y += 80
d.text(s(x0, 470), 'Fine-tune open models on your computer.', font=font(28 * S, 400), fill=SUB)
d.text(s(x0, 506), 'Export GGUF for llama.cpp and Ollama.', font=font(28 * S, 400), fill=SUB)
d.line(s(0, 572, W, 572), fill=LINE, width=S)
d.text(s(x0, 588), 'vramnest.fun', font=font(24 * S, 600), fill=A)
d.text(s(W - 72, 588), 'Open source · MIT', font=font(24 * S, 400), fill=SUB, anchor='ra')
im.resize((W, H), Image.LANCZOS).save('site/og.png', optimize=True)
print('og.png written')
