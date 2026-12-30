import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import mongoose from "mongoose";
import ApiError from "../../utils/ApiError.js";
import {
  matchesPasswordResetActiveWorkflowIndex,
  PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX,
  PASSWORD_RESET_ACTIVE_WORKFLOW_STATUSES,
} from "../../config/passwordResetWorkflowIndex.js";
import { getOtpHmacKey, OtpHmacConfigurationError } from "../../config/otpSecurity.js";
import { sendEmail } from "../../services/email.service.js";
import { disconnectUserSockets } from "../../realtime/socket.js";
import { hashPassword } from "../auth/auth.utils.js";
import { appendAccountSecurityAuditEvent as audit } from "./accountSecurityAudit.service.js";
import {
  emitPersistedNotifications,
  persistNotificationsInTransaction,
} from "../notification/notification.service.js";
import Employee from "../employees/employee.model.js";
import {
  passwordChangedEmail,
  passwordResetOtpEmail,
} from "./accountInvitation.emailTemplates.js";
import { getPasswordResetVerificationUrl } from "./accountInvitation.service.js";
import PasswordResetAuthorization from "./passwordResetAuthorization.model.js";
import User from "./user.model.js";

export const PASSWORD_RESET_TTL_MS = 24 * 60 * 60 * 1000;
export const PASSWORD_RESET_OTP_TTL_MS = 5 * 60 * 1000;
export const PASSWORD_RESET_RESEND_COOLDOWN_MS = 60 * 1000;
export const PASSWORD_RESET_COMPLETION_TTL_MS = 10 * 60 * 1000;
export const PASSWORD_RESET_MAX_SENDS = 6;
export const PASSWORD_RESET_MAX_CHALLENGE_FAILURES = 5;
export const PASSWORD_RESET_MAX_CUMULATIVE_FAILURES = 10;
export const PASSWORD_RESET_DISPATCH_LEASE_MS = 90 * 1000;

const ELIGIBLE_ROLES = ["admin", "employee"];
const ACTIVE_WORKFLOW_STATUSES =
  PASSWORD_RESET_ACTIVE_WORKFLOW_STATUSES;
const sha256 = (value) =>
  createHash("sha256").update(value, "utf8").digest("hex");

