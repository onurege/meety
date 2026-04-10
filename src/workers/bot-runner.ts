/**
 * Bot Runner — Phase 2A Technical Spike
 *
 * THIS IS SPIKE CODE. Not production-ready.
 * Purpose: prove the Google Meet join lifecycle works in a Dockerized environment.
 *
 * Join flow:
 *   1. Launch browser → navigate to Meet URL
 *   2. Dismiss cookie/consent dialogs if present
 *   3. Enter bot display name
 *   4. Click "Ask to join" button
 *   5. Wait for host admission (poll for meeting UI indicators)
 *   6. Detect: admitted → in meeting, or timeout → not admitted
 *   7. On meeting end or explicit leave: disconnect cleanly
 *
 * Selectors strategy:
 *   Google Meet does not have stable selectors. We use a combination of:
 *   - aria-label attributes (most stable across locales when using English Chrome)
 *   - data-* attributes where available
 *   - role-based selectors as fallback
 *   - Text content matching as last resort
 *   Selectors WILL break when Google updates Meet UI. This is expected and
 *   documented as a known fragility.
 */

import { Worker, Job } from "bullmq";
import puppeteer, { Browser, Page } from "puppeteer-core";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getRedis } from "@/lib/redis";
import { MeetingEventType } from "@/lib/meeting-events";
import { releaseMeetingActiveLock } from "@/server/routers/meeting";
import { getTranscriptionQueue, QUEUE_NAMES } from "./queues";
import { createChildLogger } from "@/lib/logger";
import { writeAudioFile } from "@/lib/audio-storage";

const log = createChildLogger({ service: "bot-runner" });

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

import fs from "fs";
import os from "os";

const BOT_NAME = process.env.BOT_DISPLAY_NAME || "Meety Bot";
const CHROME_USER_DATA_DIR = process.env.CHROME_USER_DATA_DIR || "";

// Validate profile dir at module load so log is visible at startup.
// IMPORTANT: The Chrome profile directory must NOT be in use by another
// Chrome instance (e.g. a normal desktop Chrome session) while the worker
// runs. Chrome locks the profile — concurrent access causes silent failures
// or crashes. Close any other Chrome using this profile before starting.
if (CHROME_USER_DATA_DIR) {
  const profileExists = fs.existsSync(CHROME_USER_DATA_DIR);
  log.info(
    { profileDir: CHROME_USER_DATA_DIR, exists: profileExists },
    profileExists
      ? "Chrome profile directory configured and exists"
      : "WARNING: Chrome profile directory configured but does NOT exist — bot will run unauthenticated",
  );
} else {
  log.warn("CHROME_USER_DATA_DIR is not set — bot will run without an authenticated Google session");
}
const ADMISSION_TIMEOUT_MS = 90_000; // 90s to be admitted
const MEETING_POLL_INTERVAL_MS = 3_000;
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR || "/tmp/meety-screenshots";

const PLATFORM_CHROME_PATHS: Record<string, string[]> = {
  darwin: [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ],
  linux: [
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ],
  win32: [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ],
};

function resolveChromePath(): string {
  // 1. Explicit env var — highest priority
  if (process.env.CHROME_PATH) {
    if (fs.existsSync(process.env.CHROME_PATH)) {
      return process.env.CHROME_PATH;
    }
    throw new Error(
      `CHROME_PATH is set to "${process.env.CHROME_PATH}" but the file does not exist.`,
    );
  }

  // 2. Platform-appropriate defaults
  const platform = os.platform();
  const candidates = PLATFORM_CHROME_PATHS[platform] ?? [];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }

  // 3. Not found — fail fast
  throw new Error(
    `Chrome not found. Platform: ${platform}. ` +
    `Searched: ${candidates.join(", ") || "(no known paths for this platform)"}. ` +
    `Set CHROME_PATH env var to your Chrome executable.`,
  );
}

interface BotJobData {
  meetingId: string;
  meetUrl: string;
}

// ---------------------------------------------------------------------------
// Per-job audio capture state
// Each processJob invocation has its own chunk array and timing.
// These are module-level variables reset at the start of each job because
// BullMQ workers run jobs sequentially (concurrency: 1 for bot-runner).
// ---------------------------------------------------------------------------

let _audioChunks: Buffer[] = [];
let _captureStartMs: number = 0;
let _captureEndMs: number = 0;

function resetAudioState(): void {
  _audioChunks = [];
  _captureStartMs = 0;
  _captureEndMs = 0;
}

function addAudioChunk(chunk: Buffer): void {
  _audioChunks.push(chunk);
}

function getAudioChunks(): Buffer[] {
  return _audioChunks;
}

function getCaptureDurationMs(): number {
  if (_captureStartMs === 0) return 0;
  return (_captureEndMs || Date.now()) - _captureStartMs;
}

