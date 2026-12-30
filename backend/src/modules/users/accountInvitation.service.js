import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import ApiError from "../../utils/ApiError.js";
import { hashPassword } from "../auth/auth.utils.js";
import Employee from "../employees/employee.model.js";
import {
  replaceEmployeeATMAssignmentsInTransaction,
} from "../employees/employeeAssignment.service.js";
import { generateEmployeeCode } from "../employees/employee.utils.js";
import { resolveSupervisorId } from "../employees/employeeSupervisor.service.js";
import { getOtpHmacKey, OtpHmacConfigurationError } from "../../config/otpSecurity.js";
import { sendEmail } from "../../services/email.service.js";
import { appendAccountSecurityAuditEvent as audit } from "./accountSecurityAudit.service.js";
import PendingAccount from "./pendingAccount.model.js";
import User from "./user.model.js";
import {
  accountActivatedEmail,
  accountSetupInvitationEmail,
  accountVerificationOtpEmail,
} from "./accountInvitation.emailTemplates.js";

const OTP_LIFETIME_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const PASSWORD_SETUP_LIFETIME_MS = 10 * 60 * 1000;
const MAX_OTP_SENDS = 6;
const MAX_CHALLENGE_FAILURES = 5;
const MAX_CUMULATIVE_FAILURES = 10;
const MAX_INVITATION_RESENDS = 5;
const CLOSED_RECORD_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

const sha256 = (value) =>
  createHash("sha256").update(value, "utf8").digest("hex");

export const hashInvitationToken = sha256;

export const createOtpDigest = ({
  invitationId,
  email,
  challengeId,
  purpose = "account-setup",
  code,
  key,
}) =>
  createHmac("sha256", key)
    .update(
      `${String(invitationId)}:${email.toLowerCase()}:${purpose}:${challengeId}:${code}`,
      "utf8",
    )
    .digest("hex");

export const safeDigestEqual = (left, right) => {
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

export const getAccountInvitationConfig = (env = process.env) => {
  const rawHours = env.ACCOUNT_INVITATION_TTL_HOURS ?? "24";
  if (!/^\d+$/.test(rawHours)) {
    throw new ApiError(503, "Account invitations are not configured");
  }
  const hours = Number(rawHours);
  if (!Number.isInteger(hours) || hours < 1 || hours > 168) {
    throw new ApiError(503, "Account invitations are not configured");
  }

  const configuredUrl = env.ACCOUNT_SETUP_URL?.trim();
  if (!configuredUrl) {
    throw new ApiError(503, "Account invitations are not configured");
  }
  let frontendUrl;
  try {
    frontendUrl = new URL(configuredUrl);
  } catch {
    throw new ApiError(503, "Account invitations are not configured");
  }
  if (
    !["https:", "http:"].includes(frontendUrl.protocol) ||
    frontendUrl.username ||
    frontendUrl.password ||
    frontendUrl.search ||
    frontendUrl.hash ||
    !["/", "/account-setup"].includes(frontendUrl.pathname) ||
    (env.NODE_ENV === "production" && frontendUrl.protocol !== "https:")
  ) {
    throw new ApiError(503, "Account invitations are not configured");
  }

  return {
    invitationTtlMs: hours * 60 * 60 * 1000,
    frontendOrigin: frontendUrl.origin,
  };
};

export const getPasswordResetVerificationUrl = (env = process.env) => {
  const { frontendOrigin } = getAccountInvitationConfig(env);
  return new URL("/forgot-password?step=verify", frontendOrigin).toString();
};

export const assertCanInvite = (actor, role) => {
  const canInvite =
    actor?.status === "active" &&
    ((actor.userType === "superAdmin" &&
      ["admin", "employee"].includes(role)) ||
      (actor.userType === "admin" && role === "employee"));
  if (!canInvite) {
    throw new ApiError(403, "You do not have permission to invite this account");
  }
};

const assertAuthorizedActor = (actor) => {
  if (
    !actor?._id ||
    actor.status !== "active" ||
    !["admin", "superAdmin"].includes(actor.userType)
  ) {
    throw new ApiError(403, "You do not have permission to manage invitations");
  }
};

const actorInvitationFilter = (actor) =>
  actor.userType === "superAdmin"
    ? {}
    : { invitedBy: actor._id, role: "employee" };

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
      throw new ApiError(
        503,
        "Account verification is temporarily unavailable",
      );
    }
    throw error;
  }
};

