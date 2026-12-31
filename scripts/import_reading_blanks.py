"""Build the two fill-in-the-blanks banks from the numbered solved PDFs.

Run with Python 3.10+ and pypdf: python scripts/import_reading_blanks.py <Reading folder>
"""

import argparse
import json
import re
from pathlib import Path

from pypdf import PdfReader


OUTPUT = Path(__file__).resolve().parents[1] / "src/data/reading-blanks.json"
MARKER = re.compile(r"\[(\d+)\]")
SECTIONS = {
    "01": ("Reading-Writing", 104, 471),
    "02": ("Reading", 101, 389),
}


def passage_and_answers(lines: list[str]) -> tuple[str, list[str]]:
    """Each numbered marker and its highlighted answer occupy consecutive lines."""
    answers = []
    text = []
    stream = iter(lines)
    for line in stream:
        marker = MARKER.fullmatch(line)
        if not marker:
            text.append(line)
            continue
        answer = next(stream, "")
        if int(marker[1]) != len(answers) + 1 or not answer or MARKER.fullmatch(answer):
            raise ValueError(f"Unexpected answer at {line}")
        answers.append(answer)
        text.append("___")

    passage = " ".join(" ".join(text).split())
    # The job application also has unnumbered template fields. Keep their
    # labels distinct from scored blanks, which use the ASCII ___ delimiter.
    passage = re.sub(r"_{4}\s*\(([^)]+)\)", r"[\1]", passage)
    passage = re.sub(r' (?=[,;:!?)]|\.(?!\.)|"\.)', "", passage)
    if not answers or passage.count("___") != len(answers) or MARKER.search(passage):
        raise ValueError("Invalid blank count")
    return passage, answers


def dropdowns(lines: list[str], answers: list[str]) -> list[list[str]]:
    choices = []
    for i, answer in enumerate(answers):
        group = lines[i * 5:(i + 1) * 5]
        if len(group) != 5 or group[0] != f"[{i + 1}]" or answer not in group[1:]:
            raise ValueError(f"Invalid dropdown {i + 1}")
        # Q97 lists the same distractor twice.
        choices.append(list(dict.fromkeys(group[1:])))
    if len(lines) != 5 * len(answers):
        raise ValueError("Unexpected content after dropdowns")
    return choices


def word_bank(lines: list[str], answers: list[str], suggested: bool) -> list[str]:
    # Some reconstructed fragments have a partial, comma-separated bank.
    # Keep only the printed hints. The UI allows free text on these items.
    words = []
    for line in lines:
        for word in line.removeprefix("Options: ").split(","):
            word = word.strip(" .…")
            if word and word not in words:
                words.append(word)
    if not words or (not suggested and not set(answers).issubset(words)):
        raise ValueError("Incomplete word bank")
    return words


def parse_question(section: str, number: int, body: str) -> dict:
    lines = [line.strip() for line in body.strip().splitlines() if line.strip()]
    title = lines.pop(0)
    suggested = lines[0] in ("Suggested answer", "Suggested answers")
    if suggested:
        lines.pop(0)

    dropdown = section == "01"
    label = "Reading & Writing" if dropdown else "Reading"
    question = {
        "id": f"pdf-r{section}-{number:03d}",
        "kind": "dropdown" if dropdown else "blanks",
        "section": section,
        "number": number,
        "title": title,
        "source": f"{label} · Question {number:02d}",
    }
    if suggested:
        question["suggested"] = True

    # Notes in the solved edition belong to review, never the passage or options.
    if lines[-1].startswith(("The site gives", "The source confirms", "The practice word bank",
                             "This passage was reconstructed", "Reconstructed from memory")):
        question["explanation"] = lines.pop()

    if dropdown and lines.count("[1]") == 2:
        split = lines.index("[1]", lines.index("[1]") + 1)
    elif not dropdown and "Word bank" in lines:
        split = lines.index("Word bank")
    elif suggested:
        split = len(lines)
    else:
        raise ValueError("Missing choices")

    passage, answers = passage_and_answers(lines[:split])
    question.update(passage=passage, answers=answers)
    if split < len(lines):
        if dropdown:
            question["choices"] = dropdowns(lines[split:], answers)
        else:
            question["options"] = word_bank(lines[split + 1:], answers, suggested)
    if not title or (not suggested and not re.search(r"[a-zA-Z]", passage)):
        raise ValueError("Missing title or passage")
    return question


def import_section(folder: Path, section: str) -> list[dict]:
    slug, expected, blank_count = SECTIONS[section]
    path = folder / f"{section}-PTE-Core-{slug}-Fill-in-the-Blanks-Solved-Print.pdf"
    pages = []
    for page in PdfReader(path).pages:
        parts = re.split(r"\nPTE CORE +/ +READING", page.extract_text(), maxsplit=1)
        if len(parts) != 2:
            raise ValueError(f"Missing footer in {path.name}, page {len(pages) + 1}")
        pages.append(parts[0])
    parts = re.split(r"^Question (\d+)\n", "\n".join(pages), flags=re.MULTILINE)
    if list(map(int, parts[1::2])) != list(range(1, expected + 1)):
        raise ValueError(f"Expected questions 1 to {expected} in {path.name}")
    questions = []
    for number, body in enumerate(parts[2::2], 1):
        try:
            questions.append(parse_question(section, number, body))
        except (ValueError, IndexError) as error:
            raise ValueError(f"{path.name}, question {number}: {error}") from error
    if sum(len(q["answers"]) for q in questions) != blank_count:
        raise ValueError(f"Expected {blank_count} blanks in {path.name}")
    return questions


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reading_folder", type=Path)
    folder = parser.parse_args().reading_folder
    questions = [q for section in SECTIONS for q in import_section(folder, section)]
    OUTPUT.write_text(json.dumps(questions, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Imported {len(questions)} questions into {OUTPUT.name}")


if __name__ == "__main__":
    main()
