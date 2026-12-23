"""Change the project's name in every text file that shows it. python rename.py NewName"""
import pathlib, re, sys
root = pathlib.Path(__file__).resolve().parent
old = re.search(r"NAME: '([^']+)'", (root / "js/name.js").read_text(encoding="utf-8"))[1]
new = sys.argv[1] if len(sys.argv) == 2 else ""
if not re.fullmatch(r"[A-Za-z][A-Za-z0-9]{1,39}", new): sys.exit("Usage: python rename.py NewName (letters and digits)")
for f in ["js/name.js", "index.html", "README.md"]:
    p = root / f; t = p.read_text(encoding="utf-8"); p.write_text(t.replace(old, new), encoding="utf-8", newline="\n"); print(f, t.count(old), "changed")
print(f"{old} is now {new}. The folder keeps its name; rename it by hand if you like.\nmedia/demo.mp4 ends on the old name. Make it again with: python tests/make_media.py demo\nmedia/screenshot.png and media/preview.png show the old name too: python tests/look.py OUT.png")
