List<Map<String, Object>> designText(WidgetTester tester) {
  final output = <Map<String, Object>>[];
  const screen = Rect.fromLTWH(0, 0, 393, 852);
  for (final paragraph in tester.allRenderObjects.whereType<RenderParagraph>()) {
    if (!paragraph.attached || !paragraph.hasSize) continue;
    final style = paragraph.text.style;
    final content = paragraph.text.toPlainText(includeSemanticsLabels: false);
    if ((style?.fontFamily ?? '').contains('Icons') ||
        content.runes.any((c) => c >= 0xe000 && c <= 0xf8ff)) continue;
    final origin = paragraph.localToGlobal(Offset.zero);
    Rect visible = screen;
    RenderObject child = paragraph;
    for (RenderObject? parent = paragraph.parent; parent != null; parent = parent.parent) {
      final clip = parent.describeApproximatePaintClip(child);
      if (clip != null && parent is RenderBox) {
        visible = visible.intersect(clip.shift(parent.localToGlobal(Offset.zero)));
      }
      child = parent;
    }
    final lines = <int, (Rect, List<String>)>{};
    for (final word in RegExp(r'[^\s\uFFFC]+').allMatches(content)) {
      final boxes = paragraph.getBoxesForSelection(TextSelection(
        baseOffset: word.start, extentOffset: word.end,
      ));
      if (boxes.isEmpty) continue;
      final box = boxes.map((b) => b.toRect()).reduce((a, b) => a.expandToInclude(b)).shift(origin);
      if (!visible.contains(box.center) || box.height <= 0 || box.width <= 0) continue;
      final key = (box.top / 4).round();
      final previous = lines[key];
      lines[key] = previous == null
          ? (box, [word.group(0)!])
          : (previous.$1.expandToInclude(box), [...previous.$2, word.group(0)!]);
    }
    for (final (box, words) in lines.values) {
      final color = style?.color ?? const Color(0xff232323);
      if (color.a < 0.15) continue;
      output.add({
        'text': words.join(' '), 'x': box.left, 'y': box.top, 'w': box.width,
        'h': box.height, 'size': style?.fontSize ?? 14,
        'weight': ((style?.fontWeight ?? FontWeight.w400).index + 1) * 100,
        'color': [color.r, color.g, color.b, color.a],
      });
    }
  }
  return output;
}
