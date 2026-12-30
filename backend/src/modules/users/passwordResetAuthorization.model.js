import mongoose from "mongoose";
import {
  PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX,
  PASSWORD_RESET_LEGACY_AUTHORIZED_INDEX,
} from "../../config/passwordResetWorkflowIndex.js";

const passwordResetAuthorizationSchema = new mongoose.Schema(
  {
    targetUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    targetEmail: { type: String, required: true, lowercase: true, trim: true },
    targetRole: { type: String, enum: ["admin", "employee"], required: true },
    activeResetTargetUserId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      select: false,
    },
    requestSource: {
      type: String,
      enum: ["userRequest", "superAdminDirect"],
      default: null,
    },
    requestedAt: { type: Date, default: null },
    grantedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    grantedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    status: {
      type: String,
      enum: [
        "pendingApproval",
        "authorized",
        "otpVerified",
        "revoked",
        "consumed",
        "rejected",
        "expired",
      ],
      required: true,
      default: "pendingApproval",
    },
    rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    rejectedAt: { type: Date, default: null },
    revokedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    revokedAt: { type: Date, default: null },
    expiredAt: { type: Date, default: null },
    consumedAt: { type: Date, default: null },
    otpChallengeId: { type: String, select: false, default: null },
    otpHash: { type: String, select: false, default: null },
    otpIssuedAt: { type: Date, default: null },
    otpVerifiedAt: { type: Date, default: null },
    otpExpiresAt: { type: Date, default: null },
    otpResendAvailableAt: { type: Date, default: null },
    otpSendCount: { type: Number, default: 0 },
    otpFailedAttempts: { type: Number, default: 0 },
    cumulativeOtpFailedAttempts: { type: Number, default: 0 },
    otpEmailDeliveryState: {
      type: String,
      enum: ["pending", "dispatching", "accepted", "sent", "failed", "uncertain"],
      default: null,
    },
    otpDispatchAttemptId: { type: String, select: false, default: null },
    otpDispatchStartedAt: { type: Date, default: null },
    otpDispatchCompletedAt: { type: Date, default: null },
    otpDispatchLeaseUntil: { type: Date, default: null },
    completionAuthorizationHash: {
      type: String,
      select: false,
      default: null,
    },
    completionAuthorizationExpiresAt: { type: Date, default: null },
    completionAuthorizationConsumedAt: { type: Date, default: null },
  },
  { timestamps: true, strict: true, autoIndex: false, autoCreate: false },
);

passwordResetAuthorizationSchema.index(
  PASSWORD_RESET_LEGACY_AUTHORIZED_INDEX.key,
  {
    unique: PASSWORD_RESET_LEGACY_AUTHORIZED_INDEX.unique,
    partialFilterExpression:
      PASSWORD_RESET_LEGACY_AUTHORIZED_INDEX.partialFilterExpression,
    name: PASSWORD_RESET_LEGACY_AUTHORIZED_INDEX.name,
  },
);
passwordResetAuthorizationSchema.index(
  PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.key,
  {
    unique: PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.unique,
    partialFilterExpression:
      PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.partialFilterExpression,
    name: PASSWORD_RESET_ACTIVE_WORKFLOW_INDEX.name,
  },
);
passwordResetAuthorizationSchema.index(
  { targetEmail: 1, status: 1, expiresAt: 1 },
  { name: "password_reset_email_status_expiry" },
);
passwordResetAuthorizationSchema.index(
  { otpChallengeId: 1 },
  {
    unique: true,
    partialFilterExpression: { otpChallengeId: { $type: "string" } },
    name: "password_reset_challenge_unique",
  },
);
passwordResetAuthorizationSchema.index(
  { completionAuthorizationHash: 1 },
  {
    unique: true,
    partialFilterExpression: {
      completionAuthorizationHash: { $type: "string" },
    },
    name: "password_reset_completion_token_unique",
  },
);

const PasswordResetAuthorization = mongoose.model(
  "PasswordResetAuthorization",
  passwordResetAuthorizationSchema,
);

export default PasswordResetAuthorization;
