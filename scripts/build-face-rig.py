"""One-time, local landmark fit and Delaunay mesh bake for the accepted portrait.

Run with the already installed Pillow: python -I scripts/build-face-rig.py
The guide is specific to this photo. A small image-gradient search fits each
contour to the pixels instead of blindly treating the approximate guide as a rig.
No detection, Python, model downloads, or network calls are needed at runtime.
"""

import argparse
import hashlib
import json
import math
from pathlib import Path

from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
PHOTO = ROOT / 'assets/face/face-lab-reference.webp'
DEST = ROOT / 'assets/face/face-lab-rig.json'
WIDTH, HEIGHT, PAD_X, PAD_Y = 896, 1344, 20, 30

# Image-space sides, not the subject's anatomical left and right.
GUIDES = {
    'hairline': (8, [(267, 419), (287, 378), (300, 333), (324, 303), (361, 283), (404, 269),
                     (450, 256), (496, 251), (533, 269), (570, 294), (611, 323), (647, 362), (661, 409)]),
    'leftBrowTop': (6, [(290, 454), (310, 444), (333, 441), (357, 441), (382, 445), (405, 455)]),
    'leftBrowLower': (5, [(293, 457), (313, 457), (335, 457), (358, 459), (380, 464), (403, 466)]),
    'rightBrowTop': (6, [(481, 446), (502, 428), (525, 416), (548, 409), (574, 408), (601, 416), (625, 429)]),
    'rightBrowLower': (5, [(484, 453), (507, 447), (529, 435), (551, 427), (575, 423), (600, 426), (622, 433)]),
    'leftUpperLid': (6, [(298, 505), (310, 495), (327, 485), (346, 478), (366, 479), (384, 486), (398, 505)]),
    'leftLowerLid': (5, [(298, 505), (312, 514), (330, 519), (350, 523), (370, 521), (387, 515), (398, 505)]),
    'rightUpperLid': (6, [(506, 495), (520, 475), (539, 462), (558, 457), (579, 461), (595, 471), (603, 482)]),
    'rightLowerLid': (5, [(506, 495), (522, 501), (541, 504), (561, 503), (579, 497), (594, 490), (603, 482)]),
    'nose': (6, [(395, 633), (410, 624), (430, 623), (453, 633), (476, 628), (497, 615), (514, 608)]),
    'upperLip': (5, [(379, 695), (402, 688), (423, 683), (443, 681), (463, 680), (485, 676), (509, 673), (533, 673), (555, 677)]),
    'lipSeam': (5, [(379, 695), (403, 698), (424, 701), (444, 700), (464, 698), (486, 695), (510, 688), (533, 683), (555, 677)]),
    'lowerLip': (6, [(379, 695), (403, 713), (425, 725), (447, 731), (468, 728), (489, 723), (512, 712), (534, 697), (555, 677)]),
    'jaw': (10, [(263, 607), (277, 663), (293, 712), (319, 754), (355, 789), (397, 816), (444, 834), (489, 836),
                 (533, 820), (570, 794), (604, 758), (634, 715), (659, 665), (672, 605)]),
    'neckline': (9, [(318, 1056), (352, 1082), (390, 1109), (435, 1126), (483, 1131), (534, 1122),
                      (583, 1102), (626, 1070), (653, 1045)]),
}

SUPPORT = {
    'forehead': [(335, 360), (396, 335), (471, 311), (541, 339), (604, 375), (400, 388), (480, 380), (557, 381)],
    'noseBridge': [(450, 467), (468, 490), (435, 512), (462, 531), (484, 550), (432, 567), (449, 595), (480, 589)],
    'leftCheek': [(309, 541), (327, 568), (369, 554), (385, 586), (309, 616), (343, 644), (384, 650), (313, 684)],
    'rightCheek': [(622, 511), (588, 532), (627, 555), (530, 535), (547, 576), (600, 587), (641, 600), (577, 620), (603, 654)],
    'hair': [(129, 340), (182, 276), (249, 202), (346, 148), (461, 108), (570, 152), (676, 232), (730, 346), (770, 455),
             (154, 500), (113, 655), (152, 774), (127, 913), (219, 1040), (758, 618), (773, 755), (738, 888), (707, 1019)],
    'neckShoulders': [(56, 959), (156, 987), (250, 1033), (398, 884), (470, 880), (548, 880),
                      (411, 974), (504, 1004), (581, 956), (729, 1054), (811, 1041), (860, 1023)],
}


