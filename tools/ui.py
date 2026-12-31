import argparse
import ast
import io
import json
import mimetypes
import os
import queue
import re
import shutil
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from PIL import Image, ImageDraw

import hinge
import hinge_capture as hc

CLASSIC = Path(__file__).with_name("ui.html")
WEB = Path(__file__).resolve().parent.parent / "web" / "dist"
ENV = Path(__file__).resolve().parent.parent / ".env"
NOT_BUILT = b"""<!doctype html><meta charset="utf-8"><title>Rizzistant</title>
<body style="font:15px system-ui;max-width:34em;margin:4em auto;line-height:1.5">
<h1>The web app is not built yet</h1>
<p>Build it once (Node 22.5+), then reload this page:</p>
<pre>cd web
npm install
npm run build</pre>
<p>The previous page is still at <a href="/classic">/classic</a>.</p></body>"""
lock = threading.Lock()
answers = queue.Queue()
stop = threading.Event()
state = {"running": False, "pending": None, "log": [], "cap": 5, "ai": None}

PROVIDERS = ("auto", "claude-cli", "anthropic", "openai")
MODEL_VARS = {"anthropic": "HINGE_ANTHROPIC_MODEL", "openai": "HINGE_OPENAI_MODEL", "claude-cli": "HINGE_CLAUDE_CLI_MODEL"}
MODEL_ATTRS = {"anthropic": "MODEL", "openai": "OPENAI_MODEL", "claude-cli": "CLAUDE_CLI_MODEL"}
KEY_VARS = {"anthropic": "ANTHROPIC_API_KEY", "openai": "OPENAI_API_KEY"}
checking = threading.Lock()


def say(msg):
    with lock:
        state["log"] = (state["log"] + [f"{time.strftime('%H:%M:%S')}  {msg}"])[-200:]


def pending(question):
    m = re.match(r"comment(?: \((.*?)\))?: (.*) - enter to keep", question, re.S)
    if m:
        return {"kind": "comment", "origin": m.group(1) or "your list", "suggestion": ast.literal_eval(m.group(2))}
    return {"kind": "decide", "question": question.removesuffix(" [y/n/q] ")}


def ask(question):
    with lock:
        state["pending"] = pending(question)
    answer = "q" if stop.is_set() else answers.get()
    if answer == "q" and stop.is_set():
        with lock:
            state["pending"] = None
        return answer
    with lock:
        state["pending"] = None
    say(f"answer: {answer or 'keep the comment'}")
    return answer


def start(opts):
    with lock:
        if state["running"]:
            return
        state.update(running=True, cap=int(opts["cap"]))
    stop.clear()
    while not answers.empty():
        answers.get_nowait()

    def work():
        try:
            provider = opts.get("provider") or os.environ.get("HINGE_PROVIDER", "auto")
            hinge.run(int(opts["cap"]), opts["source"], bool(opts["full"]), bool(opts["auto"]), provider,
                      ask=ask, say=say, stopped=stop.is_set, fallback=bool(opts.get("fallback", True)),
                      solo=bool(opts.get("solo", True)))
        except hinge.Stop as e:
            say(f"stopped: {e}")
        except Exception as e:
            say(f"error: {e!r}")
        finally:
            with lock:
                state.update(running=False, pending=None)
            say("run ended")

    threading.Thread(target=work, daemon=True).start()


def masked(key):
    return f"...{key[-4:]}" if key else None


def ai_info():
    try:
        resolved, error = hc.resolve_provider(os.environ.get("HINGE_PROVIDER", "auto")), None
    except RuntimeError as e:
        resolved, error = None, str(e)
    return {
        "provider": os.environ.get("HINGE_PROVIDER", "auto"),
        "resolved": resolved,
        "resolve_error": error,
        "models": {p: getattr(hc, a) for p, a in MODEL_ATTRS.items()},
        "keys": {p: masked(os.environ.get(v)) for p, v in KEY_VARS.items()},
        "cli": shutil.which("claude") is not None,
        "checking": checking.locked(),
    }


