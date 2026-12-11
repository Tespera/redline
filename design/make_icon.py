"""生成「圈点」图标：朱砂底 + 一笔画成的圆（落笔、行笔、收笔有轻重）+ 一个墨点。

用法：python3 design/make_icon.py [变体]  → design/icon.svg（48/128 用）与 design/icon-small.svg（16/32 用的简化版）
变体：outer（点在缺口外，默认）/ inner（点在圈内）
"""
import math
import sys
from pathlib import Path

HERE = Path(__file__).parent
VARIANT = sys.argv[1] if len(sys.argv) > 1 else "outer"
CX, CY, R = (58, 66, 33) if VARIANT == "outer" else (64, 64, 35)
HEAD, SWEEP = -48, -318          # 从右上方落笔，逆时针（角度递减）绕一圈，缺口留在右侧
W_MAX, W_MIN = 17.0, 3.2


def width(u):
    # 落笔饱满 → 过顶部略提 → 左下最重 → 沿右侧收成细尾
    keys = [(0.0, 0.80), (0.18, 0.66), (0.52, 1.0), (0.78, 0.62), (1.0, W_MIN / W_MAX)]
    for (u0, w0), (u1, w1) in zip(keys, keys[1:]):
        if u <= u1:
            t = (u - u0) / (u1 - u0)
            t = t * t * (3 - 2 * t)  # 平滑过渡
            return W_MAX * (w0 + (w1 - w0) * t)
    return W_MIN


def point(theta_deg, radius):
    a = math.radians(theta_deg)
    x, y = radius * math.cos(a) * 1.03, radius * math.sin(a) * 0.97  # 手画的圆略扁
    tilt = math.radians(-8)
    return CX + x * math.cos(tilt) - y * math.sin(tilt), CY + x * math.sin(tilt) + y * math.cos(tilt)


def radius_at(u):
    return R + 1.0 * math.sin(u * math.pi * 2.2) - 1.2 * u  # 手腕力度造成的半径起伏，收笔略向内


def brush_path(n=220):
    outer, inner = [], []
    for i in range(n + 1):
        u = i / n
        th, w, r = HEAD + SWEEP * u, width(u) / 2, radius_at(u)
        outer.append(point(th, r + w))
        inner.append(point(th, r - w))

    def cap(a_pt, b_pt, bulge_dir, steps=14):
        # 以两点连线为直径画半圆收口，bulge_dir 指向笔画外侧
        mx, my = (a_pt[0] + b_pt[0]) / 2, (a_pt[1] + b_pt[1]) / 2
        rad = math.dist(a_pt, b_pt) / 2
        a0 = math.atan2(a_pt[1] - my, a_pt[0] - mx)
        pts = []
        for k in range(1, steps):
            a = a0 + bulge_dir * math.pi * k / steps
            pts.append((mx + rad * math.cos(a), my + rad * math.sin(a)))
        return pts

    pts = outer + cap(outer[-1], inner[-1], -1) + inner[::-1] + cap(inner[0], outer[0], -1)
    return "M" + " L".join(f"{x:.2f} {y:.2f}" for x, y in pts) + " Z"


def dot_center():
    if VARIANT == "inner":
        return CX + 3, CY + 2
    a = math.radians(HEAD / 2 - 2)  # 缺口正中，向外
    return CX + (R + 21) * math.cos(a), CY + (R + 21) * math.sin(a)


BG = '''<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#f05a3c"/><stop offset="1" stop-color="#cf2f1b"/></linearGradient></defs>
  <rect x="4" y="4" width="120" height="120" rx="28" fill="url(#bg)"/>'''
dx, dy = dot_center()
big = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  {BG}
  <path d="{brush_path()}" fill="#fff"/>
  <ellipse cx="{dx:.2f}" cy="{dy:.2f}" rx="9.4" ry="8.4" transform="rotate(-35 {dx:.2f} {dy:.2f})" fill="#fff"/>
</svg>
'''
# 16/32 像素：轻重变化会糊成锯齿，改用等宽粗笔画，点放大
s0, s1 = point(HEAD, R), point(HEAD + SWEEP, R)
small = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  {BG}
  <path d="M{s0[0]:.2f} {s0[1]:.2f} A{R} {R} 0 1 0 {s1[0]:.2f} {s1[1]:.2f}" fill="none" stroke="#fff" stroke-width="17" stroke-linecap="round"/>
  <circle cx="{dx:.2f}" cy="{dy:.2f}" r="{11.5 if VARIANT == 'outer' else 12}" fill="#fff"/>
</svg>
'''
(HERE / "icon.svg").write_text(big)
(HERE / "icon-small.svg").write_text(small)
print("ok", VARIANT)