const invitationUrl = (frontendOrigin, token) => {
  const url = new URL("/account-setup", frontendOrigin);
  url.hash = token;
  return url.toString();
};

const loginUrl = (frontendOrigin) =>
  new URL("/login", frontendOrigin).toString();

const sendTemplate = async (emailSender, to, template) => {
  try {
    return await emailSender({ to, ...template });
  } catch {
    throw new ApiError(503, "Account email could not be delivered");
  }
};

const safeInvitation = (invitation) => ({
  id: String(invitation._id),
  email: invitation.email,
  role: invitation.role,
  status: invitation.state,
  expiresAt: invitation.invitationExpiresAt,
  createdAt: invitation.createdAt,
  updatedAt: invitation.updatedAt,
});

const maskEmail = (email) => {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
};

const expireInvitations = async (now) => {
  const purgeAt = new Date(now.getTime() + CLOSED_RECORD_RETENTION_MS);
  await PendingAccount.updateMany(
    {
      isOpen: true,
      state: { $in: ["pending", "verified"] },
      invitationExpiresAt: { $lte: now },
    },
    {
      $set: { state: "expired", isOpen: false, expiredAt: now, purgeAt },
      $unset: {
        invitationTokenHash: 1,
        otpHash: 1,
        otpChallengeId: 1,
        passwordSetupAuthorizationHash: 1,
      },
    },
  );
};

const verifyOriginalInviter = async (invitation, session) => {
  const inviter = await User.findById(invitation.invitedBy).session(session);
  const authorized =
    inviter?.status === "active" &&
    ((invitation.role === "admin" && inviter.userType === "superAdmin") ||
      (invitation.role === "employee" &&
        ["admin", "superAdmin"].includes(inviter.userType)));
  if (!authorized) {
    throw new ApiError(
      403,
      "The invitation is no longer authorized; contact an administrator",
    );
  }
  return inviter;
};

const markEmailDelivery = async (invitationId, state) =>
  PendingAccount.updateOne(
    { _id: invitationId, isOpen: true },
    { $set: { emailDeliveryState: state } },
  );

const sendInvitationEmail = async (
  invitation,
  token,
  config,
  emailSender,
) => {
  const template = accountSetupInvitationEmail({
    firstName: invitation.accountDetails.firstName,
    role: invitation.role,
    setupUrl: invitationUrl(config.frontendOrigin, token),
    expiresAt: invitation.invitationExpiresAt,
  });
  await sendTemplate(emailSender, invitation.email, template);
};

const sendAccountConfirmationEmail = async ({
  invitation,
  user,
  emailSender,
}) => {
  try {
    const config = getAccountInvitationConfig();
    await sendTemplate(
      emailSender,
      user.email,
      accountActivatedEmail({
        firstName: user.firstName,
        loginUrl: loginUrl(config.frontendOrigin),
      }),
    );
  } catch {
    let deliveryFailureRecorded = true;
    try {
      const result = await PendingAccount.updateOne(
        { _id: invitation._id, state: "completed" },
        { $set: { emailDeliveryState: "failed" } },
      );
      if (result.matchedCount === 0) {
        deliveryFailureRecorded = false;
      }
    } catch {
      deliveryFailureRecorded = false;
    }

    try {
      await audit({
        targetId: user._id,
        invitationId: invitation._id,
        eventType: "account_confirmation_email_failed",
        metadata: { role: invitation.role },
      });
    } catch {
      deliveryFailureRecorded = false;
    }

    if (!deliveryFailureRecorded) {
      console.error(
        "[AccountInvitation] Could not fully record confirmation email failure",
      );
    }
    return false;
  }

  try {
    const result = await PendingAccount.updateOne(
      { _id: invitation._id, state: "completed" },
      { $set: { emailDeliveryState: "sent" } },
    );
    if (result.matchedCount === 0) {
      throw new Error("Completed invitation was not found");
    }
  } catch {
    console.error(
      "[AccountInvitation] Could not record confirmation email delivery",
    );
  }
  return true;
};

