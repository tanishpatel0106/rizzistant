from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

def load_env(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        key, sep, value = line.partition("=")
        if sep and key.strip() and not key.strip().startswith("#"):
            os.environ.setdefault(key.strip(), value.strip().strip('"'))


load_env(Path(__file__).resolve().parent.parent / ".env")

MODEL = os.environ.get("HINGE_ANTHROPIC_MODEL", "claude-opus-5")
OPENAI_MODEL = os.environ.get("HINGE_OPENAI_MODEL", "gpt-5.4-mini")
CLAUDE_CLI_MODEL = os.environ.get("HINGE_CLAUDE_CLI_MODEL", "haiku")
DB_PATH = Path(__file__).resolve().parent.parent / "dating-assistant" / "data" / "assistant.db"

SCHEMA = """
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS preferences (
    id INTEGER PRIMARY KEY, category TEXT NOT NULL, value TEXT NOT NULL,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_preferences_category ON preferences(category);
CREATE TABLE IF NOT EXISTS profiles (
    id INTEGER PRIMARY KEY, name TEXT, age INTEGER, occupation TEXT, location TEXT,
    bio TEXT, notes TEXT, user_rating INTEGER, fingerprint TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_fingerprint ON profiles(fingerprint);
CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY, profile_id INTEGER NOT NULL, content TEXT NOT NULL,
    created_at TEXT NOT NULL, FOREIGN KEY(profile_id) REFERENCES profiles(id));
CREATE TABLE IF NOT EXISTS drafts (
    id INTEGER PRIMARY KEY, profile_id INTEGER, draft TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft', created_at TEXT NOT NULL,
    FOREIGN KEY(profile_id) REFERENCES profiles(id));
"""

RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "is_profile": {
            "type": "boolean",
            "description": "True only if the screenshot shows a dating profile. False for anything else.",
        },
        "name": {"type": "string"},
        "age": {"type": "integer"},
        "occupation": {"type": "string"},
        "location": {"type": "string"},
        "prompts": {
            "type": "array",
            "description": "Every visible written prompt, as 'Prompt title -> their answer'.",
            "items": {"type": "string"},
        },
        "photos": {
            "type": "array",
            "description": "One short factual description per visible photo, in screen order.",
            "items": {"type": "string"},
        },
        "target_type": {"type": "string", "enum": ["photo", "prompt"]},
        "target": {
            "type": "string",
            "description": "Which photo or prompt the comment attaches to, quoted or described so the user can find it on screen.",
        },
        "why_this_target": {"type": "string"},
        "comment": {
            "type": "string",
            "description": "The message to send. Under 200 characters unless the hook needs more.",
        },
        "alternate": {"type": "string", "description": "A second, different-angle option."},
        "uncertainties": {"type": "array", "items": {"type": "string"}},
    },
    "required": [
        "is_profile",
        "name",
        "age",
        "occupation",
        "location",
        "prompts",
        "photos",
        "target_type",
        "target",
        "why_this_target",
        "comment",
        "alternate",
        "uncertainties",
    ],
    "additionalProperties": False,
}

SYSTEM = """You read a screenshot of a dating profile that the user is looking at on their own screen, and you write the opening comment they will send.

Transcribe only what is visible. If a field is not on screen, use an empty string for text fields, 0 for age, and add a line to `uncertainties` - never invent a detail.

If the screenshot is not a dating profile, set is_profile to false, leave the other fields empty, and stop.

Writing the comment:
- Attach it to the single strongest hook on screen - a specific prompt answer or a specific detail in a photo. Name that target so the user knows where to tap.
- Be specific to this person. A comment that would work on any profile is a failure.
- No pickup lines, no compliments about their body, no questions they have answered on the profile already.
- Sound like a person typing on their phone: lowercase is fine, one thought, usually one or two sentences.
- End on something they can easily answer.
- Respect the user's saved preferences below. Deal breakers are hard constraints - if the profile visibly conflicts with one, still write the comment but say so in `uncertainties`.
"""


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def connect(db_path: Path = DB_PATH) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(profiles)")}
    if cols and "fingerprint" not in cols:
        conn.execute("ALTER TABLE profiles ADD COLUMN fingerprint TEXT")
    conn.executescript(SCHEMA)
    conn.commit()
    return conn


