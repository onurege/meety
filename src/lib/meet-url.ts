/**
 * Google Meet URL validation and normalization.
 *
 * Accepted formats:
 *   https://meet.google.com/abc-defg-hij
 *   meet.google.com/abc-defg-hij
 *   https://meet.google.com/abc-defg-hij?authuser=0&...
 *
 * Normalized output:
 *   https://meet.google.com/abc-defg-hij
 */

const MEET_CODE_PATTERN = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

const MEET_URL_PATTERN =
  /^(?:https?:\/\/)?meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/;

export interface MeetUrlValidation {
  valid: boolean;
  normalizedUrl: string | null;
  meetingCode: string | null;
  error: string | null;
}

export function validateAndNormalizeMeetUrl(input: string): MeetUrlValidation {
  const trimmed = input.trim();

  if (!trimmed) {
    return { valid: false, normalizedUrl: null, meetingCode: null, error: "URL is required" };
  }

  const match = trimmed.match(MEET_URL_PATTERN);

  if (!match || !match[1]) {
    return {
      valid: false,
      normalizedUrl: null,
      meetingCode: null,
      error: "Invalid Google Meet URL. Expected format: https://meet.google.com/abc-defg-hij",
    };
  }

  const code = match[1];

  if (!MEET_CODE_PATTERN.test(code)) {
    return {
      valid: false,
      normalizedUrl: null,
      meetingCode: null,
      error: "Invalid meeting code format",
    };
  }

  return {
    valid: true,
    normalizedUrl: `https://meet.google.com/${code}`,
    meetingCode: code,
    error: null,
  };
}
