/**
 * Phase 2B Spike — Audio Capture Proof
 *
 * Goal: prove that the bot session can capture actual Google Meet audio in a
 * repeatable way suitable for downstream STT.
 *
 * Method: Web Audio API tap injected into the Meet page via Puppeteer.
 *   1. After the bot is admitted, inject a script that:
 *      a. Creates an AudioContext and a MediaStreamDestination node
 *      b. Intercepts all audio elements on the page and connects them to
 *         the destination (covers Meet's remote participant audio)
 *      c. Installs a MutationObserver to catch audio elements added later
 *      d. Wraps the captured stream with a MediaRecorder (WebM/Opus, 48 kHz)
 *      e. Fires ondataavailable every CHUNK_INTERVAL_MS
 *      f. Sends each chunk back to Node as a base64 string via
 *         window.__onAudioChunk (registered with page.exposeFunction)
 *   2. Node side accumulates chunks and writes them to a .webm file
 *   3. After IN_MEETING_DURATION_MS, the bot leaves and the file is finalised
 *   4. Spike prints file path, byte count, and chunk count as validation evidence
 *
 * No new npm packages are needed. The .webm output is accepted directly by:
 *   - Google Cloud Speech-to-Text (audio/webm;codecs=opus)
 *   - OpenAI Whisper API (audio/webm)
 *   - Any local Whisper binary (ffmpeg-decoded internally)
 *
 * Usage:
 *   MEET_URL="https://meet.google.com/xxx-yyyy-zzz" npx tsx scripts/spike-audio-capture.ts
 *
 * Prerequisites:
 *   - npx tsx scripts/setup-bot-session.ts must have been run with a Workspace account
 *   - A meeting must be active (someone else in the room and speaking)
 *
 * Outputs:
 *   - spike-audio/audio-<timestamp>.webm   — captured audio file
 *   - spike-screenshots/ as usual          — lifecycle screenshots
 */

import puppeteer, { Browser, Page } from "puppeteer-core";
import path from "path";
import fs from "fs";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const MEET_URL = process.env.MEET_URL;
const ADMISSION_TIMEOUT_MS = 90_000;
const IN_MEETING_DURATION_MS = parseInt(process.env.CAPTURE_DURATION_MS || "30000", 10);
const CHUNK_INTERVAL_MS = 3_000;   // MediaRecorder timeslice — chunk every 3s
const POLL_INTERVAL_MS = 2_000;
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR || path.resolve(process.cwd(), "spike-screenshots");
const AUDIO_DIR = process.env.AUDIO_DIR || path.resolve(process.cwd(), "spike-audio");

// HEADLESS env var: "true" → puppeteer headless mode, anything else → headful.
// On Linux/Docker, headful still runs under xvfb (provided by entrypoint.sh).
// headless:true on Linux requires the --disable-gpu flag to avoid GPU sandbox
// crashes; that flag is harmless on macOS.
const HEADLESS = process.env.HEADLESS !== "false";

// Chrome profile dir: defaults to local .bot-chrome-profile, but can be
// overridden (e.g. Docker mounts it at /bot-profile).
const CHROME_PROFILE_DIR =
  process.env.CHROME_USER_DATA_DIR ||
  path.resolve(process.cwd(), ".bot-chrome-profile");

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium-browser",
].filter(Boolean) as string[];

// ---------------------------------------------------------------------------
// Selectors (kept in sync with spike-test-join.ts)
// ---------------------------------------------------------------------------

