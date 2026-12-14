"""Draw a share link's preview picture (1200 x 630, JPEG) for WhatsApp and the like.

The server runs this with the card as JSON on stdin and the picture's path as the only argument:
  {"kind": "player", "name", "rank", "club", "chip", "unavailable", "photo", "tiles": [[label, value, lit], ...]}
  {"kind": "match",  "kicker", "starred", "sides": [{"name", "rank", "club", "photo"}, ...], "pill"}
  {"kind": "result", "kicker", "sides": [winner, loser], "vs", "dim", "score", "note"}
  {"kind": "invite", "name", "rank", "club", "photo", "tiles": [[label, value], ...]}
  {"kind": "news",   "masthead", "kicker", "dates", "words": [first line, second line], "sub", "foot"}
photo is a file path or empty. Fonts and the logo are found next to this file (../fonts, ../logo.webp).
The look follows the mockups in drafts/share-cards: the court in green, gold for ranks and frames.
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 1200, 630
RUNOFF, COURT, CHALK, GOLD, ACCENT, DEEP = (36, 80, 58), (28, 68, 48), (255, 248, 238), (233, 197, 94), (217, 230, 74), (16, 37, 26)
RED = (239, 107, 94)


def font(name, size, weight):
    f = ImageFont.truetype(os.path.join(ROOT, 'fonts', name), size)
    try:
        f.set_variation_by_axes([weight])
    except Exception:
        pass
    return f


def serif(size, weight=700):
    return font('LibreCaslonText[wght].ttf', size, weight)


def sans(size, weight=600):
    return font('WorkSans[wght].ttf', size, weight)


def width(d, text, f, spacing=0):
    return d.textlength(text, font=f) + spacing * max(len(text) - 1, 0)


def fit(d, text, make, size, most, least=24):
    """The biggest font (from size down) that fits text in most pixels."""
    while size > least and width(d, text, make(size)) > most:
        size -= 2
    return make(size)


def spaced(d, xy, text, f, fill, spacing, anchor='l'):
    """Text with letter-spacing; anchor 'l' (left), 'm' (middle) or 'r' (right) of the line."""
    x, y = xy
    total = width(d, text, f, spacing)
    x = x - total / 2 if anchor == 'm' else x - total if anchor == 'r' else x
    for ch in text:
        d.text((x, y), ch, font=f, fill=fill)
        x += d.textlength(ch, font=f) + spacing


def court():
    """The site's header court, from above: green run-off, the court a shade darker, faint chalk lines."""
    im = Image.new('RGB', (W, H), RUNOFF)
    s = max(W / 3177, H / 1617)
    ox, oy = (W - 3177 * s) / 2, (H - 1617 * s) / 2
    X = lambda x: ox + (x + 400) * s
    Y = lambda y: oy + (y + 468) * s
    d = ImageDraw.Draw(im)
    d.rectangle([X(0), Y(0), X(2377), Y(1097)], fill=COURT)
    lines = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ld = ImageDraw.Draw(lines)
    c = CHALK + (56,)
    ld.rectangle([X(0), Y(0), X(2377), Y(1097)], outline=c, width=2)
    for y in (137, 960):
        ld.line([X(0), Y(y), X(2377), Y(y)], fill=c, width=2)
    for x in (548.5, 1828.5):
        ld.line([X(x), Y(137), X(x), Y(960)], fill=c, width=2)
    ld.line([X(548.5), Y(548.5), X(1828.5), Y(548.5)], fill=c, width=2)
    im.paste(lines, (0, 0), lines)
    # A soft dark wash in the middle, so the writing stands off the lines.
    g = ImageOps.invert(Image.radial_gradient('L').resize((int(W * 1.4), int(H * 1.6))))
    g = g.crop(((g.width - W) // 2, (g.height - H) // 2, (g.width - W) // 2 + W, (g.height - H) // 2 + H))
    wash = Image.new('RGB', (W, H), DEEP)
    im.paste(wash, (0, 0), g.point(lambda v: int(v * 0.5)))
    return im


def shadow(im, box, radius, ellipse=False, blur=18, alpha=110, drop=12):
    sh = Image.new('L', (W, H), 0)
    sd = ImageDraw.Draw(sh)
    x0, y0, x1, y1 = box
    b = (x0, y0 + drop, x1, y1 + drop)
    (sd.ellipse(b, fill=alpha) if ellipse else sd.rounded_rectangle(b, radius, fill=alpha))
    im.paste(Image.new('RGB', (W, H), (0, 0, 0)), (0, 0), sh.filter(ImageFilter.GaussianBlur(blur)))


def initials(name):
    w = str(name).split()
    return ((w[0][0] if w else '') + (w[-1][0] if len(w) > 1 else '')).upper()


def portrait(im, box, photo, name, circle):
    """A player's photo in a gold frame, a circle or a rounded square; their initials when there's no photo."""
    x0, y0, x1, y1 = box
    size = x1 - x0
    radius = size // 2 if circle else 22
    shadow(im, box, radius, ellipse=circle)
    d = ImageDraw.Draw(im)
    (d.ellipse if circle else lambda b, **k: d.rounded_rectangle(b, radius, **k))(box, fill=GOLD)
    inner = (x0 + 5, y0 + 5, x1 - 5, y1 - 5)
    n = size - 10
    mask = Image.new('L', (n, n), 0)
    md = ImageDraw.Draw(mask)
    (md.ellipse((0, 0, n - 1, n - 1), fill=255) if circle else md.rounded_rectangle((0, 0, n - 1, n - 1), radius - 5, fill=255))
    pic = None
    if photo:
        try:
            pic = ImageOps.fit(Image.open(photo).convert('RGB'), (n, n), Image.LANCZOS)
        except Exception:
            pic = None
    if pic is None:
        pic = Image.new('RGB', (n, n), COURT)
        pd = ImageDraw.Draw(pic)
        f = serif(int(n * 0.4))
        pd.text((n / 2, n / 2), initials(name), font=f, fill=CHALK, anchor='mm')
    im.paste(pic, inner[:2], mask)


def logo(im, w, right, top):
    try:
        lg = Image.open(os.path.join(ROOT, 'logo.webp')).convert('RGBA')
    except Exception:
        return  # no WebP support: the picture goes without the logo
    lg = lg.resize((w, round(lg.height * w / lg.width)), Image.LANCZOS)
    x = W - right - lg.width
    sh = Image.new('L', (W, H), 0)
    sh.paste(lg.getchannel('A').point(lambda v: v * 0.5), (x, top + 4))
    im.paste(Image.new('RGB', (W, H), (0, 0, 0)), (0, 0), sh.filter(ImageFilter.GaussianBlur(6)))
    im.paste(lg, (x, top), lg)


def footer(im):
    bar = Image.new('RGB', (W, 58), DEEP)
    im.paste(bar, (0, H - 58), Image.new('L', (W, 58), 218))
    d = ImageDraw.Draw(im)
    spaced(d, (48, H - 44), 'CAPE TOWN CHALLENGERS LADDER', sans(22, 600), (226, 222, 212), 1)
    d.text((W - 48, H - 29), 'challengersladder.co.za', font=sans(22, 700), fill=ACCENT, anchor='rm')


def chip(d, x, y, text, colour, filled=False):
    f = sans(18, 700)
    w = width(d, text, f, 1) + 22
    if filled:
        d.rounded_rectangle((x, y, x + w, y + 32), 6, fill=colour)
    else:
        d.rounded_rectangle((x, y, x + w, y + 32), 6, outline=colour, width=2)
    spaced(d, (x + 11, y + 5), text, f, DEEP if filled else colour, 1)
    return x + w


def player(c):
    im = court()
    logo(im, 210, 46, 34)
    portrait(im, (64, 62, 484, 482), c.get('photo'), c['name'], circle=False)
    d = ImageDraw.Draw(im)
    left, most = 540, W - 540 - 46
    d.text((left - 4, 70), f"#{c['rank']}" if c.get('rank') else 'Off', font=serif(132), fill=GOLD)
    name = fit(d, c['name'], serif, 58, most)
    d.text((left, 228), c['name'], font=name, fill=CHALK)
    y = 302
    x = left
    if c.get('club'):
        d.text((x, y + 1), c['club'], font=sans(24, 600), fill=CHALK)
        x += width(d, c['club'], sans(24, 600)) + 14
    if c.get('unavailable'):
        chip(d, x, y, 'UNAVAILABLE', RED, filled=True)
    elif c.get('chip'):
        chip(d, x, y, c['chip'].upper(), (210, 205, 195))
    tiles = c.get('tiles') or []
    if tiles:
        gap = 12
        tw = (most - gap * (len(tiles) - 1)) / len(tiles)
        for i, (label, value, lit) in enumerate(tiles):
            x0 = left + i * (tw + gap)
            box = Image.new('L', (W, H), 0)
            ImageDraw.Draw(box).rounded_rectangle((x0, 368, x0 + tw, 456), 12, fill=190)
            im.paste(Image.new('RGB', (W, H), DEEP), (0, 0), box)
            d.rounded_rectangle((x0, 368, x0 + tw, 456), 12, outline=(70, 96, 80), width=1)
            spaced(d, (x0 + 15, 382), str(label).upper(), sans(15, 600), (200, 196, 186), 1.2)
            v = fit(d, str(value), lambda s: sans(s, 700), 36, tw - 28, 20)
            d.text((x0 + 15, 410), str(value), font=v, fill=ACCENT if lit else CHALK)
    footer(im)
    return im


def two_sides(c, im, labels=('', '')):
    d = ImageDraw.Draw(im)
    for i, s in enumerate(c['sides'][:2]):
        cx = 280 if i == 0 else W - 280
        portrait(im, (cx - 118, 112, cx + 118, 348), s.get('photo'), s['name'], circle=True)
        d = ImageDraw.Draw(im)
        dim = s.get('dim')
        d.text((cx, 372), f"#{s['rank']}" if s.get('rank') else '', font=serif(44), fill=GOLD if not dim else (190, 165, 100), anchor='mt')
        nf = fit(d, s['name'], serif, 50, 420)
        d.text((cx, 420), s['name'], font=nf, fill=CHALK if not dim else (205, 200, 190), anchor='mt')
        sub = labels[i] or s.get('club') or ''
        if sub:
            d.text((cx, 484), sub, font=sans(22, 700 if labels[i] else 600), fill=ACCENT if labels[i] else (200, 196, 186), anchor='mt')
    return d


def star(d, cx, cy, r, fill):
    import math
    pts = [(cx + (r if i % 2 == 0 else r * 0.42) * math.sin(i * math.pi / 5), cy - (r if i % 2 == 0 else r * 0.42) * math.cos(i * math.pi / 5)) for i in range(10)]
    d.polygon(pts, fill=fill)


def kicker(d, text, starred):
    f = sans(30, 800)
    spaced(d, (W / 2, 46), text, f, GOLD, 6.5, anchor='m')
    if starred:
        half = width(d, text, f, 6.5) / 2
        star(d, W / 2 - half - 34, 64, 15, GOLD)
        star(d, W / 2 + half + 34, 64, 15, GOLD)


def pill(d, text, y=548):
    f = sans(26, 800)
    w = width(d, text, f) + 52
    d.rounded_rectangle(((W - w) / 2, y, (W + w) / 2, y + 50), 25, fill=ACCENT)
    d.text((W / 2, y + 25), text, font=f, fill=(23, 48, 31), anchor='mm')


def match(c):
    im = court()
    logo(im, 150, 30, 22)
    d = two_sides(c, im)
    kicker(d, c.get('kicker') or 'LADDER CHALLENGE', c.get('starred'))
    d.text((W / 2, 250), 'v', font=ImageFont.truetype(os.path.join(ROOT, 'fonts', 'LibreCaslonText[wght].ttf'), 72), fill=ACCENT, anchor='mm')
    if c.get('pill'):
        pill(d, c['pill'])
    return im


def result(c):
    im = court()
    logo(im, 150, 30, 22)
    c['sides'][1]['dim'] = c.get('dim', True)  # the loser a shade quieter
    d = two_sides(c, im, (c.get('note') or '', ''))
    kicker(d, c.get('kicker') or 'RESULT', c.get('starred'))
    d.text((W / 2, 250), c.get('vs') or 'beat', font=serif(46 if (c.get('vs') or 'beat') == 'beat' else 72, 400), fill=ACCENT, anchor='mm')
    if c.get('score'):
        pill(d, c['score'])
    return im


def invite(c):
    """A player's invite: his photo and place on the left, "invites you to the Challengers Ladder" and the
    ladder's size on the right."""
    im = court()
    logo(im, 150, 30, 22)
    portrait(im, (70, 120, 360, 410), c.get('photo'), c['name'], circle=True)
    d = ImageDraw.Draw(im)
    kicker(d, "YOU'RE INVITED", True)
    if c.get('rank'):
        d.text((215, 432), f"#{c['rank']}", font=serif(44), fill=GOLD, anchor='mt')
    if c.get('club'):
        d.text((215, 482), c['club'], font=fit(d, c['club'], lambda s: sans(s, 600), 22, 300, 16), fill=(200, 196, 186), anchor='mt')
    left, most = 430, W - 430 - 50
    d.text((left, 140), c['name'], font=fit(d, c['name'], serif, 60, most), fill=CHALK)
    d.text((left, 214), 'invites you to the', font=sans(30, 600), fill=(226, 222, 212))
    d.text((left - 2, 252), 'Challengers Ladder', font=fit(d, 'Challengers Ladder', serif, 70, most), fill=GOLD)
    tiles = c.get('tiles') or []
    if tiles:
        gap = 12
        tw = (most - gap * (len(tiles) - 1)) / len(tiles)
        for i, (label, value) in enumerate(tiles):
            x0 = left + i * (tw + gap)
            box = Image.new('L', (W, H), 0)
            ImageDraw.Draw(box).rounded_rectangle((x0, 362, x0 + tw, 450), 12, fill=190)
            im.paste(Image.new('RGB', (W, H), DEEP), (0, 0), box)
            d.rounded_rectangle((x0, 362, x0 + tw, 450), 12, outline=(70, 96, 80), width=1)
            spaced(d, (x0 + 15, 376), str(label).upper(), sans(15, 600), (200, 196, 186), 1.2)
            d.text((x0 + 15, 404), str(value), font=fit(d, str(value), lambda s: sans(s, 700), 36, tw - 28, 20), fill=CHALK)
    d.text((left, 478), "Year-round men's singles · every club welcome", font=sans(24, 600), fill=ACCENT)
    footer(im)
    return im


PAPER, INK, NEWSRED = (246, 239, 224), (23, 48, 31), (150, 30, 30)


def news_mark(im, x, y, s):
    """A folded newspaper in a gold ring: the mark for News."""
    d = ImageDraw.Draw(im)
    d.ellipse((x, y, x + s, y + s), fill=GOLD)
    d.ellipse((x + s * .06, y + s * .06, x + s * .94, y + s * .94), fill=DEEP)
    px0, py0, px1, py1 = x + s * .24, y + s * .28, x + s * .76, y + s * .72
    d.rounded_rectangle((px0 - s * .08, py0 + s * .10, px0 + s * .04, py1), radius=s * .03, fill=(214, 205, 186))
    d.rounded_rectangle((px0, py0, px1, py1), radius=s * .04, fill=CHALK)
    lw = max(2, int(s * .035))
    d.rectangle((px0 + s * .05, py0 + s * .06, px1 - s * .05, py0 + s * .13), fill=DEEP)
    d.rectangle((px0 + s * .05, py0 + s * .19, px0 + s * .24, py0 + s * .32), fill=ACCENT)
    for i in range(3):
        yy = py0 + s * (.20 + i * .055)
        d.line((px0 + s * .28, yy, px1 - s * .05, yy), fill=DEEP, width=lw)
    for i in range(2):
        yy = py0 + s * (.37 + i * .055)
        d.line((px0 + s * .05, yy, px1 - s * .05, yy), fill=DEEP, width=lw)


def wrap(d, text, f, most, lines):
    """Words into at most `lines` lines of `most` pixels; the last one cut with an ellipsis if need be."""
    out, line = [], ''
    for word in str(text).split():
        test = f'{line} {word}'.strip()
        if width(d, test, f) <= most or not line:
            line = test
        else:
            out.append(line)
            line = word
    if line:
        out.append(line)
    if len(out) > lines:
        out = out[:lines]
        while out[-1] and width(d, out[-1] + '…', f) > most:
            out[-1] = out[-1][:-1]
        out[-1] = out[-1].rstrip() + '…'
    return out


def news(c):
    """The News page's picture: a newspaper's front page, with the week's headline and the logo as its photo."""
    im = Image.new('RGB', (W, H), PAPER)
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, W, 112), fill=INK)
    news_mark(im, 40, 16, 80)
    d = ImageDraw.Draw(im)
    d.text((140, 58), c.get('masthead') or 'The Challengers Ladder News', font=fit(d, c.get('masthead') or '', serif, 52, W - 180), fill=PAPER, anchor='lm')
    d.line((40, 136, W - 40, 136), fill=INK, width=2)
    d.line((40, 142, W - 40, 142), fill=INK, width=1)
    spaced(d, (40, 152), (c.get('kicker') or "THE WEEK'S ROUND-UP").upper(), sans(20, 800), (140, 110, 40), 4)
    d.text((W - 40, 152), c.get('dates') or '', font=sans(20, 600), fill=INK, anchor='ra')
    d.line((40, 186, W - 40, 186), fill=INK, width=1)
    # The headline in two lines, the second in red, as big as fits beside the photo.
    words = (c.get('words') or ['', ''])[:2]
    most = 620
    size = 78
    while size > 40 and max(width(d, w, serif(size)) for w in words) > most:
        size -= 2
    hf = serif(size)
    d.text((40, 206), words[0], font=hf, fill=INK)
    d.text((40, 206 + size * 1.2), words[1], font=hf, fill=NEWSRED)
    y = 206 + size * 2.4 + 14
    sf = sans(26, 500)
    for line in wrap(d, c.get('sub') or '', sf, most, max(1, int((520 - y) // 36))):
        d.text((40, y), line, font=sf, fill=INK)
        y += 36
    # The logo on a piece of green court, as the front page's photo.
    px0, py0, px1, py1 = 700, 206, W - 40, 520
    im.paste(court().resize((px1 - px0, py1 - py0)), (px0, py0))
    try:
        lg = Image.open(os.path.join(ROOT, 'logo.webp')).convert('RGBA')
        lw = px1 - px0 - 70
        lg = lg.resize((lw, round(lg.height * lw / lg.width)), Image.LANCZOS)
        im.paste(lg, (px0 + 35, py0 + (py1 - py0 - lg.height) // 2), lg)
    except Exception:
        pass  # no WebP support: the photo goes without the logo
    d = ImageDraw.Draw(im)
    d.rectangle((px0, py0, px1, py1), outline=INK, width=2)
    if c.get('foot'):
        d.text((px0, py1 + 8), c['foot'], font=fit(d, c['foot'], lambda s: sans(s, 600), 19, px1 - px0, 14), fill=(90, 90, 80))
    d.rectangle((0, H - 58, W, H), fill=INK)
    d.text((40, H - 29), 'CAPE TOWN CHALLENGERS LADDER', font=sans(22, 600), fill=PAPER, anchor='lm')
    d.text((W - 40, H - 29), 'challengersladder.co.za', font=sans(22, 700), fill=ACCENT, anchor='rm')
    return im


def main():
    c = json.loads(sys.stdin.buffer.read().decode('utf-8'))
    im = {'player': player, 'match': match, 'result': result, 'news': news, 'invite': invite}[c['kind']](c)
    im.save(sys.argv[1], 'JPEG', quality=85, optimize=True, progressive=True)


if __name__ == '__main__':
    main()
