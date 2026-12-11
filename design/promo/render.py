"""宣传素材第二步：把 banner.html 渲染成 PNG，并把真实截图整理成 README 配图。先运行 capture.py。

产物（进仓库）：
- docs/assets/banner.png          README 头图，1280×640 的 2 倍图
- docs/assets/social-preview.png  GitHub 社交预览图，1280×640，须小于 1 MB（仓库 Settings 里手动上传）
- docs/assets/annotate.png / side-panel.png  README 里的界面截图
"""
import shutil
import subprocess
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
SHOTS = HERE / ".shots"
OUT = HERE.parent.parent / "docs" / "assets"
OUT.mkdir(parents=True, exist_ok=True)


def squeeze(path):
    """有 pngquant 就有损压一遍（截图类图片肉眼无差别，体积约减半），没有就保持原样。"""
    if shutil.which("pngquant"):
        subprocess.run(["pngquant", "--force", "--skip-if-larger", "--quality=80-95", "--ext", ".png", str(path)], check=False)


with sync_playwright() as p:
    b = p.chromium.launch()
    for name, scale in (("banner.png", 2), ("social-preview.png", 1)):
        pg = b.new_page(viewport={"width": 1280, "height": 640}, device_scale_factor=scale)
        pg.goto((HERE / "banner.html").as_uri())
        pg.wait_for_load_state("networkidle")
        pg.screenshot(path=str(OUT / name))
        pg.close()
    b.close()

# 界面截图：原图是 2 倍图（2880 宽），README 里 1440 宽足够清晰
Image.open(SHOTS / "popover.png").resize((1440, 860), Image.LANCZOS).save(OUT / "annotate.png")
shutil.copy(SHOTS / "side-panel.png", OUT / "side-panel.png")

for f in ("banner.png", "social-preview.png", "annotate.png", "side-panel.png"):
    squeeze(OUT / f)
    print(f, f"{(OUT / f).stat().st_size / 1024:.0f} KB", Image.open(OUT / f).size)