def detect(gray):
    pixels = gray.filter(ImageFilter.GaussianBlur(1.2)).load()

    def luma(x, y):
        return pixels[round(x), round(y)]

    def fit(guide, i, radius):
        x, y = guide[i]
        a, b = guide[max(0, i - 1)], guide[min(len(guide)-1, i + 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        length = math.hypot(dx, dy)
        tx, ty = dx / length, dy / length
        nx, ny = -ty, tx

        def score(offset):
            u, v = x + offset * nx, y + offset * ny
            edge = sum(abs(luma(u + tx*t + nx*1.7, v + ty*t + ny*1.7) -
                           luma(u + tx*t - nx*1.7, v + ty*t - ny*1.7)) for t in (-2, 0, 2)) / 3
            return edge - abs(offset) * 0.95

        offset = max(range(-radius, radius+1), key=score)
        return (round(x + nx * offset), round(y + ny * offset))

    def iris(seed, radius):
        # Prefer a dark disk with a brighter outer band, rather than the single
        # darkest pixel (which could be a lash). Pick a center and four supports.
        sx, sy = seed

        def score(x, y):
            dark = sum(luma(x + dx, y + dy) for dx, dy in ((-5, 0), (5, 0), (0, -4), (0, 4), (0, 0))) / 5
            outer = sum(luma(x + dx, y + dy) for dx, dy in ((-radius-3, 4), (radius+3, 4), (-radius, 8), (radius, 8))) / 4
            return outer - dark - math.hypot(x-sx, y-sy) * 1.2

        x, y = max(((sx + dx, sy + dy) for dx in range(-5, 6) for dy in range(-5, 6)), key=lambda p: score(*p))
        return [(x, y), (x-radius+3, y), (x+radius-3, y), (x, y-12), (x, y+12)]

    output = {}
    for name, (radius, guide) in GUIDES.items():
        # Preserve shared eye/lip corners so paired contours meet exactly.
        shared = 'Lid' in name or name in ('upperLip', 'lipSeam', 'lowerLip')
        output[name] = [point if shared and i in (0, len(guide)-1) else fit(guide, i, radius)
                        for i, point in enumerate(guide)]
    output['leftIris'] = iris((359, 506), 18)
    output['rightIris'] = iris((552, 484), 18)
    return output


def cross(a, b, c):
    return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])


def triangulate(vertices):
    """Stable Bowyer–Watson Delaunay triangulation; points all in source pixels."""
    n = len(vertices)
    points = vertices + [(-5000, -4000), (6000, -4000), (500, 8000)]
    triangles = [(n, n+1, n+2)]

    def is_in_circle(triangle, p):
        (ax, ay), (bx, by), (cx, cy) = [(points[i][0]-p[0], points[i][1]-p[1]) for i in triangle]
        det = ((ax*ax+ay*ay)*(bx*cy-cx*by) - (bx*bx+by*by)*(ax*cy-cx*ay) + (cx*cx+cy*cy)*(ax*by-bx*ay))
        return det > 0

    for i, point in enumerate(vertices):
        kept = []
        rim = {}
        for tri in triangles:
            if not is_in_circle(tri, point):
                kept.append(tri)
                continue
            a, b, c = tri
            for u, v in [(a, b), (b, c), (c, a)]:
                if (v, u) in rim:
                    del rim[v, u]
                else:
                    rim[u, v] = True
        for u, v in rim:
            area = cross(points[u], points[v], point)
            if area:
                kept.append((u, v, i) if area > 0 else (v, u, i))
        triangles = kept
    return [tri for tri in triangles if max(tri) < n]