const withTransaction = async (operation) => {
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

const getOtpKey = () => {
  try {
    return getOtpHmacKey();
  } catch (error) {
    if (error instanceof OtpHmacConfigurationError) {
      throw new ApiError(503, "Password reset is temporarily unavailable");
    }
    throw error;
  }
};

const requireActiveWorkflowIndex = async () => {
  try {
    const indexes = await PasswordResetAuthorization.collection
      .listIndexes()
      .toArray();
    if (indexes.some(matchesPasswordResetActiveWorkflowIndex)) return;
  } catch (error) {
    console.error(
      "[PasswordReset] Active-workflow index readiness check failed",
      error?.code ?? error?.name ?? "unknown",
    );
    throw new ApiError(503, "Password reset is temporarily unavailable");
  }
  console.error(
    "[PasswordReset] Required active-workflow index is not ready",
    PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.name,
  );
  throw new ApiError(503, "Password reset is temporarily unavailable");
};

export const createPasswordResetOtpDigest = ({
  authorizationId,
  email,
  challengeId,
  code,
  key,
}) =>
  createHmac("sha256", key)
    .update(
      `${String(authorizationId)}:${email.toLowerCase()}:password-reset:${challengeId}:${code}`,
      "utf8",
    )
    .digest("hex");

const isEligibleUser = (user) =>
  Boolean(
    user &&
      user.status === "active" &&
      ELIGIBLE_ROLES.includes(user.userType),
  );

const assertSuperAdmin = (actor) => {
  if (actor?.status !== "active" || actor.userType !== "superAdmin") {
    throw new ApiError(403, "Only a Super Admin can manage password resets");
  }
};

const assertEligibleTarget = (user) => {
  if (!user) throw new ApiError(404, "User not found");
  if (!isEligibleUser(user)) {
    throw new ApiError(
      409,
      "Password reset authorization is limited to active Admin and Employee accounts",
    );
  }
};

const safeAuthorization = (authorization) => ({
  id: String(authorization._id),
  targetUserId: String(authorization.targetUserId),
  targetEmail: authorization.targetEmail,
  targetRole: authorization.targetRole,
  status: authorization.status,
  requestSource: authorization.requestSource ?? "legacy",
  requestedAt: authorization.requestedAt ?? null,
  grantedBy: authorization.grantedBy
    ? String(authorization.grantedBy)
    : null,
  grantedAt: authorization.grantedAt ?? null,
  expiresAt: authorization.expiresAt ?? null,
  rejectedBy: authorization.rejectedBy
    ? String(authorization.rejectedBy)
    : null,
  rejectedAt: authorization.rejectedAt ?? null,
  revokedAt: authorization.revokedAt ?? null,
  expiredAt: authorization.expiredAt ?? null,
  consumedAt: authorization.consumedAt ?? null,
  otpIssuedAt: authorization.otpIssuedAt ?? null,
  otpVerifiedAt: authorization.otpVerifiedAt ?? null,
  otpExpiresAt: authorization.otpExpiresAt ?? null,
  otpResendAvailableAt: authorization.otpResendAvailableAt ?? null,
  otpEmailDeliveryState: authorization.otpEmailDeliveryState ?? null,
  otpDispatchStartedAt: authorization.otpDispatchStartedAt ?? null,
  otpDispatchCompletedAt: authorization.otpDispatchCompletedAt ?? null,
  otpDispatchLeaseUntil: authorization.otpDispatchLeaseUntil ?? null,
  otpSendCount: authorization.otpSendCount,
  otpFailedAttempts: authorization.otpFailedAttempts,
  cumulativeOtpFailedAttempts: authorization.cumulativeOtpFailedAttempts,
});

const safeDigestEqual = (left, right) => {
  if (
    typeof left !== "string" ||
    typeof right !== "string" ||
    !/^[a-f0-9]{64}$/i.test(left) ||
    !/^[a-f0-9]{64}$/i.test(right)
  ) {
    return false;
  }
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
};

const activeAuthorizationFilter = (
  user,
  now,
  statuses = ["authorized"],
) => ({
  targetUserId: user._id,
  targetEmail: user.email,
  targetRole: user.userType,
  status: { $in: statuses },
  expiresAt: { $gt: now },
});

const clearChallengeFields = () => ({
  otpChallengeId: null,
  otpHash: null,
  otpIssuedAt: null,
  otpExpiresAt: null,
  otpDispatchAttemptId: null,
  otpDispatchStartedAt: null,
  otpDispatchCompletedAt: null,
  otpDispatchLeaseUntil: null,
  otpResendAvailableAt: null,
  completionAuthorizationHash: null,
  completionAuthorizationExpiresAt: null,
  completionAuthorizationConsumedAt: null,
});

const createOtpMaterial = ({ authorizationId, email, now, key }) => {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const challengeId = randomBytes(16).toString("base64url");
  const dispatchAttemptId = randomBytes(16).toString("base64url");
  return {
    code,
    challengeId,
    dispatchAttemptId,
    otpHash: createPasswordResetOtpDigest({
      authorizationId,
      email,
      challengeId,
      code,
      key,
    }),
    issuedAt: now,
    expiresAt: new Date(now.getTime() + PASSWORD_RESET_OTP_TTL_MS),
    resendAvailableAt: new Date(
      now.getTime() + PASSWORD_RESET_RESEND_COOLDOWN_MS,
    ),
    dispatchLeaseUntil: new Date(
      now.getTime() + PASSWORD_RESET_DISPATCH_LEASE_MS,
    ),
  };
};

const dispatchStateFromError = (error) =>
  error?.deliveryUncertain === false ? "failed" : "uncertain";

const expireWorkflow = async ({
  authorization,
  actorId = null,
  session,
}) => {
  const now = new Date();
  const result = await PasswordResetAuthorization.updateOne(
    {
      _id: authorization._id,
      status: authorization.status,
      targetUserId: authorization.targetUserId,
    },
    {
      $set: {
        status: "expired",
        activeResetTargetUserId: null,
        expiredAt: now,
        ...clearChallengeFields(),
        otpEmailDeliveryState: null,
      },
    },
    session ? { session } : undefined,
  );
  if (!result.modifiedCount) return false;
  await audit({
    actorId,
    targetId: authorization.targetUserId,
    authorizationId: authorization._id,
    eventType: "password_reset_authorization_expired",
    metadata: { targetRole: authorization.targetRole },
    session,
  });
  return true;
};

const prepareOtpFields = ({ authorizationId, email, now, key }) => {
  const material = createOtpMaterial({ authorizationId, email, now, key });
  return {
    material,
    fields: {
      otpChallengeId: material.challengeId,
      otpHash: material.otpHash,
      otpIssuedAt: material.issuedAt,
      otpExpiresAt: material.expiresAt,
      otpResendAvailableAt: material.resendAvailableAt,
      otpFailedAttempts: 0,
      otpEmailDeliveryState: "dispatching",
      otpDispatchAttemptId: material.dispatchAttemptId,
      otpDispatchStartedAt: material.issuedAt,
      otpDispatchCompletedAt: null,
      otpDispatchLeaseUntil: material.dispatchLeaseUntil,
      completionAuthorizationHash: null,
      completionAuthorizationExpiresAt: null,
      completionAuthorizationConsumedAt: null,
    },
  };
};

const recordDispatchOutcome = async ({
  target,
  authorizationId,
  material,
  state,
}) => {
  const clearFailedChallenge =
    state === "failed"
      ? {
          otpChallengeId: null,
          otpHash: null,
          otpIssuedAt: null,
          otpExpiresAt: null,
        }
      : {};
  await withTransaction(async (session) => {
    await PasswordResetAuthorization.updateOne(
      {
        _id: authorizationId,
        otpDispatchAttemptId: material.dispatchAttemptId,
        status: { $in: ["authorized", "otpVerified", "revoked", "expired"] },
      },
      {
        $set: {
          otpEmailDeliveryState: state,
          otpDispatchCompletedAt: new Date(),
          otpDispatchLeaseUntil: null,
          ...clearFailedChallenge,
        },
      },
      { session },
    );
    const eventType =
      state === "accepted"
        ? "password_reset_otp_dispatch_accepted"
        : state === "failed"
          ? "password_reset_otp_dispatch_failed"
          : "password_reset_otp_dispatch_uncertain";
    await audit({
      targetId: target._id,
      authorizationId,
      eventType,
      metadata: {
        targetRole: target.userType,
        sendCount: material.sendCount,
        deliveryState: state,
      },
      session,
    });
  });
};

const dispatchPreparedOtp = async ({
  target,
  authorizationId,
  material,
  emailSender,
}) => {
  try {
    await emailSender({
      to: target.email,
      ...passwordResetOtpEmail({
        firstName: target.firstName,
        code: material.code,
        verificationUrl: getPasswordResetVerificationUrl(),
      }),
    });
  } catch (error) {
    const state = dispatchStateFromError(error);
    try {
      await recordDispatchOutcome({
        target,
        authorizationId,
        material,
        state,
      });
    } catch (recordError) {
      console.error(
        "[PasswordReset] Could not persist OTP dispatch failure",
        recordError?.code ?? recordError?.name ?? "unknown",
      );
      throw new ApiError(503, "OTP dispatch status could not be recorded");
    }
    return { dispatchState: state };
  }

  try {
    await recordDispatchOutcome({
      target,
      authorizationId,
      material,
      state: "accepted",
    });
  } catch (error) {
    console.error(
      "[PasswordReset] SMTP accepted OTP but dispatch status was not persisted",
      error?.code ?? error?.name ?? "unknown",
    );
    throw new ApiError(503, "OTP dispatch status could not be recorded");
  }
  return { dispatchState: "accepted" };
};

const activeWorkflowForTarget = async (targetUserId, session) => {
  let query = PasswordResetAuthorization.findOne({
    targetUserId,
    status: { $in: ACTIVE_WORKFLOW_STATUSES },
  });
  if (session) query = query.session(session);
  return query;
};

export const submitPasswordResetRequest = async (rawEmail) => {
  await requireActiveWorkflowIndex();
  const email = rawEmail.trim().toLowerCase();
  let notifications = [];
  try {
    const result = await withTransaction(async (session) => {
      notifications = [];
      const target = await User.findOne({
        email,
        status: "active",
        userType: { $in: ELIGIBLE_ROLES },
      }).session(session);
      if (!target) return { accepted: true };

      const now = new Date();
      const existing = await activeWorkflowForTarget(target._id, session);
      if (existing) {
        if (
          existing.status !== "pendingApproval" &&
          existing.expiresAt &&
          existing.expiresAt <= now
        ) {
          await expireWorkflow({ authorization: existing, session });
        } else {
          return { accepted: true };
        }
      }

      const authorizationId = new mongoose.Types.ObjectId();
      const [request] = await PasswordResetAuthorization.create(
        [
          {
            _id: authorizationId,
            targetUserId: target._id,
            activeResetTargetUserId: target._id,
            targetEmail: target.email,
            targetRole: target.userType,
            requestSource: "userRequest",
            requestedAt: now,
            status: "pendingApproval",
            grantedBy: null,
            grantedAt: null,
            expiresAt: null,
          },
        ],
        { session },
      );

      const recipients = await User.find({
        status: "active",
        userType: "superAdmin",
      })
        .select("_id")
        .session(session);
      if (!recipients.length) {
        throw new ApiError(
          503,
          "Password reset is temporarily unavailable",
        );
      }
      const employee =
        target.userType === "employee"
          ? await Employee.findOne({ userId: target._id })
              .select("_id employeeCode")
              .session(session)
          : null;
      const accountName = [target.firstName, target.lastName]
        .filter(Boolean)
        .join(" ");
      const roleLabel = target.userType === "employee" ? "Employee" : "Admin";
      const employeeCode = employee?.employeeCode ?? null;
      const route =
        target.userType === "employee"
          ? employee
            ? `/admin/employees/${employee._id}`
            : "/admin/employees"
          : `/super-admin/admins/${target._id}`;
      const recipientIds = [
        ...new Set(recipients.map((recipient) => String(recipient._id))),
      ];
      const notificationRecords = recipientIds.map((userId) => ({
        userId,
        type: "password_reset_request",
        title: "Password Reset Requested",
        message: `${accountName} has requested a password reset. Account role: ${roleLabel}. Status: pending approval.${employeeCode ? ` Employee code: ${employeeCode}.` : ""}`,
        data: {
          requestId: String(request._id),
          targetUserId: String(target._id),
          targetRole: target.userType,
          employeeId: employee ? String(employee._id) : null,
          employeeCode,
          requestedAt: now,
          status: "pendingApproval",
          route,
        },
        dedupeKey: `password-reset-request:${String(request._id)}`,
      }));
      notifications = await persistNotificationsInTransaction({
        notifications: notificationRecords,
        session,
      });
      if (notifications.length !== notificationRecords.length) {
        throw new ApiError(
          503,
          "Password reset notifications could not be persisted",
        );
      }

      await audit({
        targetId: target._id,
        authorizationId: request._id,
        eventType: "password_reset_request_submitted",
        metadata: { targetRole: target.userType },
        session,
      });
      if (notifications.length) {
        await audit({
          targetId: target._id,
          authorizationId: request._id,
          eventType: "password_reset_notification_created",
          metadata: {
            targetRole: target.userType,
            recipientCount: notifications.length,
          },
          session,
        });
      }
      return { accepted: true };
    });
    emitPersistedNotifications(notifications);
    return result;
  } catch (error) {
    if (
      error?.code === 11000 &&
      (error?.keyPattern?.activeResetTargetUserId ||
        /password_reset_one_active_workflow_per_user/.test(error.message ?? ""))
    ) {
      return { accepted: true };
    }
    console.error(
      "[PasswordReset] Request and notification transaction failed",
      error?.code ?? error?.name ?? "unknown",
    );
    throw error;
  }
};

export const approvePasswordResetRequest = async ({
  actor,
  targetUserId,
  requestId,
  emailSender = sendEmail,
}) => {
  assertSuperAdmin(actor);
  await requireActiveWorkflowIndex();
  const key = getOtpKey();
  getPasswordResetVerificationUrl();
  let dispatch;
  try {
    const authorization = await withTransaction(async (session) => {
      const target = await User.findById(targetUserId).session(session);
      assertEligibleTarget(target);
      const now = new Date();
      const otp = prepareOtpFields({
        authorizationId: requestId,
        email: target.email,
        now,
        key,
      });
      const updated = await PasswordResetAuthorization.findOneAndUpdate(
        {
          _id: requestId,
          targetUserId: target._id,
          targetEmail: target.email,
          targetRole: target.userType,
          status: "pendingApproval",
          activeResetTargetUserId: target._id,
        },
        {
          $set: {
            status: "authorized",
            grantedBy: actor._id,
            grantedAt: now,
            expiresAt: new Date(now.getTime() + PASSWORD_RESET_TTL_MS),
            otpSendCount: 1,
            ...otp.fields,
          },
        },
        { new: true, session, runValidators: true },
      );
      if (!updated) {
        throw new ApiError(409, "Pending password reset request not found");
      }
      await audit({
        actorId: actor._id,
        targetId: target._id,
        authorizationId: updated._id,
        eventType: "password_reset_request_approved",
        metadata: { targetRole: target.userType },
        session,
      });
      await audit({
        actorId: actor._id,
        targetId: target._id,
        authorizationId: updated._id,
        eventType: "password_reset_otp_issued",
        metadata: {
          targetRole: target.userType,
          sendCount: updated.otpSendCount,
          deliveryState: "dispatching",
        },
        session,
      });
      dispatch = {
        target,
        authorizationId: updated._id,
        material: { ...otp.material, sendCount: updated.otpSendCount },
      };
      return safeAuthorization(updated);
    });
    const delivery = await dispatchPreparedOtp({
      ...dispatch,
      emailSender,
    });
    return {
      ...authorization,
      otpEmailDeliveryState: delivery.dispatchState,
      dispatchState: delivery.dispatchState,
    };
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(409, "Password reset request could not be approved");
    }
    throw error;
  }
};

