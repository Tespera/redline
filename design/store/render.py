"""Chrome 应用商店素材：把 shot.html 按语言渲染成 1280×800 截图（商店要求 1280×800 或 640×400，最多 5 张）。
先跑 design/promo 的 capture.py + render.py 生成 docs/assets，本脚本只做排版。
产物在 design/store/out/（不进仓库，上传商店后台用）：<语言>/1-3.png 截图、tile-440x280.png 小型宣传图块。
"""
import re
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
README = {"en": REPO / "README.md", "zh-CN": REPO / "README.zh-CN.md"}


def sheet(lang):
    """README 里真实的修改意见示例，取标题到第 2 处为止，截图路径缩短。"""
    md = re.search(r"```markdown\n(.*?)```", README[lang].read_text(), re.S).group(1)
    md = md.split("\n### 3.")[0].strip()
    md = re.sub(r"/Users/you/\.redline/shots/\S*/(\S+)", r"~/.redline/shots/…/\1", md)
    return re.sub(r"\n\n(?!#)", "\n", md)  # 截图里空间有限：只在标题前留空行


with sync_playwright() as p:
    b = p.chromium.launch()
    for lang in README:
        out = HERE / "out" / lang
        out.mkdir(parents=True, exist_ok=True)
        for n in (1, 2, 3):
            pg = b.new_page(viewport={"width": 1280, "height": 800})
            pg.goto((HERE / "shot.html").as_uri() + f"?lang={lang}&n={n}")
            if n == 3:
                pg.evaluate("(md) => window.fillSheet(md)", sheet(lang))
            pg.wait_for_load_state("networkidle")
            path = out / f"{n}.png"
            pg.screenshot(path=str(path))
            Image.open(path).convert("RGB").save(path)  # 商店不收带透明通道的图
            pg.close()
            print(path, Image.open(path).size)
    # 小型宣传图块只能有一张（不分语言），用英文
    pg = b.new_page(viewport={"width": 440, "height": 280})
    pg.goto((HERE / "tile.html").as_uri())
    pg.wait_for_load_state("networkidle")
    tile = HERE / "out" / "tile-440x280.png"
    pg.screenshot(path=str(tile))
    Image.open(tile).convert("RGB").save(tile)
    print(tile, Image.open(tile).size)
    b.close()
