# -*- coding: utf-8 -*-
"""Make the home page's photos small enough to load quickly, as WebP.

    python tools/build-home-photos.py              make them all again
    python tools/build-home-photos.py prizegiving  just the ones named

From each photo in assets/img/ named below, this writes into assets/img/home/:

    <photo>.webp         for computers and tablets, no wider than its "wide" size
    <photo>-phone.webp   for phones, where the photo is big enough to need one

index.html shows them with <picture>, and falls back to the JPEG in assets/img/.
Run it after replacing one of those JPEGs. To add a photo, add it below, run
this, and copy the <picture> of another photo on the home page.

Needs Pillow (pip install Pillow).
"""
import os
import sys

from PIL import Image, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets', 'img')
OUT = os.path.join(SRC, 'home')
QUALITY = 70

# photo: (wide, phone) in pixels across; no phone size where the photo is small already
PHOTOS = {
    'training-with-tom-walsh': (980, 640),
    'competition-lionel-fox-relays': (528, None),
    'competition-colgate-team': (878, 640),
    'competition-nzccc': (365, None),
    'programme-kids': (528, None),
    'programme-teens': (528, None),
    'programme-adults': (528, None),
    'programme-pathways': (528, None),
    'training-hurdles': (1400, 800),      # also behind "Join the club" (.cta-band in styles.css)
    'training-longjump': (834, 480),
    'cross-country': (528, None),
    'training-relays': (313, None),
    'interclub': (528, None),
    'prizegiving': (1600, 800),
    'training-sprints': (887, 480),
}


def make(name):
    jpg = os.path.join(SRC, name + '.jpg')
    with Image.open(jpg) as im:
        im = ImageOps.exif_transpose(im).convert('RGB')
        sizes = [os.path.getsize(jpg)]
        for width, suffix in zip(PHOTOS[name], ('', '-phone')):
            if not width:
                continue
            width = min(width, im.width)
            out = os.path.join(OUT, name + suffix + '.webp')
            im.resize((width, round(im.height * width / im.width)), Image.LANCZOS).save(
                out, 'WEBP', quality=QUALITY, method=6)
            sizes.append(os.path.getsize(out))
    print('%-32s %s KB' % (name, ' -> '.join(str(round(s / 1024)) for s in sizes)))


def main():
    names = sys.argv[1:] or list(PHOTOS)
    for name in names:
        if name not in PHOTOS:
            sys.exit('%s is not one of the photos listed in this script' % name)
    os.makedirs(OUT, exist_ok=True)
    for name in names:
        make(name)


if __name__ == '__main__':
    main()