export const rejectPasswordResetRequest = async ({
  actor,
  targetUserId,
  requestId,
}) => {
  assertSuperAdmin(actor);
  return withTransaction(async (session) => {
    const target = await User.findById(targetUserId).session(session);
    assertEligibleTarget(target);
    const now = new Date();
    const request = await PasswordResetAuthorization.findOneAndUpdate(
      {
        _id: requestId,
        targetUserId: target._id,
        targetEmail: target.email,
        targetRole: target.userType,
        status: "pendingApproval",
        activeResetTargetUserId: target._id,
      },
      {
        $set: {
          status: "rejected",
          activeResetTargetUserId: null,
          rejectedBy: actor._id,
          rejectedAt: now,
        },
      },
      { new: true, session },
    );
    if (!request) {
      throw new ApiError(409, "Pending password reset request not found");
    }
    await audit({
      actorId: actor._id,
      targetId: target._id,
      authorizationId: request._id,
      eventType: "password_reset_request_rejected",
      metadata: { targetRole: target.userType },
      session,
    });
    return safeAuthorization(request);
  });
};

export const grantPasswordResetAuthorization = async ({
  actor,
  targetUserId,
  emailSender = sendEmail,
}) => {
  assertSuperAdmin(actor);
  await requireActiveWorkflowIndex();
  const key = getOtpKey();
  getPasswordResetVerificationUrl();
  try {
    let dispatch;
    const authorization = await withTransaction(async (session) => {
      const target = await User.findById(targetUserId).session(session);
      assertEligibleTarget(target);
      const now = new Date();
      const existing = await activeWorkflowForTarget(target._id, session);
      if (existing) {
        if (
          existing.status !== "pendingApproval" &&
          existing.expiresAt &&
          existing.expiresAt <= now
        ) {
          await expireWorkflow({
            authorization: existing,
            actorId: actor._id,
            session,
          });
        } else {
          throw new ApiError(
            409,
            existing.status === "pendingApproval"
              ? "A pending password reset request must be approved or rejected"
              : "An active password reset authorization already exists",
          );
        }
      }
      const authorizationId = new mongoose.Types.ObjectId();
      const otp = prepareOtpFields({
        authorizationId,
        email: target.email,
        now,
        key,
      });
      const [created] = await PasswordResetAuthorization.create(
        [
          {
            _id: authorizationId,
            targetUserId: target._id,
            activeResetTargetUserId: target._id,
            targetEmail: target.email,
            targetRole: target.userType,
            requestSource: "superAdminDirect",
            grantedBy: actor._id,
            grantedAt: now,
            expiresAt: new Date(now.getTime() + PASSWORD_RESET_TTL_MS),
            status: "authorized",
            otpSendCount: 1,
            ...otp.fields,
          },
        ],
        { session },
      );
      await audit({
        actorId: actor._id,
        targetId: target._id,
        authorizationId: created._id,
        eventType: "password_reset_authorization_granted",
        metadata: { targetRole: target.userType },
        session,
      });
      await audit({
        actorId: actor._id,
        targetId: target._id,
        authorizationId: created._id,
        eventType: "password_reset_otp_issued",
        metadata: {
          targetRole: target.userType,
          sendCount: 1,
          deliveryState: "dispatching",
        },
        session,
      });
      dispatch = {
        target,
        authorizationId: created._id,
        material: { ...otp.material, sendCount: 1 },
      };
      return safeAuthorization(created);
    });
    const delivery = await dispatchPreparedOtp({
      ...dispatch,
      emailSender,
    });
    return {
      ...authorization,
      otpEmailDeliveryState: delivery.dispatchState,
      dispatchState: delivery.dispatchState,
    };
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(
        409,
        "An active password reset authorization already exists",
      );
    }
    throw error;
  }
};