// ---------------------------------------------------------------------------
// Selectors — fragile by nature, grouped for maintainability
//
// Google Meet renders aria-labels in the browser's UI language.  When the
// Chrome profile is set to Turkish (or the signed-in Workspace account has a
// Turkish locale), every aria-label arrives in Turkish.  We therefore list
// both the English and Turkish variants for every lifecycle-critical selector
// so that admission/leave detection works regardless of locale.
//
// Format: CSS comma-separated multi-selector  →  matches whichever locale is
// active.  Order: English first (default --lang=en-US launch arg), Turkish
// second as fallback.
// ---------------------------------------------------------------------------

const SELECTORS = {
  // Pre-join screen
  // EN: "Your name"  TR: "Adınız"
  nameInput: 'input[aria-label="Your name"], input[aria-label="Adınız"]',

  // Primary join buttons (data-* attrs are locale-independent — preferred)
  askToJoinButton: 'button[data-mdc-dialog-action="join"], button[jsname="Qx7uuf"]',
  joinButtonFallback: 'button',

  // Consent / informational dialogs
  // EN: "Dismiss"  TR: "Kapat"
  // EN: "Got it"   TR: "Anladım"
  dismissButton: 'button[aria-label="Dismiss"], button[aria-label="Kapat"]',
  gotItButton: 'button[aria-label="Got it"], button[aria-label="Anladım"]',

  // In-meeting indicators
  // Primary: end-call button — strongest user-visible signal.
  //   aria-label varies by locale AND by Meet UI version:
  //     EN (desktop Chrome):       "Leave call"
  //     TR (Workspace account):    "Aramadan ayrıl"
  //     TR alt (observed live):    "Görüşmeden çık"
  //   We also match by the icon name used inside the button as a belt-and-braces
  //   fallback: the red call_end button always contains the text "call_end".
  endCallButton: [
    'button[aria-label="Leave call"]',
    'button[aria-label="Aramadan ayrıl"]',
    'button[aria-label="Görüşmeden çık"]',
  ].join(", "),

  // Structural in-meeting signals — locale-independent.
  //   data-call-active="true" was observed in older Meet builds; absent in
  //   current production.  [jsname="BOdEBb"] similarly appears unreliable.
  //   We keep them as low-priority fallbacks but do not rely on them as
  //   primary signals.
  meetingToolbar: '[data-call-active="true"]',
  meetingControlsContainer: '[jsname="BOdEBb"]',

  // Reliable locale-independent fallback: the bottom toolbar is always present
  // in-meeting and contains the meeting code in a specific element.
  meetingCodeBar: '[data-meeting-code]',

  participantCount: '[data-participant-count]',

  // Waiting / rejection indicators — text checked via body.innerText
  // (kept as plain strings; matched in isRejectedOrEnded which checks both EN+TR)
  waitingText: 'div[data-meeting-state="waiting"]',

  // Camera/mic pre-join toggles
  // EN: "Turn off camera"      TR: "Kamerayı kapat"
  // EN: "Turn off microphone"  TR: "Mikrofonu kapat"
  cameraTurnOff: 'button[aria-label="Turn off camera"], button[aria-label="Kamerayı kapat"]',
  micTurnOff: 'button[aria-label="Turn off microphone"], button[aria-label="Mikrofonu kapat"]',
} as const;

// ---------------------------------------------------------------------------
// Meet Join Flow
// ---------------------------------------------------------------------------

async function joinMeeting(
  page: Page,
  meetUrl: string,
  meetingId: string,
): Promise<"admitted" | "not_admitted" | "failed"> {
  const mlog = log.child({ meetingId });

  // Navigate to Meet
  mlog.info({ meetUrl }, "Navigating to Meet URL");
  await page.goto(meetUrl, { waitUntil: "networkidle2", timeout: 30_000 });
  await sleep(3000); // Let Meet JS initialize

  // Screenshot + rich page state capture for observability
  await screenshot(page, meetingId, "01-initial");
  await capturePageState(page, meetingId, mlog);

  // Dismiss consent dialogs
  await dismissDialogs(page);

  // Turn off camera and mic before joining
  await turnOffMediaDevices(page);

  // Enter bot name — authenticated sessions may skip the name input entirely
  // (Google uses the account display name). This is NOT a fatal condition.
  const nameEntered = await enterBotName(page, meetingId);
  if (!nameEntered) {
    mlog.warn("Name input not found — checking if authenticated session skipped it");
    await screenshot(page, meetingId, "02-no-name-input");

    // Decision tree for authenticated sessions without name input:
    // 1. Already admitted (e.g. org auto-admit) — go straight to in-meeting
    const alreadyIn = await isInMeeting(page);
    if (alreadyIn) {
      mlog.info("Already in meeting (auto-admitted, no name input needed)");
      await emitEvent(meetingId, MeetingEventType.BotJoinAttempted);
      return "admitted";
    }

    // 2. Join button is present — click it without name entry
    const joinAvailable = await clickJoinButton(page, meetingId);
    if (joinAvailable) {
      mlog.info("Join button clicked without name entry (authenticated session)");
      await screenshot(page, meetingId, "03-join-clicked-no-name");
      await emitEvent(meetingId, MeetingEventType.BotJoinAttempted);
      const result = await waitForAdmission(page, meetingId);
      await screenshot(page, meetingId, `04-result-${result}`);
      return result;
    }

    // 3. Neither admitted nor join button found — truly failed
    mlog.error("No name input, no join button, and not in meeting — join flow cannot proceed");
    await screenshot(page, meetingId, "error-no-join-path");
    return "failed";
  }

  await screenshot(page, meetingId, "02-name-entered");

  // Click join button
  const joinClicked = await clickJoinButton(page, meetingId);
  if (!joinClicked) {
    mlog.error("Could not find or click join button");
    await screenshot(page, meetingId, "error-no-join-button");
    return "failed";
  }

  mlog.info("Join button clicked, waiting for admission...");
  await screenshot(page, meetingId, "03-join-clicked");

  // Emit waiting event
  await emitEvent(meetingId, MeetingEventType.BotJoinAttempted);

  // Wait for admission
  const result = await waitForAdmission(page, meetingId);
  await screenshot(page, meetingId, `04-result-${result}`);

  return result;
}

