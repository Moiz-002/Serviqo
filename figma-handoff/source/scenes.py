"""Extract visible design layers from the real web and Flutter renders."""

import base64
from io import BytesIO
import json
import re
import unicodedata
from xml.sax.saxutils import escape, quoteattr

import cv2
import fitz
import numpy as np
from PIL import Image


cv2.setNumThreads(1)
WHITE = (1, 1, 1, 1)


def rgba(value):
    value = value.lstrip("#")
    return tuple(int(value[i:i+2], 16)/255 for i in (0, 2, 4)) + (1,)


def vector(commands, fill=None, stroke=None, width=1, name="Vector", evenodd=False):
    return dict(kind="vector", commands=commands, fill=fill, stroke=stroke, width=width, name=name, evenodd=bool(evenodd))


def rect(x, y, w, h, fill, radius=0, stroke=None, name="Surface"):
    a, b, r = x+w, y+h, min(radius, w/2, h/2)
    if not r:
        path = [("M", (x,y)), ("L", (a,y)), ("L", (a,b)), ("L", (x,b)), ("Z",)]
    else:
        c = r*.55228475
        path = [("M", (x+r,y)), ("L", (a-r,y)), ("C", (a-r+c,y), (a,y+r-c), (a,y+r)),
                ("L", (a,b-r)), ("C", (a,b-r+c), (a-r+c,b), (a-r,b)), ("L", (x+r,b)),
                ("C", (x+r-c,b), (x,b-r+c), (x,b-r)), ("L", (x,y+r)),
                ("C", (x,y+r-c), (x+r-c,y), (x+r,y)), ("Z",)]
    return vector(path, fill, stroke, name=name)


def text_layer(value, x, y, size, color, weight=400, w=None, h=None, baseline=None, font=None):
    mapping = {400:"Regular", 500:"Medium", 600:"SemiBold", 700:"Bold", 800:"ExtraBold"}
    weight = min(mapping, key=lambda key: abs(weight-key))
    family = font or ("Noto Naskh Arabic" if is_rtl(value) else "Figtree")
    ps = family.replace(" ", "")+"-"+mapping[weight]
    return dict(kind="text", text=value, box=(x,y,w or size*.59*len(value),h or size*1.25), size=size,
                weight=weight, color=color, baseline=baseline or y+size*.94, family=family, ps=ps)


def is_rtl(value):
    return any(unicodedata.bidirectional(c) in ("R", "AL") for c in value)


def bitmap(data, box, name):
    output = BytesIO()
    data.save(output, format="PNG")
    return dict(kind="image", data=output.getvalue(), box=box, name=name)