export const getPasswordResetAuthorizationStatus = async (targetUserId) => {
  const target = await User.findById(targetUserId);
  assertEligibleTarget(target);
  let authorization = await PasswordResetAuthorization.findOne({
    targetUserId: target._id,
    status: { $in: [...ACTIVE_WORKFLOW_STATUSES, "consumed", "rejected", "revoked", "expired"] },
  })
    .select("+activeResetTargetUserId")
    .sort({ createdAt: -1 });
  if (
    authorization &&
    ["authorized", "otpVerified"].includes(authorization.status) &&
    authorization.expiresAt <= new Date()
  ) {
    await expireWorkflow({ authorization });
    authorization = await PasswordResetAuthorization.findOne({
      _id: authorization._id,
    });
  }
  return {
    authorization: authorization ? safeAuthorization(authorization) : null,
  };
};

export const getPendingPasswordResetRequest = async ({
  actor,
  targetUserId,
  requestId,
}) => {
  assertSuperAdmin(actor);
  const target = await User.findById(targetUserId);
  assertEligibleTarget(target);
  const request = await PasswordResetAuthorization.findOne({
    _id: requestId,
    targetUserId: target._id,
    targetEmail: target.email,
    targetRole: target.userType,
    status: "pendingApproval",
    activeResetTargetUserId: target._id,
  });
  if (!request) {
    throw new ApiError(404, "Pending password reset request not found");
  }
  return safeAuthorization(request);
};

