"""Opens the exported files with other programs. usage: files.py FOLDER"""
import json, re, subprocess, sys
from pathlib import Path
import openpyxl

folder = Path(sys.argv[1])
truth = json.loads((folder / "truth.json").read_text())
sheet = openpyxl.load_workbook(folder / "r.xlsx").worksheets[0]
people, days = truth["people"], truth["days"]
for i, p in enumerate(people):
    assert sheet.cell(4 + i, 1).value == p["name"], p["name"]
    for d in range(days):
        text = " ".join(truth["short"][q] for q in truth["roster"][p["id"]][d]) or None
        assert (sheet.cell(4 + i, 2 + d).value or None) in (text, "ลา" if text is None else text), (p["name"], d)
# Excel's formulas are worked out by LibreOffice and compared with what the app counted.
subprocess.run(["soffice", "--headless", "--convert-to", "xlsx:Calc MS Excel 2007 XML", "--outdir", str(folder / "again"), str(folder / "r.xlsx")], check=True, capture_output=True)
again = openpyxl.load_workbook(folder / "again/r.xlsx", data_only=True).worksheets[0]
for i, p in enumerate(people):
    assert again.cell(4 + i, 2 + days).value == sum(len(q) for q in truth["roster"][p["id"]]), p["name"]
ics = (folder / "r.ics").read_bytes().decode()
assert ics.count("BEGIN:VEVENT") == sum(len(q) for q in truth["roster"][people[0]["id"]]) and "\r\n" in ics and not re.search(r"(?<!\r)\n", ics)
starts = re.findall(r"DTSTART:(\d{8})T(\d{4})00\r\nDTEND:(\d{8})T(\d{4})00", ics)
assert starts and all((a, b) < (c, d) for a, b, c, d in starts)
from PIL import Image
assert Image.open(folder / "r.png").size[0] > 2000
print("files ok")