const SEL = {
  nameInput: 'input[aria-label="Your name"], input[aria-label="Adınız"]',
  askToJoinBtn: 'button[data-mdc-dialog-action="join"], button[jsname="Qx7uuf"]',
  allButtons: "button",
  dismissBtn: 'button[aria-label="Dismiss"], button[aria-label="Kapat"]',
  gotItBtn: 'button[aria-label="Got it"], button[aria-label="Anladım"]',
  leaveCallBtn: [
    'button[aria-label="Leave call"]',
    'button[aria-label="Aramadan ayrıl"]',
    'button[aria-label="Görüşmeden çık"]',
  ].join(", "),
  meetingToolbar: '[data-call-active="true"]',
  meetingControlsContainer: '[jsname="BOdEBb"]',
  meetingCodeBar: '[data-meeting-code]',
  cameraTurnOff: 'button[aria-label="Turn off camera"], button[aria-label="Kamerayı kapat"]',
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
  try {
    await page.screenshot({ path: filePath, fullPage: true });
    log("SCREENSHOT", filePath);
  } catch {
    /* non-critical */
  }
}

// ---------------------------------------------------------------------------
// In-meeting detection (Signal 1-5, same as spike-test-join.ts)
// ---------------------------------------------------------------------------

async function isInMeeting(page: Page): Promise<boolean> {
  try {
    if (await page.$(SEL.leaveCallBtn)) return true;
    if (await page.$(SEL.meetingCodeBar)) return true;
    if (await page.$(SEL.meetingToolbar)) return true;
    if (await page.$(SEL.meetingControlsContainer)) return true;
    const inCallByUrl = await page.evaluate(function () {
      const url = window.location.href;
      const isMeetUrl = /meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/.test(url);
      const hasJoinButton =
        !!document.querySelector('button[data-mdc-dialog-action="join"]') ||
        !!document.querySelector('button[jsname="Qx7uuf"]');
      const hasPreJoinText =
        document.body.innerText.indexOf("Hemen katıl") !== -1 ||
        document.body.innerText.indexOf("Join now") !== -1 ||
        document.body.innerText.indexOf("Katılmaya hazır") !== -1 ||
        document.body.innerText.indexOf("Ready to join") !== -1;
      return isMeetUrl && !hasJoinButton && !hasPreJoinText;
    });
    if (inCallByUrl) return true;
  } catch { /* navigating */ }
  return false;
}

// ---------------------------------------------------------------------------
// Audio capture injection
//
// Injected into the Meet page. Must use only plain ES5/ES6 compatible with
// the browser context — no TypeScript types, no imports, no closures over
// Node-land variables.
//
// Strategy:
//   - Create an AudioContext at 48 kHz (STT-friendly sample rate)
//   - Create a MediaStreamDestination node as the capture sink
//   - For every <audio> element present and future: connect its stream to sink
//     via a MediaStreamSource node
//   - Start a MediaRecorder on the sink stream with timeslice = CHUNK_INTERVAL_MS
//   - Send each Blob chunk to Node via window.__onAudioChunk (base64 encoded)
// ---------------------------------------------------------------------------

