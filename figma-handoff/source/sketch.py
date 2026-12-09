"""Write Sketch interchange files with editable artboards, text and paths."""

from collections import OrderedDict
from hashlib import sha256
import json
from uuid import uuid4
from zipfile import ZIP_DEFLATED, ZipFile


def uid():
    return str(uuid4()).upper()


def obj(kind, **fields):
    return {"_class": kind, **fields}


def color(rgba):
    r, g, b, a = rgba
    return obj("color", red=r, green=g, blue=b, alpha=a)


def point(xy):
    x, y = xy
    return f"{{{x:.7f}, {y:.7f}}}"


def layer(kind, name, x, y, w, h):
    frame = obj("rect", x=x, y=y, width=max(w, .01), height=max(h, .01), constrainProportions=False)
    return obj(kind, do_objectID=uid(), name=name, frame=frame, booleanOperation=-1,
               exportOptions=obj("exportOptions", exportFormats=[], includedLayerIds=[], layerOptions=0, shouldTrim=False),
               isFixedToViewport=False, isFlippedHorizontal=False, isFlippedVertical=False, isLocked=False,
               isTemplate=False, isVisible=True, layerListExpandedType=0, nameIsFixed=True,
               resizingConstraint=63, resizingType=0, rotation=0, shouldBreakMaskChain=False)


def appearance(fill=None, stroke=None, thickness=1, evenodd=False):
    context = obj("graphicsContextSettings", blendMode=0, opacity=1)
    def paint(value):
        return dict(isEnabled=True, color=color(value), fillType=0, contextSettings=context,
                    gradient=obj("gradient", gradientType=0, elipseLength=0, **{"from": "{0, 0}"},
                                 to="{1, 1}", stops=[obj("gradientStop", color=color(value), position=p)
                                                      for p in (0, 1)]))

    return obj("style", do_objectID=uid(),
               borderOptions=obj("borderOptions", isEnabled=True, dashPattern=[], lineCapStyle=1, lineJoinStyle=1),
               startMarkerType=0, endMarkerType=0, miterLimit=10, windingRule=int(evenodd), innerShadows=[],
               colorControls=obj("colorControls", isEnabled=False, brightness=0, contrast=1, hue=0, saturation=1),
               fills=[obj("fill", **paint(fill), noiseIndex=0, noiseIntensity=0,
                          patternFillType=1, patternTileScale=1)] if fill else [],
               borders=[obj("border", **paint(stroke), thickness=thickness, position=0)] if stroke else [])


def path_bounds(commands):
    positions = [pair for command in commands for pair in command[1:]]
    xs, ys = zip(*positions)
    return min(xs), min(ys), max(xs), max(ys)


def split_paths(commands):
    paths = []
    for command in commands:
        if command[0] == "M":
            paths.append([])
        if paths:
            paths[-1].append(command)
    return [path for path in paths if len(path) > 1]


def native_path(commands, name, offset=(0, 0), shape_style=None):
    x, y, right, bottom = path_bounds(commands)
    w, h = max(.01, right-x), max(.01, bottom-y)
    marks = []
    closed = commands[-1][0] == "Z"
    for command in commands:
        if command[0] in ("M", "L"):
            marks.append([command[1], None, None])
        if command[0] == "C":
            c1, c2, position = command[1:]
            marks[-1][1] = c1
            marks.append([position, None, c2])
    if closed and len(marks) > 1 and marks[0][0] == marks[-1][0]:
        marks[0][2] = marks.pop()[2]

    def normalized(position):
        return point(((position[0]-x)/w, (position[1]-y)/h))

    result = layer("shapePath", name, x-offset[0], y-offset[1], w, h)
    result.update(edited=True, isClosed=closed, pointRadiusBehaviour=1,
                  points=[obj("curvePoint", point=normalized(pos), curveFrom=normalized(out or pos),
                              curveTo=normalized(inc or pos), hasCurveFrom=out is not None, hasCurveTo=inc is not None,
                              cornerRadius=0, cornerStyle=0, curveMode=4 if out or inc else 1)
                          for pos, out, inc in marks])
    if shape_style:
        result["style"] = shape_style
    return result


def shape(item):
    paths = split_paths(item["commands"])
    style = appearance(item.get("fill"), item.get("stroke"), item.get("width", 1), item.get("evenodd", False))
    if len(paths) == 1:
        return native_path(paths[0], item["name"], shape_style=style)
    x, y, right, bottom = path_bounds(item["commands"])
    group = layer("shapeGroup", item["name"], x, y, right-x, bottom-y)
    group.update(hasClickThrough=False, windingRule=int(item.get("evenodd", False)), style=style,
                 layers=[native_path(path, "Contour", (x, y)) for path in paths])
    return group


