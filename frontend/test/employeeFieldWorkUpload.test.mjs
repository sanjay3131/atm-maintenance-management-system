import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const panelPath = new URL(
  "../src/features/jobs/components/EmployeeFieldWorkPanel.tsx",
  import.meta.url,
);
const servicePath = new URL(
  "../src/features/jobs/services/jobs.service.ts",
  import.meta.url,
);
const queuePath = new URL(
  "../src/features/jobs/utils/photoUploadQueue.ts",
  import.meta.url,
);
const i18nPath = new URL(
  "../src/features/employee-portal/i18n.tsx",
  import.meta.url,
);

const [panel, service, queue, i18n] = await Promise.all([
  readFile(panelPath, "utf8"),
  readFile(servicePath, "utf8"),
  readFile(queuePath, "utf8"),
  readFile(i18nPath, "utf8"),
]);

test("employee photo upload sends one pending photo per request", () => {
  assert.match(panel, /files: \[pendingPhoto\.file\]/);
  assert.match(service, /files\.forEach\(\(file\) => formData\.append\("photos"/);
  assert.match(service, /formData\.append\("clientPhotoId", clientPhotoId\)/);
  assert.match(
    panel,
    /clientPhotoId: pendingPhoto\.clientPhotoId/,
  );
});

test("prepared photos receive stable client identities separate from fingerprints", () => {
  assert.match(panel, /interface PendingPhoto \{[\s\S]*clientPhotoId: string;/);
  assert.match(panel, /clientPhotoId: crypto\.randomUUID\(\)/);
  assert.match(
    panel,
    /id = getFileId\(preparedFile\)[\s\S]*clientPhotoId: crypto\.randomUUID\(\)/,
  );
  assert.doesNotMatch(panel, /clientPhotoId: id/);
});

test("retries reuse the pending photo client identity and replacements create a new one", () => {
  assert.match(
    panel,
    /clientPhotoId: pendingPhoto\.clientPhotoId/,
  );
  assert.match(
    panel,
    /photo\.id === target\.id \? accepted\[0\] : photo/,
  );
  assert.match(panel, /clientPhotoId: crypto\.randomUUID\(\)/);
});

test("employee photo upload processes pending photos sequentially", () => {
  assert.match(panel, /processPhotoUploadQueue\(\{/);
  assert.match(
    panel,
    /processPhoto: async \(pendingPhoto\) => \{[\s\S]*?await uploadMutation\.mutateAsync\(\{[\s\S]*?files: \[pendingPhoto\.file\]/,
  );
  assert.match(queue, /for \(const photo of photos\)/);
  assert.match(queue, /await processPhoto\(photo\)/);
  assert.match(panel, /finalizationPending !== true/);
  assert.match(panel, /finalizePendingIntent\(/);
});

test("successful upload automatically finalizes and preserves retryable pending state", () => {
  assert.match(queue, /statuses\[photo\.id\] !== "finalization-pending"/);
  assert.match(panel, /"finalization-pending"/);
  assert.match(panel, /useFinalizeJobPhoto/);
  assert.match(panel, /finalizationPending !== false/);
});

test("progress is associated with the active pending photo ID", () => {
  assert.match(panel, /photoId: pendingPhoto\.id/);
  assert.match(panel, /current\?\.photoId === pendingPhoto\.id/);
  assert.match(panel, /activeUpload\?\.photoId === pendingPhoto\.id/);
});

test("uncertain upload outcomes require verification and do not retry automatically", () => {
  assert.match(panel, /pendingUploadStatuses\[pendingPhoto\.id\]/);
  assert.match(panel, /ambiguous \? "verification" : "failed"/);
  assert.match(panel, /Photo upload response was not confirmed/);
  assert.match(queue, /statuses\[photo\.id\] !== "verification"/);
});

test("pending upload intents are hydrated idempotently after remount", () => {
  assert.match(service, /getPendingJobPhotoUploads/);
  assert.match(service, /\/photos\/job\/\$\{jobId\}\/pending/);
  assert.match(panel, /setPendingIntentRecords/);
  assert.match(panel, /new Map\(records\.map\(\(record\) => \[record\.clientPhotoId, record\]\)\)/);
  assert.match(panel, /Some uploaded photos are awaiting finalization/);
  assert.match(panel, /createFinalizationRetryCoordinator/);
  assert.match(panel, /record\.state === "uploaded"/);
});

test("pending finalization can be retried without remounting or re-uploading", () => {
  assert.match(panel, /retryPendingFinalization = useCallback/);
  assert.match(
    panel,
    /void finalizePendingIntent\(record\.uploadIntentId, undefined, undefined, true\)/,
  );
  assert.match(panel, /record\.state === "uploaded"[\s\S]*t\("Retry"\)/);
  assert.match(panel, /coordinator\.retry\(uploadIntentId, attempt\)/);
});

test("repeated finalization retry clicks remain serialized", () => {
  assert.match(
    panel,
    /record\.state !== "uploaded"[\s\S]*finalizationCoordinatorRef\.current\.isLocked\(\)/,
  );
  assert.match(panel, /disabled=\{finalizingIntentId !== null\}/);
  assert.match(panel, /coordinator\.isLocked\(\)/);
});

test("Before and After uploads share the same independent photo-type flow", () => {
  assert.match(panel, /const photoTypes: Array/);
  assert.match(panel, /\{ type: "before", title: "Before photos" \}/);
  assert.match(panel, /\{ type: "after", title: "After photos" \}/);
  assert.match(panel, /REQUIRED_PHOTOS_PER_TYPE/);
});

test("After Photos is a dedicated visible workflow section with three saved slots", () => {
  assert.match(panel, /const renderAfterPhotoStep = \(\) =>/);
  assert.match(panel, /id="employee-after-photos"/);
  assert.match(panel, /\{t\("After Maintenance Photos"\)\}/);
  assert.match(panel, /aria-label=\{t\("After photo progress"\)\}/);
  assert.match(panel, /Array\.from\(\{\s*length: REQUIRED_PHOTOS_PER_TYPE\s*\}/);
  assert.match(panel, /<AfterPhotoSlot/);
  assert.match(panel, /persistedCount === REQUIRED_PHOTOS_PER_TYPE/);
  assert.match(panel, /All three After photos are uploaded and saved/);
});

test("Review and completion remain visible and summarize real readiness evidence", () => {
  assert.match(panel, /t\("Job Completion Review"\)/);
  assert.match(panel, /t\("GPS evidence"\)/);
  assert.match(panel, /t\("Materials Used"\)/);
  assert.match(panel, /t\("Additional Workers"\)/);
  assert.match(panel, /t\("Completion readiness"\)/);
  assert.match(panel, /recordedMaterials\.length/);
  assert.match(panel, /recordedAdditionalWorkers\.length/);
  assert.match(panel, /completeDisabled=\{completionActionDisabled\}/);
  assert.match(panel, /id="employee-job-completion-review-title"/);
  assert.match(panel, /aria-label=\{t\("Missing requirements"\)\}/);
  assert.match(panel, /job\.title/);
  assert.match(panel, /A fresh location is verified when you confirm completion\./);
  assert.match(panel, /maximumAge: 0, timeout: 15000/);
  assert.match(panel, /distanceFromTarget > 20/);
  assert.match(panel, /getOutsideRadiusMessage\(\s*distanceFromTarget,\s*gpsTarget\.targetType/);
});

test("before-work screen renders three slots and gates wizard navigation on persisted photos", () => {
  assert.match(
    panel,
    /Array\.from\(\{\s*length: REQUIRED_PHOTOS_PER_TYPE\s*\}/,
  );
  assert.match(
    panel,
    /const persistedCount = persistedCounts\.before/,
  );
  assert.match(
    panel,
    /aria-valuenow=\{Math\.min\(REQUIRED_PHOTOS_PER_TYPE, persistedCount\)\}/,
  );

  assert.match(
    panel,
    /if \(stepId === "gps"\) \{\s*return gpsVerifiedForWorkflow && gpsReady;[\s\S]*if \(stepId === "before"\) \{\s*return persistedCounts\.before >= REQUIRED_PHOTOS_PER_TYPE;/,
  );
  assert.match(panel, /gps: "Verify your location before proceeding\."/);
  assert.match(
    panel,
    /Save all three Before photos to continue to Perform Work\./,
  );
});

test("before-photo guidance matches the ATM or Branch job target", () => {
  assert.match(
    panel,
    /isBranchJob\s*\?\s*t\(\s*"Capture three clear photos of the Branch work area before work begins\.",?\s*\)\s*:\s*t\(\s*"Capture three clear photos of the full ATM before work begins\.",?\s*\)/,
  );
  assert.match(
    panel,
    /isBranchJob\s*\?\s*t\(\s*"Make sure the relevant Branch equipment and work area are visible in each photo\.",?\s*\)\s*:\s*t\(\s*"Make sure the full ATM is visible in each photo\.",?\s*\)/,
  );
  assert.match(
    i18n,
    /"Capture three clear photos of the Branch work area before work begins\.":\s*"Capture three clear photos of the Branch work area before work begins\."/,
  );
  assert.match(
    i18n,
    /"Capture three clear photos of the Branch work area before work begins\.":\s*"வேலையைத் தொடங்குவதற்கு முன் கிளைப் பணிப் பகுதியைத் தெளிவாகக் காட்டும் மூன்று படங்களை எடுக்கவும்\."/,
  );
  assert.match(
    i18n,
    /"Make sure the relevant Branch equipment and work area are visible in each photo\.":\s*"Make sure the relevant Branch equipment and work area are visible in each photo\."/,
  );
  assert.match(
    i18n,
    /"Make sure the relevant Branch equipment and work area are visible in each photo\.":\s*"ஒவ்வொரு படத்திலும் தொடர்புடைய கிளை உபகரணங்களும் பணிப் பகுதியும் தெளிவாகத் தெரிவதை உறுதிசெய்யவும்\."/,
  );
});