def from_pdf(file, size):
    w, h = size
    unit = 4/3
    ordered = []
    with fitz.open(file) as document:
        page = document[0]
        bbox_log = page.get_bboxlog()
        spans = page.get_texttrace()
        accessibility_layers = {span['seqno']-1 for span in spans if ''.join(
            chr(c[0]) for c in span['chars']).strip() == 'Skip to main content'}
        shadow_layers = set()
        for sequence,(kind, box) in enumerate(bbox_log[:-1]):
            next_kind, next_box = bbox_log[sequence+1]
            if (kind == 'fill-image' and next_kind == 'fill-path'
                    and all(abs(a-b)<.5 for a,b in zip(box,next_box))):
                shadow_layers.add(sequence+1)
        def xy(p):
            return (round(p[0]*unit, 3), round(p[1]*unit, 3))

        def visible(box):
            return box[0]<w/unit and box[1]<h/unit and box[2]>.01 and box[3]>.01

        for draw in page.get_drawings():
            if not visible(draw["rect"]) or draw['seqno'] in accessibility_layers:
                continue
            if draw['seqno'] in shadow_layers and (draw.get('fill_opacity') or 0)<.999:
                continue
            commands = []
            previous = None
            color = (*draw["fill"], draw["fill_opacity"]) if draw.get("fill") else None
            stroke = (*draw["color"], draw["stroke_opacity"]) if draw.get("color") else None
            close = bool(color or draw.get("closePath"))
            for item in draw["items"]:
                operator = item[0]
                if operator in ("re", "qu"):
                    if previous is not None and close:
                        commands.append(("Z",))
                    box = item[1]
                    corners = (box.tl, box.tr, box.br, box.bl) if operator == "re" else (box.ul, box.ur, box.lr, box.ll)
                    if operator == "re" and item[2] < 0:
                        corners = tuple(reversed(corners))
                    commands.extend(("M" if i==0 else "L", xy(p)) for i,p in enumerate(corners))
                    commands.append(("Z",))
                    previous = None
                elif operator in ("l", "c"):
                    if item[1] != previous:
                        if previous is not None and close:
                            commands.append(("Z",))
                        commands.append(("M", xy(item[1])))
                    commands.append((("L" if operator=="l" else "C"), *(xy(p) for p in item[2:])))
                    previous = item[-1]
            if previous is not None and close:
                commands.append(("Z",))
            if not commands or not (color or stroke):
                continue
            bounds = draw["rect"]
            name = "Surface" if bounds.width>48 and bounds.height>24 else "Icon / detail" if bounds.height>2 else "Divider"
            ordered.append((draw["seqno"], vector(commands, color, stroke, (draw.get("width") or 1)*unit,
                                                  name, draw.get("even_odd", False))))

        for span in spans:
            if not visible(span["bbox"]) or not span.get("opacity") or span["type"] == 3:
                continue
            letters = span["chars"]
            value = "".join(chr(c[0]) for c in letters if 0<c[0]<=0x10ffff and c[0]!=0xfffd)
            if not value.strip() or value.strip() == "Skip to main content":
                continue
            # Chromium can put visually ordered Arabic runs in PDF content streams.
            if span.get("bidi_dir") == 2 and is_rtl(value):
                value = value[::-1]
            font = span["font"].lower()
            weight = next((weight for label,weight in (("extrabold",800),("black",800),("semibold",600),
                                                         ("bold",700),("medium",500)) if label in font),400)
            x, y, right, bottom = [coordinate*unit for coordinate in span["bbox"]]
            s = span["size"]*unit
            baseline = letters[0][2][1]*unit
            value_color = span["color"]
            if isinstance(value_color, (int,float)):
                value_color = (value_color,)*3
            if len(value_color) == 1:
                value_color *= 3
            item = text_layer(value, x, baseline-s*.94, s, (*value_color[:3],span["opacity"]), weight,
                              right-x, max(bottom-y,s), baseline)
            ordered.append((span["seqno"], item))

        image_order = [(i, fitz.Rect(box)) for i,(kind,box) in enumerate(bbox_log) if kind == "fill-image"]
        for entry in page.get_text("dict")["blocks"]:
            if entry["type"] != 1 or not visible(entry["bbox"]) or not image_order:
                continue
            box = fitz.Rect(entry["bbox"])
            index = min(range(len(image_order)), key=lambda i: sum(abs(a-b) for a,b in zip(image_order[i][1],box)))
            z, _ = image_order.pop(index)
            encoded = Image.open(BytesIO(entry["image"]))
            # Chromium puts CSS shadow masks in separate grayscale PDF image draws.
            # Those draws are masks in the original transparency stack, and would
            # appear as black rectangles if exported as ordinary image layers.
            if encoded.mode == "L" and entry["ext"] == "jpeg" and not entry.get("mask"):
                continue
            source = encoded.convert("RGBA")
            if entry.get("mask"):
                alpha = Image.open(BytesIO(entry["mask"])).convert("L")
                source.putalpha(alpha.resize(source.size))
            ordered.append((z, bitmap(source, tuple(n*unit for n in (box.x0,box.y0,box.width,box.height)),
                                       "Image or rendered effect")))

    return [item for _,item in sorted(ordered, key=lambda pair: pair[0])]


def text_erasure(image, lines):
    mask = np.zeros(image.shape[:2], np.uint8)
    height, width = mask.shape
    for line in lines:
        x,y,w,h = line["box"]
        x0, y0 = max(0,int(x)-2), max(0,int(y)-1)
        x1, y1 = min(width,int(x+w)+2), min(height,int(y+h)+2)
        if x1<=x0 or y1<=y0:
            continue
        rgb = np.asarray(line["color"][:3])*255
        patch = image[y0:y1,x0:x1].astype(np.float32)
        perimeter = np.vstack((patch[0], patch[-1], patch[:,0], patch[:,-1]))
        background = np.median(perimeter,axis=0)
        if np.linalg.norm(background-rgb)<37:
            continue
        distance = np.linalg.norm(patch-rgb,axis=2)
        contrast = np.linalg.norm(patch-background,axis=2)
        glyphs = np.uint8((distance<max(45,np.linalg.norm(background-rgb)*.64)) & (contrast>22))*255
        mask[y0:y1,x0:x1] |= glyphs
    mask = cv2.dilate(mask, np.ones((2,2), np.uint8))
    return cv2.inpaint(image,mask,3,cv2.INPAINT_TELEA)


def contours(image, palette=24, min_area=1.2, alpha=None, offset=(0,0)):
    indexed_image = Image.fromarray(image).quantize(colors=palette, dither=Image.Dither.NONE)
    indexed = np.asarray(indexed_image)
    colors = indexed_image.getpalette()
    output = []
    for index in np.unique(indexed):
        color = tuple(n/255 for n in colors[index*3:index*3+3])+(1,)
        selected = (indexed == index)
        if alpha is not None:
            selected &= alpha
        mask = np.uint8(selected)*255
        if alpha is None:
            _, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
            retained = np.uint8(stats[:,cv2.CC_STAT_AREA]>=6)*255
            retained[0] = 0
            mask = retained[labels]
            # Allow adjacent flat colors to overlap by one pixel and remove
            # subpixel gaps. Smaller enclosed surfaces paint above their parent.
            mask = cv2.dilate(mask,np.ones((3,3),np.uint8))
        mode = cv2.RETR_EXTERNAL if alpha is None else cv2.RETR_CCOMP
        regions, hierarchy = cv2.findContours(mask,mode,cv2.CHAIN_APPROX_SIMPLE)
        if hierarchy is None:
            continue
        for i, region in enumerate(regions):
            next_, previous, child, parent = hierarchy[0][i]
            area = cv2.contourArea(region)
            if parent>=0 or area<min_area:
                continue
            commands = []
            while True:
                outline = cv2.approxPolyDP(regions[i], .75 if alpha is None else .48, closed=True).reshape(-1,2)
                if len(outline)>2:
                    commands.extend(("M" if k==0 else "L",(float(p[0])+offset[0],float(p[1])+offset[1]))
                                    for k,p in enumerate(outline))
                    commands.append(("Z",))
                if child<0:
                    break
                i, child = child, hierarchy[0][child][0]
            if commands:
                output.append((area, vector(commands, color, name="Surface" if area>280 else "Icon / detail", evenodd=True)))
    return [value for _,value in sorted(output, key=lambda pair:-pair[0])]


