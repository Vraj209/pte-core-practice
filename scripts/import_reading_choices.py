"""Rebuild reading-choices.json from the three solved section PDFs with pdfplumber."""

import argparse
import json
import re
from pathlib import Path

import pdfplumber


SECTIONS = {
    "03": ("Re-order-Paragraphs", "order", 53),
    "04": ("Multiple-Answers", "multiple", 20),
    "05": ("Single-Answer", "single", 21),
}

# The multiple-choice PDFs supply question numbers but no titles.
TITLES = {
    "04": [
        "Child labor", "Vocational school training", "Plastic bag pollution",
        "School dress code", "Melting sea ice and seals", "A book about the brain",
        "Road safety in the UK", "Brain development across species",
        "Modernist architecture", "Online communication", "The local cycling club",
        "New products on store shelves", "Australian employment from 1981 to 2011",
        "Seal populations in a warmer climate", "Working from home",
        "Recycling collections", "A historic clock in New Zealand",
        "Income and family responsibilities", "Choosing a daycare centre",
        "Professional agency services",
    ],
    "05": [
        "The two bridges", "Early twentieth-century America",
        "Visiting the British Library", "The Australian workforce",
        "Income and happiness", "Maps of the London Blitz", "Reading aloud to babies",
        "Artificial intelligence and board games", "Little Stars Preschool",
        "Mobile phones at bedtime", "A wedding invitation", "Daily habits and health",
        "Caring for older relatives", "Ageing and community care",
        "Storytelling at the library", "The British Library reading section",
        "Australia’s changing job market", "Wildfires in the western US",
        "American higher education", "Newcomers to British Columbia",
        "Climate change in Australia",
    ],
}


def marked_text(page, top, bottom):
    """Read the highlighted labels and text in visual order, including wrapped answers."""
    rects = [r for r in page.rects if top <= (r["top"] + r["bottom"]) / 2 < bottom]
    for rect in sorted(rects, key=lambda r: (round(r["top"]), r["x0"])):
        chars = [
            c for c in page.chars
            if rect["x0"] <= (c["x0"] + c["x1"]) / 2 <= rect["x1"]
            and rect["top"] <= (c["top"] + c["bottom"]) / 2 <= rect["bottom"]
        ]
        yield "".join(c["text"] for c in sorted(chars, key=lambda c: c["x0"])).strip()


def parse_question(section, number, lines, marked):
    head = lines[0]["text"]
    label = f"Question {number:02d}"
    if not head.startswith(label):
        raise ValueError(f"Expected {label}, found {head[:20]}")
    extra = {}
    start = 1
    if section == "03":
        title, order = head[len(label):].strip().rsplit(" Order ", 1)
        keys = order.split(" → ")
        if keys != marked:
            raise ValueError(f"{label}: printed order disagrees with highlighted letters")
    else:
        title = TITLES[section][number - 1]
        # Some pages start the passage on the same line as the question number.
        passage = [head[len(label):].strip()]
        while "Bold" not in lines[start]["chars"][0]["fontname"]:
            passage.append(lines[start]["text"])
            start += 1
        prompt = []
        while not lines[start]["text"].startswith("A. "):
            prompt.append(lines[start]["text"])
            start += 1
        extra.update(passage=" ".join(passage).strip(), prompt=" ".join(prompt))
        if len(extra["passage"].split()) < 50 or not extra["prompt"].endswith("?"):
            raise ValueError(f"{label}: incomplete passage or prompt")
        keys = [s[0] for s in marked if re.fullmatch(r"[A-F]\.", s)]
        if section == "04" and number == 10:
            # This note in the source explains its sole highlighted response.
            extra["explanation"] = lines[-1]["text"]
            lines = lines[:-1]

    # Short options sometimes share a line, and long paragraphs wrap to new lines.
    text = " ".join(line["text"] for line in lines[start:])
    text = re.sub(r"^A\. A\. ", "A. ", text)  # Repeated label in section 05, Q04.
    prefix, *parts = re.split(r"(?<!\S)([A-F])\. ", text)
    labels = parts[::2]
    options = [s.strip() for s in parts[1::2]]
    if (prefix or not title or len(options) < 3 or not all(options)
            or len(set(options)) != len(options) or labels != list("ABCDEF"[:len(options)])):
        raise ValueError(f"{label}: malformed options {options}")
    if not keys or len(set(keys)) != len(keys) or not set(keys) <= set(labels):
        raise ValueError(f"{label}: invalid answer labels {keys}")
    choices = dict(zip(labels, options))
    if section == "03":
        if sorted(keys) != labels:
            raise ValueError(f"{label}: ordering does not cover every paragraph")
    else:
        minimum = 2 if section == "04" and number != 10 else 1
        if len(keys) < minimum or (minimum == 1 and len(keys) != 1):
            raise ValueError(f"{label}: unexpected number of correct answers")
        if " ".join(marked) != " ".join(f"{k}. {choices[k]}" for k in keys):
            raise ValueError(f"{label}: highlighted text does not match selected options")
    return dict(title=title, **extra, options=options, answers=[choices[k] for k in keys])


def import_section(folder, section):
    slug, kind, count = SECTIONS[section]
    path = folder / f"{section}-PTE-Core-{slug}-Solved-Print.pdf"
    questions = []
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            lines = page.extract_text_lines()
            if page.page_number == 1:
                source = lines[0]["text"]
            if "Answers included" not in lines[-1]["text"]:
                raise ValueError(f"Unexpected footer in {path.name} on page {page.page_number}")
            starts = [i for i, line in enumerate(lines) if line["text"].startswith("Question ")]
            for start, end in zip(starts, starts[1:] + [len(lines) - 1]):
                number = len(questions) + 1
                highlights = list(marked_text(page, lines[start]["top"], lines[end]["top"]))
                questions.append({
                    "id": f"pdf-r{section}-{number:03d}", "kind": kind,
                    "section": section, "number": number,
                    "source": f"{source} · Question {number:02d}",
                    **parse_question(section, number, lines[start:end], highlights),
                })
    if len(questions) != count:
        raise ValueError(f"Expected {count} questions in {path.name}, found {len(questions)}")
    return questions


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reading_folder", type=Path)
    folder = parser.parse_args().reading_folder
    bank = [q for section in SECTIONS for q in import_section(folder, section)]
    output = Path(__file__).resolve().parents[1] / "src/data/reading-choices.json"
    output.write_text(json.dumps(bank, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Imported {len(bank)} questions into {output.name}")