export const renewPasswordResetAuthorization = async ({
  actor,
  targetUserId,
}) => {
  assertSuperAdmin(actor);
  return withTransaction(async (session) => {
    const target = await User.findById(targetUserId).session(session);
    assertEligibleTarget(target);
    const now = new Date();
    const authorization = await PasswordResetAuthorization.findOneAndUpdate(
      {
        targetUserId: target._id,
        targetEmail: target.email,
        targetRole: target.userType,
        status: { $in: ["authorized", "otpVerified"] },
        activeResetTargetUserId: target._id,
        expiresAt: { $gt: now },
      },
      {
        $set: {
          status: "authorized",
          grantedBy: actor._id,
          grantedAt: now,
          expiresAt: new Date(now.getTime() + PASSWORD_RESET_TTL_MS),
          otpChallengeId: null,
          otpHash: null,
          otpIssuedAt: null,
          otpExpiresAt: null,
          otpDispatchAttemptId: null,
          otpDispatchStartedAt: null,
          otpDispatchCompletedAt: null,
          otpDispatchLeaseUntil: null,
          otpFailedAttempts: 0,
          otpEmailDeliveryState: null,
          completionAuthorizationHash: null,
          completionAuthorizationExpiresAt: null,
          completionAuthorizationConsumedAt: null,
        },
      },
      { new: true, session },
    );
    if (!authorization) {
      throw new ApiError(404, "Active password reset authorization not found");
    }
    await audit({
      actorId: actor._id,
      targetId: target._id,
      authorizationId: authorization._id,
      eventType: "password_reset_authorization_renewed",
      metadata: { targetRole: target.userType },
      session,
    });
    return safeAuthorization(authorization);
  });
};

export const revokePasswordResetAuthorization = async ({
  actor,
  targetUserId,
}) => {
  assertSuperAdmin(actor);
  return withTransaction(async (session) => {
    const target = await User.findById(targetUserId).session(session);
    assertEligibleTarget(target);
    const authorization = await PasswordResetAuthorization.findOneAndUpdate(
      {
        targetUserId: target._id,
        status: { $in: ACTIVE_WORKFLOW_STATUSES },
        activeResetTargetUserId: target._id,
      },
      {
        $set: {
          status: "revoked",
          activeResetTargetUserId: null,
          revokedBy: actor._id,
          revokedAt: new Date(),
          ...clearChallengeFields(),
          otpEmailDeliveryState: null,
        },
      },
      { new: true, session },
    );
    if (!authorization) {
      throw new ApiError(404, "Active password reset authorization not found");
    }
    await audit({
      actorId: actor._id,
      targetId: target._id,
      authorizationId: authorization._id,
      eventType: "password_reset_authorization_revoked",
      metadata: { targetRole: authorization.targetRole },
      session,
    });
    return safeAuthorization(authorization);
  });
};