def env_value_error(name, value):
    if not value or not (value.isascii() and value.isprintable()) or " " in value or "#" in value:
        return f"{name} must be one word of printable ASCII"
    return None


def write_env(path, updates):
    """Set KEY=value lines in .env, keeping every other line (comments included) as it was."""
    lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
    out, done = [], set()
    for line in lines:
        key = line.partition("=")[0].strip()
        if key in updates and not line.lstrip().startswith("#"):
            if key not in done:
                out.append(f"{key}={updates[key]}")
            done.add(key)
        else:
            out.append(line)
    out += [f"{k}={v}" for k, v in updates.items() if k not in done]
    path.write_text("\n".join(out) + "\n", encoding="utf-8", newline="\n")


def save_ai(body):
    updates = {}
    if "provider" in body:
        if body["provider"] not in PROVIDERS:
            return f"provider must be one of {', '.join(PROVIDERS)}"
        updates["HINGE_PROVIDER"] = body["provider"]
    for p, model in (body.get("models") or {}).items():
        if p not in MODEL_VARS:
            return f"unknown provider {p!r}"
        model = str(model).strip()
        if model != getattr(hc, MODEL_ATTRS[p]):
            if error := env_value_error("the model name", model):
                return error
            updates[MODEL_VARS[p]] = model
    for p, key in (body.get("keys") or {}).items():
        if p not in KEY_VARS:
            return f"unknown provider {p!r}"
        key = str(key).strip()
        if key:
            if error := env_value_error("the API key", key):
                return error
            updates[KEY_VARS[p]] = key
    if updates:
        write_env(ENV, updates)
    for k, v in updates.items():
        os.environ[k] = v
    for p, v in MODEL_VARS.items():
        if v in updates:
            setattr(hc, MODEL_ATTRS[p], updates[v])
    return None


def test_image():
    """A drawn beach scene with the like-photo circle, so a check sends no one's real photo."""
    im = Image.new("RGB", (415, 923), (250, 250, 250))
    d = ImageDraw.Draw(im)
    d.rectangle((10, 120, 405, 420), fill=(135, 190, 235))
    d.ellipse((290, 150, 350, 210), fill=(250, 210, 80))
    d.rectangle((10, 340, 405, 420), fill=(230, 205, 150))
    d.polygon([(40, 340), (130, 220), (220, 340)], fill=(90, 120, 90))
    d.ellipse((150, 280, 180, 310), fill=(60, 60, 60))
    d.rectangle((158, 310, 172, 345), fill=(200, 60, 60))
    d.ellipse((330, 360, 390, 420), outline=(255, 0, 0), width=4)
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def record(ok, provider, ms, text, source, people=None):
    with lock:
        state["ai"] = {"ok": ok, "provider": provider, "model": getattr(hc, MODEL_ATTRS.get(provider, "MODEL"), ""),
                       "ms": ms, ("comment" if ok else "error"): text, "people": people, "at": time.time(),
                       "source": source}


def tracked(fn):
    """Wrap the vision call a run makes, so the page shows whether the AI is answering."""
    def call(png, provider):
        t = time.monotonic()
        try:
            seen = fn(png, provider)
        except Exception as e:
            record(False, provider, round((time.monotonic() - t) * 1000), str(e)[:400], "run")
            raise
        record(True, provider, round((time.monotonic() - t) * 1000), seen["comment"], "run", seen["people"])
        return seen
    return call


hinge.photo_look = tracked(hc.photo_look)


