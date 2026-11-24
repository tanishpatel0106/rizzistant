#!/usr/bin/env bash
# macOS launcher: boots the emulator, installs Hinge, starts the capture hotkey.
# Windows users: run-hinge.ps1 does the same.
set -euo pipefail

AVD="${HINGE_AVD:-Medium_Phone_API_35}"
WINDOW="Medium_Phone"
HOTKEY="${HINGE_HOTKEY:-<ctrl>+<shift>+h}"
SDK_ROOT="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
MODE=""

usage() {
    cat <<EOF
usage: ./run-hinge.sh [--install | --capture | --once] [--avd NAME] [--window TITLE] [--hotkey KEYS] [--sdk-root PATH]

  (no flag)   boot the emulator
  --install   open the Play Store page for Hinge (first time)
  --capture   start the screenshot -> comment hotkey ($HOTKEY)
  --once      one capture, then exit
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --install|--capture|--once) MODE="${1#--}"; shift ;;
        --avd) AVD="$2"; shift 2 ;;
        --window) WINDOW="$2"; shift 2 ;;
        --hotkey) HOTKEY="$2"; shift 2 ;;
        --sdk-root) SDK_ROOT="$2"; shift 2 ;;
        -h|--help) usage; exit 0 ;;
        *) usage; exit 1 ;;
    esac
done

fail() { printf '\033[31mERROR: %s\033[0m\n' "$1"; exit 1; }
info() { printf '\033[36m%s\033[0m\n' "$1"; }
ok() { printf '\033[32m%s\033[0m\n' "$1"; }

ROOT="$(cd "$(dirname "$0")" && pwd)"
ADB="$SDK_ROOT/platform-tools/adb"
EMULATOR="$SDK_ROOT/emulator/emulator"
PY="$ROOT/.venv/bin/python"

for p in "$ADB" "$EMULATOR"; do
    [[ -x "$p" ]] || fail "not found: $p (install Android Studio, or pass --sdk-root / set ANDROID_HOME)"
done

"$ADB" start-server >/dev/null 2>&1 || true

emulator_running() { "$ADB" devices 2>/dev/null | grep -qE '^emulator-[0-9]+\s+device'; }

wait_boot() {
    info "waiting for the emulator to boot (first boot can take a few minutes)..."
    "$ADB" wait-for-device >/dev/null 2>&1
    for _ in $(seq 1 180); do
        if [[ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r[:space:]')" == "1" ]]; then
            ok "booted."
            return
        fi
        sleep 5
    done
    fail "emulator did not finish booting"
}

if ! emulator_running; then
    if ! "$EMULATOR" -list-avds 2>/dev/null | grep -qx "$AVD"; then
        echo "AVD '$AVD' not found. Available:"
        "$EMULATOR" -list-avds 2>/dev/null | sed 's/^/  /'
        exit 1
    fi
    info "starting emulator '$AVD'..."
    # -gpu host uses Metal on Apple Silicon; if Hinge renders black, try -gpu swiftshader_indirect.
    nohup "$EMULATOR" -avd "$AVD" -gpu "${HINGE_GPU:-host}" -no-snapshot-save -no-boot-anim \
        >"${TMPDIR:-/tmp}/hinge-emulator.log" 2>&1 &
    wait_boot
else
    ok "emulator already running."
fi

ensure_venv() {
    if [[ ! -x "$PY" ]]; then
        command -v uv >/dev/null || fail "uv not found. Install it with: brew install uv"
        info "creating python environment with uv (one time)..."
        uv sync --quiet --project "$ROOT"
    fi
}

if [[ "$MODE" == "install" ]]; then
    if "$ADB" shell pm list packages 2>/dev/null | grep -q "co.hinge.app"; then
        ok "Hinge is already installed."
    else
        info "opening the Play Store page for Hinge. Sign in once if asked, then tap Install."
        "$ADB" shell am start -a android.intent.action.VIEW -d "market://details?id=co.hinge.app" >/dev/null 2>&1
        echo "once it's installed, run this script with --capture"
    fi
    exit 0
fi

if [[ "$MODE" == "capture" || "$MODE" == "once" ]]; then
    ensure_venv
    if [[ -z "${ANTHROPIC_API_KEY:-}" && -z "${OPENAI_API_KEY:-}" ]]; then
        if command -v claude >/dev/null; then
            info "no API key set - using the claude CLI (your Claude Code login). Slower, ~5-10s per capture."
        else
            printf '\033[33mWARNING: no ANTHROPIC_API_KEY or OPENAI_API_KEY set and no claude CLI found. The capture call will fail.\033[0m\n'
        fi
    fi
    CAP="$ROOT/capture/hinge_capture.py"
    if [[ "$MODE" == "once" ]]; then
        exec "$PY" "$CAP" --once --window "$WINDOW"
    fi
    info "listening for $HOTKEY - capturing the '$WINDOW' emulator window. Ctrl+C to stop."
    exec "$PY" "$CAP" --window "$WINDOW" --hotkey "$HOTKEY"
fi

cat <<EOF

Hinge is running inside the emulator on this Mac - no phone, no USB debugging.

Next steps:
  - first time:  ./run-hinge.sh --install     (sign in once, tap Install)
  - then open Hinge in the emulator, get a profile on screen
  - capture:     ./run-hinge.sh --capture     (hotkey $HOTKEY -> comment on clipboard)
  - one shot:    ./run-hinge.sh --once
EOF