const isValidHistoricalSetup = (invitation) =>
  invitation.passwordSetupAuthorizationConsumedAt instanceof Date &&
  Number.isFinite(invitation.passwordSetupAuthorizationConsumedAt.getTime()) &&
  invitation.setupCompletedAt instanceof Date &&
  Number.isFinite(invitation.setupCompletedAt.getTime()) &&
  invitation.passwordSetupAuthorizationConsumedAt.getTime() ===
    invitation.setupCompletedAt.getTime() &&
  invitation.setupCompletedAt.getTime() <= Date.now() &&
  invitation.invitationExpiresAt instanceof Date &&
  invitation.setupCompletedAt <= invitation.invitationExpiresAt;

const recoverHistoricalAccount = async ({ actor, invitationId }) =>
  withTransaction(async (session) => {
    const invitation = await PendingAccount.findOne({
      _id: invitationId,
      ...actorInvitationFilter(actor),
      state: "activation_pending",
      isOpen: true,
    }).session(session);
    if (
      !invitation?.createdUserId ||
      invitation.revokedAt ||
      invitation.expiredAt ||
      !isValidHistoricalSetup(invitation)
    ) {
      throw new ApiError(409, "Account setup cannot be completed");
    }

    const user = await User.findById(invitation.createdUserId)
      .select("+password")
      .session(session);
    if (
      !user ||
      user.status !== "inactive" ||
      user.userType !== invitation.role ||
      user.email !== invitation.email ||
      user.phoneNumber !== invitation.phoneNumber ||
      user.emailVerified !== true ||
      typeof user.password !== "string" ||
      !/^\$2[aby]\$/.test(user.password)
    ) {
      throw new ApiError(409, "Account setup cannot be completed");
    }

    const duplicate = await User.findOne({
      _id: { $ne: user._id },
      $or: [
        { email: invitation.email },
        { phoneNumber: invitation.phoneNumber },
      ],
    })
      .select("_id")
      .session(session);
    if (duplicate) {
      throw new ApiError(409, "Account setup cannot be completed");
    }

    if (invitation.role === "employee") {
      if (!invitation.createdEmployeeId) {
        throw new ApiError(409, "Account setup cannot be completed");
      }
      const employee = await Employee.findById(
        invitation.createdEmployeeId,
      ).session(session);
      if (
        !employee ||
        String(employee.userId) !== String(user._id) ||
        employee.status !== "inactive" ||
        String(employee.createdBy) !== String(invitation.invitedBy)
      ) {
        throw new ApiError(409, "Account setup cannot be completed");
      }
      employee.status = "active";
      await employee.save({ session });
    } else if (invitation.role !== "admin" || invitation.createdEmployeeId) {
      throw new ApiError(409, "Account setup cannot be completed");
    }

    user.status = "active";
    await user.save({ session });

    const now = new Date();
    const completion = await PendingAccount.updateOne(
      {
        _id: invitation._id,
        ...actorInvitationFilter(actor),
        state: "activation_pending",
        isOpen: true,
        passwordSetupAuthorizationConsumedAt:
          invitation.passwordSetupAuthorizationConsumedAt,
        setupCompletedAt: invitation.setupCompletedAt,
      },
      {
        $set: {
          state: "completed",
          isOpen: false,
          completedAt: now,
          purgeAt: new Date(now.getTime() + CLOSED_RECORD_RETENTION_MS),
          emailDeliveryState: "pending",
        },
      },
      { session },
    );
    if (completion.modifiedCount !== 1) {
      throw new ApiError(409, "Account setup cannot be completed");
    }

    await audit({
      actorId: actor._id,
      targetId: user._id,
      invitationId: invitation._id,
      eventType: "historical_account_recovered",
      metadata: { role: invitation.role },
      session,
    });

    return { invitation, user };
  });