def check_ai():
    if not checking.acquire(blocking=False):
        return {"error": "a check is already running"}
    t = time.monotonic()
    provider = None
    try:
        provider = hc.resolve_provider(os.environ.get("HINGE_PROVIDER", "auto"))
        seen = hc.photo_look(test_image(), provider)
        if not seen["comment"].strip():
            raise RuntimeError("the model answered with an empty comment")
        record(True, provider, round((time.monotonic() - t) * 1000), seen["comment"], "test", seen["people"])
    except Exception as e:
        record(False, provider or os.environ.get("HINGE_PROVIDER", "auto"), round((time.monotonic() - t) * 1000),
               str(e)[:400], "test")
    finally:
        checking.release()
    with lock:
        return state["ai"]


def static_file(path):
    """A file of the built web app, or None. Never anything outside web/dist."""
    name = path.split("?", 1)[0].lstrip("/") or "index.html"
    f = (WEB / name).resolve()
    if f.is_file() and f.is_relative_to(WEB.resolve()):
        return f
    return None


def prompts_error(text):
    for line in text.splitlines():
        if line.strip() and not (line.strip().isascii() and line.strip().isprintable()):
            return f"not printable ASCII: {line.strip()!r}"
    return None


class Server(ThreadingHTTPServer):
    # On macOS/Linux this only lets a restart bind over the last run's closed connections (TIME_WAIT).
    # On Windows it would let two servers share the port, so it stays off there.
    allow_reuse_address = sys.platform != "win32"
    daemon_threads = True


class Handler(BaseHTTPRequestHandler):
    def reply(self, body, kind="application/json", code=200):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/classic":
            self.reply(CLASSIC.read_bytes(), "text/html; charset=utf-8")
        elif self.path.startswith("/frame.png"):
            try:
                self.reply(hinge.screen(), "image/png")
            except Exception as e:
                self.reply({"error": str(e)}, code=503)
        elif self.path == "/state":
            with lock:
                self.reply({**state, "today": hinge.liked_today()})
        elif self.path == "/prompts":
            self.reply({"text": hinge.COMMENTS.read_text(encoding="utf-8")})
        elif self.path == "/ai":
            self.reply(ai_info())
        elif f := static_file(self.path):
            self.reply(f.read_bytes(), mimetypes.guess_type(f.name)[0] or "application/octet-stream")
        elif self.path == "/" or self.path.startswith("/?"):
            self.reply(NOT_BUILT, "text/html; charset=utf-8")
        else:
            self.reply({"error": "not found"}, code=404)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        if self.path == "/start":
            start(body)
        elif self.path == "/answer":
            answers.put(str(body.get("answer", "")))
        elif self.path == "/stop":
            with lock:
                running = state["running"]
            if running and not stop.is_set():
                say("Stop pressed - ending the run, nothing more will be sent")
            stop.set()
            answers.put("q")
        elif self.path == "/prompts":
            error = prompts_error(body.get("text", ""))
            if error:
                return self.reply({"error": error}, code=400)
            hinge.COMMENTS.write_text(body["text"].strip() + "\n", encoding="utf-8", newline="\n")
        elif self.path == "/ai":
            error = save_ai(body)
            if error:
                return self.reply({"error": error}, code=400)
            return self.reply(ai_info())
        elif self.path == "/ai/check":
            result = check_ai()
            return self.reply(result, code=409 if "error" in result and "ok" not in result else 200)
        else:
            return self.reply({"error": "not found"}, code=404)
        self.reply({"ok": True})

    def log_message(self, *args):
        pass


def main():
    p = argparse.ArgumentParser(description="Local web front end for hinge.py run")
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--no-browser", action="store_true")
    a = p.parse_args()
    try:
        server = Server(("127.0.0.1", a.port), Handler)
    except OSError as e:
        raise SystemExit(f"port {a.port} is in use ({e.strerror}). Another ui.py or another program has it: "
                         f"open http://127.0.0.1:{a.port}/ if it's ui.py, or pass --port {a.port + 1}")
    url = f"http://127.0.0.1:{a.port}/"
    print(f"hinge ui on {url} - ctrl+c to quit", flush=True)
    if not a.no_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        stop.set()
        answers.put("q")


if __name__ == "__main__":
    main()
