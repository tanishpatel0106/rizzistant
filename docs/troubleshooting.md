# Troubleshooting

## Messages from `hinge.py`

Every `stopped: ...` message means the tool saw something it did not expect and
stopped before tapping. Look at the emulator, fix the screen by hand, and run
again.

| Message | Likely cause | What to do |
| --- | --- | --- |
| `ConnectionRefusedError` on start | Emulator not running, or console on another port | Start it with `./run-hinge.sh` (Windows: `.\run-hinge.ps1`); set `HINGE_CONSOLE_PORT` if the serial is not `emulator-5554` |
| `FileNotFoundError: ...emulator_console_auth_token` | Emulator never booted on this account | Boot it once with `./run-hinge.sh` |
| `emulator console rejected an event` | Console refused a command | Restart the emulator |
| `no photos found - is a profile on screen?` | Not on Discover, or the window is covered | Open Discover; move other windows off the emulator |
| `no photo found on this profile` | Profile has only prompts and videos | Answer by hand, or skip it |
| `lost track of the scroll position` | Screen changed between two frames (popup, reload, another profile) | Check the screen, return to the profile top, run again |
| `could not scroll to the chosen photo` | Page moved while scrolling back | Run again |
| `like sheet not found after tapping the heart` | Heart missed, or the sheet looks different | Check the screen; see "After a Hinge update" |
| `Send button not found after typing` | Keyboard or sheet layout changed | Check the screen; see "After a Hinge update" |
| `unexpected screen after Send, see ...hinge_last.png` | A popup appeared after Send | Open the saved frame; handle the popup by hand |
| `Skip did not bring up the next profile, see ...` | Skip missed, or no more profiles | Open the saved frame |
| `comment '...' is not printable ASCII` | A line in `prompts.txt` has emoji or accents | Edit that line |
| `daily cap of N likes reached` | `--cap` reached for today | Wait until tomorrow, or raise `--cap` |

## The screen preview is blank or the run cannot find the window

The emulator is not running, or its console is on another port (set
`HINGE_CONSOLE_PORT`). The window fallback also needs the window title to match
`HINGE_AVD` and the window not minimized (on macOS, on the current desktop).

## Emulator

| Symptom | Fix |
| --- | --- |
| Hinge renders fully black | Start the emulator with `-gpu swiftshader_indirect` (`run-hinge.ps1` does this; on macOS run `HINGE_GPU=swiftshader_indirect ./run-hinge.sh`) |
| macOS: `--setup` says `sdkmanager not found` or `no Java found` | `brew install --cask temurin android-commandlinetools`, then open a new terminal |
| macOS: `not found: .../platform-tools/adb` | Run `./run-hinge.sh --setup`, or point `--sdk-root` / `ANDROID_HOME` at your SDK |
| macOS: `Screen Recording is not allowed for this process` | Grant it to your terminal app in System Settings > Privacy & Security > Screen & System Audio Recording, then restart that app |
| macOS: `no window titled 'Android Emulator - ...'` | The emulator is running inside Android Studio's Running Devices panel. Close it there and boot with `./run-hinge.sh` |
| macOS: `window ... is not on screen` | The emulator is minimized or on another Space; bring it to the current desktop |
| macOS: the capture hotkey does nothing | Grant Accessibility and Input Monitoring to your terminal app |
| Windows: emulator window opens off-screen or too tall | Run `.\run-hinge.ps1` again; it resizes and centres the window |
| Windows: `run-hinge.ps1` fails with `NativeCommandError` about the adb daemon | Fixed in the script; if it returns, run `adb start-server` once by hand |
| `adb exec-out screencap` returns black images | Expected: Hinge marks its screens secure. The tools read the host window instead |
| Windows: `adb shell getevent /dev/input/...` prints usage from Git Bash | Git Bash rewrote the path. Prefix the command with `MSYS_NO_PATHCONV=1` |
| Windows: binary output from adb is corrupt | Run `adb exec-out` commands from Git Bash, not PowerShell |

## Capture tool

| Symptom | Fix |
| --- | --- |
| `no visible window matching ...` | Check the title with `--list-windows`, pass part of it to `--window` |
| `window ... is 0x0 - minimized?` | Restore the window |
| `set ANTHROPIC_API_KEY or OPENAI_API_KEY, or install the claude CLI` | Configure a provider, see [capture.md](capture.md) |
| `could not open the clipboard` | Another app holds the clipboard; try again |

## Vision comments and the web front end

| Symptom | Fix |
| --- | --- |
| `vision model failed (...); using a line from prompts.txt` | The model call failed and the like went out with a list line. Check the provider and key in `.env`, or that `claude` works in a terminal |
| `set ANTHROPIC_API_KEY or OPENAI_API_KEY, or install the claude CLI` on start | `--model` found no provider. Set one in `.env` |
| Page shows "The phone is off" | Start the emulator with `./run-hinge.sh`; check `HINGE_AVD` matches its name |
| Page says "The web app is not built yet" | Run `npm install && npm run build` in `web/`, then reload |
| **Test the AI** shows "AI isn't answering" | The error under it is the provider's. For Claude CLI run `claude` in a terminal to check the login; for an API, re-enter the key |
| `Address already in use` / `OSError: [WinError 10048]` when starting `ui.py` | Port 8765 is in use, or was just freed and is still closing. Pass `--port 9000` or wait 30 s |

## After a Hinge update

Hinge changes its layout from time to time. The detectors in `tools/hinge.py`
then stop finding buttons, and the tool stops with one of the messages above
instead of tapping blindly. To re-tune, see "Re-tuning after a Hinge update" in
[contributing.md](contributing.md).
