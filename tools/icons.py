# The Home Screen and notification icons, from the logo: python tools/icons.py (needs Pillow). Run again if the logo changes.
from PIL import Image, ImageDraw
GREEN = (36, 80, 58, 255)
logo = Image.open('logo.webp').convert('RGBA')
logo = logo.crop(logo.getbbox())
def icon(name, size, width):
    im = Image.new('RGBA', (size, size), GREEN)
    w = round(size * width); h = round(w * logo.height / logo.width)
    im.alpha_composite(logo.resize((w, h), Image.LANCZOS), ((size - w) // 2, (size - h) // 2))
    im.convert('RGB').save(name, optimize=True)
icon('icon-180.png', 180, .92); icon('icon-192.png', 192, .92); icon('icon-512.png', 512, .92)
icon('icon-mask.png', 512, .74)  # Android cuts this one to a circle
# Android's status bar: a white shape on nothing. A tennis ball.
b = Image.new('L', (384, 384), 0); d = ImageDraw.Draw(b)
d.ellipse((16, 16, 368, 368), fill=255)
for x in (-250, 250): d.ellipse((16 + x, 16, 368 + x, 368), outline=0, width=30)
out = Image.new('RGBA', (384, 384), (255, 255, 255, 0)); out.putalpha(b)
out.resize((96, 96), Image.LANCZOS).save('icon-badge.png', optimize=True)
