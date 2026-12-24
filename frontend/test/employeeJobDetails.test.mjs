import assert from "node:assert/strict";
import test from "node:test";
import {
  canLoadEmployeeMaterialUsage,
  getEmployeeFieldworkProgress,
  getEmployeeGpsWorkflowStatus,
  getEmployeeJobDetailsScreen,
  getEmployeeMaterialUsageVisibility,
  getEmployeeWorkflowStages,
} from "../src/features/jobs/utils/employeeJobDetails.utils.ts";
import { employeeLanguageClasses } from "../src/features/employee-portal/employeeLanguage.utils.ts";
import {
  getEmployeeJobsPage,
  getEmployeeJobsStatusChange,
  getEmployeeJobsStatusHref,
  getEmployeeJobStatusClassName,
  parseEmployeeJobStatusFilter,
} from "../src/features/jobs/utils/employeeJobs.utils.ts";
import {
  getEmployeeJobGpsTarget,
  getEmployeeJobTargetDetails,
} from "../src/features/jobs/utils/employeeJobTarget.utils.ts";

test("employee layout class helper selects Tamil-only layout classes", () => {
  assert.equal(
    employeeLanguageClasses("ta", "english-layout", "tamil-layout"),
    "tamil-layout",
  );
  assert.equal(
    employeeLanguageClasses("en", "english-layout", "tamil-layout"),
    "english-layout",
  );
});


test("employee dashboard status links target supported server-filtered statuses", () => {
  assert.equal(getEmployeeJobsStatusHref(), "/employee/jobs");
  assert.equal(getEmployeeJobsStatusHref("ASSIGNED"), "/employee/jobs?status=ASSIGNED");
  assert.equal(getEmployeeJobsStatusHref("IN_PROGRESS"), "/employee/jobs?status=IN_PROGRESS");
  assert.equal(getEmployeeJobsStatusHref("COMPLETED"), "/employee/jobs?status=COMPLETED");
});

test("employee jobs list reads valid status filters from the URL", () => {
  assert.deepEqual(parseEmployeeJobStatusFilter(null), { kind: "all" });
  assert.deepEqual(parseEmployeeJobStatusFilter(""), { kind: "all" });
  assert.deepEqual(parseEmployeeJobStatusFilter("IN_PROGRESS"), {
    kind: "valid",
    status: "IN_PROGRESS",
  });
  assert.deepEqual(parseEmployeeJobStatusFilter("INVALID"), {
    kind: "invalid",
  });
});

test("changing or clearing the employee job status filter resets pagination", () => {
  assert.deepEqual(getEmployeeJobsStatusChange("ASSIGNED", 4), {
    status: "ASSIGNED",
    page: 1,
  });
  assert.deepEqual(getEmployeeJobsStatusChange("ALL", 3), {
    status: "ALL",
    page: 1,
  });
  assert.deepEqual(getEmployeeJobsStatusChange("COMPLETED", 1), {
    status: "COMPLETED",
    page: 1,
  });
  assert.equal(getEmployeeJobsPage("ASSIGNED", "IN_PROGRESS", 4), 1);
  assert.equal(getEmployeeJobsPage("IN_PROGRESS", "IN_PROGRESS", 4), 4);
  assert.equal(getEmployeeJobsPage("IN_PROGRESS", null, 2), 1);
});

test("employee job status styling distinguishes active, completed, and exceptional states", () => {
  assert.match(getEmployeeJobStatusClassName("IN_PROGRESS"), /bg-primary\/10/);
  assert.match(getEmployeeJobStatusClassName("COMPLETED"), /bg-emerald-500\/10/);
  assert.match(getEmployeeJobStatusClassName("CANCELLED"), /bg-destructive\/10/);
  assert.match(getEmployeeJobStatusClassName("CLOSED"), /bg-muted/);
});