function buildAudioCaptureScript(chunkIntervalMs: number): string {
  // Note: CHUNK_INTERVAL_MS is inlined as a literal — no closure over Node vars
  return `
(function startAudioCapture(chunkIntervalMs) {
  if (window.__meetyAudioCapture) {
    console.warn('[meety] audio capture already running');
    return { status: 'already_running' };
  }

  // Verify MediaRecorder is available (Chrome always has it)
  if (typeof MediaRecorder === 'undefined') {
    console.error('[meety] MediaRecorder not available');
    return { status: 'error', reason: 'no_media_recorder' };
  }

  // Verify the expose function is registered
  if (typeof window.__onAudioChunk !== 'function') {
    console.error('[meety] window.__onAudioChunk not registered');
    return { status: 'error', reason: 'no_callback' };
  }

  // Choose MIME type — prefer opus for STT compatibility
  // Fall back to default (Chrome will pick best available)
  var mimeType = '';
  var candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
  ];
  for (var i = 0; i < candidates.length; i++) {
    if (MediaRecorder.isTypeSupported(candidates[i])) {
      mimeType = candidates[i];
      break;
    }
  }
  console.log('[meety] selected MIME type:', mimeType || '(browser default)');

  // Create AudioContext at 48 kHz (Opus native rate, STT-friendly)
  var ctx = new AudioContext({ sampleRate: 48000 });
  var destination = ctx.createMediaStreamDestination();

  // Track connected audio elements to avoid duplicates
  var connected = new WeakSet();

  function connectAudioElement(el) {
    if (connected.has(el)) return;
    connected.add(el);
    try {
      // el.srcObject is a MediaStream (remote participant audio in Meet)
      if (el.srcObject && el.srcObject instanceof MediaStream) {
        var src = ctx.createMediaStreamSource(el.srcObject);
        src.connect(destination);
        console.log('[meety] connected srcObject stream to audio capture');
        return;
      }
      // Fallback: use createMediaElementSource (works for src= based elements)
      var src2 = ctx.createMediaElementSource(el);
      src2.connect(destination);
      // Also keep original playback by connecting to speakers
      src2.connect(ctx.destination);
      console.log('[meety] connected <audio> element to audio capture');
    } catch (e) {
      console.warn('[meety] failed to connect audio element:', e && e.message);
    }
  }

  // Connect all existing audio elements
  var existing = document.querySelectorAll('audio');
  console.log('[meety] existing <audio> elements found:', existing.length);
  for (var j = 0; j < existing.length; j++) {
    connectAudioElement(existing[j]);
  }

  // Watch for new audio elements (Meet adds them dynamically per participant)
  var observer = new MutationObserver(function(mutations) {
    for (var m = 0; m < mutations.length; m++) {
      var nodes = mutations[m].addedNodes;
      for (var n = 0; n < nodes.length; n++) {
        var node = nodes[n];
        if (node.nodeName === 'AUDIO') {
          connectAudioElement(node);
        }
        // Also check descendants
        if (node.querySelectorAll) {
          var nested = node.querySelectorAll('audio');
          for (var k = 0; k < nested.length; k++) {
            connectAudioElement(nested[k]);
          }
        }
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // Start MediaRecorder on the destination stream
  var recorderOpts = mimeType ? { mimeType: mimeType } : {};
  var recorder = new MediaRecorder(destination.stream, recorderOpts);
  var chunkCount = 0;

  recorder.ondataavailable = function(event) {
    if (!event.data || event.data.size === 0) return;
    chunkCount++;
    var reader = new FileReader();
    reader.onloadend = function() {
      var base64 = reader.result;
      if (typeof base64 === 'string') {
        // Strip the data URI prefix: "data:audio/webm;base64,..."
        var comma = base64.indexOf(',');
        var raw = comma >= 0 ? base64.slice(comma + 1) : base64;
        window.__onAudioChunk({
          chunk: raw,
          chunkIndex: chunkCount,
          mimeType: event.data.type || mimeType,
          sizeBytes: event.data.size,
        });
      }
    };
    reader.readAsDataURL(event.data);
  };

  recorder.onerror = function(e) {
    console.error('[meety] MediaRecorder error:', e);
  };

  recorder.start(chunkIntervalMs);
  console.log('[meety] MediaRecorder started, timeslice:', chunkIntervalMs, 'ms');

  // Store references so we can stop later
  window.__meetyAudioCapture = {
    recorder: recorder,
    ctx: ctx,
    observer: observer,
    chunkCount: 0,
    mimeType: mimeType || recorder.mimeType,
  };

  return { status: 'started', mimeType: window.__meetyAudioCapture.mimeType };
})(${chunkIntervalMs});
`;
}

function buildAudioStopScript(): string {
  return `
(function stopAudioCapture() {
  if (!window.__meetyAudioCapture) {
    return { status: 'not_running' };
  }
  var cap = window.__meetyAudioCapture;
  try {
    if (cap.recorder && cap.recorder.state !== 'inactive') {
      cap.recorder.stop();
    }
    if (cap.observer) {
      cap.observer.disconnect();
    }
    if (cap.ctx && cap.ctx.state !== 'closed') {
      cap.ctx.close();
    }
  } catch (e) {
    // best-effort cleanup
  }
  var result = { status: 'stopped', mimeType: cap.mimeType, chunkCount: cap.chunkCount };
  delete window.__meetyAudioCapture;
  return result;
})();
`;
}