export const createAccountInvitation = async ({
  actor,
  body,
  emailSender = sendEmail,
}) => {
  try {
    assertCanInvite(actor, body.role);
  } catch (error) {
    if (actor?._id) {
      await audit({
        actorId: actor._id,
        eventType: "unauthorized_invitation_attempt",
        metadata: {
          attemptedRole: ["admin", "employee"].includes(body.role)
            ? body.role
            : "unknown",
        },
      });
    }
    throw error;
  }
  const config = getAccountInvitationConfig();
  getOtpKey();

  const email = body.user.email.trim().toLowerCase();
  const phoneNumber = body.user.phoneNumber.trim();
  const existingUser = await User.findOne({
    $or: [{ email }, { phoneNumber }],
  }).select("_id");
  if (existingUser) {
    throw new ApiError(409, "An account already exists for these details");
  }

  const now = new Date();
  const invitationExpiresAt = new Date(now.getTime() + config.invitationTtlMs);
  const invitationToken = randomBytes(32).toString("base64url");
  const pendingData = {
    email,
    phoneNumber,
    role: body.role,
    accountDetails: {
      firstName: body.user.firstName.trim(),
      lastName: body.user.lastName?.trim() || "",
    },
    ...(body.role === "employee" ? { employeeDetails: body.employee } : {}),
    invitedBy: actor._id,
    invitationTokenHash: sha256(invitationToken),
    invitationExpiresAt,
    state: "pending",
    isOpen: true,
    emailDeliveryState: "pending",
  };

  const purgeAt = new Date(now.getTime() + CLOSED_RECORD_RETENTION_MS);
  await PendingAccount.updateMany(
    {
      isOpen: true,
      state: { $in: ["pending", "verified"] },
      invitationExpiresAt: { $lte: now },
    },
    {
      $set: { state: "expired", isOpen: false, expiredAt: now, purgeAt },
      $unset: {
        invitationTokenHash: 1,
        otpHash: 1,
        otpChallengeId: 1,
        passwordSetupAuthorizationHash: 1,
      },
    },
  );

  let invitation;
  try {
    invitation = await withTransaction(async (session) => {
      const [created] = await PendingAccount.create([pendingData], { session });
      await audit({
        actorId: actor._id,
        invitationId: created._id,
        eventType: "invitation_created",
        metadata: { role: created.role },
        session,
      });
      return created;
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(409, "An account invitation already exists for these details");
    }
    throw error;
  }

  try {
    await sendInvitationEmail(
      invitation,
      invitationToken,
      config,
      emailSender,
    );
  } catch {
    await markEmailDelivery(invitation._id, "failed");
    await audit({
      actorId: actor._id,
      invitationId: invitation._id,
      eventType: "invitation_email_failed",
      metadata: { role: invitation.role },
    });
    throw new ApiError(
      503,
      "Invitation email could not be delivered; an authorized creator may resend it",
    );
  }

  await markEmailDelivery(invitation._id, "sent");
  return safeInvitation(invitation);
};

export const listAccountInvitations = async ({ actor, page, limit }) => {
  assertAuthorizedActor(actor);
  const now = new Date();
  await expireInvitations(now);
  const filter = {
    ...actorInvitationFilter(actor),
    isOpen: true,
    state: { $in: ["pending", "verified", "activation_pending"] },
  };
  const [invitations, total] = await Promise.all([
    PendingAccount.find(filter)
      .select("_id email role state invitationExpiresAt createdAt updatedAt")
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    PendingAccount.countDocuments(filter),
  ]);
  return {
    invitations: invitations.map(safeInvitation),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const getAccountInvitationStatus = async ({ actor, id }) => {
  assertAuthorizedActor(actor);
  const now = new Date();
  await expireInvitations(now);
  const invitation = await PendingAccount.findOne({
    _id: id,
    ...actorInvitationFilter(actor),
  }).select("_id email role state invitationExpiresAt createdAt updatedAt");
  if (!invitation) throw new ApiError(404, "Invitation not found");
  return safeInvitation(invitation);
};

export const revokeAccountInvitation = async ({ actor, id }) => {
  assertAuthorizedActor(actor);
  const now = new Date();
  const invitation = await PendingAccount.findOneAndUpdate(
    {
      _id: id,
      ...actorInvitationFilter(actor),
      isOpen: true,
      state: { $in: ["pending", "verified"] },
      invitationExpiresAt: { $gt: now },
    },
    {
      $set: {
        state: "revoked",
        isOpen: false,
        revokedAt: now,
        purgeAt: new Date(now.getTime() + CLOSED_RECORD_RETENTION_MS),
      },
      $unset: {
        invitationTokenHash: 1,
        otpHash: 1,
        otpChallengeId: 1,
        passwordSetupAuthorizationHash: 1,
      },
    },
    { new: true },
  );
  if (!invitation) {
    throw new ApiError(404, "Invitation not found or cannot be revoked");
  }
  await audit({
    actorId: actor._id,
    invitationId: invitation._id,
    eventType: "invitation_revoked",
    metadata: { role: invitation.role },
  });
  return safeInvitation(invitation);
};

export const resendAccountInvitation = async ({
  actor,
  id,
  emailSender = sendEmail,
}) => {
  assertAuthorizedActor(actor);
  const now = new Date();
  const found = await PendingAccount.findOne({
    _id: id,
    ...actorInvitationFilter(actor),
    isOpen: true,
  }).select("+invitationTokenHash");
  if (!found) throw new ApiError(404, "Invitation not found");

  if (found.state === "activation_pending") {
    const recovered = await recoverHistoricalAccount({
      actor,
      invitationId: found._id,
    });
    await sendAccountConfirmationEmail({
      ...recovered,
      emailSender,
    });
    return {
      id: String(found._id),
      email: recovered.user.email,
      role: recovered.user.userType,
      status: recovered.user.status,
    };
  }

  if (["pending", "verified"].includes(found.state)) {
    if (found.invitationExpiresAt <= now) {
      await expireInvitations(now);
      throw new ApiError(409, "Invitation expired");
    }
    if (found.invitationResendCount >= MAX_INVITATION_RESENDS) {
      throw new ApiError(429, "Invitation resend limit reached");
    }
    if (
      found.invitationResendAvailableAt &&
      found.invitationResendAvailableAt > now
    ) {
      throw new ApiError(429, "Please wait before resending this invitation");
    }
  } else {
    throw new ApiError(409, "Invitation cannot be resent");
  }

  const config = getAccountInvitationConfig();
  const invitationToken = randomBytes(32).toString("base64url");
  const invitationExpiresAt = new Date(now.getTime() + config.invitationTtlMs);
  const updated = await PendingAccount.findOneAndUpdate(
    {
      _id: found._id,
      ...actorInvitationFilter(actor),
      isOpen: true,
      state: { $in: ["pending", "verified"] },
      invitationExpiresAt: { $gt: now },
      invitationResendCount: { $lt: MAX_INVITATION_RESENDS },
      $or: [
        { invitationResendAvailableAt: null },
        { invitationResendAvailableAt: { $lte: now } },
      ],
    },
    {
      $set: {
        state: "pending",
        invitationTokenHash: sha256(invitationToken),
        invitationExpiresAt,
        invitationResendAvailableAt: new Date(
          now.getTime() + OTP_RESEND_COOLDOWN_MS,
        ),
        emailDeliveryState: "pending",
        otpFailedAttempts: 0,
      },
      $inc: { invitationResendCount: 1 },
      $unset: {
        otpHash: 1,
        otpChallengeId: 1,
        otpExpiresAt: 1,
        passwordSetupAuthorizationHash: 1,
        passwordSetupAuthorizationExpiresAt: 1,
      },
    },
    { new: true },
  );
  if (!updated) throw new ApiError(409, "Invitation cannot be resent");

  await audit({
    actorId: actor._id,
    invitationId: updated._id,
    eventType: "invitation_resent",
    metadata: { role: updated.role },
  });
  try {
    await sendInvitationEmail(
      updated,
      invitationToken,
      config,
      emailSender,
    );
  } catch {
    await markEmailDelivery(updated._id, "failed");
    await audit({
      actorId: actor._id,
      invitationId: updated._id,
      eventType: "invitation_email_failed",
      metadata: { role: updated.role },
    });
    throw new ApiError(
      503,
      "Invitation email could not be delivered; it may be safely resent",
    );
  }
  await markEmailDelivery(updated._id, "sent");
  return safeInvitation(updated);
};

export const validateAccountInvitation = async (token) => {
  const invitation = await PendingAccount.findOne({
    invitationTokenHash: sha256(token),
    isOpen: true,
    state: "pending",
    invitationExpiresAt: { $gt: new Date() },
  }).select("email role invitationExpiresAt");
  if (!invitation) throw new ApiError(404, "Invitation is invalid or expired");
  return {
    email: maskEmail(invitation.email),
    role: invitation.role,
    expiresAt: invitation.invitationExpiresAt,
  };
};

export const requestAccountVerificationOtp = async (
  token,
  { emailSender = sendEmail } = {},
) => {
  const key = getOtpKey();
  const now = new Date();
  const invitationTokenHash = sha256(token);
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const challengeId = randomBytes(16).toString("base64url");
  const invitation = await PendingAccount.findOne({
    invitationTokenHash,
    isOpen: true,
    $and: [
      {
        $or: [
          { state: "pending" },
          {
            state: "verified",
            passwordSetupAuthorizationExpiresAt: { $lte: now },
          },
        ],
      },
      {
        $or: [
          { otpResendAvailableAt: null },
          { otpResendAvailableAt: { $lte: now } },
        ],
      },
    ],
    invitationExpiresAt: { $gt: now },
    cumulativeOtpFailedAttempts: { $lt: MAX_CUMULATIVE_FAILURES },
    otpSendCount: { $lt: MAX_OTP_SENDS },
  })
    .select("email accountDetails role")
    .lean();

  if (!invitation) return { accepted: true };

  const otpHash = createOtpDigest({
    invitationId: invitation._id,
    email: invitation.email,
    challengeId,
    code,
    key,
  });
  const updated = await PendingAccount.findOneAndUpdate(
    {
      _id: invitation._id,
      invitationTokenHash,
      isOpen: true,
      $and: [
        {
          $or: [
            { state: "pending" },
            {
              state: "verified",
              passwordSetupAuthorizationExpiresAt: { $lte: now },
            },
          ],
        },
        {
          $or: [
            { otpResendAvailableAt: null },
            { otpResendAvailableAt: { $lte: now } },
          ],
        },
      ],
      invitationExpiresAt: { $gt: now },
      cumulativeOtpFailedAttempts: { $lt: MAX_CUMULATIVE_FAILURES },
      otpSendCount: { $lt: MAX_OTP_SENDS },
    },
    {
      $set: {
        state: "pending",
        otpChallengeId: challengeId,
        otpPurpose: "account-setup",
        otpHash,
        otpExpiresAt: new Date(now.getTime() + OTP_LIFETIME_MS),
        otpResendAvailableAt: new Date(
          now.getTime() + OTP_RESEND_COOLDOWN_MS,
        ),
        otpFailedAttempts: 0,
        passwordSetupAuthorizationHash: null,
        passwordSetupAuthorizationExpiresAt: null,
        emailDeliveryState: "pending",
      },
      $inc: { otpSendCount: 1 },
      $unset: { passwordSetupAuthorizationConsumedAt: 1 },
    },
    { new: true },
  );
  if (!updated) return { accepted: true };

  try {
    await sendTemplate(
      emailSender,
      updated.email,
      accountVerificationOtpEmail({
        firstName: updated.accountDetails.firstName,
        code,
      }),
    );
  } catch {
    await PendingAccount.updateOne(
      { _id: updated._id, otpChallengeId: challengeId },
      {
        $set: { emailDeliveryState: "failed" },
        $unset: { otpHash: 1, otpChallengeId: 1, otpPurpose: 1 },
      },
    );
    await audit({
      invitationId: updated._id,
      eventType: "otp_send_failed",
      metadata: { role: updated.role },
    });
    return { accepted: true };
  }
  await markEmailDelivery(updated._id, "sent");
  await audit({
    invitationId: updated._id,
    eventType: "otp_sent",
    metadata: { role: updated.role, sendCount: updated.otpSendCount },
  });
  return { accepted: true };
};

export const verifyAccountInvitationOtp = async (token, code) => {
  const key = getOtpKey();
  const now = new Date();
  const tokenHash = sha256(token);
  const invitation = await PendingAccount.findOne({
    invitationTokenHash: tokenHash,
    isOpen: true,
    state: "pending",
    invitationExpiresAt: { $gt: now },
    otpExpiresAt: { $gt: now },
    otpPurpose: "account-setup",
    otpFailedAttempts: { $lt: MAX_CHALLENGE_FAILURES },
    cumulativeOtpFailedAttempts: { $lt: MAX_CUMULATIVE_FAILURES },
  }).select("+otpHash +otpChallengeId");
  if (!invitation?.otpHash || !invitation.otpChallengeId) {
    throw new ApiError(400, "Verification code is invalid or expired");
  }

  const candidate = createOtpDigest({
    invitationId: invitation._id,
    email: invitation.email,
    challengeId: invitation.otpChallengeId,
    code,
    key,
  });
  const matches = safeDigestEqual(invitation.otpHash, candidate);
  const setupAuthorization = matches
    ? randomBytes(32).toString("base64url")
    : null;
  const setupAuthorizationHash = setupAuthorization
    ? sha256(setupAuthorization)
    : null;

  const updated = await withTransaction(async (session) => {
    const filter = {
      _id: invitation._id,
      invitationTokenHash: tokenHash,
      isOpen: true,
      state: "pending",
      invitationExpiresAt: { $gt: now },
      otpExpiresAt: { $gt: now },
      otpHash: invitation.otpHash,
      otpChallengeId: invitation.otpChallengeId,
      otpFailedAttempts: { $lt: MAX_CHALLENGE_FAILURES },
      cumulativeOtpFailedAttempts: { $lt: MAX_CUMULATIVE_FAILURES },
    };
    const update = matches
      ? {
          $set: {
            state: "verified",
            passwordSetupAuthorizationHash: setupAuthorizationHash,
            passwordSetupAuthorizationExpiresAt: new Date(
              now.getTime() + PASSWORD_SETUP_LIFETIME_MS,
            ),
          },
          $unset: {
            otpHash: 1,
            otpChallengeId: 1,
            otpPurpose: 1,
            otpExpiresAt: 1,
            otpResendAvailableAt: 1,
          },
        }
      : {
          $inc: {
            otpFailedAttempts: 1,
            cumulativeOtpFailedAttempts: 1,
          },
        };
    const result = await PendingAccount.findOneAndUpdate(filter, update, {
      new: true,
      session,
    });
    if (!result) return null;
    await audit({
      invitationId: invitation._id,
      eventType: matches
        ? "otp_verification_succeeded"
        : "otp_verification_failed",
      metadata: matches
        ? { role: invitation.role }
        : {
            role: invitation.role,
            failedAttempts: result.otpFailedAttempts,
          },
      session,
    });
    return result;
  });

  if (!updated || !matches) {
    throw new ApiError(400, "Verification code is invalid or expired");
  }
  return {
    authorization: setupAuthorization,
    expiresAt: updated.passwordSetupAuthorizationExpiresAt,
  };
};

const mapDuplicateSetupError = (error) => {
  if (error?.code === 11000) {
    throw new ApiError(
      409,
      "Account setup cannot be completed; contact the invitation sender",
    );
  }
  throw error;
};

export const completeAccountSetup = async ({
  authorization,
  password,
  actorId = null,
  emailSender = sendEmail,
}) => {
  const authorizationHash = sha256(authorization);
  const now = new Date();
  const candidate = await PendingAccount.findOne({
    passwordSetupAuthorizationHash: authorizationHash,
    passwordSetupAuthorizationExpiresAt: { $gt: now },
    passwordSetupAuthorizationConsumedAt: null,
    isOpen: true,
    state: "verified",
    invitationExpiresAt: { $gt: now },
  }).select("+passwordSetupAuthorizationHash");
  if (!candidate) {
    throw new ApiError(400, "Account setup authorization is invalid or expired");
  }

  const hashedPassword = await hashPassword(password);
  let created;
  try {
    created = await withTransaction(async (session) => {
      const invitation = await PendingAccount.findOne({
        _id: candidate._id,
        passwordSetupAuthorizationHash: authorizationHash,
        passwordSetupAuthorizationExpiresAt: { $gt: now },
        passwordSetupAuthorizationConsumedAt: null,
        isOpen: true,
        state: "verified",
        invitationExpiresAt: { $gt: now },
      })
        .select("+passwordSetupAuthorizationHash")
        .session(session);
      if (!invitation) {
        throw new ApiError(
          400,
          "Account setup authorization is invalid or expired",
        );
      }

      const inviter = await verifyOriginalInviter(invitation, session);
      const duplicate = await User.findOne({
        $or: [
          { email: invitation.email },
          { phoneNumber: invitation.phoneNumber },
        ],
      })
        .select("_id")
        .session(session);
      if (duplicate) {
        throw new ApiError(
          409,
          "Account setup cannot be completed; contact the invitation sender",
        );
      }

      const [user] = await User.create(
        [
          {
            firstName: invitation.accountDetails.firstName,
            lastName: invitation.accountDetails.lastName,
            email: invitation.email,
            phoneNumber: invitation.phoneNumber,
            password: hashedPassword,
            userType: invitation.role,
            status: "active",
            emailVerified: true,
          },
        ],
        { session },
      );

      let employee;
      if (invitation.role === "employee") {
        const details = invitation.employeeDetails;
        const supervisorId = await resolveSupervisorId(
          details.supervisorId,
          { session },
        );
        const employeeCode = await generateEmployeeCode({ session });
        [employee] = await Employee.create(
          [
            {
              userId: user._id,
              employeeCode,
              designation: details.designation,
              department: details.department,
              joiningDate: details.joiningDate,
              effectiveExitDate: details.effectiveExitDate,
              employmentType: details.employmentType,
              status: "active",
              districtIds: details.districtIds,
              assignedAtmIds: [],
              regionIds: details.regionIds,
              supervisorId,
              salary: details.salary,
              personalDetails: details.personalDetails,
              insuranceDetails: details.insuranceDetails,
              createdBy: inviter._id,
            },
          ],
          { session },
        );
        const assignedAtmIds = [
          ...new Set((details.assignedAtmIds ?? []).map(String)),
        ];
        if (assignedAtmIds.length > 0) {
          await replaceEmployeeATMAssignmentsInTransaction({
            employeeId: employee._id,
            employeeToCreate: employee,
            assignedAtmIds,
            updatedBy: inviter._id,
            session,
          });
        }
      }

      const completionTime = new Date();
      invitation.state = "completed";
      invitation.isOpen = false;
      invitation.invitationTokenHash = null;
      invitation.otpHash = null;
      invitation.otpChallengeId = null;
      invitation.passwordSetupAuthorizationHash = null;
      invitation.passwordSetupAuthorizationExpiresAt = null;
      invitation.passwordSetupAuthorizationConsumedAt = completionTime;
      invitation.createdUserId = user._id;
      invitation.createdEmployeeId = employee?._id;
      invitation.setupCompletedAt = completionTime;
      invitation.completedAt = completionTime;
      invitation.purgeAt = new Date(
        completionTime.getTime() + CLOSED_RECORD_RETENTION_MS,
      );
      invitation.emailDeliveryState = "pending";
      await invitation.save({ session });
      await audit({
        actorId: actorId ?? null,
        targetId: user._id,
        invitationId: invitation._id,
        eventType: "account_setup_created",
        metadata: { role: invitation.role },
        session,
      });
      await audit({
        actorId: actorId ?? null,
        targetId: user._id,
        invitationId: invitation._id,
        eventType: "account_activated",
        metadata: { role: invitation.role },
        session,
      });

      return { invitation, user };
    });
  } catch (error) {
    mapDuplicateSetupError(error);
  }

  await sendAccountConfirmationEmail({
    ...created,
    emailSender,
  });
  return {
    id: String(created.user._id),
    email: created.user.email,
    userType: created.user.userType,
    status: created.user.status,
  };
};