test("employee job target details use ATM and Branch display data without exposing database IDs", () => {
  const atm = getEmployeeJobTargetDetails({
    targetType: "ATM",
    atmId: {
      _id: "atm-database-id",
      atmId: "ATM-104",
      clientAtmId: "CLIENT-104",
      locationName: "Central Market",
      address: "12 Main Road",
      bank: "Example Bank",
    },
  });
  assert.deepEqual(atm, {
    type: "ATM",
    identity: "CLIENT-104",
    name: "Central Market",
    address: "12 Main Road",
    city: null,
    bankName: "Example Bank",
  });
  assert.equal(
    getEmployeeJobTargetDetails({
      targetType: "ATM",
      atmId: "atm-database-id",
    }).identity,
    null,
  );

  const branch = getEmployeeJobTargetDetails({
    targetType: "BRANCH",
    branchId: {
      _id: "branch-database-id",
      branchCode: "BR-104",
      branchName: "Central Branch",
      address: "12 Main Road",
      city: "Chennai",
      bankId: "bank-database-id",
    },
    branchSnapshot: {
      branchId: "branch-database-id",
      branchCode: "BR-104",
      branchName: "Central Branch",
      address: "12 Main Road",
      city: "Chennai",
      bankId: "bank-database-id",
      bankName: "Example Bank",
      locationConfigured: true,
      capturedAt: "2025-01-01T00:00:00.000Z",
    },
  });
  assert.deepEqual(branch, {
    type: "BRANCH",
    identity: "BR-104",
    name: "Central Branch",
    address: "12 Main Road",
    city: "Chennai",
    bankName: "Example Bank",
  });
  assert.equal(JSON.stringify(branch).includes("database-id"), false);
  assert.deepEqual(
    getEmployeeJobTargetDetails({ branchId: "branch-database-id" }),
    {
      type: "BRANCH",
      identity: null,
      name: null,
      address: null,
      city: null,
      bankName: null,
    },
  );
});

test("employee job detail screens follow authoritative job status", () => {
  assert.equal(getEmployeeJobDetailsScreen("ASSIGNED"), "assigned");
  assert.equal(getEmployeeJobDetailsScreen("ACCEPTED"), "accepted");
  assert.equal(getEmployeeJobDetailsScreen("ON_HOLD"), "on-hold");
  assert.equal(getEmployeeJobDetailsScreen("IN_PROGRESS"), "in-progress");
  assert.equal(getEmployeeJobDetailsScreen("COMPLETED"), "completed");
  assert.equal(getEmployeeJobDetailsScreen("VERIFIED"), "completed");
  assert.equal(getEmployeeJobDetailsScreen("APPROVED"), "completed");
  assert.equal(getEmployeeJobDetailsScreen("CLOSED"), "completed");
  assert.equal(getEmployeeJobDetailsScreen("REJECTED"), "other");
});

test("employee workflow stages never treat restored GPS flags as fresh evidence", () => {
  const assigned = getEmployeeWorkflowStages({
    status: "ASSIGNED",
    gpsValidated: false,
    beforePhotos: [],
    afterPhotos: [],
  });
  assert.deepEqual(assigned.map((stage) => stage.state), [
    "not-started",
    "not-started",
    "not-started",
    "not-started",
    "not-started",
  ]);
  assert.deepEqual(
    assigned.map((stage) => stage.id),
    ["gps", "before", "work", "after", "review"],
  );
  assert.deepEqual(
    assigned.map((stage) => stage.label),
    [
      "GPS Verification",
      "Before Maintenance Photos",
      "Maintenance Work",
      "After Maintenance Photos",
      "Review & Complete",
    ],
  );

  const inProgress = getEmployeeWorkflowStages({
    status: "IN_PROGRESS",
    gpsValidated: true,
    beforePhotos: [
      { photoType: "before", url: "before-1" },
      { photoType: "before", url: "before-2" },
      { photoType: "before", url: "before-3" },
    ],
    afterPhotos: [],
  });
  assert.deepEqual(inProgress.map((stage) => stage.state), [
    "not-started",
    "completed",
    "in-progress",
    "not-started",
    "needs-attention",
  ]);
  assert.equal(inProgress[0].id, "gps");
  assert.equal(inProgress[0].state, "not-started");

  const completed = getEmployeeWorkflowStages({
    status: "COMPLETED",
    gpsValidated: true,
    beforePhotos: [],
    afterPhotos: [],
  });
  assert.ok(completed.every((stage) => stage.state === "completed"));
});