export const invalidatePasswordResetAuthorizationsForUser = async ({
  targetUserId,
  actorId = null,
  reason,
  session,
}) => {
  if (!["email-changed", "role-changed", "status-changed"].includes(reason)) {
    throw new ApiError(400, "Invalid password reset invalidation reason");
  }
  const query = PasswordResetAuthorization.find({
    targetUserId,
    status: { $in: ACTIVE_WORKFLOW_STATUSES },
  });
  if (session) query.session(session);
  const authorizations = await query;
  for (const authorization of authorizations) {
    const result = await PasswordResetAuthorization.updateOne(
      {
        _id: authorization._id,
        status: authorization.status,
      },
      {
        $set: {
          status: "revoked",
          activeResetTargetUserId: null,
          revokedBy: actorId,
          revokedAt: new Date(),
          ...clearChallengeFields(),
          otpEmailDeliveryState: null,
        },
      },
      session ? { session } : undefined,
    );
    if (!result.modifiedCount) continue;
    await audit({
      actorId,
      targetId: targetUserId,
      authorizationId: authorization._id,
      eventType: "password_reset_authorization_revoked",
      metadata: { reason },
      session,
    });
  }
};

const getActiveAuthorizationForEmail = async (
  email,
  now,
  statuses = ["authorized"],
) => {
  const user = await User.findOne({
    email,
    status: "active",
    userType: { $in: ELIGIBLE_ROLES },
  });
  if (!user) return null;
  const authorization = await PasswordResetAuthorization.findOne({
    ...activeAuthorizationFilter(user, now, statuses),
  }).select(
    "+otpHash +otpChallengeId +completionAuthorizationHash +otpDispatchAttemptId",
  );
  return authorization ? { user, authorization } : null;
};

const issueOtpForAuthorization = async ({
  user,
  authorization,
  actorId = null,
  emailSender,
  now = new Date(),
}) => {
  const key = getOtpKey();
  const otp = prepareOtpFields({
    authorizationId: authorization._id,
    email: user.email,
    now,
    key,
  });
  const prepared = await withTransaction(async (session) => {
    const updated = await PasswordResetAuthorization.findOneAndUpdate(
      {
        ...activeAuthorizationFilter(user, now),
        _id: authorization._id,
        otpSendCount: { $lt: PASSWORD_RESET_MAX_SENDS },
        cumulativeOtpFailedAttempts: {
          $lt: PASSWORD_RESET_MAX_CUMULATIVE_FAILURES,
        },
        $or: [
          { otpResendAvailableAt: null },
          { otpResendAvailableAt: { $lte: now } },
        ],
        otpEmailDeliveryState: authorization.otpEmailDeliveryState,
        ...(authorization.otpEmailDeliveryState === "dispatching"
          ? { otpDispatchLeaseUntil: { $lte: now } }
          : {}),
      },
      {
        $set: {
          activeResetTargetUserId: user._id,
          ...otp.fields,
        },
        $inc: { otpSendCount: 1 },
      },
      { new: true, session },
    );
    if (!updated) return null;
    const material = { ...otp.material, sendCount: updated.otpSendCount };
    await audit({
      actorId,
      targetId: user._id,
      authorizationId: updated._id,
      eventType: "password_reset_otp_issued",
      metadata: {
        targetRole: user.userType,
        sendCount: updated.otpSendCount,
        deliveryState: "dispatching",
      },
      session,
    });
    return { authorization: updated, material };
  });
  if (!prepared) {
    throw new ApiError(409, "OTP resend is no longer available");
  }
  const delivery = await dispatchPreparedOtp({
    target: user,
    authorizationId: prepared.authorization._id,
    material: prepared.material,
    emailSender,
  });
  return {
    ...safeAuthorization({
      ...prepared.authorization,
      otpEmailDeliveryState: delivery.dispatchState,
    }),
    dispatchState: delivery.dispatchState,
  };
};

export const resendPasswordResetOtp = async ({
  actor,
  targetUserId,
  emailSender = sendEmail,
}) => {
  assertSuperAdmin(actor);
  const target = await User.findById(targetUserId);
  assertEligibleTarget(target);
  const now = new Date();
  const authorization = await PasswordResetAuthorization.findOne({
    ...activeAuthorizationFilter(target, now, ["authorized"]),
  }).select("+otpHash +otpDispatchAttemptId");
  if (!authorization) {
    throw new ApiError(404, "Active password reset authorization not found");
  }
  if (
    authorization.otpEmailDeliveryState === "dispatching" &&
    authorization.otpDispatchLeaseUntil > now
  ) {
    return {
      ...safeAuthorization(authorization),
      dispatchState: "dispatching",
      retryAvailableAt: authorization.otpDispatchLeaseUntil,
    };
  }
  if (
    authorization.otpResendAvailableAt &&
    authorization.otpResendAvailableAt > now
  ) {
    return {
      ...safeAuthorization(authorization),
      dispatchState: authorization.otpEmailDeliveryState,
      retryAvailableAt: authorization.otpResendAvailableAt,
    };
  }
  if (
    authorization.otpSendCount >= PASSWORD_RESET_MAX_SENDS ||
    authorization.cumulativeOtpFailedAttempts >=
      PASSWORD_RESET_MAX_CUMULATIVE_FAILURES
  ) {
    throw new ApiError(429, "Password reset OTP limits have been reached");
  }
  return issueOtpForAuthorization({
    user: target,
    authorization,
    actorId: actor._id,
    emailSender,
    now,
  });
};

