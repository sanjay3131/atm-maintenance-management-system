import mongoose from "mongoose";

const accountSecurityAuditSchema = new mongoose.Schema(
  {
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      immutable: true,
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      immutable: true,
    },
    invitationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PendingAccount",
      default: null,
      immutable: true,
    },
    authorizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PasswordResetAuthorization",
      default: null,
      immutable: true,
    },
    eventType: {
      type: String,
      required: true,
      enum: [
        "invitation_created",
        "invitation_resent",
        "invitation_revoked",
        "invitation_email_failed",
        "otp_sent",
        "otp_send_failed",
        "otp_verification_succeeded",
        "otp_verification_failed",
        "activation_email_failed",
        "account_setup_created",
        "account_activated",
        "historical_account_recovered",
        "account_confirmation_email_failed",
        "unauthorized_invitation_attempt",
        "password_reset_authorization_granted",
        "password_reset_authorization_renewed",
        "password_reset_authorization_revoked",
        "password_reset_authorization_expired",
        "password_reset_request_submitted",
        "password_reset_notification_created",
        "password_reset_request_approved",
        "password_reset_request_rejected",
        "password_reset_otp_issued",
        "password_reset_otp_dispatch_accepted",
        "password_reset_otp_dispatch_failed",
        "password_reset_otp_dispatch_uncertain",
        "password_reset_otp_requested",
        "password_reset_otp_sent",
        "password_reset_otp_delivery_failed",
        "password_reset_otp_verification_succeeded",
        "password_reset_otp_verification_failed",
        "password_reset_completed",
        "password_reset_sessions_invalidated",
        "password_changed_notification_failed",
      ],
      immutable: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
      immutable: true,
    },
    occurredAt: { type: Date, required: true, default: Date.now, immutable: true },
  },
  { timestamps: false, strict: true },
);

accountSecurityAuditSchema.pre("save", function preventAuditRewrite() {
  if (!this.isNew) {
    throw new Error("Account security audit events are append-only");
  }
});
accountSecurityAuditSchema.pre(
  [
    "updateOne",
    "updateMany",
    "findOneAndUpdate",
    "replaceOne",
    "deleteOne",
    "deleteMany",
    "findOneAndDelete",
  ],
  function preventAuditMutation() {
    throw new Error("Account security audit events are append-only");
  },
);
accountSecurityAuditSchema.index({ invitationId: 1, occurredAt: -1 });
accountSecurityAuditSchema.index({ authorizationId: 1, occurredAt: -1 });
accountSecurityAuditSchema.index({ actorId: 1, occurredAt: -1 });
accountSecurityAuditSchema.index({ targetId: 1, occurredAt: -1 });

const AccountSecurityAudit = mongoose.model(
  "AccountSecurityAudit",
  accountSecurityAuditSchema,
);

export default AccountSecurityAudit;
