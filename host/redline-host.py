"""Redline 本地助手：浏览器扩展经原生消息（Native Messaging）调用它，把截图和每轮修改意见写进 ~/.redline/。

扩展自己只能往「下载」目录写文件，所以落盘交给这里。只用 Python 标准库。

协议：浏览器按「4 字节本机字节序长度 + UTF-8 JSON」收发；每条请求 {"op": ..., ...}，
回复 {"ok": true, ...} 或 {"ok": false, "code": "...", "error": "..."}。
code 是错误代号（unknown_op、bad_config、bad_id、bad_format、round_missing），扩展按界面语言显示；error 是英文说明，没有代号时扩展原样显示。

目录（可用环境变量 REDLINE_HOME 改根目录，测试用）：
  shots/<YYYY-MM-DD>/<HHMMSS>-<id>.webp  截图（也可能是 .png），默认保留 7 天
  rounds/<YYYY-MM-DD-HHMMSS>.md          每轮修改意见，默认保留 90 天
  rounds/<YYYY-MM-DD-HHMMSS>.json        这一轮的摘要 {count, first, pages, shots}，由扩展随修改意见一起传来；
                                         历史列表和清理截图都读它，不用从 Markdown 里按某种语言的字样去认
  config.json                            {"shot_days": 7, "round_days": 90}，没有就用默认值
"""
import base64
import datetime
import json
import os
import re
import struct
import sys
import time
from pathlib import Path

VERSION = "0.3.0"
ROOT = Path(os.environ.get("REDLINE_HOME") or Path.home() / ".redline").expanduser()
SHOTS = ROOT / "shots"
ROUNDS = ROOT / "rounds"
DEFAULTS = {"shot_days": 7, "round_days": 90}
PRUNE_EVERY = 3600  # 秒；每次调用都可能触发清理，用标记文件限频

ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
ROUND_RE = re.compile(r"^\d{4}-\d{2}-\d{2}-\d{6}$")
# 没有摘要的早先记录：从「- 截图：/…」「- Screenshot: /…」这类行里取截图路径，不认具体字样（标签部分不含 /）
SHOT_LINE = re.compile(r"^- [^/\n]*?(/.+\.(?:png|webp))$", re.M)
SHOT_EXT = (".png", ".webp")


class HostError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def system_tz():
    """macOS 系统设置里的时区。

    不用 TZ 环境变量：浏览器可能是从设置了别的 TZ 的进程里启动的（如 Claude 会话），
    继承下来的时区和用户实际所在地不一致，文件名和修改意见里的时间会错。
    """
    try:
        name = os.readlink("/etc/localtime").split("zoneinfo/", 1)[1]
        from zoneinfo import ZoneInfo
        return name, ZoneInfo(name)
    except Exception:
        return None, None


def local_now(ms=None):
    _, tz = system_tz()
    ts = (ms / 1000) if ms else time.time()
    return datetime.datetime.fromtimestamp(ts, tz) if tz else datetime.datetime.fromtimestamp(ts)


def config():
    try:
        user = json.loads((ROOT / "config.json").read_text("utf-8"))
    except (OSError, ValueError):
        user = {}
    out = dict(DEFAULTS)
    for k in DEFAULTS:
        v = user.get(k)
        if isinstance(v, (int, float)) and v > 0:
            out[k] = v
    return out


def inside(path, base):
    try:
        Path(path).resolve().relative_to(base.resolve())
        return True
    except ValueError:
        return False


def op_hello(_req):
    cfg = config()
    return {"version": VERSION, "root": str(ROOT), "system_tz": system_tz()[0], **cfg}


def op_set_config(req):
    try:
        cfg = json.loads((ROOT / "config.json").read_text("utf-8"))
    except (OSError, ValueError):
        cfg = {}
    for k in DEFAULTS:
        v = req.get(k)
        if v is not None:
            if not isinstance(v, (int, float)) or not 1 <= v <= 3650:
                raise HostError("bad_config", f"invalid value for {k}")
            cfg[k] = v
    ROOT.mkdir(parents=True, exist_ok=True)
    (ROOT / "config.json").write_text(json.dumps(cfg, ensure_ascii=False, indent=2), "utf-8")
    prune(force=True)
    return config()