def from_flutter(png, labels, size, artwork=False):
    image = Image.open(png).convert("RGB").resize(size,Image.Resampling.LANCZOS)
    lines = []
    seen = set()
    for span in json.loads(labels.read_text(encoding="utf-8")):
        value = span["text"]
        key = (value, round(span["x"],1), round(span["y"],1))
        if key in seen or not value.strip():
            continue
        seen.add(key)
        # Semantics-only text can be attached to a logo with a differently sized image box.
        if value == "Serviqo" and span["w"] > span["size"]*6:
            continue
        baseline = span["y"]+span["h"]*.77
        lines.append(text_layer(value, span["x"], baseline-span["size"]*.94, span["size"], span["color"],
                                span["weight"], span["w"], span["h"], baseline))
    pixels = text_erasure(np.asarray(image), lines)
    layers = []
    if artwork:
        # Flutter's introductory screen contains a service photo. Preserve it as a single image layer.
        vivid = (pixels.max(axis=2)-pixels.min(axis=2)>42) & (pixels.max(axis=2)>120)
        middle = np.zeros(vivid.shape, bool)
        middle[110:505,65:328] = vivid[110:505,65:328]
        ys,xs = np.where(middle)
        if len(xs)>2500:
            x0,y0,x1,y1 = max(0,int(xs.min())-8),max(0,int(ys.min())-8),min(393,int(xs.max())+9),min(852,int(ys.max())+9)
            layers.append(bitmap(image.crop((x0,y0,x1,y1)),(x0,y0,x1-x0,y1-y0),"Onboarding illustration"))
            pixels[y0:y1,x0:x1] = pixels[y0:y1,x0:x1].reshape(-1,3)[0]
    return contours(pixels,palette=20,min_area=10)+layers+lines


def svg_text(scene):
    w,h = scene["size"]
    def tone(c):
        return "#"+"".join(f"{max(0,min(255,round(n*255))):02x}" for n in c[:3])

    bg = tone(scene["background"])
    result = [f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="{w}" height="{h}" viewBox="0 0 {w} {h}">',
              f'<title>{escape(scene["title"])}</title>',
              f'<defs><clipPath id="frame"><rect width="{w}" height="{h}"/></clipPath></defs><g clip-path="url(#frame)">',
              f'<rect width="{w}" height="{h}" fill="{bg}"/>']
    for item in scene["items"]:
        if item["kind"] == "vector":
            d = " ".join(op+" ".join(f"{x:.3f},{y:.3f}" for x,y in positions)
                         for op,*positions in item["commands"])
            fill, stroke = item["fill"], item["stroke"]
            result.append(f'<path d="{d}" fill="{tone(fill) if fill else "none"}"'
                          + (f' fill-opacity="{fill[3]:.5f}"' if fill else '')
                          + (f' stroke="{tone(stroke)}" stroke-opacity="{stroke[3]:.5f}" stroke-width="{item["width"]:.4f}" stroke-linecap="round" stroke-linejoin="round"' if stroke else '')
                          + (' fill-rule="evenodd"' if item["evenodd"] else '') + '/>')
        elif item["kind"] == "text":
            x, y, w, h = item["box"]
            rtl = is_rtl(item["text"])
            if rtl:
                x += w
            result.append(f'<text x="{x:.3f}" y="{item["baseline"]:.3f}" xml:space="preserve"'
                          f' fill="{tone(item["color"])}" opacity="{item["color"][3]:.5f}"'
                          f' font-family={quoteattr(item["family"])} font-size="{item["size"]:.3f}" font-weight="{item["weight"]}"'
                          + (' direction="rtl" unicode-bidi="plaintext"' if rtl else '')
                          + f'>{escape(item["text"])}</text>')
        else:
            x, y, w, h = item["box"]
            data = base64.b64encode(item["data"]).decode("ascii")
            result.append(f'<image x="{x:.3f}" y="{y:.3f}" width="{w:.3f}" height="{h:.3f}"'
                          f' preserveAspectRatio="none" xlink:href="data:image/png;base64,{data}"/>')
    return "\n".join([*result,"</g></svg>"])
