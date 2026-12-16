export const GPS_CAPTURE_MAX_AGE_MS = 2 * 60 * 1000;
const GPS_CAPTURE_MAX_FUTURE_SKEW_MS = 30 * 1000;

export type GpsCaptureFreshness = "fresh" | "stale" | "invalid";

export function getGpsCaptureFreshness(
  capturedAtMs: number | null | undefined,
  nowMs = Date.now(),
): GpsCaptureFreshness {
  if (
    !Number.isSafeInteger(capturedAtMs) ||
    capturedAtMs === undefined ||
    capturedAtMs === null ||
    capturedAtMs <= 0 ||
    !Number.isSafeInteger(nowMs)
  ) {
    return "invalid";
  }

  if (capturedAtMs - nowMs > GPS_CAPTURE_MAX_FUTURE_SKEW_MS) {
    return "invalid";
  }

  return nowMs - capturedAtMs > GPS_CAPTURE_MAX_AGE_MS ? "stale" : "fresh";
}

export function isGpsCaptureFresh(
  capturedAtMs: number | null | undefined,
  nowMs = Date.now(),
) {
  return getGpsCaptureFreshness(capturedAtMs, nowMs) === "fresh";
}