def op_save_shot(req):
    sid = str(req.get("id", ""))
    if not ID_RE.match(sid):
        raise HostError("bad_id", "invalid screenshot id")
    data = str(req.get("data", ""))
    if data.startswith("data:"):
        data = data.split(",", 1)[1]
    raw = base64.b64decode(data, validate=True)
    if raw.startswith(b"\x89PNG"):
        ext = ".png"
    elif raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        ext = ".webp"
    else:
        raise HostError("bad_format", "only PNG and WebP are accepted")
    at = local_now(req.get("taken_at"))
    folder = SHOTS / at.strftime("%Y-%m-%d")
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{at.strftime('%H%M%S')}-{sid}{ext}"
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(raw)
    tmp.replace(path)
    return {"path": str(path)}


def op_delete_shots(req):
    removed = 0
    for p in req.get("paths") or []:
        p = Path(str(p))
        if p.suffix in SHOT_EXT and inside(p, SHOTS) and p.is_file():
            p.unlink()
            removed += 1
    return {"removed": removed}


def op_save_round(req):
    rid = str(req.get("id", ""))
    if not ROUND_RE.match(rid):
        raise HostError("bad_id", "invalid round id")
    ROUNDS.mkdir(parents=True, exist_ok=True)
    path = ROUNDS / f"{rid}.md"
    write_atomic(path, str(req.get("markdown", "")))
    meta = req.get("meta")
    if isinstance(meta, dict):
        clean = {
            "count": meta.get("count") if isinstance(meta.get("count"), int) else None,
            "first": str(meta.get("first") or "")[:500],
            "pages": [str(u) for u in meta.get("pages") or []][:50],
            "shots": [str(x) for x in meta.get("shots") or []][:500],
        }
        write_atomic(path.with_suffix(".json"), json.dumps(clean, ensure_ascii=False))
    return {"path": str(path)}


def write_atomic(path, text):
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, "utf-8")
    tmp.replace(path)


def round_meta(path):
    try:
        meta = json.loads(path.with_suffix(".json").read_text("utf-8"))
        return meta if isinstance(meta, dict) else None
    except (OSError, ValueError):
        return None


def round_shots(path, text=None):
    meta = round_meta(path)
    if meta is not None:
        return [str(x) for x in meta.get("shots") or []]
    return SHOT_LINE.findall(text if text is not None else path.read_text("utf-8"))


def round_summary(path):
    meta = round_meta(path)
    if meta is not None:
        count, first, urls = meta.get("count"), meta.get("first") or "", meta.get("pages") or []
    else:
        # 早先没有摘要的记录：按中文或英文修改意见的格式去认
        text = path.read_text("utf-8")
        m = re.search(r"^# .*?（(\d+) 处）", text, re.M) or re.search(r"^# UI feedback \((\d+) notes?\)", text, re.M)
        f = (re.search(r"^\*\*修改意见\*\*：(.+)$", text, re.M) or re.search(r"^\*\*Feedback\*\*: (.+)$", text, re.M)
             or re.search(r"^### 1\. (.+)$", text, re.M))
        count, first = (int(m.group(1)) if m else None), (f.group(1) if f else "")
        urls = re.findall(r"^((?:https?|file)://\S+)$", text, re.M) or [u.split(" — ")[-1] for u in re.findall(r"^## 页面：(.+)$", text, re.M)]
    return {
        "id": path.stem,
        "path": str(path),
        "count": count,
        "first": first,
        "pages": urls,
        "mtime": int(path.stat().st_mtime * 1000),
    }


def op_list_rounds(req):
    limit = int(req.get("limit") or 50)
    if not ROUNDS.is_dir():
        return {"rounds": []}
    files = sorted((p for p in ROUNDS.glob("*.md") if ROUND_RE.match(p.stem)), key=lambda p: p.stem, reverse=True)
    return {"rounds": [round_summary(p) for p in files[:limit]]}