test("GPS step status requires target verification and preserves the workflow latch", () => {
  const base = {
    hasTargetCoordinates: true,
    hasCapture: true,
    isFresh: true,
    distance: 20,
    isLocating: false,
    hasError: false,
    isVerified: false,
  };

  assert.equal(getEmployeeGpsWorkflowStatus(base), "completed");
  assert.equal(
    getEmployeeGpsWorkflowStatus({ ...base, distance: 21 }),
    "needs-attention",
  );
  assert.equal(
    getEmployeeGpsWorkflowStatus({ ...base, isFresh: false }),
    "needs-attention",
  );
  assert.equal(
    getEmployeeGpsWorkflowStatus({ ...base, distance: null }),
    "needs-attention",
  );
  assert.equal(
    getEmployeeGpsWorkflowStatus({ ...base, hasTargetCoordinates: false }),
    "needs-attention",
  );
  assert.equal(getEmployeeGpsWorkflowStatus({ ...base, hasError: true }), "needs-attention");
  assert.equal(
    getEmployeeGpsWorkflowStatus({
      ...base,
      isVerified: true,
      isFresh: false,
      distance: null,
    }),
    "completed",
  );
  assert.equal(
    getEmployeeGpsWorkflowStatus({
      ...base,
      hasCapture: false,
      isFresh: false,
      distance: null,
      isLocating: true,
      isVerified: false,
    }),
    "in-progress",
  );
  assert.equal(
    getEmployeeGpsWorkflowStatus({
      ...base,
      hasCapture: false,
      isFresh: false,
      distance: null,
      isVerified: false,
    }),
    "not-started",
  );
});

test("employee GPS targets resolve ATM, authoritative Branch snapshots, and unconfigured-snapshot fallback", () => {
  const atm = getEmployeeJobGpsTarget({
    targetType: "ATM",
    atmId: {
      _id: "atm-1",
      locationConfigured: true,
      location: { type: "Point", coordinates: [0, 0] },
    },
  });
  assert.equal(atm.target?.targetType, "ATM");
  assert.equal(atm.target?.latitude, 0);
  assert.equal(atm.target?.longitude, 0);

  const baseSnapshot = {
    branchId: "branch-1",
    branchCode: "BR-1",
    branchName: "Central Branch",
    address: "1 Main Road",
    city: "Chennai",
    bankId: "bank-1",
    bankName: "Example Bank",
    locationConfigured: true,
    location: { type: "Point", coordinates: [80.2, 13.1] },
    capturedAt: "2025-01-01T00:00:00.000Z",
  };
  const configuredSnapshot = getEmployeeJobGpsTarget({
    targetType: "BRANCH",
    branchId: {
      _id: "branch-1",
      locationConfigured: true,
      location: { type: "Point", coordinates: [81, 14] },
    },
    branchSnapshot: baseSnapshot,
  });
  assert.deepEqual(
    {
      latitude: configuredSnapshot.target?.latitude,
      longitude: configuredSnapshot.target?.longitude,
      locationSource: configuredSnapshot.target?.locationSource,
    },
    {
      latitude: 13.1,
      longitude: 80.2,
      locationSource: "BRANCH_SNAPSHOT",
    },
  );

  const fallback = getEmployeeJobGpsTarget({
    targetType: "BRANCH",
    branchId: {
      _id: "branch-1",
      locationConfigured: true,
      location: { type: "Point", coordinates: [0, 0] },
    },
    branchSnapshot: {
      ...baseSnapshot,
      locationConfigured: false,
      location: undefined,
    },
  });
  assert.deepEqual(
    {
      latitude: fallback.target?.latitude,
      longitude: fallback.target?.longitude,
      locationSource: fallback.target?.locationSource,
    },
    {
      latitude: 0,
      longitude: 0,
      locationSource: "BRANCH_CURRENT_FALLBACK",
    },
  );
});

