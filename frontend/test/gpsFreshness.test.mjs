import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  getGpsCaptureFreshness,
  isGpsCaptureFresh,
  GPS_CAPTURE_MAX_AGE_MS,
} from "../src/features/jobs/utils/gpsFreshness.utils.ts";

const panelPath = new URL(
  "../src/features/jobs/components/EmployeeFieldWorkPanel.tsx",
  import.meta.url,
);
const panel = await readFile(panelPath, "utf8");

test("a recent GPS capture is accepted", () => {
  const nowMs = 1_800_000_000_000;

  assert.equal(getGpsCaptureFreshness(nowMs - 30_000, nowMs), "fresh");
  assert.equal(isGpsCaptureFresh(nowMs - 30_000, nowMs), true);
});

test("GPS capture becomes stale only after the two-minute boundary", () => {
  const nowMs = 1_800_000_000_000;

  assert.equal(
    getGpsCaptureFreshness(nowMs - GPS_CAPTURE_MAX_AGE_MS, nowMs),
    "fresh",
  );
  assert.equal(
    getGpsCaptureFreshness(nowMs - GPS_CAPTURE_MAX_AGE_MS - 1, nowMs),
    "stale",
  );
});

test("missing and invalid GPS timestamps are not accepted", () => {
  const nowMs = 1_800_000_000_000;

  for (const timestamp of [
    undefined,
    null,
    0,
    -1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    nowMs + 30_001,
  ]) {
    assert.equal(getGpsCaptureFreshness(timestamp, nowMs), "invalid");
    assert.equal(isGpsCaptureFresh(timestamp, nowMs), false);
  }
});

test("a fresh recapture restores a previously stale GPS state", () => {
  const nowMs = 1_800_000_000_000;
  const staleCapture = nowMs - GPS_CAPTURE_MAX_AGE_MS - 1;
  const freshCapture = nowMs;

  assert.equal(getGpsCaptureFreshness(staleCapture, nowMs), "stale");
  assert.equal(getGpsCaptureFreshness(freshCapture, nowMs), "fresh");
  assert.equal(isGpsCaptureFresh(freshCapture, nowMs), true);
});

test("completion verifies the fresh capture and freshness updates on expiry", () => {
  assert.match(panel, /gpsFreshness === "fresh"[\s\S]*?isGpsCaptureFresh\(gps\.capturedAtMs\)/);
  assert.match(panel, /getGpsCaptureFreshness\(freshGps\.capturedAtMs\)/);
  assert.match(panel, /freshness !== "fresh"/);
  assert.match(panel, /setTimeout\([\s\S]*?setGpsFreshnessTick/);
  assert.match(panel, /capturedAtMs: position\.timestamp/);
});

test("GPS freshness timer cleanup is registered for capture changes and unmount", () => {
  assert.match(
    panel,
    /useEffect\(\(\) => \{\s*if \(!gps\) return;[\s\S]*?return \(\) => window\.clearTimeout\(timeout\);\s*\}, \[gps\]\);/,
  );
});