async function dismissDialogs(page: Page): Promise<void> {
  for (const selector of [SELECTORS.dismissButton, SELECTORS.gotItButton]) {
    try {
      const btn = await page.$(selector);
      if (btn) {
        await btn.click();
        await sleep(500);
      }
    } catch {
      // Dialog not present — expected
    }
  }
}

async function turnOffMediaDevices(page: Page): Promise<void> {
  for (const selector of [SELECTORS.cameraTurnOff, SELECTORS.micTurnOff]) {
    try {
      const btn = await page.$(selector);
      if (btn) {
        await btn.click();
        await sleep(300);
      }
    } catch {
      // Toggle not found — may already be off or not present
    }
  }
}

async function enterBotName(page: Page, meetingId: string): Promise<boolean> {
  const mlog = log.child({ meetingId });

  try {
    // Wait for name input to appear
    await page.waitForSelector(SELECTORS.nameInput, { timeout: 15_000 });
    const input = await page.$(SELECTORS.nameInput);
    if (!input) return false;

    // Clear existing name and type bot name
    await input.click({ clickCount: 3 });
    await input.type(BOT_NAME, { delay: 50 });
    mlog.info({ botName: BOT_NAME }, "Bot name entered");
    return true;
  } catch {
    mlog.warn("Name input not found within timeout");
    return false;
  }
}

async function clickJoinButton(page: Page, meetingId: string): Promise<boolean> {
  const mlog = log.child({ meetingId });

  // Try primary selector first
  try {
    await page.waitForSelector(SELECTORS.askToJoinButton, { timeout: 5_000 });
    const btn = await page.$(SELECTORS.askToJoinButton);
    if (btn) {
      await btn.click();
      mlog.info("Clicked join button via primary selector");
      return true;
    }
  } catch {
    // Primary selector not found
  }

  // Fallback: find button by text content
  try {
    const buttons = await page.$$(SELECTORS.joinButtonFallback);
    for (const btn of buttons) {
      const text = await page.evaluate(function (el) { return (el.textContent || "").trim(); }, btn);
      if (
        text.toLowerCase().includes("ask to join") ||
        text.toLowerCase().includes("join now") ||
        text.toLowerCase().includes("katıl") // Turkish locale fallback
      ) {
        await btn.click();
        mlog.info({ buttonText: text }, "Clicked join button via text fallback");
        return true;
      }
    }
  } catch {
    // Fallback also failed
  }

  return false;
}

async function waitForAdmission(
  page: Page,
  meetingId: string,
): Promise<"admitted" | "not_admitted" | "failed"> {
  const mlog = log.child({ meetingId });
  const startTime = Date.now();

  while (Date.now() - startTime < ADMISSION_TIMEOUT_MS) {
    // Check if we're in the meeting (admitted)
    const inMeeting = await isInMeeting(page);
    if (inMeeting) {
      mlog.info("Bot admitted to meeting");
      return "admitted";
    }

    // Check if we were rejected or meeting ended
    const rejected = await isRejectedOrEnded(page);
    if (rejected) {
      mlog.warn({ reason: rejected }, "Bot rejected or meeting ended");
      return "not_admitted";
    }

    await sleep(MEETING_POLL_INTERVAL_MS);
  }

  mlog.warn("Admission timeout reached");
  return "not_admitted";
}