export const retryPasswordResetOtpDispatch = async ({
  actor,
  targetUserId,
  emailSender = sendEmail,
}) => {
  assertSuperAdmin(actor);
  const now = new Date();
  const key = getOtpKey();
  const prepared = await withTransaction(async (session) => {
    const target = await User.findById(targetUserId).session(session);
    assertEligibleTarget(target);
    const authorization = await PasswordResetAuthorization.findOne({
      targetUserId: target._id,
      targetEmail: target.email,
      targetRole: target.userType,
      status: "authorized",
      activeResetTargetUserId: target._id,
      expiresAt: { $gt: now },
    })
      .select("+otpHash +otpDispatchAttemptId")
      .session(session);
    if (!authorization) {
      throw new ApiError(404, "Active password reset authorization not found");
    }
    if (
      authorization.otpResendAvailableAt &&
      authorization.otpResendAvailableAt > now
    ) {
      return { waiting: authorization, retryAt: authorization.otpResendAvailableAt };
    }
    if (
      authorization.otpEmailDeliveryState === "dispatching" &&
      authorization.otpDispatchLeaseUntil > now
    ) {
      return { waiting: authorization, retryAt: authorization.otpDispatchLeaseUntil };
    }
    if (
      !["failed", "uncertain", "dispatching", "pending"].includes(
        authorization.otpEmailDeliveryState,
      )
    ) {
      throw new ApiError(409, "OTP dispatch is not eligible for retry");
    }
    if (
      authorization.otpSendCount >= PASSWORD_RESET_MAX_SENDS ||
      authorization.cumulativeOtpFailedAttempts >=
        PASSWORD_RESET_MAX_CUMULATIVE_FAILURES
    ) {
      throw new ApiError(429, "Password reset OTP limits have been reached");
    }
    const otp = prepareOtpFields({
      authorizationId: authorization._id,
      email: target.email,
      now,
      key,
    });
    const updated = await PasswordResetAuthorization.findOneAndUpdate(
      {
        _id: authorization._id,
        targetUserId: target._id,
        targetEmail: target.email,
        targetRole: target.userType,
        status: "authorized",
        activeResetTargetUserId: target._id,
        expiresAt: { $gt: now },
        otpSendCount: { $lt: PASSWORD_RESET_MAX_SENDS },
        cumulativeOtpFailedAttempts: {
          $lt: PASSWORD_RESET_MAX_CUMULATIVE_FAILURES,
        },
        otpResendAvailableAt: { $lte: now },
        otpEmailDeliveryState: authorization.otpEmailDeliveryState,
        ...(authorization.otpDispatchAttemptId
          ? { otpDispatchAttemptId: authorization.otpDispatchAttemptId }
          : {}),
        ...(authorization.otpEmailDeliveryState === "dispatching"
          ? { otpDispatchLeaseUntil: { $lte: now } }
          : {}),
      },
      {
        $set: otp.fields,
        $inc: { otpSendCount: 1 },
      },
      { new: true, session },
    );
    if (!updated) {
      throw new ApiError(409, "OTP dispatch is already being retried");
    }
    const material = { ...otp.material, sendCount: updated.otpSendCount };
    await audit({
      actorId: actor._id,
      targetId: target._id,
      authorizationId: updated._id,
      eventType: "password_reset_otp_issued",
      metadata: {
        targetRole: target.userType,
        sendCount: updated.otpSendCount,
        deliveryState: "dispatching",
      },
      session,
    });
    return { target, authorization: updated, material };
  });
  if (prepared.waiting) {
    return {
      ...safeAuthorization(prepared.waiting),
      dispatchState: prepared.waiting.otpEmailDeliveryState,
      retryAvailableAt: prepared.retryAt,
    };
  }
  const delivery = await dispatchPreparedOtp({
    target: prepared.target,
    authorizationId: prepared.authorization._id,
    material: prepared.material,
    emailSender,
  });
  return {
    ...safeAuthorization({
      ...prepared.authorization,
      otpEmailDeliveryState: delivery.dispatchState,
    }),
    dispatchState: delivery.dispatchState,
  };
};

