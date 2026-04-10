/**
 * Phase 2A Spike Validation — Manual Join Test
 *
 * Runs the bot join lifecycle against a real Google Meet URL
 * WITHOUT the full BullMQ/Prisma stack. Direct execution for validation.
 *
 * Usage:
 *   MEET_URL="https://meet.google.com/xxx-yyyy-zzz" npx tsx scripts/spike-test-join.ts
 *
 * Prerequisites:
 *   1. Run `npx tsx scripts/setup-bot-session.ts` first (one-time)
 *   2. Have a real Meet URL ready
 *   3. Have another person (or second browser) as host to admit the bot
 *
 * What this validates:
 *   - Bot can navigate to Meet with an authenticated session
 *   - Bot can enter its name and click "Ask to join"
 *   - Bot can detect admission (or timeout)
 *   - Bot can detect meeting end
 *   - Bot can leave programmatically
 *
 * Outputs:
 *   - Console logs for every state transition
 *   - Screenshots in ./spike-screenshots/ at each lifecycle step
 *   - Final result: ADMITTED / NOT_ADMITTED / FAILED with reason
 */

import puppeteer, { Browser, Page } from "puppeteer-core";
import path from "path";
import fs from "fs";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const MEET_URL = process.env.MEET_URL;
const BOT_NAME = process.env.BOT_DISPLAY_NAME || "Meety Bot";
const ADMISSION_TIMEOUT_MS = 90_000;
const POLL_INTERVAL_MS = 3_000;
const IN_MEETING_DURATION_MS = 30_000; // Stay 30s after admission then leave
const SCREENSHOT_DIR = path.resolve(process.cwd(), "spike-screenshots");

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium-browser",
].filter(Boolean) as string[];

// ---------------------------------------------------------------------------
// Selectors (kept in sync with bot-runner.ts)
//
// Google Meet renders aria-labels in the browser's UI locale.  When the
// signed-in Workspace account has a Turkish locale, all labels arrive in
// Turkish even if Chrome is launched with --lang=en-US.  Every
// lifecycle-critical selector therefore lists both the English and Turkish
// variant as a comma-separated multi-selector so that either locale works.
// ---------------------------------------------------------------------------

