/**
 * Bot Session Setup — One-time interactive Google login
 *
 * This script opens a visible Chrome window with a persistent user-data-dir.
 * The operator manually logs into the dedicated bot Google account.
 * After login, the session cookies persist in the profile directory and
 * can be reused by the bot-runner without re-authentication.
 *
 * Usage:
 *   npx tsx scripts/setup-bot-session.ts
 *
 * Prerequisites:
 *   - Chrome/Chromium installed locally (or set CHROME_PATH env var)
 *   - A dedicated Google account for the bot (e.g., meety-bot@company.com)
 *
 * What to do:
 *   1. A Chrome window will open to accounts.google.com
 *   2. Log in with the bot's Google account
 *   3. Complete any 2FA prompts
 *   4. Verify you see the Google account homepage
 *   5. Close the browser window (or press Ctrl+C in terminal)
 *   6. The session is now saved in .bot-chrome-profile/
 *
 * After setup:
 *   The bot-runner will use .bot-chrome-profile/ automatically.
 *   Re-run this script only if the session expires.
 */

import puppeteer from "puppeteer-core";
import path from "path";
import fs from "fs";

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", // macOS
  "/usr/bin/google-chrome-stable", // Linux
  "/usr/bin/chromium-browser", // Linux alt
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", // Windows
].filter(Boolean) as string[];

function findChrome(): string {
  for (const p of CHROME_PATHS) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error(
    "Chrome not found. Set CHROME_PATH environment variable to your Chrome executable path.",
  );
}

async function main() {
  const profileDir = path.resolve(process.cwd(), ".bot-chrome-profile");

  console.log("=== Meety Bot Session Setup ===\n");
  console.log(`Chrome profile directory: ${profileDir}`);
  console.log("A Chrome window will open. Log in with the bot's Google account.\n");

  const chromePath = findChrome();
  console.log(`Using Chrome: ${chromePath}\n`);

  const browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: false, // Must be visible for manual login
    userDataDir: profileDir,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--window-size=1280,800",
    ],
  });

  const page = await browser.newPage();
  await page.goto("https://accounts.google.com", { waitUntil: "networkidle2" });

  console.log("Chrome is open. Please log in with the bot's Google account.");
  console.log("After logging in, close the browser window or press Ctrl+C.\n");

  // Wait for browser to be closed by the user
  await new Promise<void>((resolve) => {
    browser.on("disconnected", () => {
      resolve();
    });
  });

  console.log("\nSession saved to .bot-chrome-profile/");
  console.log("The bot-runner will use this session automatically.");
  console.log("Re-run this script if the session expires.");
}

main().catch((err) => {
  console.error("Setup failed:", err.message);
  process.exit(1);
});