test("employee GPS target resolution fails closed for malformed Branch snapshots and missing fallback targets", () => {
  const snapshot = {
    branchId: "branch-1",
    branchCode: "BR-1",
    branchName: "Central Branch",
    address: "1 Main Road",
    city: "Chennai",
    bankId: "bank-1",
    bankName: "Example Bank",
    locationConfigured: false,
    capturedAt: "2025-01-01T00:00:00.000Z",
  };
  const invalidSnapshot = getEmployeeJobGpsTarget({
    targetType: "BRANCH",
    branchId: {
      _id: "branch-1",
      locationConfigured: true,
      location: { type: "Point", coordinates: [80, 13] },
    },
    branchSnapshot: {
      ...snapshot,
      locationConfigured: true,
      location: { type: "Point", coordinates: [181, 13] },
    },
  });
  assert.equal(invalidSnapshot.target, undefined);
  assert.match(invalidSnapshot.error, /snapshot is invalid/i);

  const corruptedSnapshotDoesNotFallback = getEmployeeJobGpsTarget({
    targetType: "BRANCH",
    branchId: {
      _id: "branch-1",
      locationConfigured: true,
      location: { type: "Point", coordinates: [80, 13] },
    },
    branchSnapshot: {
      ...snapshot,
      location: { type: "Point", coordinates: [80, 13] },
    },
  });
  assert.equal(corruptedSnapshotDoesNotFallback.target, undefined);
  assert.match(corruptedSnapshotDoesNotFallback.error, /snapshot is invalid/i);

  const unavailableFallback = getEmployeeJobGpsTarget({
    targetType: "BRANCH",
    branchId: "branch-1",
    branchSnapshot: snapshot,
  });
  assert.equal(unavailableFallback.target, undefined);
  assert.match(unavailableFallback.error, /Branch in Branch Master/i);
});

test("employee fieldwork progress counts only persisted photos of the matching type", () => {
  for (const beforeCount of [0, 1, 2, 3]) {
    const progress = getEmployeeFieldworkProgress({
      beforePhotos: [
        ...Array.from({ length: beforeCount }, (_, index) => ({
          _id: `before-${index}`,
          photoType: "before",
          url: `https://photos.example/before-${index}.jpg`,
        })),
        {
          _id: "pending-preview",
          photoType: "before",
          thumbnailUrl: "blob:pending-preview",
        },
        {
          _id: "wrong-type",
          photoType: "after",
          url: "https://photos.example/after.jpg",
        },
      ],
      afterPhotos: [],
    });

    assert.equal(progress.before, beforeCount);
    assert.equal(progress.after, 0);
    assert.equal(progress.uploaded, beforeCount);
    assert.equal(progress.required, 6);
  }
});

test("does not load employee material history before job acceptance", () => {
  assert.equal(canLoadEmployeeMaterialUsage("PENDING"), false);
  assert.equal(canLoadEmployeeMaterialUsage("ASSIGNED"), false);
  assert.equal(canLoadEmployeeMaterialUsage("ACCEPTED"), true);
  assert.equal(canLoadEmployeeMaterialUsage("IN_PROGRESS"), true);
});

test("shows recorded materials only when actual usage exists", () => {
  assert.deepEqual(
    getEmployeeMaterialUsageVisibility("IN_PROGRESS", 0),
    { canRecord: true, showUsage: false },
  );
  assert.deepEqual(
    getEmployeeMaterialUsageVisibility("COMPLETED", 0),
    { canRecord: false, showUsage: false },
  );
  assert.deepEqual(
    getEmployeeMaterialUsageVisibility("IN_PROGRESS", 2),
    { canRecord: true, showUsage: true },
  );
  assert.deepEqual(
    getEmployeeMaterialUsageVisibility("COMPLETED", 1),
    { canRecord: false, showUsage: true },
  );
  assert.deepEqual(
    getEmployeeMaterialUsageVisibility("ACCEPTED", 0),
    { canRecord: false, showUsage: false },
  );
  assert.deepEqual(
    getEmployeeMaterialUsageVisibility("IN_PROGRESS", 1),
    { canRecord: true, showUsage: true },
  );
});

test("fieldwork progress counts only persisted photos with usable URLs", () => {
  assert.deepEqual(
    getEmployeeFieldworkProgress({
      beforePhotos: [
        { photoType: "before", url: "/before-1.jpg" },
        { photoType: "after", url: "/wrong-type.jpg" },
        { photoType: "before", url: null },
        null,
      ],
      afterPhotos: [
        { photoType: "after", url: "/after-1.jpg" },
        { photoType: "after", url: "/after-2.jpg" },
      ],
    }),
    { before: 1, after: 2, uploaded: 3, required: 6, percent: 50 },
  );
});

test("fieldwork progress caps photo counts at the existing requirement", () => {
  const photos = Array.from({ length: 5 }, (_, index) => ({
    photoType: "before",
    url: `/before-${index}.jpg`,
  }));

  assert.deepEqual(
    getEmployeeFieldworkProgress({
      beforePhotos: photos,
      afterPhotos: photos.map((photo) => ({
        ...photo,
        photoType: "after",
      })),
    }),
    { before: 3, after: 3, uploaded: 6, required: 6, percent: 100 },
  );
});