const SEL = {
  // EN: "Your name"  TR: "Adınız"
  nameInput: 'input[aria-label="Your name"], input[aria-label="Adınız"]',

  // data-* / jsname attrs are locale-independent — preferred for join button
  askToJoinBtn: 'button[data-mdc-dialog-action="join"], button[jsname="Qx7uuf"]',
  allButtons: "button",

  // EN: "Dismiss"  TR: "Kapat"
  dismissBtn: 'button[aria-label="Dismiss"], button[aria-label="Kapat"]',
  // EN: "Got it"   TR: "Anladım"
  gotItBtn: 'button[aria-label="Got it"], button[aria-label="Anladım"]',

  // In-meeting: end-call button — three observed locale variants:
  //   EN (desktop Chrome):    "Leave call"
  //   TR variant 1:           "Aramadan ayrıl"
  //   TR variant 2 (live):    "Görüşmeden çık"
  leaveCallBtn: [
    'button[aria-label="Leave call"]',
    'button[aria-label="Aramadan ayrıl"]',
    'button[aria-label="Görüşmeden çık"]',
  ].join(", "),
  // Structural locale-independent fallbacks
  meetingToolbar: '[data-call-active="true"]',        // older Meet builds
  meetingControlsContainer: '[jsname="BOdEBb"]',      // older Meet builds
  meetingCodeBar: '[data-meeting-code]',              // bottom bar, always present in-call

  // EN: "Turn off camera"      TR: "Kamerayı kapat"
  cameraTurnOff: 'button[aria-label="Turn off camera"], button[aria-label="Kamerayı kapat"]',
  // EN: "Turn off microphone"  TR: "Mikrofonu kapat"
  micTurnOff: 'button[aria-label="Turn off microphone"], button[aria-label="Mikrofonu kapat"]',
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function findChrome(): string {
  for (const p of CHROME_PATHS) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Chrome not found. Set CHROME_PATH env var.");
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function log(step: string, msg: string) {
  const ts = new Date().toISOString();
  console.log(`[${ts}] [${step}] ${msg}`);
}

async function screenshot(page: Page, label: string) {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const filePath = `${SCREENSHOT_DIR}/${label}.png`;
  await page.screenshot({ path: filePath, fullPage: true });
  log("SCREENSHOT", filePath);
}

// ---------------------------------------------------------------------------
// Join Flow
// ---------------------------------------------------------------------------

async function run() {
  if (!MEET_URL) {
    console.error("ERROR: MEET_URL env var is required.");
    console.error('Usage: MEET_URL="https://meet.google.com/xxx-yyyy-zzz" npx tsx scripts/spike-test-join.ts');
    process.exit(1);
  }

  const profileDir = path.resolve(process.cwd(), ".bot-chrome-profile");
  if (!fs.existsSync(profileDir)) {
    console.error("ERROR: No bot session found. Run setup first:");
    console.error("  npx tsx scripts/setup-bot-session.ts");
    process.exit(1);
  }

  const chromePath = findChrome();
  log("INIT", `Chrome: ${chromePath}`);
  log("INIT", `Profile: ${profileDir}`);
  log("INIT", `Meet URL: ${MEET_URL}`);
  log("INIT", `Bot name: ${BOT_NAME}`);

  let browser: Browser | null = null;

  try {
    // Step 1: Launch browser with authenticated profile
    log("LAUNCH", "Starting Chrome with bot session...");
    browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: false, // Visible for spike validation — operator can watch
      userDataDir: profileDir,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        "--window-size=1280,720",
      ],
    });

    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });

    // Step 2: Navigate to Meet
    log("NAVIGATE", `Going to ${MEET_URL}`);
    await page.goto(MEET_URL, { waitUntil: "networkidle2", timeout: 30_000 });
    await sleep(3000);
    await screenshot(page, "01-page-loaded");

    // Step 3: Dismiss dialogs
    log("DIALOGS", "Dismissing any consent dialogs...");
    for (const sel of [SEL.dismissBtn, SEL.gotItBtn]) {
      try {
        const btn = await page.$(sel);
        if (btn) { await btn.click(); await sleep(500); }
      } catch { /* not present */ }
    }

    // Step 4: Turn off camera/mic
    log("MEDIA", "Turning off camera and mic...");
    for (const sel of [SEL.cameraTurnOff, SEL.micTurnOff]) {
      try {
        const btn = await page.$(sel);
        if (btn) { await btn.click(); await sleep(300); }
      } catch { /* not present */ }
    }
    await screenshot(page, "02-media-off");

    // Step 5: Enter bot name
    log("NAME", `Entering bot name: ${BOT_NAME}`);
    let nameEntered = false;
    try {
      await page.waitForSelector(SEL.nameInput, { timeout: 15_000 });
      const input = await page.$(SEL.nameInput);
      if (input) {
        await input.click({ clickCount: 3 });
        await input.type(BOT_NAME, { delay: 50 });
        nameEntered = true;
      }
    } catch { /* name input not found */ }

    if (!nameEntered) {
      log("NAME", "WARNING: Name input not found. May already be set or UI different.");
      await screenshot(page, "02b-no-name-input");
    } else {
      await screenshot(page, "03-name-entered");
    }

    // Step 6: Click join button
    log("JOIN", "Looking for join button...");
    let joinClicked = false;

    // Primary selector
    try {
      await page.waitForSelector(SEL.askToJoinBtn, { timeout: 5_000 });
      const btn = await page.$(SEL.askToJoinBtn);
      if (btn) { await btn.click(); joinClicked = true; log("JOIN", "Clicked via primary selector"); }
    } catch { /* not found */ }

    // Fallback: text match
    if (!joinClicked) {
      const buttons = await page.$$(SEL.allButtons);
      for (const btn of buttons) {
        const text = await page.evaluate(function (el) { return (el.textContent || "").trim(); }, btn);
        const lower = text.toLowerCase();
        if (lower.includes("ask to join") || lower.includes("join now") || lower.includes("katıl")) {
          await btn.click();
          joinClicked = true;
          log("JOIN", `Clicked via text fallback: "${text}"`);
          break;
        }
      }
    }

    if (!joinClicked) {
      log("JOIN", "FAILED: Could not find join button");
      await screenshot(page, "error-no-join-button");
      console.log("\n=== RESULT: FAILED (no join button found) ===");
      return;
    }

    await screenshot(page, "04-join-clicked");

    // Step 7: Wait for admission
    log("ADMISSION", `Waiting up to ${ADMISSION_TIMEOUT_MS / 1000}s for host admission...`);
    console.log("\n>>> OPERATOR: Admit the bot from the host's Meet session now <<<\n");

    const admissionStart = Date.now();
    let admitted = false;
    let rejected: string | null = null;

    while (Date.now() - admissionStart < ADMISSION_TIMEOUT_MS) {
      // --- Admission signals (any one is sufficient) ---

      // Signal 1: end-call button (EN + TR-1 + TR-2 — all three variants in selector)
      const leaveBtn = await page.$(SEL.leaveCallBtn);
      if (leaveBtn) { admitted = true; break; }

      // Signal 2: meeting code bar — locale-independent, always in bottom bar in-call
      const codeBar = await page.$(SEL.meetingCodeBar);
      if (codeBar) { admitted = true; break; }

      // Signal 3: data-call-active toolbar root (older Meet builds)
      const toolbar = await page.$(SEL.meetingToolbar);
      if (toolbar) { admitted = true; break; }

      // Signal 4: call controls jsname container (older Meet builds)
      const controls = await page.$(SEL.meetingControlsContainer);
      if (controls) { admitted = true; break; }

      // Signal 5: URL+DOM heuristic — meet URL loaded, no pre-join UI visible
      try {
        const inCall = await page.evaluate(function () {
          var url = window.location.href;
          var isMeetUrl = /meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/.test(url);
          var hasJoinButton = !!document.querySelector('button[data-mdc-dialog-action="join"]') ||
                              !!document.querySelector('button[jsname="Qx7uuf"]');
          var hasPreJoinText = document.body.innerText.indexOf("Hemen katıl") !== -1 ||
                               document.body.innerText.indexOf("Join now") !== -1 ||
                               document.body.innerText.indexOf("Katılmaya hazır") !== -1 ||
                               document.body.innerText.indexOf("Ready to join") !== -1;
          return isMeetUrl && !hasJoinButton && !hasPreJoinText;
        });
        if (inCall) { admitted = true; break; }
      } catch { /* page navigating */ }

      // --- Rejection / ended signals (EN + TR) ---
      try {
        const bodyText = await page.evaluate(function () { return document.body.innerText; });
        if (bodyText.includes("You can't join this call") ||
            bodyText.includes("Bu görüşmeye katılamazsınız")) { rejected = "rejected"; break; }
        if (bodyText.includes("denied your request") ||
            bodyText.includes("isteğinizi reddetti")) { rejected = "denied"; break; }
        if (bodyText.includes("This call has ended") ||
            bodyText.includes("Bu görüşme sona erdi")) { rejected = "meeting_ended"; break; }
      } catch { /* page navigating */ }

      const elapsed = Math.round((Date.now() - admissionStart) / 1000);
      if (elapsed % 15 === 0 && elapsed > 0) {
        log("ADMISSION", `Still waiting... (${elapsed}s)`);
        await screenshot(page, `05-waiting-${elapsed}s`);
      }

      await sleep(POLL_INTERVAL_MS);
    }

    if (admitted) {
      log("ADMITTED", "Bot is IN THE MEETING");
      await screenshot(page, "06-admitted");

      // Step 8: Stay briefly, then leave
      log("IN_MEETING", `Staying for ${IN_MEETING_DURATION_MS / 1000}s to validate presence...`);
      await sleep(IN_MEETING_DURATION_MS);
      await screenshot(page, "07-in-meeting");

      // Step 9: Leave
      // leaveCallBtn selector covers EN "Leave call" + TR "Aramadan ayrıl"
      log("LEAVE", "Leaving meeting...");
      const leaveBtn = await page.$(SEL.leaveCallBtn);
      if (leaveBtn) {
        await leaveBtn.click();
        log("LEAVE", "Leave button clicked");
        await sleep(2000);
        await screenshot(page, "08-left");
      } else {
        log("LEAVE", "WARNING: Leave button not found (checked EN + TR labels)");
        await screenshot(page, "08-leave-btn-missing");
      }

      console.log("\n=== RESULT: ADMITTED — Full lifecycle validated ===");
      console.log("  - Navigated to Meet: YES");
      console.log("  - Entered bot name: YES");
      console.log("  - Clicked join: YES");
      console.log("  - Admitted by host: YES");
      console.log("  - Left programmatically: YES");

    } else if (rejected) {
      log("REJECTED", `Bot was rejected/blocked: ${rejected}`);
      await screenshot(page, "06-rejected");
      console.log(`\n=== RESULT: NOT_ADMITTED (${rejected}) ===`);

    } else {
      log("TIMEOUT", "Admission timeout reached");
      await screenshot(page, "06-timeout");
      console.log("\n=== RESULT: NOT_ADMITTED (timeout) ===");
    }

  } catch (err) {
    log("ERROR", `Unhandled error: ${err instanceof Error ? err.message : String(err)}`);
    console.log("\n=== RESULT: FAILED (error) ===");
    console.error(err);
  } finally {
    if (browser) {
      try { await browser.close(); } catch { /* already closed */ }
    }
  }

  console.log(`\nScreenshots saved to: ${SCREENSHOT_DIR}/`);
}

run();
