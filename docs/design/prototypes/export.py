"""Build a portable gallery. Only the generated copies use the local font files."""
import argparse
import html
import re
import shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent


def export(dest):
    sources = sorted((HERE / "originals").glob("*.html"))
    dest.mkdir(parents=True, exist_ok=False)
    shutil.copytree(HERE / "fonts", dest / "fonts")
    for name in ("viewer.js", "viewer.css"):
        shutil.copyfile(HERE / name, dest / name)
    links = []
    for path in sources:
        name = html.escape(path.stem)
        links.append(f'<li><a href="{name}.html">{name}</a></li>')
        fragment = re.sub(r"@import url\('https://fonts\.googleapis\.com/[^']+'\);",
                          "", path.read_text(encoding="utf-8"))
        page = f"""<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{name}</title>
<link rel="stylesheet" href="fonts/fonts.css">
<link rel="stylesheet" href="viewer.css">
<script src="viewer.js"></script>
<body><header id="study-tools"><a href="index.html">All studies</a></header>
{fragment}
</body></html>"""
        (dest / path.name).write_text(page, encoding="utf-8")
    index = """<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Debtulator studies</title><link rel="stylesheet" href="viewer.css">
<h1>Debtulator studies</h1><p>Start with
<a href="morning-light-apricot-mist.html">Apricot mist</a>.
Earlier studies include superseded behaviour. Reload to reset a study.</p>"""
    (dest / "index.html").write_text(index + "<ul>" + "\n".join(links) + "</ul></html>",
                                     encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path, help="a new directory outside the sources")
    target = parser.parse_args().destination.resolve()
    if HERE in target.parents:
        parser.error("Choose a directory outside the prototype sources")
    export(target)
