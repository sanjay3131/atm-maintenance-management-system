import { PASSWORD_RESET_ACTIVE_WORKFLOW_STATUSES } from "./passwordResetWorkflowIndex.js";

const isValidObjectId = (value) =>
  value != null &&
  typeof value.toString === "function" &&
  /^[a-f\d]{24}$/i.test(value.toString());

export const analyzePasswordResetWorkflowRecords = (records, now = new Date()) => {
  const active = records.filter((record) =>
    PASSWORD_RESET_ACTIVE_WORKFLOW_STATUSES.includes(record.status),
  );
  const expired = [];
  const malformed = [];
  const stillActive = [];

  for (const record of active) {
    if (!isValidObjectId(record.targetUserId)) {
      malformed.push({ id: String(record._id), issue: "missing-target-user-id" });
      continue;
    }
    if (record.status === "pendingApproval") {
      stillActive.push(record);
      continue;
    }
    const expiresAt = record.expiresAt ? new Date(record.expiresAt) : null;
    if (!expiresAt || Number.isNaN(expiresAt.getTime())) {
      malformed.push({ id: String(record._id), issue: "missing-authorization-expiry" });
    } else if (expiresAt <= now) {
      expired.push(record);
    } else {
      stillActive.push(record);
    }
  }

  const byTarget = new Map();
  for (const record of stillActive) {
    const targetId = String(record.targetUserId);
    const group = byTarget.get(targetId) ?? [];
    group.push(String(record._id));
    byTarget.set(targetId, group);
  }
  const duplicates = [...byTarget.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([targetUserId, ids]) => ({ targetUserId, authorizationIds: ids }));

  return {
    activeCount: active.length,
    expiredActiveIds: expired.map((record) => String(record._id)),
    malformed,
    duplicates,
    backfillIds: stillActive
      .filter(
        (record) =>
          !isValidObjectId(record.activeResetTargetUserId) ||
          String(record.activeResetTargetUserId) !== String(record.targetUserId),
      )
      .map((record) => String(record._id)),
  };
};
