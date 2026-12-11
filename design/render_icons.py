"""把 design/icon.svg（48/128）和 design/icon-small.svg（16/32）渲染成扩展用的 PNG。"""
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).parent
OUT = HERE.parent / "extension" / "icons"
OUT.mkdir(parents=True, exist_ok=True)
plan = {16: "icon-small.svg", 32: "icon-small.svg", 48: "icon.svg", 128: "icon.svg"}
with sync_playwright() as p:
    b = p.chromium.launch()
    for size, name in plan.items():
        svg = (HERE / name).read_text().replace("<svg ", f'<svg width="{size}" height="{size}" ', 1)
        pg = b.new_page(viewport={"width": size, "height": size})
        pg.set_content(f'<body style="margin:0;background:transparent">{svg}</body>')
        pg.screenshot(path=str(OUT / f"icon-{size}.png"), omit_background=True)
    b.close()
print("ok", sorted(x.name for x in OUT.iterdir()))
