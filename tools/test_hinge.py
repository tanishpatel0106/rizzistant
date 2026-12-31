from pathlib import Path

import pytest
from PIL import Image, ImageDraw

import hinge

PHOTOS = [400, 1300, 2300]
PROMPT = 900


def page():
    im = Image.effect_noise((hinge.FW, 3000), 60).convert("RGB")
    ImageDraw.Draw(im).rectangle((20, PROMPT - 200, 395, PROMPT + 40), fill="white")
    w, h = hinge.HEART.size
    for y in PHOTOS + [PROMPT]:
        ImageDraw.Draw(im).ellipse((336, y - 24, 384, y + 24), fill="black")
        im.paste(hinge.HEART.convert("RGB"), (346, y - h // 2))
    return im


def frames(tops):
    im = page()
    return [im.crop((0, t, hinge.FW, t + hinge.FH)) for t in tops]


def test_offset_forward_and_back():
    a, b = frames([500, 800])
    assert hinge.offset(a, b) == 300
    assert hinge.offset(b, a) == -300


def test_map_profile_finds_photos_not_prompt():
    tops = [0, 350, 700, 600, 950, 1300, 1650, 2000]
    top, photos = hinge.map_profile([(f, f, set()) for f in frames(tops)])
    assert top == tops[-1]
    assert len(photos) == len(PHOTOS)
    assert all(abs(p - e) <= 2 for p, e in zip(photos, PHOTOS))


def test_still_masks_video_and_keeps_offset():
    a, b = frames([500, 800])
    a2, b2 = a.copy(), b.copy()
    for im, y in ((a2, 700), (b2, 400)):
        im.paste(Image.effect_noise((375, 150), 90).convert("RGB"), (20, y))
    _, flat_a, moving = hinge.still(a, a2)
    assert set(range(700, 850)) <= moving
    _, flat_b, _ = hinge.still(b, b2)
    assert hinge.offset(flat_a, flat_b) == 300


def test_offset_ignores_video_that_starts_playing():
    a, b = frames([500, 800])
    ImageDraw.Draw(a).rectangle((20, 700, 395, 1000), fill="black")
    b2 = b.copy()
    b2.paste(Image.effect_noise((375, 300), 90).convert("RGB"), (20, 400))
    _, flat_b, moving = hinge.still(b, b2)
    assert set(range(400, 700)) <= moving
    assert hinge.offset(a, flat_b) == 300


def test_unmoved_treats_unmatchable_frames_as_moved():
    a, b = frames([0, 0])
    assert hinge.unmoved(a, b)
    assert not hinge.unmoved(a, Image.effect_noise((hinge.FW, hinge.FH), 90).convert("RGB"))


def test_look_waits_for_scrolling_to_settle(monkeypatch):
    a, b = frames([500, 800])
    shots = iter([a, b, a, a])
    monkeypatch.setattr(hinge, "screen", lambda: next(shots))
    monkeypatch.setattr(hinge, "frame", lambda im: im)
    monkeypatch.setattr(hinge.time, "sleep", lambda s: None)
    _, _, _, moving = hinge.look()
    assert not moving
    assert next(shots, None) is None


def test_skip_waits_for_a_new_profile(monkeypatch):
    old, new = frames([0, 1300])
    shots = iter([old, old, new])
    monkeypatch.setattr(hinge, "screen", lambda: next(shots))
    monkeypatch.setattr(hinge, "frame", lambda im: im)
    monkeypatch.setattr(hinge, "tap", lambda x, y: None)
    monkeypatch.setattr(hinge, "profile_screen", lambda im: True)
    monkeypatch.setattr(hinge.time, "sleep", lambda s: None)
    hinge.skip()
    assert next(shots, None) is None


def test_find_send_scrolls_until_the_pill_shows(monkeypatch):
    found = iter([None, None, 700])
    strokes = []
    monkeypatch.setattr(hinge, "screen", lambda: None)
    monkeypatch.setattr(hinge, "frame", lambda im: im)
    monkeypatch.setattr(hinge, "send_button", lambda im: next(found))
    monkeypatch.setattr(hinge, "stroke", strokes.append)
    monkeypatch.setattr(hinge, "pause", lambda *a: None)
    assert hinge.find_send() == 700
    assert len(strokes) == 2


@pytest.fixture
def app(tmp_path, monkeypatch):
    sent = []
    monkeypatch.setattr(hinge, "PEOPLE", tmp_path / "people")
    monkeypatch.setattr(hinge, "LOG", tmp_path / "people" / "likes.log")
    hinge.PEOPLE.mkdir()
    for name in ("rewind", "skip", "pause"):
        monkeypatch.setattr(hinge, name, lambda *a: None)
    monkeypatch.setattr(hinge, "wander", lambda folder: folder.mkdir(exist_ok=True) or [400])
    monkeypatch.setattr(hinge, "open_sheet", lambda hy, comment: sent.append(comment) or 700)
    monkeypatch.setattr(hinge, "send_like", lambda py: False)
    return sent


def test_auto_likes_without_asking_until_the_cap(app):
    def ask(q):
        raise AssertionError("auto mode asked")
    hinge.run(2, "list", False, auto=True, ask=ask, say=lambda m: None)
    assert len(app) == 2
    assert hinge.liked_today() == 2


def test_run_stops_when_asked_to(app):
    hinge.run(5, "list", False, auto=True, say=lambda m: None, stopped=lambda: len(app) >= 1)
    assert len(app) == 1


def test_restrictive_mode_lets_the_person_replace_the_comment(app):
    answers = iter(["y", "nice sunset, where is this?", "y", "café?", "-", "q"])
    hinge.run(5, "list", False, ask=lambda q: next(answers), say=lambda m: None)
    assert app == ["nice sunset, where is this?", None]


def test_ascii_text_keeps_what_the_console_can_type():
    assert hinge.ascii_text("it’s “lovely” — wow… \U0001F60D ok") == 'it\'s "lovely" - wow... ok'


@pytest.fixture
def model(monkeypatch):
    monkeypatch.setattr(hinge, "screen", lambda: None)
    monkeypatch.setattr(hinge, "frame", lambda im: Image.new("RGB", (hinge.FW, hinge.FH)))
    monkeypatch.setattr(hinge, "resolve_provider", lambda p: "claude-cli")

    def replies(*rs):
        it = iter(rs)

        def photo_look(png, provider):
            r = next(it)
            if isinstance(r, Exception):
                raise r
            return {"people": 1, "comment": r} if isinstance(r, str) else r

        monkeypatch.setattr(hinge, "photo_look", photo_look)

    return replies


def test_model_comment_is_used_and_falls_back_to_the_list(app, model):
    model("love the lighting in this one \U0001F31E", RuntimeError("offline"))
    said = []
    hinge.run(2, "model", False, auto=True, say=said.append)
    lines = [line.strip() for line in hinge.COMMENTS.read_text().splitlines() if line.strip()]
    assert app[0] == "love the lighting in this one"
    assert app[1] in lines
    liked = [m for m in said if m.startswith("liking")]
    assert liked[0].endswith("'love the lighting in this one' (AI)")
    assert liked[1].endswith("(your list - AI failed)")
    assert "using a line from prompts.txt instead" in said


def test_comment_question_says_where_the_comment_came_from(app, model):
    model("love the lighting in this one", RuntimeError("offline"))
    asked = []
    answers = iter(["y", "", "y", "my own words", "q"])
    hinge.run(5, "model", False, ask=lambda q: asked.append(q) or next(answers), say=lambda m: None)
    comment_qs = [q for q in asked if q.startswith("comment")]
    assert comment_qs[0].startswith("comment (AI): 'love the lighting in this one'")
    assert comment_qs[1].startswith("comment (your list - AI failed): ")
    assert app == ["love the lighting in this one", "my own words"]
    assert any("comment (typed by you)" in p.read_text() for p in hinge.PEOPLE.glob("*/profile.md"))


def test_no_fallback_stops_before_sending_when_the_model_fails(app, model):
    model(RuntimeError("offline"))
    said = []
    with pytest.raises(hinge.Stop, match="nothing was sent"):
        hinge.run(2, "model", False, auto=True, say=said.append, fallback=False)
    assert app == []
    assert hinge.liked_today() == 0
    assert any("stop without sending" in m for m in said)


def test_auto_mode_does_not_like_after_stop_during_the_scan(app, monkeypatch):
    flag = []
    monkeypatch.setattr(hinge, "wander", lambda folder: folder.mkdir(exist_ok=True) or flag.append(1) or [400])
    hinge.run(5, "list", False, auto=True, say=lambda m: None, stopped=lambda: bool(flag))
    assert app == []


def surveyed(monkeypatch, tmp_path, tops):
    fs = frames(tops)
    shots = iter((b"png", f, f, set()) for f in fs)
    monkeypatch.setattr(hinge, "look", lambda: next(shots))
    monkeypatch.setattr(hinge, "flick", lambda back_ok: True)
    return (*hinge.survey(tmp_path / "frames"), fs)


DOWN = [0, 350, 700, 1050, 1400, 1750, 2077]


def test_survey_stops_when_a_flick_no_longer_moves_the_page(monkeypatch, tmp_path):
    top, photos, view, fs = surveyed(monkeypatch, tmp_path, DOWN + [2077])
    assert top == 2077 and view[1] is fs[len(DOWN) - 1]
    assert all(abs(p - e) <= 2 for p, e in zip(photos, PHOTOS)) and len(photos) == len(PHOTOS)
    assert len(list((tmp_path / "frames").glob("*.png"))) == len(DOWN)


def test_survey_treats_a_jump_back_to_the_top_as_the_end(monkeypatch, tmp_path):
    # Hinge 10.14: one flick past the end of a profile scrolls it back to the top
    top, photos, view, fs = surveyed(monkeypatch, tmp_path, DOWN + [0, 350, 700])
    assert top == 0 and view[1] is fs[len(DOWN)]
    assert all(abs(p - e) <= 2 for p, e in zip(photos, PHOTOS)) and len(photos) == len(PHOTOS)
    assert len(list((tmp_path / "frames").glob("*.png"))) == len(DOWN)


def test_survey_stops_if_the_jump_lands_somewhere_unknown(monkeypatch, tmp_path):
    other = Image.effect_noise((hinge.FW, hinge.FH), 60).convert("RGB")
    shots = iter([(b"png", f, f, set()) for f in frames([0, 350, 700])] + [(b"png", other, other, set())])
    monkeypatch.setattr(hinge, "look", lambda: next(shots))
    monkeypatch.setattr(hinge, "flick", lambda back_ok: True)
    with pytest.raises(hinge.Stop, match="jumped somewhere unexpected"):
        hinge.survey(tmp_path / "frames")


def test_drag_settles_before_lifting(monkeypatch):
    sent = []
    monkeypatch.setattr(hinge, "touch", lambda pts, dt: sent.append(pts))
    for _ in range(20):
        hinge.drag(500, 1800, 520, 1000, 600)
        tail = sent[-1][-5:]
        assert all(abs(x - 520) <= 1 and abs(y - 1000) <= 1 for x, y, _ in tail)


@pytest.fixture
def fake_console(tmp_path, monkeypatch):
    """A local stand-in for the emulator console that answers screenshot commands."""
    import re as _re
    import socket
    import threading

    (tmp_path / ".emulator_console_auth_token").write_text("tok\n")
    monkeypatch.setenv("HOME", str(tmp_path))
    srv = socket.socket()
    srv.bind(("127.0.0.1", 0))
    srv.listen()
    seen = []

    def serve():
        while True:
            try:
                c, _ = srv.accept()
            except OSError:
                return
            c.sendall(b"Android Console: type 'auth <auth_token>' to authenticate\r\nOK\r\n")
            buf = b""
            while True:
                data = c.recv(4096)
                if not data:
                    break
                buf += data
                while b"\n" in buf:
                    line, buf = buf.split(b"\n", 1)
                    seen.append(line.decode())
                    m = _re.match(r"screenrecord screenshot (.+)", line.decode())
                    if m:
                        Image.new("RGB", (1080, 2400), "white").save(Path(m.group(1)) / "Screenshot_1.png")
                    c.sendall(b"OK\r\n")

    threading.Thread(target=serve, daemon=True).start()
    monkeypatch.setattr(hinge, "PORT", srv.getsockname()[1])
    hinge.shot_console.cache_clear()
    yield seen
    srv.close()
    hinge.shot_console.cache_clear()


def test_screen_uses_the_emulators_own_screenshot(fake_console, monkeypatch):
    import io

    monkeypatch.setattr(hinge, "window_png", lambda title: (_ for _ in ()).throw(AssertionError("used the window")))
    for _ in range(3):
        assert Image.open(io.BytesIO(hinge.screen())).size == (1080, 2400)
    assert fake_console[0] == "auth tok"
    assert sum(line.startswith("screenrecord screenshot ") for line in fake_console) == 3


def test_screen_falls_back_to_the_window_when_the_console_fails(monkeypatch):
    def broken():
        raise OSError("connection refused")

    monkeypatch.setattr(hinge, "console_png", broken)
    monkeypatch.setattr(hinge, "window_png", lambda title: b"window")
    assert hinge.screen() == b"window"


def test_stop_during_the_comment_sends_nothing(app):
    # the web page answers "q" to whatever is pending when Stop is pressed, including the comment box
    flag = []

    def ask(q):
        if q.startswith("comment"):
            flag.append(1)
            return "q"
        return "y"

    said = []
    hinge.run(5, "list", False, ask=ask, say=said.append, stopped=lambda: bool(flag))
    assert app == []
    assert hinge.liked_today() == 0
    assert "stopped before liking - nothing was sent" in said


def test_stop_while_typing_does_not_tap_send(app, monkeypatch):
    flag = []
    taps = []
    monkeypatch.setattr(hinge, "open_sheet", lambda hy, comment: flag.append(1) or 700)
    monkeypatch.setattr(hinge, "send_like", lambda py: taps.append(py) or False)
    hinge.run(5, "list", False, auto=True, say=lambda m: None, stopped=lambda: bool(flag))
    assert taps == [] and hinge.liked_today() == 0


def test_stop_during_the_scan_ends_without_asking(app, monkeypatch):
    flag = []
    monkeypatch.setattr(hinge, "wander", lambda folder: folder.mkdir(exist_ok=True) or flag.append(1) or [400])
    said = []

    def ask(q):
        raise AssertionError("asked after Stop")

    hinge.run(5, "list", False, ask=ask, say=said.append, stopped=lambda: bool(flag))
    assert app == [] and "stopped during the scan - nothing was sent" in said


@pytest.fixture
def solo(app, model, monkeypatch):
    """Whole-profile runs with four photos; scrolling to a photo is instant and puts it at y 600."""
    photos = [400, 1300, 2300, 3300]
    monkeypatch.setattr(hinge, "survey", lambda folder: (0, photos, None))
    monkeypatch.setattr(hinge, "seek", lambda cy, top, view, lo=150: (600, top, view))
    monkeypatch.setattr(hinge, "candidates", lambda ps: [(f"photo {ps.index(p) + 1}", p) for p in ps])
    skips = []
    monkeypatch.setattr(hinge, "skip", lambda: skips.append(1))
    return skips


def test_solo_skips_group_photos_and_likes_one_with_just_them(app, model, solo):
    model({"people": 3, "comment": "fun crew"}, {"people": 1, "comment": "great view up there"})
    said = []
    hinge.run(1, "model", True, auto=True, say=said.append, solo=True)
    assert app == ["great view up there"]
    assert "photo 1 photo: 3 people - not this one" in said and "photo 2 photo: 1 person" in said
    assert "Priority Like sent on the photo 2 photo" in next(hinge.PEOPLE.glob("*/profile.md")).read_text()


def test_solo_skips_the_profile_when_no_checked_photo_has_just_them(app, model, solo):
    model(*[{"people": 2, "comment": "x"}] * hinge.MAX_CHECKS)
    said = []
    hinge.run(1, "list", True, auto=True, say=said.append, solo=True, stopped=lambda: bool(solo))
    assert app == [] and solo == [1]
    assert "no photo with just them among the ones checked - skipping this profile" in said
    assert sum("not this one" in m for m in said) == hinge.MAX_CHECKS


def test_solo_stops_without_sending_when_the_model_cannot_check(app, model, solo):
    model(RuntimeError("offline"))
    with pytest.raises(hinge.Stop, match="could not check who is in the photo"):
        hinge.run(1, "list", True, auto=True, say=lambda m: None, solo=True, fallback=True)
    assert app == [] and solo == []


def test_solo_on_screen_group_photo_falls_back_to_the_whole_profile(app, model, solo, monkeypatch):
    monkeypatch.setattr(hinge, "wander", lambda folder: folder.mkdir(exist_ok=True) or [500, 200])
    model({"people": 2, "comment": "x"}, {"people": 1, "comment": "love this spot"})
    said = []
    hinge.run(1, "model", False, auto=True, say=said.append, solo=True)
    assert app == ["love this spot"]
    # y 200 is too high for its whole photo to be on screen, so only y 500 is checked there
    assert said.count("on-screen photo: 2 people - not this one") == 1
    assert "no photo with just them on screen - scanning the whole profile" in said


def test_candidates_try_first_second_last_before_the_rest():
    for _ in range(20):
        c = hinge.candidates([1, 2, 3, 4, 5])
        assert {label for label, _ in c[:3]} == {"first", "second", "last"}
        assert sorted(y for _, y in c) == [1, 2, 3, 4, 5]
    assert hinge.candidates([7]) == [("first", 7)]
