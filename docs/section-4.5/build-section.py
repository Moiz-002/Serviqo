import csv
import json
from pathlib import Path
import struct

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


ROOT = Path(__file__).resolve().parent
GROUPS = json.loads((ROOT / "sections.json").read_text(encoding="utf-8"))
INTRO = (
    "Serviqo provides a web application for customers, workers and administrators, "
    "and a Flutter mobile application for customers and workers. This section presents "
    "the main screens used to create accounts, manage service requests and coordinate work. "
    "The web figures use an isolated test database. The mobile figures render the current "
    "Flutter screens with sample data. The payment illustration uses a sandbox quote."
)


def style_document(document):
    section = document.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.left_margin = section.right_margin = Inches(1)
    section.top_margin = section.bottom_margin = Inches(1)
    for name, size in (("Normal", 12), ("Heading 2", 14), ("Heading 3", 13), ("Caption", 12)):
        style = document.styles[name]
        style.font.name = "Times New Roman"
        style.font.size = Pt(size)
        style.font.color.rgb = RGBColor(0, 0, 0)
        style.font.bold = name != "Normal"
        style.font.italic = False
        fmt = style.paragraph_format
        fmt.space_before = Pt(4 if name.startswith("Heading") else 0)
        fmt.space_after = Pt(6)
        fmt.line_spacing = 1.12
    setting = OxmlElement("w:doNotAutoCompressPictures")
    document.settings.element.append(setting)


def add_image(paragraph, filename, description, max_width, max_height):
    file = ROOT / "figures" / filename
    with file.open("rb") as stream:
        header = stream.read(24)
    if header[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"{filename} is not a PNG.")
    width, height = struct.unpack(">II", header[16:24])
    picture = paragraph.add_run().add_picture(
        str(file), width=Inches(min(max_width, max_height * width / height))
    )
    picture._inline.docPr.set("descr", description)
    picture._inline.docPr.set("title", description)
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.paragraph_format.keep_with_next = True


def add_pair(document, images):
    table = document.add_table(rows=1, cols=2)
    table.autofit = False
    for column in table.columns:
        column.width = Inches(3.25)
    row = table.rows[0]
    row._tr.get_or_add_trPr().append(OxmlElement("w:cantSplit"))
    for cell, (filename, description), letter in zip(row.cells, images, "ab", strict=True):
        cell.width = Inches(3.25)
        add_image(cell.paragraphs[0], filename, description, 3.05, 5.4)
        label = cell.add_paragraph(f"({letter})")
        label.alignment = WD_ALIGN_PARAGRAPH.CENTER
        label.paragraph_format.keep_with_next = True
        label.paragraph_format.space_after = Pt(1)


def caption(document, number, text):
    paragraph = document.add_paragraph(style="Caption")
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.paragraph_format.keep_with_next = False
    paragraph.add_run("Figure 4.")
    field = OxmlElement("w:fldSimple")
    command = "SEQ Figure \\* ARABIC" + (" \\r 1" if number == 1 else "")
    field.set(qn("w:instr"), command)
    result = OxmlElement("w:r")
    label = OxmlElement("w:t")
    label.text = str(number)
    result.append(label)
    field.append(result)
    paragraph._p.append(field)
    paragraph.add_run(f"  {text}")


def main():
    document = Document()
    style_document(document)
    document.core_properties.title = "Serviqo FYP Documentation – 4.5 User Interface"
    document.core_properties.subject = "Replacement section with web and Flutter figures"
    document.add_heading("4.5 User Interface", level=2)
    document.add_paragraph(INTRO).paragraph_format.keep_with_next = True
    for index, group in enumerate(GROUPS):
        for subindex, (number, title, body) in enumerate(group["sections"]):
            heading = document.add_heading(f"{number} {title}", level=3)
            if index > 0 and subindex == 0:
                heading.paragraph_format.page_break_before = True
            document.add_paragraph(body).paragraph_format.keep_with_next = True
        if group.get("layout") == "pair":
            add_pair(document, group["images"])
        else:
            for position, (filename, description) in enumerate(group["images"]):
                paragraph = document.add_paragraph()
                compact = group.get("layout") == "stack"
                add_image(paragraph, filename, description, 6.5, 2.9 if compact else 6.1)
                if compact:
                    label = document.add_paragraph(f"({chr(97 + position)})")
                    label.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    label.paragraph_format.keep_with_next = True
                    label.paragraph_format.space_after = Pt(1)
        caption(document, group["figure"], group["caption"])

    document.save(ROOT / "Serviqo-Section-4.5-Replacement.docx")
    with (ROOT / "Figure-Index.csv").open("w", newline="", encoding="utf-8-sig") as stream:
        writer = csv.writer(stream)
        writer.writerow(["Figure", "Subsection(s)", "File", "Caption", "Capture source", "Alt text"])
        for group in GROUPS:
            for index, (filename, description) in enumerate(group["images"]):
                suffix = f"({chr(97 + index)})" if len(group["images"]) > 1 else ""
                platform = "Flutter widget render with fixtures" if "-mobile-" in filename else "Playwright on local Serviqo"
                writer.writerow([
                    f"4.{group['figure']}{suffix}",
                    ", ".join(section[0] for section in group["sections"]),
                    f"figures/{filename}", group["caption"], platform, description,
                ])


if __name__ == "__main__":
    main()
