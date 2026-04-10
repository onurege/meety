/* eslint-disable @next/next/no-img-element */

/**
 * MeeteraLogo — renders the brand logo from /public/meetera-logo.png.
 *
 * Uses a plain <img> for simplicity. The asset is a horizontal layout:
 * icon (abstract speech-bubble) + "Meetera" wordmark, black on transparent.
 *
 * Sizes:
 *   "default" — header usage, h-7
 *   "large"   — hero / marketing sections, h-9
 */
export function MeeteraLogo({
  size = "default",
}: {
  size?: "default" | "large";
}) {
  const h = size === "large" ? "h-9" : "h-7";

  return (
    <img
      src="/meetera-logo.png"
      alt="Meetera"
      className={`${h} w-auto`}
    />
  );
}