async function isInMeeting(page: Page): Promise<boolean> {
  // Admission detection must be strict — a false positive here causes the bot
  // to start audio capture on the pre-join screen, wasting the entire run.
  //
  // Only two classes of evidence are accepted:
  //   A) STRONG standalone signal — the end-call button.  This element only
  //      exists once the user is inside the active call.
  //   B) CORROBORATED composite signal — two or more weaker signals that
  //      together are unlikely to appear on the pre-join screen, AND the
  //      absence of any pre-join / waiting indicators.
  //
  // Signals explicitly EXCLUDED from standalone use:
  //   - [data-meeting-code]     — appears on pre-join screen in some builds
  //   - [data-call-active]      — unreliable, observed on pre-join screen
  //   - [jsname="BOdEBb"]       — unreliable, reused across views
  //   - URL heuristic alone     — Meet URL is the same pre-join and in-call
  try {
    // ── A) Strong standalone: end-call button ────────────────────────────
    // Three locale variants: EN, TR-1, TR-2
    const leaveBtn = await page.$(SELECTORS.endCallButton);
    if (leaveBtn) return true;

    // ── B) Composite: require meeting-code bar AND participant count,
    //       with NO pre-join / waiting indicators present ─────────────────
    const hasCodeBar = !!(await page.$(SELECTORS.meetingCodeBar));
    const hasParticipantCount = !!(await page.$(SELECTORS.participantCount));

    if (hasCodeBar && hasParticipantCount) {
      // Guard: reject if any pre-join or waiting-for-admission signal is present
      const isPreJoin = await page.evaluate(function () {
        var body = document.body.innerText;
        var qs = document.querySelector.bind(document);

        // Pre-join text — "Ready to join" / "Katılmaya hazır" / etc.
        var hasPreJoinText =
          body.indexOf("Ready to join") !== -1 ||
          body.indexOf("Katılmaya hazır") !== -1 ||
          body.indexOf("Hemen katıl") !== -1 ||
          body.indexOf("Join now") !== -1;

        // Join button still visible
        var hasJoinButton =
          !!qs('button[data-mdc-dialog-action="join"]') ||
          !!qs('button[jsname="Qx7uuf"]');

        // Waiting for host admission text — EN + TR
        var hasWaitingText =
          body.indexOf("Asking to be let in") !== -1 ||
          body.indexOf("Katılma isteği gönderildi") !== -1 ||
          body.indexOf("waiting") !== -1 ||
          body.indexOf("Bekleniyor") !== -1;

        // Name input still present — definitively pre-join
        var hasNameInput =
          !!qs('input[aria-label="Your name"]') ||
          !!qs('input[aria-label="Adınız"]');

        return hasPreJoinText || hasJoinButton || hasWaitingText || hasNameInput;
      });

      if (!isPreJoin) return true;
    }
  } catch {
    // Page might be navigating — treat as not-yet-admitted, not as an error
  }
  return false;
}

async function isRejectedOrEnded(page: Page): Promise<string | null> {
  try {
    const bodyText = await page.evaluate(function () { return document.body.innerText; });

    // Blocked from joining — EN + TR
    if (bodyText.includes("You can't join this call")) return "rejected";
    if (bodyText.includes("Bu görüşmeye katılamazsınız")) return "rejected";

    // Admission explicitly denied by host — EN + TR
    if (bodyText.includes("denied your request")) return "denied";
    if (bodyText.includes("isteğinizi reddetti")) return "denied";

    // Meeting already over — EN + TR
    if (bodyText.includes("This call has ended")) return "meeting_ended";
    if (bodyText.includes("Bu görüşme sona erdi")) return "meeting_ended";

    // Removed mid-meeting — EN + TR
    if (bodyText.includes("removed from the meeting")) return "removed";
    if (bodyText.includes("toplantıdan çıkarıldınız")) return "removed";
  } catch {
    // Ignore evaluation errors — page may be mid-navigation
  }
  return null;
}

// ---------------------------------------------------------------------------
// Audio capture — injected into the Meet page in-meeting
// ---------------------------------------------------------------------------

// The capture script and stop script are the production equivalents of the
// Phase 2B spike scripts.  The callback name is "__onBotAudioChunk" (different
// from the spike's "__onAudioChunk") to avoid collisions if both run on the
// same Chrome profile.

const AUDIO_CHUNK_INTERVAL_MS = 3000;

