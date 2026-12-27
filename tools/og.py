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
# right: a flat graphics card, memory chips lit like the planner
cx, cy = 820, 150
d.rounded_rectangle(s(cx, cy, cx + 320, cy + 220), radius=18 * S, fill='#1f2a3a', outline='#3a4660', width=2 * S)
d.rectangle(s(cx - 14, cy - 10, cx - 4, cy + 240), fill='#c9ced9')
for i in range(26): d.rectangle(s(cx + 30 + i * 8, cy + 222, cx + 34 + i * 8, cy + 236), fill='#e0b050')
d.rounded_rectangle(s(cx + 125, cy + 75, cx + 195, cy + 145), radius=6 * S, fill='#17191e')
d.rounded_rectangle(s(cx + 137, cy + 87, cx + 183, cy + 133), radius=4 * S, fill='#c9ced9')
chips = [(cx + 40 + c * 50, cy + 30 + r * 56) for c in (0, 1) for r in range(3)] + [(cx + 230 + c * 50, cy + 30 + r * 56) for c in (0, 1) for r in range(3)]
for i, (x, y) in enumerate(chips):
    d.rounded_rectangle(s(x, y, x + 34, y + 42), radius=4 * S, fill='#3a3f4b')
    if i < 8: d.rounded_rectangle(s(x + 4, y + 4, x + 30, y + 38), radius=3 * S, fill=A)
d.text(s(cx, cy + 260), 'Qwen2.5 1.5B · LoRA · 16-bit', font=font(22 * S, 500), fill=SUB)
d.text(s(cx, cy + 290), '5.8 GB of 8 GB', font=font(40 * S, 600), fill=A)
# left: logo, headline, line
x0 = 72
d.rounded_rectangle(s(x0, 70, x0 + 44, 98), radius=6 * S, outline=T, width=3 * S); d.rounded_rectangle(s(x0 + 15, 77, x0 + 29, 91), radius=2 * S, fill=A)
for dx in (6, 12, 32, 38): d.line(s(x0 + dx, 98, x0 + dx, 104), fill=T, width=3 * S)
d.text(s(x0 + 60, 64), 'Vramnest', font=font(36 * S, 700), fill=T)
y = 190
for line in ['Train your own AI', 'on the card you', 'already own.']:
    d.text(s(x0, y), line, font=font(72 * S, 600), fill=T); y += 80
d.text(s(x0, 470), 'Fine-tune open models on your computer.', font=font(28 * S, 400), fill=SUB)
d.text(s(x0, 506), 'Export GGUF for llama.cpp and Ollama.', font=font(28 * S, 400), fill=SUB)
d.line(s(0, 572, W, 572), fill=LINE, width=S)
d.text(s(x0, 588), 'vramnest.xyz', font=font(24 * S, 600), fill=A)
d.text(s(W - 72, 588), 'Open source · MIT', font=font(24 * S, 400), fill=SUB, anchor='ra')
im.resize((W, H), Image.LANCZOS).save('site/og.png', optimize=True)
print('og.png written')
