import test from "node:test";
import assert from "node:assert/strict";
import {
  LOCATION_WORKFLOW_INDEXES,
  classifyLocationWorkflowIndex,
  matchesLocationWorkflowIndex,
} from "../src/config/locationWorkflowIndexSpecs.js";

const candidate = (name, key, partialFilterExpression) => ({
  name,
  key,
  unique: true,
  partialFilterExpression,
});

test("classifies legacy ATM location indexes", () => {
  const legacyTask = candidate(
    "atmId_1",
    { atmId: 1 },
    { active: true },
  );
  const legacyRequest = candidate(
    "atmId_pending_unique",
    { atmId: 1 },
    { status: "PENDING" },
  );

  assert.equal(
    classifyLocationWorkflowIndex("tasks", legacyTask),
    "legacy",
  );
  assert.equal(
    classifyLocationWorkflowIndex("requests", legacyRequest),
    "legacy",
  );
});

test("classifies exact incompatible $exists replacement indexes", () => {
  const cases = [
    ["tasks", candidate("atmId_active_unique_v2", { atmId: 1 }, {
      active: true,
      atmId: { $exists: true },
    })],
    ["tasks", candidate("branchId_active_unique", { branchId: 1 }, {
      active: true,
      targetType: "BRANCH",
      branchId: { $exists: true },
    })],
    ["requests", candidate("atmId_pending_unique_v2", { atmId: 1 }, {
      status: "PENDING",
      atmId: { $exists: true },
    })],
    ["requests", candidate("branchId_pending_unique", { branchId: 1 }, {
      status: "PENDING",
      targetType: "BRANCH",
      branchId: { $exists: true },
    })],
  ];

  for (const [kind, index] of cases) {
    assert.equal(
      classifyLocationWorkflowIndex(kind, index),
      "incompatible",
    );
  }
});

test("classifies exact $type replacement indexes and rejects altered filters", () => {
  for (const [kind, definition] of [
    ["tasks", LOCATION_WORKFLOW_INDEXES.tasks.required[0]],
    ["tasks", LOCATION_WORKFLOW_INDEXES.tasks.required[1]],
    ["requests", LOCATION_WORKFLOW_INDEXES.requests.required[0]],
    ["requests", LOCATION_WORKFLOW_INDEXES.requests.required[1]],
  ]) {
    assert.equal(
      classifyLocationWorkflowIndex(kind, {
        ...definition,
        v: 2,
      }),
      "required",
    );
  }

  assert.equal(
    classifyLocationWorkflowIndex(
      "requests",
      candidate("atmId_pending_unique_v2", { atmId: 1 }, {
        status: "PENDING",
        atmId: { $exists: true, $type: "objectId" },
      }),
    ),
    "unknown",
  );
});

test("mixed legacy and replacement indexes remain explicitly classified", () => {
  const legacy = candidate("atmId_1", { atmId: 1 }, { active: true });
  const incompatible = candidate(
    "atmId_active_unique_v2",
    { atmId: 1 },
    { active: true, atmId: { $exists: true } },
  );
  const required = LOCATION_WORKFLOW_INDEXES.tasks.required[1];

  assert.equal(classifyLocationWorkflowIndex("tasks", legacy), "legacy");
  assert.equal(
    classifyLocationWorkflowIndex("tasks", incompatible),
    "incompatible",
  );
  assert.equal(
    classifyLocationWorkflowIndex("tasks", required),
    "required",
  );
});

test("unknown unique location index definitions do not match known specifications", () => {
  const unknown = candidate(
    "unexpected_location_index",
    { branchId: 1, atmId: 1 },
    { status: "PENDING" },
  );
  assert.equal(
    classifyLocationWorkflowIndex("requests", unknown),
    "unknown",
  );
  assert.equal(
    matchesLocationWorkflowIndex(
      unknown,
      LOCATION_WORKFLOW_INDEXES.requests.required[1],
    ),
    false,
  );
});
