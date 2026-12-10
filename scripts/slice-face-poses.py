"""Crop full-resolution poses, without rescaling. Existing local Pillow is sufficient.

  python -I scripts/slice-face-poses.py --controls <png> --modes <png> --extras <png> --mouth <png> --eyes <png>

The checked-in sheet description holds manually verified cell and caption edges.
A new sheet can be supplied with --spec <json>, in the same format. Generic
sheet descriptions may omit x/y and specify a uniform labelHeight instead.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import textwrap
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]


def ranges(bounds, length, count, trim=0):
    boxes = bounds or [[round(i * length / count), round((i + 1) * length / count) - trim] for i in range(count)]
    if len(boxes) != count or any(not 0 <= a < b <= length for a, b in boxes):
        raise ValueError('Invalid cell boundaries')
    if any(a[1] > b[0] for a, b in zip(boxes, boxes[1:])):
        raise ValueError('Overlapping cells')
    return boxes


def font(size):
    for candidate in ('C:/Windows/Fonts/segoeui.ttf', 'DejaVuSans.ttf'):
        try:
            return ImageFont.truetype(candidate, size)
        except OSError:
            pass
    return ImageFont.load_default()


def index_sheet(entries, dest, title, columns=8, thumb=(156, 158)):
    gap = 10
    w, h = thumb
    pitch_x, pitch_y = w + gap, h + 55
    rows = (len(entries) + columns - 1) // columns
    page = Image.new('RGB', (columns * pitch_x + gap, rows * pitch_y + 58), (27, 35, 45))
    draw = ImageDraw.Draw(page)
    draw.text((gap, 10), title, fill='#e8efef', font=font(24))
    caption = font(12)
    for i, (entry, picture) in enumerate(entries):
        x, y = gap + i % columns * pitch_x, 45 + i // columns * pitch_y
        shown = picture.copy()
        shown.thumbnail((w, h), Image.Resampling.LANCZOS)
        draw.rectangle((x, y, x + w - 1, y + h - 1), fill='black')
        page.paste(shown, (x + (w-shown.width)//2, y + (h-shown.height)//2))
        draw.text((x, y + h + 2), f'{entry["sheet"]}.{entry["cell"]:02d} · {entry["id"]}', fill='#98d8d1', font=caption)
        for line, text in enumerate(textwrap.wrap(entry['label'], width=max(18, round(w / 7) + 3))[:2]):
            draw.text((x, y + h + 17 + line*15), text, fill='#e8efef', font=caption)
    page.save(dest)


def slice_sheets(spec, inputs, output, report):
    output.mkdir(parents=True, exist_ok=True)
    report.mkdir(parents=True, exist_ok=True)
    items, missing, images, sources = [], list(spec.get('missing', [])), [], []
    used = set()
    for sheet in spec['sheets']:
        key = sheet['id']
        if key not in inputs:
            missing.append(f'Sheet {sheet["sheet"]}: {key}')
            continue
        path = inputs[key]
        with Image.open(path) as source:
            image = source.convert('RGB')
        if sheet.get('size') and list(image.size) != sheet['size']:
            raise ValueError(f'{key}: expected {sheet["size"]}, got {image.size}; check the source sheet')
        columns, rows = sheet['columns'], sheet['rows']
        xs = ranges(sheet.get('x'), image.width, columns)
        ys = ranges(sheet.get('y'), image.height, rows, sheet.get('labelHeight', 0))
        if len(sheet['poses']) != columns * rows:
            raise ValueError(f'{key}: grid and pose names disagree')
        sources.append({'sheet': sheet['sheet'], 'type': key, 'dimensions': list(image.size),
                        'sha256': hashlib.sha256(path.read_bytes()).hexdigest()})
        for i, (pose_id, label, part) in enumerate(sheet['poses']):
            if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', pose_id) or pose_id in used:
                raise ValueError(f'Invalid or duplicate name: {pose_id}')
            used.add(pose_id)
            left, right = xs[i % columns]
            top, bottom = ys[i // columns]
            crop = image.crop((left, top, right, bottom))
            file = f'{pose_id}.png'
            crop.save(output / file, compress_level=6)
            item = {'id': pose_id, 'label': label, 'region': part, 'sheet': sheet['sheet'], 'cell': i + 1,
                    'file': file, 'crop': [left, top, right, bottom], 'size': list(crop.size)}
            items.append(item)
            images.append((item, crop))
    if not images:
        raise ValueError('Provide at least one sheet')
    (output / 'poses.json').write_text(json.dumps({'version': 1, 'sources': sources, 'poses': items, 'missing': missing}, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    index_sheet(images, report / 'sliced-index.png', 'Pose library · full-resolution crops, viewer-relative directions')
    extra = [entry for entry in images if entry[0]['sheet'] == 3]
    if extra:
        index_sheet(extra, report / 'sheet-3-labeled.png', 'Sheet 3 · labels assigned by visual inspection', 4, (214, 200))
    return len(items)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--spec', type=Path, default=ROOT / 'scripts/face-pose-sheets.json')
    parser.add_argument('--output', type=Path, default=ROOT / 'assets/poses')
    parser.add_argument('--report', type=Path, default=ROOT / 'reports/face-lab/poses')
    for key in ('controls', 'modes', 'extras', 'mouth', 'eyes'):
        parser.add_argument(f'--{key}', type=Path)
    parser.add_argument('--sheet', action='append', default=[], metavar='ID=PATH')
    args = parser.parse_args()
    inputs = {key: getattr(args, key) for key in ('controls', 'modes', 'extras', 'mouth', 'eyes') if getattr(args, key)}
    for pair in args.sheet:
        key, equals, path = pair.partition('=')
        if not equals or not key or not path:
            parser.error('--sheet expects ID=PATH')
        inputs[key] = Path(path)
    spec = json.loads(args.spec.read_text(encoding='utf8'))
    print(f'Sliced {slice_sheets(spec, inputs, args.output, args.report)} poses without rescaling.')


if __name__ == '__main__':
    main()
