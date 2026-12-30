import test from "node:test";
import assert from "node:assert/strict";
import {
  PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX,
  PASSWORD_RESET_ACTIVE_WORKFLOW_STATUSES,
  PASSWORD_RESET_LEGACY_AUTHORIZED_INDEX,
  matchesPasswordResetLegacyAuthorizedIndex,
  matchesPasswordResetActiveWorkflowIndex,
} from "../src/config/passwordResetWorkflowIndex.js";
import {
  analyzePasswordResetWorkflowRecords,
} from "../src/config/passwordResetWorkflowIndexMigration.js";
import PasswordResetAuthorization from "../src/modules/users/passwordResetAuthorization.model.js";

const userId = "64b000000000000000000001";
const record = (id, overrides = {}) => ({
  _id: id,
  targetUserId: userId,
  targetRole: "employee",
  status: "authorized",
  expiresAt: new Date("2027-01-01T00:00:00.000Z"),
  ...overrides,
});

test("active workflow index uniquely keys the active marker with an ObjectId partial filter", () => {
  assert.deepEqual(PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX, {
    key: { activeResetTargetUserId: 1 },
    unique: true,
    partialFilterExpression: {
      activeResetTargetUserId: { $type: "objectId" },
    },
    name: "password_reset_one_active_workflow_per_user",
  });
  assert.deepEqual(PASSWORD_RESET_ACTIVE_WORKFLOW_STATUSES, [
    "pendingApproval",
    "authorized",
    "otpVerified",
  ]);
  assert.equal(
    matchesPasswordResetActiveWorkflowIndex(PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX),
    true,
  );
});

test("legacy authorized-only index definition remains compatible", () => {
  assert.deepEqual(PASSWORD_RESET_LEGACY_AUTHORIZED_INDEX, {
    key: { targetUserId: 1 },
    unique: true,
    partialFilterExpression: { status: "authorized" },
    name: "password_reset_one_authorized_per_user",
  });
  assert.equal(
    matchesPasswordResetLegacyAuthorizedIndex(
      PASSWORD_RESET_LEGACY_AUTHORIZED_INDEX,
    ),
    true,
  );
});

test("reset authorization model cannot create or sync indexes at startup", () => {
  assert.equal(PasswordResetAuthorization.schema.options.autoIndex, false);
  assert.equal(PasswordResetAuthorization.schema.options.autoCreate, false);
});

test("migration analysis separates stale authorizations before identifying active duplicates", () => {
  const now = new Date("2026-12-30T00:00:00.000Z");
  const result = analyzePasswordResetWorkflowRecords(
    [
      record("64b000000000000000000011", {
        expiresAt: new Date("2026-12-29T00:00:00.000Z"),
      }),
      record("64b000000000000000000012", {
        status: "pendingApproval",
        expiresAt: null,
      }),
    ],
    now,
  );
  assert.deepEqual(result.expiredActiveIds, ["64b000000000000000000011"]);
  assert.deepEqual(result.duplicates, []);
  assert.deepEqual(result.backfillIds, ["64b000000000000000000012"]);
});

test("migration analysis reports duplicate active and malformed legacy records without mutation", () => {
  const now = new Date("2026-12-30T00:00:00.000Z");
  const result = analyzePasswordResetWorkflowRecords(
    [
      record("64b000000000000000000021"),
      record("64b000000000000000000022", { status: "otpVerified" }),
      record("64b000000000000000000023", { targetUserId: null }),
      record("64b000000000000000000024", { expiresAt: null }),
    ],
    now,
  );
  assert.deepEqual(result.duplicates, [
    {
      targetUserId: userId,
      authorizationIds: [
        "64b000000000000000000021",
        "64b000000000000000000022",
      ],
    },
  ]);
  assert.deepEqual(result.malformed, [
    { id: "64b000000000000000000023", issue: "missing-target-user-id" },
    { id: "64b000000000000000000024", issue: "missing-authorization-expiry" },
  ]);
});