async function startAudioCapture(
  page: Page,
  meetingId: string,
): Promise<void> {
  const mlog = log.child({ meetingId });
  try {
    // BROWSER-CONTEXT CODE — runs inside Puppeteer's page, not Node.
    //
    // Rules to prevent tsx/esbuild __name injection:
    //   1. No named function declarations (function foo() {})
    //   2. No TS type annotations on function parameters
    //   3. No TS type annotations on var assignments of function expressions
    //   All type casts use "as" (erased cleanly) or are removed entirely.
    //   Type safety comes from src/types/bot-runner.d.ts Window augmentation.
    //
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const result = await page.evaluate(function (chunkIntervalMs: number) {
      if (window.__meetyBotCapture) {
        return { status: "already_running" as const };
      }
      if (typeof window.__onBotAudioChunk !== "function") {
        return { status: "error" as const, reason: "no_callback" };
      }
      if (typeof MediaRecorder === "undefined") {
        return { status: "error" as const, reason: "no_media_recorder" };
      }

      var ctx = new AudioContext({ sampleRate: 48000 });
      var destination = ctx.createMediaStreamDestination();
      var connectedSet = new WeakSet();

      // IMPORTANT: esbuild --keep-names (used by tsx) wraps any function
      // expression assigned to a var name with __name(), which does not
      // exist in the browser.  Property assignments are safe.  We put
      // connectEl on a helper object to avoid the __name wrapper.
      var helpers = {} as { connectEl: (el: HTMLAudioElement) => void };
      helpers.connectEl = function (el) {
        if (connectedSet.has(el)) return;
        connectedSet.add(el);
        try {
          if (el.srcObject && el.srcObject instanceof MediaStream) {
            ctx.createMediaStreamSource(el.srcObject).connect(destination);
          } else {
            var src = ctx.createMediaElementSource(el);
            src.connect(destination);
            src.connect(ctx.destination);
          }
        } catch (_e) { /* non-fatal */ }
      };

      var audioEls = document.querySelectorAll("audio");
      for (var i = 0; i < audioEls.length; i++) {
        helpers.connectEl(audioEls[i]);
      }

      var observer = new MutationObserver(function (muts) {
        for (var mi = 0; mi < muts.length; mi++) {
          var nodes = muts[mi].addedNodes;
          for (var ni = 0; ni < nodes.length; ni++) {
            var n = nodes[ni];
            if (n.nodeName === "AUDIO") helpers.connectEl(n as HTMLAudioElement);
            var asEl = n as Element;
            if (asEl.querySelectorAll) {
              var nested = asEl.querySelectorAll("audio");
              for (var qi = 0; qi < nested.length; qi++) {
                helpers.connectEl(nested[qi]);
              }
            }
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });

      var mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";

      var recorder = new MediaRecorder(
        destination.stream,
        mimeType ? { mimeType: mimeType } : {}
      );
      var chunkCount = 0;

      recorder.ondataavailable = function (ev) {
        if (!ev.data || ev.data.size === 0) return;
        chunkCount++;
        var reader = new FileReader();
        reader.onloadend = function () {
          var b64 = reader.result as string;
          if (!b64) return;
          var comma = b64.indexOf(",");
          var raw = comma >= 0 ? b64.slice(comma + 1) : b64;
          var fn = window.__onBotAudioChunk;
          if (typeof fn === "function") {
            fn({
              chunk: raw,
              chunkIndex: chunkCount,
              mimeType: ev.data.type || mimeType,
              sizeBytes: ev.data.size,
            });
          }
        };
        reader.readAsDataURL(ev.data);
      };

      recorder.start(chunkIntervalMs);
      window.__meetyBotCapture = {
        recorder: recorder, ctx: ctx, observer: observer, mimeType: mimeType,
      };

      return { status: "started" as const, mimeType: mimeType };
    }, AUDIO_CHUNK_INTERVAL_MS);

    mlog.info({ result: result as unknown }, "Audio capture injection result");
  } catch (err) {
    // Non-fatal — log and continue; meeting still proceeds, just without audio
    mlog.warn({ err }, "Audio capture injection failed (non-fatal)");
  }
}

async function stopAudioCapture(
  page: Page,
  meetingId: string,
): Promise<void> {
  const mlog = log.child({ meetingId });
  try {
    await page.evaluate(function () {
      var cap = window.__meetyBotCapture;
      if (!cap) return;
      try {
        if (cap.recorder.state !== "inactive") cap.recorder.stop();
        cap.observer.disconnect();
        cap.ctx.close();
      } catch (_e) { /* best-effort */ }
      delete window.__meetyBotCapture;
    });
    // Allow the final ondataavailable to fire and deliver its chunk
    await sleep(1500);
    mlog.debug("Audio capture stopped");
  } catch (err) {
    mlog.warn({ err }, "Failed to stop audio capture cleanly (non-fatal)");
  }
}

async function leaveMeeting(page: Page, meetingId: string): Promise<void> {
  const mlog = log.child({ meetingId });
  try {
    // Selector covers both EN ("Leave call") and TR ("Aramadan ayrıl")
    const leaveBtn = await page.$(SELECTORS.endCallButton);
    if (leaveBtn) {
      await leaveBtn.click();
      mlog.info("Leave call button clicked");
      await sleep(2000);
    } else {
      mlog.warn("Leave button not found (checked EN + TR labels) — closing page instead");
    }
  } catch (err) {
    mlog.error({ err }, "Error while leaving meeting");
  }
}

// ---------------------------------------------------------------------------
// Worker — connects spike to BullMQ + Prisma lifecycle
// ---------------------------------------------------------------------------

async function processJob(job: Job<BotJobData>): Promise<void> {
  const { meetingId, meetUrl } = job.data;
  const mlog = log.child({ meetingId, jobId: job.id });

  // Reset per-job audio state
  resetAudioState();

  let browser: Browser | null = null;

  try {
    // Update meeting status
    await updateMeetingStatus(meetingId, "BotJoining");

    // Create bot session
    const session = await prisma.meetingBotSession.create({
      data: {
        meetingId,
        status: "Launching",
        joinAttemptedAt: new Date(),
      },
    });

    // Resolve Chrome path for current platform
    const chromePath = resolveChromePath();
    mlog.info({ chromePath, chromeProfile: CHROME_USER_DATA_DIR || "(none)" }, "Launching browser");
    browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: true,
      ...(CHROME_USER_DATA_DIR ? { userDataDir: CHROME_USER_DATA_DIR } : {}),
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
        "--disable-extensions",
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        "--window-size=1280,720",
        "--lang=en-US",
      ],
    });

    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });

    // Register the audio chunk callback before navigation.
    // Each base64-encoded chunk is decoded and stored in _audioChunks.
    await page.exposeFunction(
      "__onBotAudioChunk",
      (data: { chunk: string; chunkIndex: number; mimeType: string; sizeBytes: number }) => {
        try {
          const buf = Buffer.from(data.chunk, "base64");
          addAudioChunk(buf);
          if (_captureStartMs === 0) _captureStartMs = Date.now();
          _captureEndMs = Date.now();
          mlog.debug(
            { chunkIndex: data.chunkIndex, sizeBytes: data.sizeBytes },
            "Audio chunk received",
          );
        } catch (e) {
          mlog.warn({ err: e }, "Failed to decode audio chunk");
        }
      },
    );

    // Update session to Joining
    await prisma.meetingBotSession.update({
      where: { id: session.id },
      data: { status: "Joining" },
    });

    // Execute join flow
    const result = await joinMeeting(page, meetUrl, meetingId);

    if (result === "admitted") {
      // Update statuses
      await prisma.meetingBotSession.update({
        where: { id: session.id },
        data: { status: "Connected", admittedAt: new Date() },
      });
      await updateMeetingStatus(meetingId, "InMeeting");
      await emitEvent(meetingId, MeetingEventType.BotAdmitted);

      mlog.info("Bot is in meeting. Starting audio capture...");

      // Start audio capture — injected into the Meet page
      await startAudioCapture(page, meetingId);

      // Stay in meeting until it ends or we lose connection
      await waitForMeetingEnd(page, meetingId);

      // Stop audio capture and collect the final chunk before leaving
      const audioChunks = getAudioChunks();
      await stopAudioCapture(page, meetingId);

      // Leave cleanly
      await leaveMeeting(page, meetingId);

      // Update bot session status
      await prisma.meetingBotSession.update({
        where: { id: session.id },
        data: { status: "Disconnected", leftAt: new Date() },
      });
      await emitEvent(meetingId, MeetingEventType.BotDisconnected);

      // ── Phase 3: Persist audio + hand off to transcription worker ────────

      if (audioChunks.length > 0) {
        const audioBuffer = Buffer.concat(audioChunks);
        const captureDurationMs = getCaptureDurationMs();
        const { filePath, sizeBytes } = writeAudioFile(meetingId, audioBuffer);

        // Persist audio metadata on the meeting row
        await prisma.meeting.update({
          where: { id: meetingId },
          data: {
            audioPath: filePath,
            audioSizeBytes: sizeBytes,
            audioDurationMs: captureDurationMs,
            audioMimeType: "audio/webm;codecs=opus",
          },
        });

        mlog.info(
          { filePath, sizeBytes, captureDurationMs },
          "Audio file written",
        );

        // Transition to Processing (lock is kept — transcription worker releases it)
        await updateMeetingStatus(meetingId, "Processing");
        await emitEvent(meetingId, MeetingEventType.JobCreated, {
          phase: "transcription",
        });

        // Enqueue transcription job
        await getTranscriptionQueue().add("transcribe", { meetingId });
        mlog.info("Transcription job enqueued");

      } else {
        // No audio captured — fail the meeting immediately rather than
        // silently completing with no transcript.
        mlog.error("No audio chunks collected — skipping transcription");
        await updateMeetingStatus(
          meetingId,
          "Failed",
          "no_audio_captured: No audio was captured during the meeting session",
        );
        await emitEvent(meetingId, MeetingEventType.BotFailed, {
          reason: "no_audio_captured",
        });
      }

      mlog.info("Bot runner job finished");

    } else if (result === "not_admitted") {
      await prisma.meetingBotSession.update({
        where: { id: session.id },
        data: { status: "Failed", failureReason: "not_admitted" },
      });
      await updateMeetingStatus(meetingId, "Failed", "bot_not_admitted: The bot was not admitted to the meeting");
      await emitEvent(meetingId, MeetingEventType.BotFailed, {
        reason: "not_admitted",
      });
      mlog.warn("Bot was not admitted");
      throw new Error("Bot was not admitted to the meeting");

    } else {
      await prisma.meetingBotSession.update({
        where: { id: session.id },
        data: { status: "Failed", failureReason: "join_flow_failed" },
      });
      await updateMeetingStatus(meetingId, "Failed", "bot_join_failed: The bot failed to execute the join flow");
      await emitEvent(meetingId, MeetingEventType.BotFailed, {
        reason: "join_flow_failed",
      });
      mlog.error("Join flow failed");
      throw new Error("Bot failed to execute join flow");
    }
  } catch (err) {
    mlog.error({ err }, "Bot runner job failed");

    // Record failure in DB (may already be recorded by the block above —
    // updateMeetingStatus is idempotent for Failed status)
    try {
      const rawMsg = err instanceof Error ? err.message : "Unknown error";
      // sanitizeBotErrorMessage is the primary protection — the DB column and
      // therefore the UI never see internal paths, stack traces, or long blobs.
      // The full unsanitized message is still emitted to pino below for operators.
      const safeMsg = sanitizeBotErrorMessage(rawMsg);
      await updateMeetingStatus(
        meetingId,
        "Failed",
        safeMsg.includes(": ") ? safeMsg : `bot_error: ${safeMsg}`,
      );
      await emitEvent(meetingId, MeetingEventType.BotFailed, {
        reason: "unhandled_error",
        error: err instanceof Error ? err.message : String(err),
      });
    } catch (dbErr) {
      mlog.error({ dbErr }, "Failed to record error in database");
    }

    // Re-throw so BullMQ marks the job as failed (not completed)
    throw err;
  } finally {
    if (browser) {
      try {
        await browser.close();
      } catch {
        // Browser may already be closed
      }
    }
  }
}

