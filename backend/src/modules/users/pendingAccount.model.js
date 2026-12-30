import mongoose from "mongoose";

const pendingAccountSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    phoneNumber: { type: String, required: true, trim: true },
    role: { type: String, enum: ["admin", "employee"], required: true },
    accountDetails: {
      firstName: { type: String, required: true, trim: true },
      lastName: { type: String, default: "", trim: true },
    },
    employeeDetails: { type: mongoose.Schema.Types.Mixed, default: undefined },
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    state: {
      type: String,
      enum: [
        "pending",
        "verified",
        "activation_pending",
        "completed",
        "revoked",
        "expired",
      ],
      required: true,
      default: "pending",
    },
    isOpen: { type: Boolean, required: true, default: true },
    invitationTokenHash: { type: String, select: false, default: null },
    invitationExpiresAt: { type: Date, required: true },
    invitationResendCount: { type: Number, default: 0 },
    invitationResendAvailableAt: { type: Date, default: null },
    activationEmailResendCount: { type: Number, default: 0 },
    activationEmailResendAvailableAt: { type: Date, default: null },
    otpChallengeId: { type: String, select: false, default: null },
    otpPurpose: {
      type: String,
      enum: ["account-setup"],
      select: false,
      default: null,
    },
    otpHash: { type: String, select: false, default: null },
    otpExpiresAt: { type: Date, default: null },
    otpResendAvailableAt: { type: Date, default: null },
    otpSendCount: { type: Number, default: 0 },
    otpFailedAttempts: { type: Number, default: 0 },
    cumulativeOtpFailedAttempts: { type: Number, default: 0 },
    passwordSetupAuthorizationHash: {
      type: String,
      select: false,
      default: null,
    },
    passwordSetupAuthorizationExpiresAt: { type: Date, default: null },
    passwordSetupAuthorizationConsumedAt: { type: Date, default: null },
    createdUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    createdEmployeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
    },
    emailDeliveryState: {
      type: String,
      enum: ["pending", "sent", "failed"],
      default: "pending",
    },
    setupCompletedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    expiredAt: { type: Date, default: null },
    purgeAt: { type: Date, default: null },
  },
  { timestamps: true, strict: true },
);

pendingAccountSchema.index(
  { email: 1 },
  {
    unique: true,
    partialFilterExpression: { isOpen: true },
    name: "pending_account_open_email_unique",
  },
);
pendingAccountSchema.index(
  { phoneNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { isOpen: true },
    name: "pending_account_open_phone_unique",
  },
);
pendingAccountSchema.index({ invitedBy: 1, createdAt: -1 });
pendingAccountSchema.index({ state: 1, invitationExpiresAt: 1 });
pendingAccountSchema.index(
  { invitationTokenHash: 1 },
  {
    unique: true,
    partialFilterExpression: { invitationTokenHash: { $type: "string" } },
    name: "pending_account_invitation_token_unique",
  },
);
pendingAccountSchema.index(
  { passwordSetupAuthorizationHash: 1 },
  {
    unique: true,
    partialFilterExpression: {
      passwordSetupAuthorizationHash: { $type: "string" },
    },
    name: "pending_account_setup_authorization_unique",
  },
);
pendingAccountSchema.index(
  { purgeAt: 1 },
  {
    expireAfterSeconds: 0,
    partialFilterExpression: { purgeAt: { $type: "date" } },
    name: "pending_account_purge_ttl",
  },
);
pendingAccountSchema.index(
  { createdUserId: 1 },
  {
    unique: true,
    partialFilterExpression: { createdUserId: { $exists: true } },
    name: "pending_account_created_user_unique",
  },
);
pendingAccountSchema.index(
  { createdEmployeeId: 1 },
  {
    unique: true,
    partialFilterExpression: { createdEmployeeId: { $exists: true } },
    name: "pending_account_created_employee_unique",
  },
);

pendingAccountSchema.pre("validate", function validateRoleDetails() {
  if (this.role === "employee" && !this.employeeDetails) {
    this.invalidate("employeeDetails", "Employee details are required");
  }
  if (this.role === "admin" && this.employeeDetails) {
    this.invalidate("employeeDetails", "Admin invitations cannot include employee details");
  }
});

const PendingAccount = mongoose.model("PendingAccount", pendingAccountSchema);

export default PendingAccount;