// ---------------------------------------------------------------------------
// Main spike
// ---------------------------------------------------------------------------

async function run() {
  if (!MEET_URL) {
    console.error("ERROR: MEET_URL env var is required.");
    console.error(
      'Usage: MEET_URL="https://meet.google.com/xxx-yyyy-zzz" npx tsx scripts/spike-audio-capture.ts',
    );
    process.exit(1);
  }

  const profileDir = CHROME_PROFILE_DIR;
  if (!fs.existsSync(profileDir)) {
    console.error("ERROR: No bot session found at:", profileDir);
    console.error("  On macOS: npx tsx scripts/setup-bot-session.ts");
    console.error("  In Docker: mount .bot-chrome-profile to /bot-profile");
    process.exit(1);
  }

  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

  const timestamp = Date.now();
  const audioPath = path.join(AUDIO_DIR, `audio-${timestamp}.webm`);

  // Accumulate audio chunks in memory, write once at the end
  const chunks: Buffer[] = [];
  let chunkCount = 0;
  let detectedMimeType = "audio/webm";

  const chromePath = findChrome();
  log("INIT", `Chrome: ${chromePath}`);
  log("INIT", `Profile: ${profileDir}`);
  log("INIT", `Meet URL: ${MEET_URL}`);
  log("INIT", `Headless: ${HEADLESS}`);
  log("INIT", `Capture duration: ${IN_MEETING_DURATION_MS / 1000}s`);
  log("INIT", `Chunk interval: ${CHUNK_INTERVAL_MS}ms`);
  log("INIT", `Audio output: ${audioPath}`);

  let browser: Browser | null = null;

  try {
    browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: HEADLESS,
      userDataDir: profileDir,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        // Required on Linux/Docker — avoids GPU sandbox crash in headless mode
        "--disable-gpu",
        // Fake camera/mic so bot doesn't need to send audio
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream",
        // Allow AudioContext creation without a prior user gesture
        "--autoplay-policy=no-user-gesture-required",
        // On Linux, Chrome must be told to use PulseAudio for audio routing.
        // Without this, remote audio is decoded but not routed to any sink,
        // so MediaRecorder captures silence.
        "--alsa-output-device=default",
        "--window-size=1280,720",
      ],
    });

    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });

    // Register the Node-side callback BEFORE navigating
    // This function is called from page.evaluate land with each audio chunk
    await page.exposeFunction(
      "__onAudioChunk",
      (data: { chunk: string; chunkIndex: number; mimeType: string; sizeBytes: number }) => {
        try {
          const buf = Buffer.from(data.chunk, "base64");
          chunks.push(buf);
          chunkCount++;
          detectedMimeType = data.mimeType || detectedMimeType;
          log(
            "AUDIO",
            `Chunk ${data.chunkIndex} received — ${data.sizeBytes} bytes (total chunks: ${chunkCount})`,
          );
        } catch (e) {
          log("AUDIO", `Failed to decode chunk ${data.chunkIndex}: ${e}`);
        }
      },
    );

    // Navigate to Meet
    log("NAVIGATE", `Going to ${MEET_URL}`);
    // Use "domcontentloaded" not "networkidle2" — Meet keeps long-lived
    // WebSocket/SSE connections open so networkidle2 never fires in Docker.
    await page.goto(MEET_URL, { waitUntil: "domcontentloaded", timeout: 30_000 });
    await sleep(3000);
    await screenshot(page, "01-page-loaded");

    // Dismiss dialogs
    for (const sel of [SEL.dismissBtn, SEL.gotItBtn]) {
      try {
        const btn = await page.$(sel);
        if (btn) { await btn.click(); await sleep(500); }
      } catch { /* not present */ }
    }

    // Turn off camera/mic (bot should not broadcast)
    for (const sel of [SEL.cameraTurnOff, SEL.micTurnOff]) {
      try {
        const btn = await page.$(sel);
        if (btn) { await btn.click(); await sleep(300); }
      } catch { /* not present */ }
    }

    // Enter bot name if the field is present
    try {
      await page.waitForSelector(SEL.nameInput, { timeout: 5_000 });
      const input = await page.$(SEL.nameInput);
      if (input) {
        await input.click({ clickCount: 3 });
        await input.type("Meety Bot", { delay: 50 });
        log("NAME", "Bot name entered");
      }
    } catch { /* name input not present — already logged in as account */ }

    // Click join button
    log("JOIN", "Looking for join button...");
    let joinClicked = false;
    for (const sel of [SEL.askToJoinBtn]) {
      try {
        await page.waitForSelector(sel, { timeout: 5_000 });
        const btn = await page.$(sel);
        if (btn) { await btn.click(); joinClicked = true; log("JOIN", "Clicked via primary selector"); break; }
      } catch { /* not found */ }
    }
    if (!joinClicked) {
      const buttons = await page.$$(SEL.allButtons);
      for (const btn of buttons) {
        const text = await page.evaluate((el: Element) => (el.textContent || "").trim(), btn);
        if (text.toLowerCase().includes("katıl") || text.toLowerCase().includes("join now")) {
          try { await btn.click(); joinClicked = true; log("JOIN", `Clicked via text: "${text}"`); break; } catch { /* skip */ }
        }
      }
    }
    if (!joinClicked) {
      log("JOIN", "FAILED: Could not find join button");
      await screenshot(page, "error-no-join-button");
      console.log("\n=== RESULT: FAILED (no join button) ===");
      return;
    }
    await screenshot(page, "02-join-clicked");

    // Wait for admission
    log("ADMISSION", `Waiting up to ${ADMISSION_TIMEOUT_MS / 1000}s for admission...`);
    const admissionStart = Date.now();
    let admitted = false;

    while (Date.now() - admissionStart < ADMISSION_TIMEOUT_MS) {
      if (await isInMeeting(page)) { admitted = true; break; }

      // Rejection checks (EN + TR)
      try {
        const body = await page.evaluate(function () { return document.body.innerText; });
        if (body.includes("You can't join") || body.includes("Bu görüşmeye katılamazsınız")) break;
        if (body.includes("call has ended") || body.includes("görüşme sona erdi")) break;
      } catch { /* navigating */ }

      await sleep(POLL_INTERVAL_MS);
    }

    if (!admitted) {
      log("ADMISSION", "Not admitted or rejected");
      await screenshot(page, "error-not-admitted");
      console.log("\n=== RESULT: FAILED (not admitted) ===");
      return;
    }

    log("ADMITTED", "Bot is IN THE MEETING");
    await screenshot(page, "03-admitted");
    await sleep(1000); // Let Meet settle before injecting

    // -----------------------------------------------------------------
    // Inject audio capture
    // -----------------------------------------------------------------
    log("AUDIO", "Injecting Web Audio capture script...");
    const captureResult = await page.evaluate(buildAudioCaptureScript(CHUNK_INTERVAL_MS));
    log("AUDIO", `Capture injection result: ${JSON.stringify(captureResult)}`);

    if ((captureResult as { status: string }).status === "error") {
      log("AUDIO", `FAILED to start capture: ${JSON.stringify(captureResult)}`);
      await screenshot(page, "error-audio-inject");
      // Continue anyway — we still want lifecycle screenshots
    }

    await screenshot(page, "04-audio-capture-started");

    // -----------------------------------------------------------------
    // Stay in meeting and collect audio chunks
    // -----------------------------------------------------------------
    log("IN_MEETING", `Capturing audio for ${IN_MEETING_DURATION_MS / 1000}s...`);
    const captureStart = Date.now();

    while (Date.now() - captureStart < IN_MEETING_DURATION_MS) {
      // Check still in meeting
      if (!(await isInMeeting(page))) {
        log("IN_MEETING", "Meeting ended unexpectedly");
        break;
      }

      const elapsed = Math.round((Date.now() - captureStart) / 1000);
      log("IN_MEETING", `Capturing... ${elapsed}s / ${IN_MEETING_DURATION_MS / 1000}s (chunks so far: ${chunkCount})`);

      if (elapsed % 15 === 0 && elapsed > 0) {
        await screenshot(page, `05-capturing-${elapsed}s`);
      }

      await sleep(POLL_INTERVAL_MS);
    }

    await screenshot(page, "06-capture-complete");

    // -----------------------------------------------------------------
    // Stop capture and collect final chunk
    // -----------------------------------------------------------------
    log("AUDIO", "Stopping MediaRecorder...");
    const stopResult = await page.evaluate(buildAudioStopScript());
    log("AUDIO", `Stop result: ${JSON.stringify(stopResult)}`);

    // Give the last ondataavailable a moment to fire and reach Node
    await sleep(1500);

    // -----------------------------------------------------------------
    // Leave meeting
    // -----------------------------------------------------------------
    log("LEAVE", "Leaving meeting...");
    const leaveBtn = await page.$(SEL.leaveCallBtn);
    if (leaveBtn) {
      await leaveBtn.click();
      log("LEAVE", "Leave button clicked");
      await sleep(2000);
    } else {
      log("LEAVE", "WARNING: Leave button not found");
    }
    await screenshot(page, "07-left");

    // -----------------------------------------------------------------
    // Write audio file
    // -----------------------------------------------------------------
    if (chunks.length > 0) {
      const totalBytes = chunks.reduce((s, c) => s + c.length, 0);
      const combined = Buffer.concat(chunks);
      fs.writeFileSync(audioPath, combined);

      log("AUDIO", `Written ${audioPath}`);
      log("AUDIO", `  Chunks: ${chunkCount}`);
      log("AUDIO", `  Total bytes: ${totalBytes}`);
      log("AUDIO", `  MIME type: ${detectedMimeType}`);
      log("AUDIO", `  File size: ${combined.length} bytes`);

      // Sanity: WebM files begin with the EBML magic bytes 0x1A45DFA3
      const magic = combined.slice(0, 4).toString("hex");
      const isWebM = magic === "1a45dfa3";
      log("AUDIO", `  EBML magic header present: ${isWebM} (hex: ${magic})`);

      console.log("\n=== RESULT: ADMITTED — Audio capture validated ===");
      console.log(`  Chunks received:   ${chunkCount}`);
      console.log(`  Total bytes:       ${totalBytes}`);
      console.log(`  MIME type:         ${detectedMimeType}`);
      console.log(`  File:              ${audioPath}`);
      console.log(`  EBML header valid: ${isWebM}`);
      console.log(
        `  Playable:          ${isWebM && totalBytes > 1024 ? "LIKELY YES" : "UNCERTAIN — too small or invalid header"}`,
      );
    } else {
      log("AUDIO", "WARNING: No audio chunks were received");
      console.log("\n=== RESULT: ADMITTED but NO AUDIO CAPTURED ===");
      console.log("  Chunks received: 0");
      console.log("  Possible causes:");
      console.log("    - No <audio> elements present in meeting (silent meeting)");
      console.log("    - AudioContext blocked by Chrome autoplay policy");
      console.log("    - MediaRecorder mimeType not supported");
      console.log("    - window.__onAudioChunk not reached from page context");
    }
  } catch (err) {
    log("ERROR", `Unhandled error: ${err instanceof Error ? err.message : String(err)}`);
    console.error(err);
    console.log("\n=== RESULT: FAILED (error) ===");
  } finally {
    if (browser) {
      try { await browser.close(); } catch { /* already closed */ }
    }
  }

  console.log(`\nScreenshots: ${SCREENSHOT_DIR}/`);
  console.log(`Audio output: ${AUDIO_DIR}/`);
}

run();
