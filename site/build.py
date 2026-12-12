"""生成落地页（redline.are.ink）：把 site/src 的模板按语言渲染成静态页面，输出到 site/dist/。

用法：python3 site/build.py      只用标准库和 Pillow，GitHub Actions 里也这样跑
产物：dist/index.html（英文）、dist/zh-CN/index.html、assets/、sitemap.xml、robots.txt、CNAME
文案在 src/copy.json；首屏演示的截图和元素位置由 site/capture.py 生成；
「AI 收到的修改意见」示例直接取两份 README 里的真实示例，免得两处各写一份。
"""
import html
import json
import re
import shutil
from datetime import date
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "site" / "src"
DIST = ROOT / "site" / "dist"
ORIGIN = "https://redline.are.ink"
REPO = "https://github.com/Tespera/redline"
README = {"en": ROOT / "README.md", "zh-CN": ROOT / "README.zh-CN.md"}

copy = json.loads((SRC / "copy.json").read_text())
stage = json.loads((SRC / "stage.json").read_text())
template = (SRC / "page.html").read_text()


def sheet_html(lang):
    """README 里的真实修改意见示例，取到第 2 处为止，截图路径写成默认位置；标题和字段名加粗着色。"""
    md = re.search(r"```markdown\n(.*?)```", README[lang].read_text(), re.S).group(1)
    md = md.split("\n### 3.")[0].strip()
    md = re.sub(r"/Users/you/(\.redline/shots/\S+)", r"~/\1", md)
    out = []
    for line in html.escape(md, quote=False).splitlines():
        if line.startswith("#"):
            line = f'<span class="h">{line}</span>'
        else:
            line = re.sub(r"\*\*(.+?)\*\*", r'<span class="k">\1</span>', line)
        out.append(line)
    return "\n".join(out)


def render(lang):
    t = copy[lang]
    demo = {
        "w": stage["width"], "h": stage["height"], "rects": stage["targets"][lang], "items": copy["demo"][lang],
        "t": {k: t[k] for k in ("panelNote", "panelNotes", "copied", "copyFailed", "sheetTitle", "sheetIntro", "sheetPage", "fFeedback", "fSource", "fComponents")},
    }
    jsonld = {
        "@context": "https://schema.org", "@type": "SoftwareApplication", "name": "Redline",
        "applicationCategory": "DeveloperApplication", "operatingSystem": "Chrome",
        "description": t["description"], "url": ORIGIN + t["path"], "inLanguage": lang,
        "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"},
        "license": "https://opensource.org/licenses/MIT", "codeRepository": REPO,
    }
    values = {
        **{k: v for k, v in t.items() if isinstance(v, str)},
        "origin": ORIGIN, "repo": REPO, "releases": REPO + "/releases/latest",
        "sheet": sheet_html(lang),
        # 塞进 <script> 的 JSON：转义 </ 以免提前结束脚本
        "demo": json.dumps(demo, ensure_ascii=False).replace("</", "<\\/"),
        "jsonld": json.dumps(jsonld, ensure_ascii=False).replace("</", "<\\/"),
    }
    # 模板里不含 HTML 的字段做转义；install1–3 本身带 <code>，原样放
    raw = {"sheet", "demo", "jsonld", "install1", "install2", "install3"}

    def sub(m):
        key = m.group(1)
        if key not in values:
            raise KeyError(f"copy.json 缺少 {key}（{lang}）")
        v = values[key]
        return v if key in raw else html.escape(v)

    return re.sub(r"\{\{(\w+)\}\}", sub, template)


if DIST.exists():
    shutil.rmtree(DIST)
(DIST / "assets").mkdir(parents=True)
for name in ("site.css", "demo.js"):
    shutil.copy(SRC / name, DIST / "assets" / name)
for f in (SRC / "assets").iterdir():
    shutil.copy(f, DIST / "assets" / f.name)
for size in (32, 128):
    shutil.copy(ROOT / "extension" / "icons" / f"icon-{size}.png", DIST / "assets" / f"icon-{size}.png")
for lang in copy["demo"]:
    # 侧边栏截图（README 用的那张）转成 WebP；分享卡片用 README 头图，缩到 1280×640
    # 只取上半截（标签页 + 四条意见），下面是空白
    Image.open(ROOT / "docs" / "assets" / lang / "side-panel.png").convert("RGB").crop((0, 0, 760, 960)).save(DIST / "assets" / f"side-panel-{lang}.webp", quality=86, method=6)
    Image.open(ROOT / "docs" / "assets" / lang / "banner.png").convert("RGB").resize((1280, 640), Image.LANCZOS).save(DIST / "assets" / f"og-{lang}.jpg", quality=88, optimize=True)
    page = DIST / copy[lang]["path"].lstrip("/") / "index.html"
    page.parent.mkdir(parents=True, exist_ok=True)
    page.write_text(render(lang))

today = date.today().isoformat()
urls = "".join(
    f"""  <url>
    <loc>{ORIGIN}{copy[l]['path']}</loc>
    <lastmod>{today}</lastmod>
    <xhtml:link rel="alternate" hreflang="en" href="{ORIGIN}/"/>
    <xhtml:link rel="alternate" hreflang="zh-CN" href="{ORIGIN}/zh-CN/"/>
  </url>
""" for l in copy["demo"])
(DIST / "sitemap.xml").write_text(f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n{urls}</urlset>\n')
(DIST / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {ORIGIN}/sitemap.xml\n")
(DIST / "CNAME").write_text("redline.are.ink\n")
(DIST / ".nojekyll").write_text("")
print("\n".join(str(p.relative_to(DIST)) for p in sorted(DIST.rglob("*")) if p.is_file()))
