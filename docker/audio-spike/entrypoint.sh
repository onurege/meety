#!/bin/bash
# Phase 2B Audio Spike — Container entrypoint
#
# Sets up the Linux audio substrate before running the spike script.
# Two critical pieces:
#   1. PulseAudio null-sink  — gives Chrome a virtual audio device so
#      AudioContext and MediaRecorder have something to write audio through
#   2. xvfb-run              — provides a virtual X display (required for
#      headful mode; harmless for headless but kept for parity)

set -e

echo "[entrypoint] Starting PulseAudio with null-sink..."

# Start PulseAudio as a daemon (non-system mode, for this user)
# --exit-idle-time=-1 prevents it from auto-exiting
pulseaudio --start \
  --exit-idle-time=-1 \
  --daemon \
  2>/dev/null || true

# Allow a moment for the daemon to initialise
sleep 1

# Load a null-sink module: a virtual audio device that accepts audio output
# from Chrome even when no physical sound card exists.
pactl load-module module-null-sink \
  sink_name=meety_null \
  sink_properties=device.description=MeetyNullSink \
  2>/dev/null || true

# Set it as the default sink so Chrome's audio routing lands here
pactl set-default-sink meety_null 2>/dev/null || true

echo "[entrypoint] PulseAudio null-sink ready"
echo "[entrypoint] HEADLESS=${HEADLESS:-true}"
echo "[entrypoint] MEET_URL=${MEET_URL}"
echo "[entrypoint] CAPTURE_DURATION_MS=${CAPTURE_DURATION_MS:-30000}"

# Chrome profile handling:
# The source profile is mounted read-only (so the host copy is never mutated).
# Chrome requires write access to its profile directory (locks, cache, cookies).
# Solution: copy the ro-mounted profile to a writable temp location each run.
SOURCE_PROFILE="${CHROME_USER_DATA_DIR:-/bot-profile}"
WRITABLE_PROFILE="/tmp/bot-profile-run"

echo "[entrypoint] Copying Chrome profile $SOURCE_PROFILE → $WRITABLE_PROFILE ..."
rm -rf "$WRITABLE_PROFILE"
cp -a "$SOURCE_PROFILE" "$WRITABLE_PROFILE"
# Remove any stale lock files left by a previous Chrome instance
find "$WRITABLE_PROFILE" -name "SingletonLock" -o -name "SingletonCookie" \
  -o -name "SingletonSocket" 2>/dev/null | xargs rm -f 2>/dev/null || true
echo "[entrypoint] Profile ready at $WRITABLE_PROFILE"

# Override CHROME_USER_DATA_DIR to point at the writable copy
export CHROME_USER_DATA_DIR="$WRITABLE_PROFILE"

# Run spike under xvfb (virtual display 99)
# Screen depth 24-bit matches what Chrome expects for compositing.
exec xvfb-run \
  --auto-servernum \
  --server-args="-screen 0 1280x720x24" \
  npx tsx scripts/spike-audio-capture.ts
