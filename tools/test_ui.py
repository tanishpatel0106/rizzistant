import ui


def test_pending_reads_run_questions():
    assert ui.pending("stopped here, 2 photo(s) on screen. like one? [y/n/q] ") == {
        "kind": "decide", "question": "stopped here, 2 photo(s) on screen. like one?"}
    q = "comment (AI): \"it's lovely - really\" - enter to keep, type a new one, or - for none: "
    assert ui.pending(q) == {"kind": "comment", "origin": "AI", "suggestion": "it's lovely - really"}
    q = "comment (your list - AI failed): 'okay (really) nice' - enter to keep, type a new one, or - for none: "
    assert ui.pending(q) == {"kind": "comment", "origin": "your list - AI failed", "suggestion": "okay (really) nice"}


def test_prompts_error_rejects_untypeable_lines():
    assert ui.prompts_error("hi there\n\nnice photo\n") is None
    assert "not printable ASCII" in ui.prompts_error("hi\nnice ❤\n")


def test_stop_is_logged_and_answers_q(monkeypatch):
    import io
    import json

    ui.state.update(running=True, log=[])
    ui.stop.clear()
    body = json.dumps({}).encode()
    h = ui.Handler.__new__(ui.Handler)
    h.path, h.headers, h.rfile, h.wfile = "/stop", {"Content-Length": str(len(body))}, io.BytesIO(body), io.BytesIO()
    h.send_response = h.send_header = h.end_headers = lambda *a: None
    h.do_POST()
    assert any("Stop pressed" in line for line in ui.state["log"])
    assert ui.ask("stopped here, 1 photo(s) on screen. like one? [y/n/q] ") == "q"
    assert not any(line.endswith("answer: q") for line in ui.state["log"])
    ui.state.update(running=False, log=[])
    ui.stop.clear()
    while not ui.answers.empty():
        ui.answers.get_nowait()


def call(method, path, body=None):
    import io
    import json

    raw = json.dumps(body or {}).encode()
    h = ui.Handler.__new__(ui.Handler)
    h.path, h.headers, h.rfile, h.wfile = path, {"Content-Length": str(len(raw))}, io.BytesIO(raw), io.BytesIO()
    sent = {}
    h.send_response = lambda code: sent.update(code=code)
    h.send_header = h.end_headers = lambda *a: None
    getattr(h, f"do_{method}")()
    out = h.wfile.getvalue()
    try:
        return sent["code"], json.loads(out)
    except ValueError:
        return sent["code"], out


def test_write_env_replaces_keys_and_keeps_comments(tmp_path):
    env = tmp_path / ".env"
    env.write_text("# a comment\nHINGE_PROVIDER=claude-cli\n# ANTHROPIC_API_KEY=sk-ant-...\nOTHER=1\n")
    ui.write_env(env, {"HINGE_PROVIDER": "anthropic", "ANTHROPIC_API_KEY": "sk-ant-x"})
    assert env.read_text() == ("# a comment\nHINGE_PROVIDER=anthropic\n# ANTHROPIC_API_KEY=sk-ant-...\nOTHER=1\n"
                               "ANTHROPIC_API_KEY=sk-ant-x\n")


def test_save_ai_sets_provider_model_and_key_without_echoing_the_key(tmp_path, monkeypatch):
    monkeypatch.setattr(ui, "ENV", tmp_path / ".env")
    monkeypatch.setattr(ui.hc, "MODEL", ui.hc.MODEL)
    for var in ("HINGE_PROVIDER", "HINGE_ANTHROPIC_MODEL", "ANTHROPIC_API_KEY"):
        monkeypatch.delenv(var, raising=False)
    code, info = call("POST", "/ai", {"provider": "anthropic", "models": {"anthropic": "claude-test"},
                                      "keys": {"anthropic": "sk-ant-secret1234", "openai": ""}})
    assert code == 200
    assert info["provider"] == "anthropic" and info["resolved"] == "anthropic"
    assert info["models"]["anthropic"] == "claude-test" and ui.hc.MODEL == "claude-test"
    assert info["keys"] == {"anthropic": "...1234", "openai": None}
    assert "secret" not in str(info)
    assert "ANTHROPIC_API_KEY=sk-ant-secret1234" in (tmp_path / ".env").read_text()


def test_save_ai_rejects_bad_values(tmp_path, monkeypatch):
    monkeypatch.setattr(ui, "ENV", tmp_path / ".env")
    assert call("POST", "/ai", {"provider": "gemini"})[0] == 400
    assert call("POST", "/ai", {"keys": {"openai": "sk-1\nHINGE_PROVIDER=x"}})[0] == 400
    assert call("POST", "/ai", {"models": {"openai": "two words"}})[0] == 400
    assert not (tmp_path / ".env").exists()


def test_ai_check_reports_success_and_failure(monkeypatch):
    monkeypatch.setenv("HINGE_PROVIDER", "claude-cli")
    monkeypatch.setattr(ui.hc, "photo_look", lambda png, provider: {"people": 1, "comment": "that sunset though"})
    code, result = call("POST", "/ai/check")
    assert code == 200 and result["ok"] and result["comment"] == "that sunset though" and result["people"] == 1
    assert result["provider"] == "claude-cli" and result["source"] == "test"

    def broken(png, provider):
        raise RuntimeError("claude cli exited 1: not logged in")

    monkeypatch.setattr(ui.hc, "photo_look", broken)
    code, result = call("POST", "/ai/check")
    assert code == 200 and not result["ok"] and "not logged in" in result["error"]
    assert ui.state["ai"] == result
    ui.state["ai"] = None


def test_run_comments_update_the_ai_status():
    wrapped = ui.tracked(lambda png, provider: {"people": 2, "comment": "nice dog"})
    assert wrapped(b"", "claude-cli") == {"people": 2, "comment": "nice dog"}
    assert ui.state["ai"]["ok"] and ui.state["ai"]["source"] == "run" and ui.state["ai"]["people"] == 2
    ui.state["ai"] = None


def test_static_files_stay_inside_the_build(tmp_path, monkeypatch):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<p>app</p>")
    (tmp_path / "assets" / "a.js").write_text("1")
    (tmp_path.parent / "secret.txt").write_text("no")
    monkeypatch.setattr(ui, "WEB", tmp_path)
    assert ui.static_file("/") == (tmp_path / "index.html").resolve()
    assert ui.static_file("/assets/a.js?v=1") == (tmp_path / "assets" / "a.js").resolve()
    assert ui.static_file("/../secret.txt") is None
    assert ui.static_file("/nope.js") is None
    assert call("GET", "/") == (200, b"<p>app</p>")