def op_read_round(req):
    rid = str(req.get("id", ""))
    if not ROUND_RE.match(rid):
        raise HostError("bad_id", "invalid round id")
    path = ROUNDS / f"{rid}.md"
    if not path.is_file():
        raise HostError("round_missing", "this round no longer exists")
    text = path.read_text("utf-8")
    shots = round_shots(path, text)
    missing = sum(1 for s in shots if not Path(s).is_file())
    return {"id": rid, "path": str(path), "markdown": text, "shots": len(shots), "missing": missing}


def remove_empty_shot_dirs():
    if SHOTS.is_dir():
        for d in SHOTS.iterdir():
            if d.is_dir():
                try:
                    d.rmdir()  # 只删空的日期文件夹
                except OSError:
                    pass


def op_clear_rounds(req):
    """清空历史：删掉 keep 以外的轮次记录，连同只被这些记录引用的截图。
    keep 里一般是当前这一轮，它的记录和截图都要留着。"""
    keep = {str(x) for x in req.get("keep") or [] if x}
    if not ROUNDS.is_dir():
        return {"rounds": 0, "shots": 0}
    files = [p for p in ROUNDS.glob("*.md") if ROUND_RE.match(p.stem)]
    kept_shots = set()
    for p in files:
        if p.stem in keep:
            kept_shots.update(round_shots(p))
    rounds = shots = 0
    for p in files:
        if p.stem in keep:
            continue
        for s in round_shots(p):
            sp = Path(s)
            if s not in kept_shots and sp.suffix in SHOT_EXT and inside(sp, SHOTS) and sp.is_file():
                sp.unlink()
                shots += 1
        p.unlink()
        p.with_suffix(".json").unlink(missing_ok=True)
        rounds += 1
    remove_empty_shot_dirs()
    return {"rounds": rounds, "shots": shots}


def prune(force=False):
    marker = ROOT / ".pruned"
    now = time.time()
    if not force and marker.exists() and now - marker.stat().st_mtime < PRUNE_EVERY:
        return
    cfg = config()
    for base, patterns, days in ((SHOTS, ("*/*.png", "*/*.webp"), cfg["shot_days"]), (ROUNDS, ("*.md", "*.json"), cfg["round_days"])):
        if not base.is_dir():
            continue
        cutoff = now - days * 86400
        for p in (q for pat in patterns for q in base.glob(pat)):
            try:
                if p.stat().st_mtime < cutoff:
                    p.unlink()
            except OSError:
                pass
    remove_empty_shot_dirs()
    ROOT.mkdir(parents=True, exist_ok=True)
    marker.touch()


def op_prune(_req):
    prune(force=True)
    return {}


OPS = {
    "hello": op_hello,
    "set_config": op_set_config,
    "save_shot": op_save_shot,
    "delete_shots": op_delete_shots,
    "save_round": op_save_round,
    "list_rounds": op_list_rounds,
    "read_round": op_read_round,
    "clear_rounds": op_clear_rounds,
    "prune": op_prune,
}


def read_message():
    head = sys.stdin.buffer.read(4)
    if len(head) < 4:
        return None
    (size,) = struct.unpack("=I", head)
    return json.loads(sys.stdin.buffer.read(size).decode("utf-8"))


def send_message(obj):
    body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("=I", len(body)))
    sys.stdout.buffer.write(body)
    sys.stdout.buffer.flush()


def handle(req):
    fn = OPS.get(req.get("op"))
    if not fn:
        return {"ok": False, "code": "unknown_op", "error": f"unknown op: {req.get('op')}"}
    try:
        out = fn(req)
    except HostError as e:
        return {"ok": False, "code": e.code, "error": str(e)}
    except Exception as e:  # 意料之外的错误原样回给扩展显示，不让进程崩掉
        return {"ok": False, "error": str(e) or type(e).__name__}
    try:
        prune()
    except OSError:
        pass
    return {"ok": True, **out}


def main():
    while True:
        req = read_message()
        if req is None:
            return
        send_message(handle(req))


if __name__ == "__main__":
    main()