export const verifyPasswordResetOtp = async ({
  email: rawEmail,
  code,
}) => {
  const key = getOtpKey();
  const email = rawEmail.trim().toLowerCase();
  const now = new Date();
  const eligible = await getActiveAuthorizationForEmail(email, now);
  if (!eligible) {
    throw new ApiError(400, "Verification code is invalid or expired");
  }
  const { user, authorization } = eligible;
  if (
    !authorization.otpHash ||
    !authorization.otpChallengeId ||
    !authorization.otpExpiresAt ||
    authorization.otpExpiresAt <= now ||
    authorization.otpFailedAttempts >= PASSWORD_RESET_MAX_CHALLENGE_FAILURES ||
    authorization.cumulativeOtpFailedAttempts >=
      PASSWORD_RESET_MAX_CUMULATIVE_FAILURES
  ) {
    throw new ApiError(400, "Verification code is invalid or expired");
  }
  const candidate = createPasswordResetOtpDigest({
    authorizationId: authorization._id,
    email,
    challengeId: authorization.otpChallengeId,
    code,
    key,
  });
  const matches = await safeDigestEqual(authorization.otpHash, candidate);
  if (matches) {
    const completionAuthorization = randomBytes(32).toString("base64url");
    const completionAuthorizationHash = sha256(completionAuthorization);
    const result = await withTransaction(async (session) => {
      const consumed = await PasswordResetAuthorization.findOneAndUpdate(
        {
          ...activeAuthorizationFilter(user, now),
          _id: authorization._id,
          otpChallengeId: authorization.otpChallengeId,
          otpHash: authorization.otpHash,
          otpExpiresAt: { $gt: now },
          otpFailedAttempts: { $lt: PASSWORD_RESET_MAX_CHALLENGE_FAILURES },
          cumulativeOtpFailedAttempts: {
            $lt: PASSWORD_RESET_MAX_CUMULATIVE_FAILURES,
          },
        },
        {
          $set: {
            status: "otpVerified",
            activeResetTargetUserId: user._id,
            otpVerifiedAt: now,
            completionAuthorizationHash,
            completionAuthorizationExpiresAt: new Date(
              now.getTime() + PASSWORD_RESET_COMPLETION_TTL_MS,
            ),
          },
          $unset: {
            otpChallengeId: 1,
            otpHash: 1,
            otpExpiresAt: 1,
          },
        },
        { new: true, session },
      );
      if (!consumed) return null;
      await audit({
        targetId: user._id,
        authorizationId: consumed._id,
        eventType: "password_reset_otp_verification_succeeded",
        metadata: { targetRole: user.userType },
        session,
      });
      return consumed;
    });
    if (!result) {
      throw new ApiError(400, "Verification code is invalid or expired");
    }
    return {
      completionAuthorization,
      expiresAt: result.completionAuthorizationExpiresAt,
    };
  }

  await withTransaction(async (session) => {
    const result = await PasswordResetAuthorization.findOneAndUpdate(
      {
        ...activeAuthorizationFilter(user, now),
        _id: authorization._id,
        otpChallengeId: authorization.otpChallengeId,
        otpHash: authorization.otpHash,
        otpExpiresAt: { $gt: now },
        otpFailedAttempts: { $lt: PASSWORD_RESET_MAX_CHALLENGE_FAILURES },
        cumulativeOtpFailedAttempts: {
          $lt: PASSWORD_RESET_MAX_CUMULATIVE_FAILURES,
        },
      },
      { $inc: { otpFailedAttempts: 1, cumulativeOtpFailedAttempts: 1 } },
      { new: true, session },
    );
    if (result) {
      await audit({
        targetId: user._id,
        authorizationId: result._id,
        eventType: "password_reset_otp_verification_failed",
        metadata: {
          targetRole: user.userType,
          failedAttempts: result.otpFailedAttempts,
        },
        session,
      });
    }
  });
  throw new ApiError(400, "Verification code is invalid or expired");
};

export const completePasswordReset = async ({
  completionAuthorization,
  password,
  emailSender = sendEmail,
}) => {
  const now = new Date();
  const completionAuthorizationHash = sha256(completionAuthorization);
  const authorization = await PasswordResetAuthorization.findOne({
    status: { $in: ["authorized", "otpVerified"] },
    expiresAt: { $gt: now },
    completionAuthorizationHash,
    completionAuthorizationExpiresAt: { $gt: now },
    completionAuthorizationConsumedAt: null,
  }).select("+completionAuthorizationHash");
  if (!authorization) {
    throw new ApiError(400, "Password reset authorization is invalid or expired");
  }
  const target = await User.findOne({
    _id: authorization.targetUserId,
    email: authorization.targetEmail,
    userType: authorization.targetRole,
    status: "active",
  });
  if (!target) {
    throw new ApiError(400, "Password reset authorization is invalid or expired");
  }

  const hashedPassword = await hashPassword(password);
  let updatedUser;
  await withTransaction(async (session) => {
    const authVersion = target.authVersion ?? 0;
    updatedUser = await User.findOneAndUpdate(
      {
        _id: target._id,
        email: authorization.targetEmail,
        userType: authorization.targetRole,
        status: "active",
        $or: [
          { authVersion },
          { authVersion: { $exists: false } },
        ],
      },
      {
        $set: { password: hashedPassword, refreshToken: null },
        $inc: { authVersion: 1 },
      },
      { new: true, runValidators: true, session },
    );
    if (!updatedUser) {
      throw new ApiError(400, "Password reset authorization is invalid or expired");
    }

    const consumed = await PasswordResetAuthorization.findOneAndUpdate(
      {
        _id: authorization._id,
        ...activeAuthorizationFilter(target, now, ["otpVerified", "authorized"]),
        completionAuthorizationHash,
        completionAuthorizationExpiresAt: { $gt: now },
        completionAuthorizationConsumedAt: null,
      },
      {
        $set: {
          status: "consumed",
          activeResetTargetUserId: null,
          consumedAt: now,
          completionAuthorizationConsumedAt: now,
          ...clearChallengeFields(),
        },
      },
      { new: true, session },
    );
    if (!consumed) {
      throw new ApiError(400, "Password reset authorization is invalid or expired");
    }
    await audit({
      targetId: target._id,
      authorizationId: authorization._id,
      eventType: "password_reset_completed",
      metadata: { targetRole: target.userType },
      session,
    });
    await audit({
      targetId: target._id,
      authorizationId: authorization._id,
      eventType: "password_reset_sessions_invalidated",
      metadata: { targetRole: target.userType },
      session,
    });
  });

  try {
    disconnectUserSockets(target._id);
  } catch {
    console.error("[PasswordReset] Could not disconnect local user sockets");
  }
  try {
    await emailSender({
      to: target.email,
      ...passwordChangedEmail({ firstName: target.firstName }),
    });
  } catch {
    try {
      await audit({
        targetId: target._id,
        authorizationId: authorization._id,
        eventType: "password_changed_notification_failed",
        metadata: { targetRole: target.userType },
      });
    } catch {
      console.error("[PasswordReset] Could not record notification delivery failure");
    }
  }
  return { passwordChanged: true };
};