def native_text(item):
    x, y, w, h = item["box"]
    value = item["text"]
    font = obj("fontDescriptor", attributes={"name": item["ps"], "size": item["size"]})
    paragraph = obj("paragraphStyle", alignment=0)
    attrs = {"MSAttributedStringFontAttribute": font, "MSAttributedStringColorAttribute": color(item["color"]),
             "paragraphStyle": paragraph}
    if item.get("tracking"):
        attrs["kerning"] = item["tracking"]
    result = layer("text", value.strip()[:120], x, y, w+4, max(h, item["size"]*1.22))
    result.update(attributedString=obj("attributedString", string=value,
                                      attributes=[obj("stringAttribute", location=0, attributes=attrs,
                                                      length=len(value.encode("utf-16-le"))//2)]),
                  automaticallyDrawOnUnderlyingPath=False, dontSynchroniseWithSymbol=False,
                  glyphBounds=f"{{{{0, 0}}, {{{w:.6f}, {h:.6f}}}}}", lineSpacingBehaviour=2, textBehaviour=0,
                  style={**appearance(), "textStyle": obj("textStyle", verticalAlignment=0, encodedAttributes=attrs)})
    return result


def native_bitmap(item, images):
    data = item["data"]
    key = "images/" + sha256(data).hexdigest() + ".png"
    images[key] = data
    result = layer("bitmap", item["name"], *item["box"])
    result.update(fillReplacesImage=False, intendedDPI=72, clippingMask="{{0, 0}, {1, 1}}",
                  image=obj("MSJSONFileReference", _ref_class="MSImageData", _ref=key))
    return result


def rulers():
    return {f"{axis}RulerData": obj("rulerData", base=0, guides=[]) for axis in ("horizontal", "vertical")}


def write_sketch(path, scenes):
    images = {}
    pages = OrderedDict()
    for scene in scenes:
        pages.setdefault(scene["section"], []).append(scene)

    def make_artboard(scene, index):
        w, h = scene["size"]
        columns = 2 if w > 650 else 4
        x = (index % columns)*(w+96)
        y = (index // columns)*(h+96)
        board = layer("artboard", scene["title"], x, y, w, h)
        board.update(**rulers(), backgroundColor=color(scene["background"]), hasBackgroundColor=True,
                     includeBackgroundColorInExport=True, hasClickThrough=False, isFlowHome=False, resizesContent=False,
                     layers=[native_text(item) if item["kind"] == "text" else native_bitmap(item, images)
                             if item["kind"] == "image" else shape(item) for item in scene["items"]])
        return board

    sketch_pages = []
    for name, contents in pages.items():
        page = layer("page", name, 0, 0, 0, 0)
        page.update(**rulers(), hasClickThrough=True,
                    layers=[make_artboard(scene, i) for i, scene in enumerate(contents)])
        sketch_pages.append(page)

    metadata = dict(appVersion="96.2", build=170498, commit="serviqo-handoff", app="com.bohemiancoding.sketch3",
                    compatibilityVersion=99, version=121, variant="NONAPPSTORE")
    meta = dict(**metadata, created=metadata, autosaved=0, saveHistory=[], pagesAndArtboards={
        page["do_objectID"]: {"name": page["name"], "artboards": {
            a["do_objectID"]: {"name": a["name"]} for a in page["layers"]}}
        for page in sketch_pages})
    doc = obj("document", do_objectID=uid(), colorSpace=0, currentPageIndex=0, foreignLayerStyles=[],
              foreignSymbols=[], foreignTextStyles=[], perDocumentLibraries=[],
              assets=obj("assetCollection", do_objectID=uid(), colors=[], gradients=[], images=[],
                         gradientAssets=[], colorAssets=[], exportPresets=[]),
              layerStyles=obj("sharedStyleContainer", objects=[]), layerTextStyles=obj("sharedTextStyleContainer", objects=[]),
              pages=[obj("MSJSONFileReference", _ref_class="MSImmutablePage", _ref="pages/"+p["do_objectID"])
                     for p in sketch_pages])
    with ZipFile(path, "w", compression=ZIP_DEFLATED, compresslevel=5) as archive:
        def put(name, value):
            archive.writestr(name, json.dumps(value, ensure_ascii=False, separators=(",", ":")))
        put("document.json", doc)
        put("meta.json", meta)
        put("user.json", {"document": {"pageListHeight": 90, "pageListCollapsed": 0}})
        for page in sketch_pages:
            put("pages/"+page["do_objectID"]+".json", page)
        for name, data in images.items():
            archive.writestr(name, data)