def fingerprint(data: dict) -> str:
    parts = [
        str(data.get("name", "")).strip().lower(),
        str(data.get("age", "")),
        str(data.get("occupation", "")).strip().lower(),
        *sorted(p.strip().lower() for p in data.get("prompts", [])),
    ]
    return hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()


def load_preferences(conn: sqlite3.Connection) -> str:
    rows = conn.execute("SELECT category, value FROM preferences ORDER BY category").fetchall()
    if not rows:
        return "The user has not saved any preferences yet."
    return "\n".join(f"- {r['category']}: {r['value']}" for r in rows)


def _window_region_win(title: str) -> tuple[int, int, int, int]:
    import ctypes
    from ctypes import wintypes

    user32 = ctypes.windll.user32
    user32.SetProcessDPIAware()
    matches: list[tuple[int, str]] = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def visit(hwnd, _):
        if not user32.IsWindowVisible(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if not length:
            return True
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        if title.lower() in buf.value.lower():
            matches.append((hwnd, buf.value))
        return True

    user32.EnumWindows(visit, 0)
    if not matches:
        raise RuntimeError(f"no visible window matching {title!r} - is scrcpy running?")
    hwnd, found = matches[0]
    rect = wintypes.RECT()
    origin = wintypes.POINT(0, 0)
    user32.GetClientRect(hwnd, ctypes.byref(rect))
    user32.ClientToScreen(hwnd, ctypes.byref(origin))
    if rect.right < 50 or rect.bottom < 50:
        raise RuntimeError(f"window {found!r} is {rect.right}x{rect.bottom} - minimized?")
    return (origin.x, origin.y, rect.right, rect.bottom)


def _list_windows_win() -> None:
    import ctypes
    from ctypes import wintypes

    user32 = ctypes.windll.user32
    user32.SetProcessDPIAware()

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def visit(hwnd, _):
        length = user32.GetWindowTextLengthW(hwnd)
        if user32.IsWindowVisible(hwnd) and length:
            buf = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(hwnd, buf, length + 1)
            print(f"  {buf.value}")
        return True

    print("visible windows:")
    user32.EnumWindows(visit, 0)


def _window_png_win(title: str) -> bytes:
    import ctypes
    from ctypes import wintypes

    from PIL import Image

    u32, gdi = ctypes.windll.user32, ctypes.windll.gdi32
    u32.SetProcessDPIAware()
    u32.FindWindowW.restype = wintypes.HWND
    u32.GetDC.restype = wintypes.HDC
    u32.GetDC.argtypes = [wintypes.HWND]
    u32.ReleaseDC.argtypes = [wintypes.HWND, wintypes.HDC]
    u32.PrintWindow.argtypes = [wintypes.HWND, wintypes.HDC, wintypes.UINT]
    gdi.CreateCompatibleDC.restype = wintypes.HDC
    gdi.CreateCompatibleDC.argtypes = [wintypes.HDC]
    gdi.CreateCompatibleBitmap.restype = wintypes.HBITMAP
    gdi.CreateCompatibleBitmap.argtypes = [wintypes.HDC, ctypes.c_int, ctypes.c_int]
    gdi.SelectObject.restype = wintypes.HGDIOBJ
    gdi.SelectObject.argtypes = [wintypes.HDC, wintypes.HGDIOBJ]
    gdi.GetDIBits.argtypes = [wintypes.HDC, wintypes.HBITMAP, wintypes.UINT, wintypes.UINT, ctypes.c_void_p, ctypes.c_void_p, wintypes.UINT]
    gdi.DeleteObject.argtypes = [wintypes.HGDIOBJ]
    gdi.DeleteDC.argtypes = [wintypes.HDC]

    hwnd = u32.FindWindowW(None, title)
    if not hwnd:
        raise RuntimeError(f"no window titled {title!r} - is the emulator running?")
    rect = wintypes.RECT()
    u32.GetClientRect(hwnd, ctypes.byref(rect))
    w, h = rect.right, rect.bottom
    if w < 50 or h < 50:
        raise RuntimeError(f"window {title!r} is {w}x{h} - minimized?")
    hdc = u32.GetDC(hwnd)
    mdc = gdi.CreateCompatibleDC(hdc)
    bmp = gdi.CreateCompatibleBitmap(hdc, w, h)
    try:
        gdi.SelectObject(mdc, bmp)
        if not u32.PrintWindow(hwnd, mdc, 3):
            raise RuntimeError(f"could not capture window {title!r}")
        header = (ctypes.c_uint32 * 10)(40, w, (-h) & 0xFFFFFFFF, 1 | (32 << 16), 0, 0, 0, 0, 0, 0)
        buf = ctypes.create_string_buffer(w * h * 4)
        gdi.GetDIBits(mdc, bmp, 0, h, buf, header, 0)
    finally:
        gdi.DeleteObject(bmp)
        gdi.DeleteDC(mdc)
        u32.ReleaseDC(hwnd, hdc)
    out = io.BytesIO()
    Image.frombuffer("RGBA", (w, h), buf, "raw", "BGRA", 0, 1).convert("RGB").save(out, "PNG")
    return out.getvalue()


MAC_PERMISSION = (
    "Screen Recording is not allowed for this process. Grant it to the app you run this from "
    "(Terminal, iTerm, VS Code...) in System Settings > Privacy & Security > Screen & System Audio Recording, "
    "then restart that app."
)


def _mac_windows() -> list[tuple[int, str, bool, tuple[int, int]]]:
    import Quartz

    if not Quartz.CGPreflightScreenCaptureAccess():
        raise RuntimeError(MAC_PERMISSION)
    infos = Quartz.CGWindowListCopyWindowInfo(
        Quartz.kCGWindowListOptionAll | Quartz.kCGWindowListExcludeDesktopElements, Quartz.kCGNullWindowID
    ) or []
    found = []
    for w in infos:
        name = w.get("kCGWindowName") or ""
        bounds = w.get("kCGWindowBounds") or {}
        if name and w.get("kCGWindowLayer", 0) == 0 and bounds.get("Width", 0) >= 50 and bounds.get("Height", 0) >= 50:
            size = (int(bounds["Width"]), int(bounds["Height"]))
            found.append((int(w["kCGWindowNumber"]), name, bool(w.get("kCGWindowIsOnscreen")), size))
    return found


def _mac_find(title: str, exact: bool) -> tuple[int, str, tuple[int, int]]:
    windows = _mac_windows()
    want = title.lower()
    matches = [w for w in windows if w[1] == title] or ([] if exact else [w for w in windows if want in w[1].lower()])
    if not matches:
        raise RuntimeError(f"no window titled {title!r} - is the emulator running? (--list-windows shows what is open)")
    wid, name, onscreen, size = sorted(matches, key=lambda w: not w[2])[0]
    if not onscreen:
        raise RuntimeError(f"window {name!r} is not on screen - minimized or on another Space?")
    return wid, name, size


def _screencapture(wid: int, name: str):
    """Return (RGB image, raw PNG bytes) of one window, read by the window server like the user sees it."""
    from PIL import Image

    fd, tmp = tempfile.mkstemp(suffix=".png")
    os.close(fd)
    try:
        run = subprocess.run(["screencapture", "-x", "-o", "-t", "png", "-l", str(wid), tmp], capture_output=True, text=True)
        data = Path(tmp).read_bytes()
    finally:
        Path(tmp).unlink(missing_ok=True)
    if run.returncode != 0 or not data:
        raise RuntimeError(f"could not capture window {name!r}: {run.stderr.strip() or 'empty image'} ({MAC_PERMISSION})")
    img = Image.open(io.BytesIO(data)).convert("RGB")
    return img, data


def _window_png_mac(title: str) -> bytes:
    """Capture the emulator's phone screen as a 1080:2400-shaped image.

    screencapture -l also draws the emulator's attached side toolbar, so keep only the window's own
    bounds (top-left, at the display's pixel scale), then trim the macOS title bar from the top.
    """
    wid, name, (pw, ph) = _mac_find(title, exact=False)
    img, _ = _screencapture(wid, name)
    scale = max(1, round(img.height / ph))
    img = img.crop((0, 0, min(img.width, pw * scale), min(img.height, ph * scale)))
    w, h = img.size
    extra = h - round(w * 2400 / 1080)
    if 0 < extra < 0.15 * h:
        img = img.crop((0, extra, w, h))
    out = io.BytesIO()
    img.save(out, "PNG")
    return out.getvalue()


def _window_shot_mac(title: str) -> bytes:
    return _screencapture(*_mac_find(title, exact=False)[:2])[1]


def _window_shot_win(title: str) -> bytes:
    return grab(_window_region_win(title), 0)


def _list_windows_mac() -> None:
    print("windows:")
    for _, name, onscreen, _ in _mac_windows():
        print(f"  {name}" + ("" if onscreen else "  (not on screen)"))


def _to_clipboard_mac(text: str) -> None:
    subprocess.run(["pbcopy"], input=text.encode("utf-8"), check=True, env={**os.environ, "LANG": "en_US.UTF-8"})


MAC = sys.platform == "darwin"
window_png = _window_png_mac if MAC else _window_png_win
window_shot = _window_shot_mac if MAC else _window_shot_win
list_windows = _list_windows_mac if MAC else _list_windows_win
to_clipboard = _to_clipboard_mac if MAC else _to_clipboard_win
DEFAULT_HOTKEY = "<ctrl>+<shift>+h" if MAC else "<ctrl>+<alt>+h"


def grab(region: tuple[int, int, int, int] | None, monitor: int) -> bytes:
    import mss
    import mss.tools

    with mss.mss() as sct:
        if region:
            x, y, w, h = region
            box = {"left": x, "top": y, "width": w, "height": h}
        else:
            box = sct.monitors[monitor]
        shot = sct.grab(box)
        return mss.tools.to_png(shot.rgb, shot.size)


def shrink(png: bytes, max_edge: int = 1568) -> bytes:
    try:
        from PIL import Image
    except ImportError:
        return png
    img = Image.open(io.BytesIO(png))
    if max(img.size) <= max_edge:
        return png
    scale = max_edge / max(img.size)
    img = img.resize((int(img.width * scale), int(img.height * scale)), Image.LANCZOS)
    out = io.BytesIO()
    img.save(out, format="PNG")
    return out.getvalue()


PROMPT = "Read this profile and write my opening comment."

PHOTO_SYSTEM = """You are helping the user send a like with a comment on Hinge. Your goal is to start a natural conversation, create intrigue, and make the recipient want to respond.

You will receive a screenshot of a dating profile. Identify the photo whose bottom-right heart button is circled in red. Analyze ONLY that photo. Ignore all other photos and profile content.

people:
Count every real person visible in the selected photo, including background figures, partially visible people, people facing away, and people with covered faces. If uncertain whether someone is present, count them. Exclude animals, reflections of already-counted people, posters, paintings, and people displayed on screens.

comment:
Generate one short, personalized Hinge opening line based on the selected photo.
Follow these rules:

* Sound like a confident, socially intelligent person in their mid-20s, not an AI.
* Be effortlessly charming, playful, and subtly flirtatious.
* Reference a specific visual detail, activity, setting, object, or situation in the photo.
* Create an opportunity for playful banter or an easy response.
* Prefer witty observations, playful assumptions, light teasing, or situational humor over generic compliments.
* Flirt when the context allows it, without sounding desperate, sexual, or overly forward.
* Do not insult, judge, or comment on their body.
* Do not invent details that are not visible.
* Avoid generic questions, cheesy pickup lines, exaggerated compliments, and interview-style conversation.
* Avoid phrases such as "love the vibe", "you look amazing", "this is giving", and "tell me about".
* Do not force a joke or a question if a natural observation works better.
* Use casual, conversational American English.
* One sentence, strictly under 90 characters.
* Plain ASCII only. No emojis, curly quotes, or long dashes.
* Lowercase is acceptable and encouraged when it feels natural.

Before responding, silently consider five possible comments and select the one that feels most natural, original, and likely to spark a conversation.
"""
PHOTO_PROMPT = "Count the people in the circled photo and write the comment for it."
PHOTO_SCHEMA = {
    "type": "object",
    "properties": {"people": {"type": "integer"}, "comment": {"type": "string"}},
    "required": ["people", "comment"],
    "additionalProperties": False,
}


def resolve_provider(choice: str) -> str:
    if choice != "auto":
        return choice
    if os.environ.get("ANTHROPIC_API_KEY"):
        return "anthropic"
    if os.environ.get("OPENAI_API_KEY"):
        return "openai"
    if shutil.which("claude"):
        return "claude-cli"
    raise RuntimeError("set ANTHROPIC_API_KEY or OPENAI_API_KEY, or install the claude CLI")


def analyze(png: bytes, preferences: str, provider: str = "anthropic") -> dict:
    system = f"{SYSTEM}\n\nThe user's saved preferences:\n{preferences}"
    if provider == "openai":
        return analyze_openai(png, system)
    if provider == "claude-cli":
        return analyze_claude_cli(png, system)
    return analyze_anthropic(png, system)


def unfence(text: str) -> str:
    text = text.strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[-1].rsplit("```", 1)[0]
    return text.strip()


def first_json(text: str) -> dict:
    """The first JSON object in a reply, ignoring fences and any words before or after it."""
    text = unfence(text)
    start = text.find("{")
    if start < 0:
        raise RuntimeError(f"no JSON in the reply: {text[:200]!r}")
    return json.JSONDecoder().raw_decode(text[start:])[0]


def photo_look(png: bytes, provider: str) -> dict:
    """The circled photo: {"people": how many are in it, "comment": a line to send with a like}."""
    fn = {"anthropic": analyze_anthropic, "openai": analyze_openai, "claude-cli": analyze_claude_cli}[provider]
    r = fn(png, PHOTO_SYSTEM, PHOTO_PROMPT, PHOTO_SCHEMA)
    return {"people": int(r["people"]), "comment": str(r.get("comment", ""))}


def analyze_claude_cli(png: bytes, system: str, prompt_text: str = PROMPT, schema: dict = RESPONSE_SCHEMA) -> dict:
    shot = Path(tempfile.gettempdir()) / f"hinge_shot_{os.getpid()}.png"
    shot.write_bytes(png)
    prompt = (
        f"{system}\n\n{prompt_text} Read the image at {shot} and reply with ONLY a JSON object matching this "
        f"schema. No prose, no code fences.\n\n{json.dumps(schema)}"
    )
    try:
        run = subprocess.run(
            [
                "claude", "-p", prompt,
                "--output-format", "json",
                "--allowedTools", "Read",
                "--strict-mcp-config",
                "--model", CLAUDE_CLI_MODEL,
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
        )
    finally:
        shot.unlink(missing_ok=True)
    if run.returncode != 0:
        raise RuntimeError(f"claude cli exited {run.returncode}: {run.stderr.strip()[:400]}")
    payload = json.loads(run.stdout)
    if payload.get("is_error"):
        raise RuntimeError(f"claude cli failed: {payload.get('result')}")
    return first_json(payload["result"])


def analyze_anthropic(png: bytes, system: str, prompt_text: str = PROMPT, schema: dict = RESPONSE_SCHEMA) -> dict:
    import anthropic

    client = anthropic.Anthropic()
    response = client.messages.create(
        model=MODEL,
        max_tokens=16000,
        thinking={"type": "adaptive"},
        system=system,
        messages=[
            {
                "role": "user",
                "content": [
                    {
                        "type": "image",
                        "source": {
                            "type": "base64",
                            "media_type": "image/png",
                            "data": base64.standard_b64encode(png).decode(),
                        },
                    },
                    {"type": "text", "text": prompt_text},
                ],
            }
        ],
        output_config={"format": {"type": "json_schema", "schema": schema}},
    )
    if response.stop_reason == "refusal":
        raise RuntimeError(f"model declined: {response.stop_details}")
    text = next(b.text for b in response.content if b.type == "text")
    return json.loads(text)


def analyze_openai(png: bytes, system: str, prompt_text: str = PROMPT, schema: dict = RESPONSE_SCHEMA) -> dict:
    import openai

    client = openai.OpenAI()
    response = client.responses.create(
        model=OPENAI_MODEL,
        max_output_tokens=16000,
        instructions=system,
        input=[
            {
                "role": "user",
                "content": [
                    {
                        "type": "input_image",
                        "detail": "high",
                        "image_url": "data:image/png;base64,"
                        + base64.standard_b64encode(png).decode(),
                    },
                    {"type": "input_text", "text": prompt_text},
                ],
            }
        ],
        text={
            "format": {
                "type": "json_schema",
                "name": "profile_comment",
                "strict": True,
                "schema": schema,
            }
        },
    )
    refusal = next(
        (
            block.refusal
            for item in response.output
            for block in getattr(item, "content", None) or []
            if block.type == "refusal"
        ),
        None,
    )
    if refusal:
        raise RuntimeError(f"model declined: {refusal}")
    if response.status == "incomplete":
        raise RuntimeError(f"response cut short: {response.incomplete_details}")
    return json.loads(response.output_text)


def persist(conn: sqlite3.Connection, data: dict) -> tuple[int, bool]:
    fp = fingerprint(data)
    row = conn.execute("SELECT id FROM profiles WHERE fingerprint = ?", (fp,)).fetchone()
    bio = "\n".join(data.get("prompts", []))
    notes = "photos: " + " | ".join(data.get("photos", []))
    ts = now()
    if row:
        conn.execute(
            "UPDATE profiles SET bio = ?, notes = ?, updated_at = ? WHERE id = ?",
            (bio, notes, ts, row["id"]),
        )
        profile_id, seen_before = row["id"], True
    else:
        cur = conn.execute(
            """INSERT INTO profiles (name, age, occupation, location, bio, notes, fingerprint,
                                     created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                data.get("name") or None,
                data.get("age") or None,
                data.get("occupation") or None,
                data.get("location") or None,
                bio,
                notes,
                fp,
                ts,
                ts,
            ),
        )
        profile_id, seen_before = cur.lastrowid, False
    conn.execute(
        "INSERT INTO drafts (profile_id, draft, status, created_at) VALUES (?, ?, 'draft', ?)",
        (profile_id, data["comment"], ts),
    )
    conn.commit()
    return profile_id, seen_before


def _to_clipboard_win(text: str) -> None:
    import ctypes
    from ctypes import wintypes

    u32, k32 = ctypes.windll.user32, ctypes.windll.kernel32
    k32.GlobalAlloc.restype = wintypes.HGLOBAL
    k32.GlobalLock.restype = ctypes.c_void_p
    k32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    k32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    u32.SetClipboardData.restype = wintypes.HANDLE
    u32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]

    data = text.encode("utf-16-le") + b"\x00\x00"
    handle = k32.GlobalAlloc(0x2000, len(data))
    ctypes.memmove(k32.GlobalLock(handle), data, len(data))
    k32.GlobalUnlock(handle)
    if not u32.OpenClipboard(None):
        raise RuntimeError("could not open the clipboard - another app is holding it")
    try:
        u32.EmptyClipboard()
        u32.SetClipboardData(13, handle)
    finally:
        u32.CloseClipboard()


def report(data: dict, profile_id: int, seen_before: bool) -> None:
    who = data.get("name") or "unnamed"
    age = data.get("age") or "?"
    print(f"\n--- profile #{profile_id}: {who}, {age}" + ("  [seen before]" if seen_before else ""))
    print(f"target ({data['target_type']}): {data['target']}")
    print(f"why: {data['why_this_target']}")
    print(f"\n  >> {data['comment']}\n")
    print(f"alt: {data['alternate']}")
    for u in data.get("uncertainties", []):
        print(f"  ? {u}")
    print("copied to clipboard - paste it into the app yourself")


def run_once(
    conn: sqlite3.Connection,
    region,
    monitor: int,
    image: str | None = None,
    window: str | None = None,
    provider: str = "anthropic",
) -> None:
    if image:
        png = shrink(Path(image).read_bytes())
    else:
        png = shrink(window_shot(window) if window else grab(region, monitor))
    data = analyze(png, load_preferences(conn), provider)
    if not data.get("is_profile"):
        print("no profile on screen - nothing drafted")
        return
    profile_id, seen_before = persist(conn, data)
    to_clipboard(data["comment"])
    report(data, profile_id, seen_before)


def parse_region(value: str | None):
    if not value:
        return None
    parts = [int(p) for p in value.split(",")]
    if len(parts) != 4:
        raise argparse.ArgumentTypeError("region must be x,y,width,height")
    return tuple(parts)


def main() -> int:
    ap = argparse.ArgumentParser(description="Screenshot -> profile analysis -> comment on clipboard.")
    ap.add_argument("--once", action="store_true", help="capture immediately and exit")
    ap.add_argument("--image", help="analyze this PNG instead of grabbing the screen (implies --once)")
    ap.add_argument("--region", type=parse_region, default=os.environ.get("HINGE_REGION"))
    ap.add_argument(
        "--window",
        default=os.environ.get("HINGE_WINDOW"),
        help="grab this window by title substring, tracked as it moves (e.g. scrcpy)",
    )
    ap.add_argument("--list-windows", action="store_true", help="print visible window titles and exit")
    ap.add_argument("--monitor", type=int, default=1, help="mss monitor index (0 = all)")
    ap.add_argument("--hotkey", default=os.environ.get("HINGE_HOTKEY", DEFAULT_HOTKEY))
    ap.add_argument("--delay", type=float, default=0.4, help="seconds to wait before grabbing")
    ap.add_argument(
        "--provider",
        choices=["auto", "anthropic", "openai", "claude-cli"],
        default=os.environ.get("HINGE_PROVIDER", "auto"),
        help="which vision model writes the comment (auto: API key if set, else the claude CLI)",
    )
    args = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if args.list_windows:
        list_windows()
        return 0
    region = args.region if isinstance(args.region, tuple) else parse_region(args.region)
    provider = resolve_provider(args.provider)

    conn = connect()

    if args.once or args.image:
        if not args.image:
            time.sleep(args.delay)
        run_once(conn, region, args.monitor, args.image, args.window, provider)
        return 0

    from pynput import keyboard

    source = f"window {args.window!r}" if args.window else (f"region {region}" if region else f"monitor {args.monitor}")
    model = {"anthropic": MODEL, "openai": OPENAI_MODEL, "claude-cli": CLAUDE_CLI_MODEL}[provider]
    print(f"listening on {args.hotkey} - capturing {source} - ctrl+c here to quit")
    print(f"model: {model}")
    print(f"db: {DB_PATH}")

    def fire():
        try:
            time.sleep(args.delay)
            run_once(conn, region, args.monitor, None, args.window, provider)
        except Exception as exc:
            print(f"failed: {exc}", file=sys.stderr)

    with keyboard.GlobalHotKeys({args.hotkey: fire}) as listener:
        listener.join()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