async function waitForMeetingEnd(page: Page, meetingId: string): Promise<void> {
  const mlog = log.child({ meetingId });

  while (true) {
    await sleep(MEETING_POLL_INTERVAL_MS);

    // Check if still in meeting
    const stillIn = await isInMeeting(page);
    if (!stillIn) {
      mlog.info("Meeting appears to have ended (no longer in meeting)");
      break;
    }

    // Check if we were removed
    const rejected = await isRejectedOrEnded(page);
    if (rejected) {
      mlog.info({ reason: rejected }, "Meeting ended or bot was removed");
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// Observability — page state capture
// ---------------------------------------------------------------------------

async function capturePageState(
  page: Page,
  meetingId: string,
  mlog: ReturnType<typeof createChildLogger>,
): Promise<void> {
  try {
    const url = page.url();
    const title = await page.title();

    // Single page.evaluate with plain function — no arrow functions, no
    // closures over external helpers. This avoids tsx/esbuild injecting
    // __name or other transformed symbols into the browser context.
    // All selector checks are inlined as !!document.querySelector() calls.
    // No inner named functions — tsx/esbuild rewrites named function
    // declarations with a __name helper that does not exist in the browser
    // context, causing "ReferenceError: __name is not defined" at runtime.
    const state = await page.evaluate(function () {
      var bodyText = (document.body.innerText || "");
      var snippet = bodyText.replace(/\s+/g, " ").trim().substring(0, 500);
      var qs = document.querySelector.bind(document);

      return {
        bodySnippet: snippet,
        // EN: "Your name"  TR: "Adınız"
        hasNameInput: !!(qs('input[aria-label="Your name"]') || qs('input[aria-label="Adınız"]')),
        // data-* and jsname attrs are locale-independent
        hasJoinButton: !!(qs('button[data-mdc-dialog-action="join"]') || qs('button[jsname="Qx7uuf"]')),
        // EN: "Leave call"  TR-1: "Aramadan ayrıl"  TR-2: "Görüşmeden çık"
        hasLeaveButton: !!(qs('button[aria-label="Leave call"]') || qs('button[aria-label="Aramadan ayrıl"]') || qs('button[aria-label="Görüşmeden çık"]')),
        // Structural in-meeting signals (locale-independent)
        hasCallActive: !!(qs('[data-call-active="true"]') || qs('[jsname="BOdEBb"]') || qs('[data-meeting-code]')),
        // Text signals — checked in both EN and TR
        hasSignInButton: bodyText.indexOf("Sign in") !== -1 || bodyText.indexOf("Oturum aç") !== -1,
        hasAccountChooser: bodyText.indexOf("Choose an account") !== -1 || bodyText.indexOf("Hesap seçin") !== -1,
        hasCookieConsent: bodyText.indexOf("Before you continue") !== -1 || bodyText.indexOf("Devam etmeden önce") !== -1,
        hasNotInOrg: bodyText.indexOf("not in the same organization") !== -1 || bodyText.indexOf("aynı kuruluşta değil") !== -1,
        hasCheckReady: bodyText.indexOf("Ready to join") !== -1 || bodyText.indexOf("Katılmaya hazır") !== -1,
        hasAskToJoin: bodyText.indexOf("Ask to join") !== -1 || bodyText.indexOf("Katılma isteği gönder") !== -1,
        hasJoinNow: bodyText.indexOf("Join now") !== -1 || bodyText.indexOf("Hemen katıl") !== -1,
      };
    });

    mlog.info(
      {
        url,
        title,
        hasNameInput: state.hasNameInput,
        hasJoinButton: state.hasJoinButton,
        hasLeaveButton: state.hasLeaveButton,
        hasCallActive: state.hasCallActive,
        hasSignInButton: state.hasSignInButton,
        hasAccountChooser: state.hasAccountChooser,
        hasCookieConsent: state.hasCookieConsent,
        hasNotInOrg: state.hasNotInOrg,
        hasCheckReady: state.hasCheckReady,
        hasAskToJoin: state.hasAskToJoin,
        hasJoinNow: state.hasJoinNow,
      },
      "Page state after navigation",
    );
    mlog.info({ bodySnippet: state.bodySnippet }, "Page body text");

    // Warn on specific problematic states
    if (state.hasSignInButton || state.hasAccountChooser) {
      mlog.error(
        "Page shows sign-in / account chooser — Chrome profile is NOT authenticated. " +
        "Run: npx tsx scripts/setup-bot-session.ts",
      );
    }
    if (state.hasCookieConsent) {
      mlog.warn("Cookie consent dialog detected — will attempt to dismiss");
    }
    if (!state.hasNameInput && !state.hasJoinButton && !state.hasLeaveButton && !state.hasCallActive) {
      mlog.warn(
        "No name input, join button, leave button, or in-call indicator found — unexpected page state. " +
        "Check screenshot and body text for diagnosis.",
      );
    }
  } catch (err) {
    mlog.warn({ err }, "Failed to capture page state (non-critical)");
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Sanitizes a raw JS error message before it is written to Meeting.failureReason.
 * This is the primary protection against leaking internal paths or stack traces
 * into the DB (and therefore the UI).
 *
 * Rules applied in order:
 *   1. Take only the first line — strips stack trace continuation lines
 *   2. Truncate to 200 chars — prevents abnormally long messages
 *   3. Redact filesystem paths — prevents leaking server directory structure
 */
function sanitizeBotErrorMessage(raw: string): string {
  return raw
    .split("\n")[0]
    .slice(0, 200)
    .replace(/\/(?:Users|home|root|var|tmp|app|opt)[^\s,;'"()]*/g, "[path]");
}

async function updateMeetingStatus(
  meetingId: string,
  status: "BotJoining" | "InMeeting" | "Processing" | "Completed" | "Failed",
  failureReason?: string,
): Promise<void> {
  const isTerminal = status === "Completed" || status === "Failed";

  await prisma.$transaction(async (tx) => {
    // Update the meeting row
    const meeting = await tx.meeting.update({
      where: { id: meetingId },
      data: {
        status,
        ...(failureReason ? { failureReason } : {}),
        ...(status === "InMeeting" ? { startedAt: new Date() } : {}),
        ...(isTerminal ? { endedAt: new Date() } : {}),
      },
      select: { meetingCode: true },
    });

    // Release the active lock atomically with the status update so no
    // window exists where the meeting is terminal but the lock is still held.
    if (isTerminal) {
      await tx.meetingActiveLock.deleteMany({
        where: { meetingCode: meeting.meetingCode },
      });
    }
  });
}

// releaseMeetingActiveLock is also exported from meeting.ts for direct use
// if ever needed outside processJob.  Inside the worker we always go through
// updateMeetingStatus so the release is atomic with the status write.
void releaseMeetingActiveLock; // reference to avoid unused-import lint warning

async function emitEvent(
  meetingId: string,
  eventType: string,
  payload?: Prisma.InputJsonValue,
): Promise<void> {
  await prisma.meetingEvent.create({
    data: {
      meetingId,
      eventType,
      ...(payload !== undefined ? { payload } : {}),
    },
  });
}

async function screenshot(
  page: Page,
  meetingId: string,
  label: string,
): Promise<void> {
  try {
    const path = `${SCREENSHOT_DIR}/${meetingId}-${label}.png`;
    await page.screenshot({ path, fullPage: true });
    log.debug({ path }, "Screenshot saved");
  } catch {
    // Non-critical — screenshots are debug aids
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// BullMQ Worker Registration
// ---------------------------------------------------------------------------

const botWorker = new Worker<BotJobData>(
  QUEUE_NAMES.BOT_RUNNER,
  processJob,
  {
    connection: getRedis(),
    concurrency: 1, // One meeting at a time for MVP spike
  },
);

botWorker.on("completed", (job) => {
  log.info({ jobId: job?.id }, "Bot runner job completed");
});

botWorker.on("failed", (job, err) => {
  log.error({ jobId: job?.id, err: err.message }, "Bot runner job failed");
});

export { botWorker };