def build():
    image = Image.open(PHOTO).convert('L')
    if image.size != (WIDTH, HEIGHT):
        raise ValueError(f'Guide is for {WIDTH} by {HEIGHT}, got {image.size}')
    detected = detect(image)
    vertices = []

    def vertex(point, separation=4):
        for i, (x, y) in enumerate(vertices):
            if (x-point[0])**2 + (y-point[1])**2 < separation**2:
                return i
        vertices.append(point)
        return len(vertices) - 1

    landmarks = {name: [vertex(p) for p in points] for name, points in detected.items()}
    regions = {name: [vertex(p) for p in points] for name, points in SUPPORT.items()}
    for name, names in {
        'hair': ['hairline'], 'brows': ['leftBrowTop', 'leftBrowLower', 'rightBrowTop', 'rightBrowLower'],
        'eyes': ['leftUpperLid', 'leftLowerLid', 'rightUpperLid', 'rightLowerLid', 'leftIris', 'rightIris'],
        'nose': ['nose'], 'mouth': ['upperLip', 'lipSeam', 'lowerLip'], 'jaw': ['jaw'], 'neckShoulders': ['neckline'],
    }.items():
        regions[name] = list(dict.fromkeys(regions.get(name, []) + [i for part in names for i in landmarks[part]]))
    regions['nose'] += regions.pop('noseBridge')
    regions['cheeks'] = regions.pop('leftCheek') + regions.pop('rightCheek')

    # Place a support lattice around the detailed facial regions. Pin a complete
    # outer rectangle so all destination cells remain covered as the interior moves.
    xmin, xmax, ymin, ymax = -PAD_X, WIDTH + PAD_X, -PAD_Y, HEIGHT + PAD_Y
    xs = [round(xmin + n*(xmax-xmin)/18) for n in range(19)]
    ys = [round(ymin + n*(ymax-ymin)/27) for n in range(28)]
    boundary = []
    for x in xs:
        for y in ys:
            if x in (xmin, xmax) or y in (ymin, ymax):
                boundary.append(vertex((x, y)))
            elif all((x-a)**2 + (y-b)**2 >= 23**2 for a, b in vertices):
                vertex((x, y))
    triangles = triangulate(vertices)
    area2 = sum(cross(vertices[a], vertices[b], vertices[c]) for a, b, c in triangles)
    if area2 != 2 * (xmax-xmin) * (ymax-ymin) or len({i for tri in triangles for i in tri}) != len(vertices):
        raise ValueError('Triangulation did not cover the complete padded image')
    return {
        'version': 1, 'detector': 'portrait-guided-gradient-fit-v1',
        'sourceSha256': hashlib.sha256(PHOTO.read_bytes()).hexdigest(),
        'bounds': [xmin, ymin, xmax, ymax], 'vertices': vertices, 'triangles': triangles,
        'boundary': boundary, 'landmarks': landmarks, 'regions': regions,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=DEST)
    args = parser.parse_args()
    pack = build()
    # Keep individual rows readable without expanding every coordinate onto its own line.
    lines = ['{']
    fields = list(pack.items())
    for i, (name, value) in enumerate(fields):
        suffix = ',' if i + 1 < len(fields) else ''
        if name in ('vertices', 'triangles'):
            lines.append(f'  "{name}": [')
            for j in range(0, len(value), 8):
                line = ', '.join(json.dumps(v) for v in value[j:j+8])
                lines.append('    ' + line + (',' if j+8 < len(value) else ''))
            lines.append('  ]' + suffix)
        else:
            lines.append(f'  "{name}": {json.dumps(value)}{suffix}')
    args.output.write_text('\n'.join(lines + ['}', '']), encoding='utf-8')
    print(f'Wrote {len(pack["vertices"])} vertices and {len(pack["triangles"])} triangles to {args.output}')


if __name__ == '__main__':
    main()
