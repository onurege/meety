# Phase 2A Spike — Bot Runner with headless Chrome
#
# This Dockerfile provides a repeatable environment for the Meet join spike.
# It includes Chrome, xvfb (virtual display), and Node.js.

FROM node:20-slim

# Install Chrome dependencies + xvfb
RUN apt-get update && apt-get install -y \
    wget \
    gnupg \
    ca-certificates \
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
    xvfb \
    --no-install-recommends \
  && rm -rf /var/lib/apt/lists/*

# Install Google Chrome Stable
RUN wget -q -O - https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /usr/share/keyrings/google-chrome.gpg \
  && echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] http://dl.google.com/linux/chrome/deb/ stable main" > /etc/apt/sources.list.d/google-chrome.list \
  && apt-get update \
  && apt-get install -y google-chrome-stable --no-install-recommends \
  && rm -rf /var/lib/apt/lists/*

# Create app directory
WORKDIR /app

# Copy package files and install dependencies
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Copy source
COPY tsconfig.json prisma.config.ts ./
COPY prisma/ ./prisma/
COPY src/ ./src/

# Generate Prisma client
RUN npx prisma generate

# Create screenshot directory
RUN mkdir -p /tmp/meety-screenshots

# Environment defaults
ENV CHROME_PATH=/usr/bin/google-chrome-stable
ENV SCREENSHOT_DIR=/tmp/meety-screenshots
ENV NODE_ENV=production

# Start worker via xvfb-run (provides virtual display for Chrome)
CMD ["xvfb-run", "--auto-servernum", "--server-args=-screen 0 1280x720x24", "npx", "tsx", "src/workers/start.ts"]
