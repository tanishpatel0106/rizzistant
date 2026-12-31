# Getting started

## Supported setup

`tools/hinge.py` finds every button from screen pixels, so it only works on the
setup it was tuned on. Other setups may work but are not tested.

| Part | Supported | Why it matters |
| --- | --- | --- |
| OS | macOS 14+ (Apple Silicon) or Windows 11 | Window capture uses `screencapture` on macOS and Win32 on Windows |
| Emulator | Android Studio emulator | Touch and typing go through its console on `127.0.0.1:5554` |
| Device profile | Medium Phone, 1080x2400 | Coordinates and pixel checks assume this screen shape |
| System image | API 35, Google Play | Hinge installs from the Play Store; no root needed |
| Hinge | 10.4.0, English, light theme | Layout and colours were measured on this build (September 2026) |
| Python | 3.11+, managed by [uv](https://docs.astral.sh/uv/) | `capture/` and `tools/` |
| Node.js | 22.5+ | `dating-assistant/` uses the built-in `node:sqlite` module |

A different screen size or a Hinge update can move buttons. The tool then stops
with an error instead of tapping the wrong place. See
[troubleshooting.md](troubleshooting.md) and the re-tuning notes in
[contributing.md](contributing.md).

A real phone is not supported for liking. The capture tool alone can read a
mirrored phone; see [capture.md](capture.md).

## 1. Install the tools

```bash
git clone https://github.com/tanishpatel0106/rizzistant.git
cd rizzistant
brew install uv        # or: pip install uv
uv sync
```

`uv sync` creates `.venv` with every Python dependency from `uv.lock`.

For the MCP server (optional):

```bash
cd dating-assistant
npm install
npm run build
cd ..
```

## 2. Create the emulator

### macOS without Android Studio

The tools only need the Android emulator, not the IDE. On a Mac,
`run-hinge.sh --setup` installs just that:

```bash
brew install --cask temurin android-commandlinetools   # Java + Google's sdkmanager
./run-hinge.sh --setup
```

It asks you to accept Google's SDK licences, downloads adb, the emulator and
the API 35 Google Play image into `~/Library/Android/sdk` (about 2 GB), and
creates the `Medium_Phone_API_35` virtual device (1080x2400, 420 dpi). Running
it again skips anything already there. Then go to step 3.

### With Android Studio

1. Install [Android Studio](https://developer.android.com/studio).
2. Open **Device Manager** and create a virtual device:
   - Hardware: **Medium Phone** (1080x2400)
   - System image: **API 35**, with the **Google Play** label (on Apple Silicon
     pick the **arm64-v8a** image)
3. Name it `Medium_Phone_API_35` (the default name for that choice).

If you use another name, pass it to both tools:

```bash
export HINGE_AVD=My_AVD_Name          # macOS; the launcher reads it too
```

```powershell
$env:HINGE_AVD = "My_AVD_Name"        # Windows
.\run-hinge.ps1 -Avd My_AVD_Name
```

On macOS, `run-hinge.sh` looks for the SDK in `$ANDROID_HOME`, else
`~/Library/Android/sdk`; pass `--sdk-root <path>` if yours is elsewhere. On
Windows, `run-hinge.ps1` looks in `%LOCALAPPDATA%\Android\Sdk`; pass
`-SdkRoot <path>`.

Boot the emulator from the launcher, not from Android Studio's Device Manager.
Recent Android Studio versions open emulators inside the IDE's **Running
Devices** panel, which has no window of its own for the tools to read. If you
do start it from the IDE, turn off **Settings > Tools > Emulator > Launch in
the Running Devices tool window** first.

## 3. Boot it and install Hinge

```bash
./run-hinge.sh             # macOS: boots the emulator
./run-hinge.sh --install   # first time only: opens the Play Store page for Hinge
```

```powershell
.\run-hinge.ps1            # Windows: boots the emulator and sizes its window to your screen
.\run-hinge.ps1 -Install
```

Sign in to the Play Store in the emulator, tap **Install**, then open Hinge and
sign in to your own account. Leave Hinge on the **Discover** tab.

The emulator writes its console token to `~/.emulator_console_auth_token`
on first boot. `hinge.py` reads that file to connect.

### macOS permissions

`hinge.py` and `ui.py` read the screen through the emulator itself and need
no macOS permission. The capture tool reads a window, so for it add the app you
run it from (Terminal, iTerm, VS Code, ...) in **System Settings > Privacy &
Security**:

- **Screen & System Audio Recording**: the capture tool, and the fallback if
  the emulator's own screenshot ever fails. Restart that app after granting it.
- **Accessibility** and **Input Monitoring**: only for the capture hotkey.

`uv run python capture/hinge_capture.py --list-windows` should then list
`Android Emulator - Medium_Phone_API_35:5554`.

## 4. Add your comments and settings

Edit [`prompts.txt`](../prompts.txt) at the repository root. Each line is one
comment that can be sent with a photo like. Use printable ASCII only; the
emulator console cannot type emoji or accented letters.

For comments written by a vision model, copy `.env.example` to `.env`. The
default provider, `claude-cli`, uses your Claude Code login and needs no key.
To use an API instead, set `HINGE_PROVIDER` and the matching key there.

## 5. Run

```bash
cd web && npm install && npm run build && cd ..   # first time: build the page
uv run python tools/ui.py                  # web front end
uv run python tools/hinge.py run --cap 1   # or the terminal
```

On the page, open **Settings** and press **Test the AI** before the first run.
"AI is working" with a sample comment means comments will come from the model.

Keep the emulator running. Its window may be covered, minimized or on another
desktop: the tool asks the emulator for each screenshot. In the
default ask mode you answer `y`, `n` or `q` for each profile. See
[usage.md](usage.md) for every mode and flag.

## Next

- [usage.md](usage.md): modes, comment sources, the web front end, records
- [safety.md](safety.md): what the tool will and will not do
- [anti-bot.md](anti-bot.md): how input is made to behave like a person
