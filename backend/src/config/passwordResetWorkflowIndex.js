export const PASSWORD_RESET_ACTIVE_WORKFLOW_STATUSES = Object.freeze([
  "pendingApproval",
  "authorized",
  "otpVerified",
]);

export const PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX = Object.freeze({
  key: Object.freeze({ activeResetTargetUserId: 1 }),
  unique: true,
  partialFilterExpression: Object.freeze({
    activeResetTargetUserId: Object.freeze({ $type: "objectId" }),
  }),
  name: "password_reset_one_active_workflow_per_user",
});

export const PASSWORD_RESET_LEGACY_AUTHORIZED_INDEX = Object.freeze({
  key: Object.freeze({ targetUserId: 1 }),
  unique: true,
  partialFilterExpression: Object.freeze({ status: "authorized" }),
  name: "password_reset_one_authorized_per_user",
});

export const matchesPasswordResetLegacyAuthorizedIndex = (index) =>
  Boolean(
    index?.name === PASSWORD_RESET_LEGACY_AUTHORIZED_INDEX.name &&
      index?.unique === PASSWORD_RESET_LEGACY_AUTHORIZED_INDEX.unique &&
      JSON.stringify(index.key) ===
        JSON.stringify(PASSWORD_RESET_LEGACY_AUTHORIZED_INDEX.key) &&
      JSON.stringify(index.partialFilterExpression) ===
        JSON.stringify(
          PASSWORD_RESET_LEGACY_AUTHORIZED_INDEX.partialFilterExpression,
        ),
  );

export const matchesPasswordResetActiveWorkflowIndex = (index) =>
  Boolean(
    index?.name === PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.name &&
      index?.unique === true &&
      JSON.stringify(index.key) ===
        JSON.stringify(PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.key) &&
      JSON.stringify(index.partialFilterExpression) ===
        JSON.stringify(
          PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.partialFilterExpression,
        ),
  );
