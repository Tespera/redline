"""宣传素材第二步：把 banner.html 按语言渲染成 PNG，并把真实截图整理成 README 配图。先运行 capture.py。

产物（进仓库）：
- docs/assets/<语言>/banner.png      README 头图，1280×640 的 2 倍图；英文 README 用 en，中文 README 用 zh-CN
- docs/assets/<语言>/annotate.png    README 里的批注截图
- docs/assets/<语言>/side-panel.png  README 里的侧边栏截图
- docs/assets/social-preview.png     GitHub 社交预览图（只能有一张，用英文版），1280×640，须小于 1 MB，
                                     在仓库 Settings 里手动上传
"""
import re
import shutil
import subprocess
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
SHOTS = HERE / ".shots"
ASSETS = HERE.parent.parent / "docs" / "assets"
LANGS = ("en", "zh-CN")


def squeeze(path):
    """有 pngquant 就有损压一遍（截图类图片肉眼无差别，体积约减半），没有就保持原样。"""
    if shutil.which("pngquant"):
        subprocess.run(["pngquant", "--force", "--skip-if-larger", "--quality=80-95", "--ext", ".png", str(path)], check=False)


def excerpt(sheet):
    """头图右下角的摘录：真实修改意见里的第 2 处（徽标那一条），去掉元素选择器和尺寸两行，截图路径缩短。"""
    count = len(re.findall(r"^### \d+\. ", sheet, re.M))
    block = re.search(r"^### 2\. .*?(?=^### |\Z)", sheet, re.M | re.S).group(0).strip().splitlines()
    out = []
    for line in block:
        if not line.strip():
            continue
        if re.match(r"^- (元素|尺寸|Element|Size)", line):
            continue
        line = re.sub(r"/\S*/shots/\S*/(\S+)$", r"~/.redline/shots/…/\1", line)  # capture.py 用的是临时目录，统一写成默认位置
        # rgb(…) 写成十六进制，摘录更短；值不变
        line = re.sub(r"rgb\((\d+), (\d+), (\d+)\)", lambda m: "#%02x%02x%02x" % tuple(int(x) for x in m.groups()), line)
        out.append(line)
    return {"count": count, "excerpt": "\n".join(out)}


with sync_playwright() as p:
    b = p.chromium.launch()
    for lang in LANGS:
        out = ASSETS / lang
        out.mkdir(parents=True, exist_ok=True)
        data = excerpt((SHOTS / lang / "sheet.md").read_text())
        targets = [("banner.png", 2, out)] + ([("social-preview.png", 1, ASSETS)] if lang == "en" else [])
        for name, scale, folder in targets:
            pg = b.new_page(viewport={"width": 1280, "height": 640}, device_scale_factor=scale)
            pg.goto((HERE / "banner.html").as_uri() + f"?lang={lang}")
            pg.evaluate("(d) => window.fill(d)", data)
            pg.wait_for_load_state("networkidle")
            pg.screenshot(path=str(folder / name))
            pg.close()
        # 界面截图：原图是 2 倍图（2880 宽），README 里 1440 宽足够清晰
        Image.open(SHOTS / lang / "popover.png").resize((1440, 860), Image.LANCZOS).save(out / "annotate.png")
        shutil.copy(SHOTS / lang / "side-panel.png", out / "side-panel.png")
    b.close()

for f in [ASSETS / lang / n for lang in LANGS for n in ("banner.png", "annotate.png", "side-panel.png")] + [ASSETS / "social-preview.png"]:
    squeeze(f)
    print(f.relative_to(ASSETS), f"{f.stat().st_size / 1024:.0f} KB", Image.open(f).size)
