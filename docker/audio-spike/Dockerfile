# Phase 2B Audio Spike — Docker/Linux runtime validation
#
# Minimal image: Node 20 + Chrome Stable + xvfb + PulseAudio virtual sink.
# Purpose: validate that the Web Audio API capture method (MediaRecorder +
# AudioContext tap) produces a structurally valid WebM/Opus file under
# Linux, both with headless:true and with xvfb (headful).
#
# PulseAudio is required on Linux for Chrome to access an audio sink.
# Without it, AudioContext.createMediaStreamDestination() succeeds but
# MediaRecorder produces zero-byte chunks because there is no audio
# routing substrate. The virtual sink routes remote audio through the
# kernel audio stack even without physical hardware.

FROM node:20-slim

# ---- System packages -------------------------------------------------------
RUN apt-get update && apt-get install -y --no-install-recommends \
    # Chrome runtime dependencies
    wget gnupg ca-certificates \
    fonts-liberation \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libcups2 \
    libdbus-1-3 \
    libdrm2 \
    libgbm1 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libx11-xcb1 \
    libxcomposite1 \
    libxdamage1 \
    libxrandr2 \
    xdg-utils \
    # Virtual display (needed for headful mode; also helps headless stability)
    xvfb \
    xauth \
    # PulseAudio virtual audio sink — required for Chrome audio on Linux
    # without physical hardware. Creates a null-sink that Chrome routes
    # remote audio through; MediaRecorder can then capture it.
    pulseaudio \
    pulseaudio-utils \
  && rm -rf /var/lib/apt/lists/*

# ---- Chromium (multi-arch: works on amd64 AND arm64) -----------------------
# Google Chrome's apt repo only ships amd64 binaries.  For arm64 hosts
# (e.g. Apple Silicon running Docker Desktop) we use Chromium from the
# Debian repos instead.  Chromium is functionally identical for our purpose
# (same Blink/V8, same Web Audio + MediaRecorder APIs).
# On a real amd64 production host, swap this for google-chrome-stable.
RUN apt-get update \
  && apt-get install -y --no-install-recommends chromium \
  && rm -rf /var/lib/apt/lists/*

# ---- App -------------------------------------------------------------------
WORKDIR /app

# Copy only what the spike script needs
COPY package.json package-lock.json ./
# Install ALL deps (including devDeps) so tsx is available
RUN npm ci

COPY tsconfig.json ./
COPY scripts/spike-audio-capture.ts ./scripts/
# src/ is needed for type imports only (puppeteer-core types)
COPY src/ ./src/

# Output directories
RUN mkdir -p /tmp/meety-screenshots /tmp/meety-audio

# ---- Entrypoint script -----------------------------------------------------
# The entrypoint:
#   1. Starts PulseAudio with a null-sink (virtual audio device)
#   2. Exports PULSE_SERVER so Chrome finds it
#   3. Runs the spike under xvfb-run (covers both headless and headful paths)
#
# HEADLESS env var controls puppeteer launch mode:
#   HEADLESS=true  → puppeteer headless:true  (no display needed, but xvfb still started)
#   HEADLESS=false → puppeteer headless:false + xvfb virtual display
#
# Both are run under xvfb-run so the test is a controlled comparison.

COPY docker/audio-spike/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

ENV CHROME_PATH=/usr/bin/chromium
ENV SCREENSHOT_DIR=/tmp/meety-screenshots
ENV AUDIO_DIR=/tmp/meety-audio
ENV NODE_ENV=production

ENTRYPOINT ["/entrypoint.sh"]
