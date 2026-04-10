/**
 * Custom properties injected onto the browser `window` object by bot-runner
 * page.evaluate scripts. These declarations prevent TS errors when accessing
 * the properties inside page.evaluate callbacks (which run in the browser,
 * not Node — but tsx still type-checks them).
 */

interface Window {
  __meetyBotCapture?: {
    recorder: MediaRecorder;
    ctx: AudioContext;
    observer: MutationObserver;
    mimeType: string;
  };
  __onBotAudioChunk?: (data: {
    chunk: string;
    chunkIndex: number;
    mimeType: string;
    sizeBytes: number;
  }) => void;
}
