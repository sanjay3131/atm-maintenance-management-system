import ApiError from "../../utils/ApiError.js";
import AccountSecurityAudit from "./accountSecurityAudit.model.js";

const ROLES = new Set([
  "admin",
  "employee",
  "superAdmin",
  "supervisor",
  "customer",
  "user",
  "unknown",
]);
const METADATA_RULES = {
  role: (value) => typeof value === "string" && ROLES.has(value),
  attemptedRole: (value) => typeof value === "string" && ROLES.has(value),
  purpose: (value) =>
    value === "account-setup" || value === "password-reset",
  sendCount: (value) =>
    Number.isInteger(value) && value >= 0 && value <= 100,
  recipientCount: (value) =>
    Number.isInteger(value) && value >= 0 && value <= 100,
  failedAttempts: (value) =>
    Number.isInteger(value) && value >= 0 && value <= 100,
  deliveryState: (value) =>
    ["pending", "dispatching", "accepted", "sent", "failed", "uncertain"].includes(
      value,
    ),
  targetRole: (value) => value === "admin" || value === "employee",
  reason: (value) =>
    ["email-changed", "role-changed", "status-changed"].includes(value),
};

const validateMetadata = (metadata) => {
  if (
    metadata === null ||
    typeof metadata !== "object" ||
    Array.isArray(metadata)
  ) {
    throw new ApiError(400, "Invalid account security audit metadata");
  }
  for (const [key, value] of Object.entries(metadata)) {
    if (!METADATA_RULES[key]?.(value)) {
      throw new ApiError(400, "Invalid account security audit metadata");
    }
  }
  return metadata;
};

export const appendAccountSecurityAuditEvent = async ({
  actorId = null,
  targetId = null,
  invitationId = null,
  authorizationId = null,
  eventType,
  metadata = {},
  session,
}) => {
  const created = await AccountSecurityAudit.create(
    [
      {
        actorId,
        targetId,
        invitationId,
        authorizationId,
        eventType,
        metadata: validateMetadata(metadata),
      },
    ],
    session ? { session } : undefined,
  );
  return Array.isArray(created) ? created[0] : created ?? null;
};
