import { Queue } from "bullmq";
import { getRedis } from "@/lib/redis";

/**
 * Queue definitions for all async job processing.
 *
 * All queues are lazily initialized to avoid Redis connections during
 * Next.js build/static generation. Use the getter functions.
 *
 * Workers are implemented in separate files per agent responsibility:
 *   - bot-runner.ts     (bot-engineer)
 *   - transcription.ts  (ai-engineer)
 *   - analysis.ts       (ai-engineer)
 */

export const QUEUE_NAMES = {
  BOT_RUNNER: "bot-runner",
  TRANSCRIPTION: "transcription",
  ANALYSIS: "analysis",
} as const;

const DEFAULT_JOB_OPTIONS = {
  removeOnComplete: { count: 100 },
  removeOnFail: { count: 200 },
};

let _botRunnerQueue: Queue | null = null;
let _transcriptionQueue: Queue | null = null;
let _analysisQueue: Queue | null = null;

export function getBotRunnerQueue(): Queue {
  if (!_botRunnerQueue) {
    _botRunnerQueue = new Queue(QUEUE_NAMES.BOT_RUNNER, {
      connection: getRedis(),
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: "exponential", delay: 5000 },
        ...DEFAULT_JOB_OPTIONS,
      },
    });
  }
  return _botRunnerQueue;
}

export function getTranscriptionQueue(): Queue {
  if (!_transcriptionQueue) {
    _transcriptionQueue = new Queue(QUEUE_NAMES.TRANSCRIPTION, {
      connection: getRedis(),
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: "exponential", delay: 3000 },
        ...DEFAULT_JOB_OPTIONS,
      },
    });
  }
  return _transcriptionQueue;
}

export function getAnalysisQueue(): Queue {
  if (!_analysisQueue) {
    _analysisQueue = new Queue(QUEUE_NAMES.ANALYSIS, {
      connection: getRedis(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 15000 }, // 15 s, 30 s, 60 s
        ...DEFAULT_JOB_OPTIONS,
      },
    });
  }
  return _analysisQueue;
}
