export type AdminAccountStatus = "active" | "inactive" | "blocked" | "pending";

export interface AdminAccount {
  _id: string;
  firstName: string;
  lastName?: string;
  email: string;
  phoneNumber: string;
  userType: "admin";
  status: AdminAccountStatus | string;
  emailVerified?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type InvitationState =
  | "pending"
  | "verified"
  | "activation_pending"
  | "completed"
  | "revoked"
  | "expired";

export interface AdminInvitation {
  id: string;
  email: string;
  role: "admin" | "employee";
  status: InvitationState | string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface InvitationPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PasswordResetAuthorization {
  id: string;
  targetUserId: string;
  targetEmail: string;
  targetRole: "admin" | "employee";
  status:
    | "pendingApproval"
    | "authorized"
    | "otpVerified"
    | "consumed"
    | "rejected"
    | "revoked"
    | "expired"
    | string;
  requestSource?: "userRequest" | "superAdminDirect" | "legacy" | string;
  requestedAt?: string | null;
  grantedBy?: string | null;
  grantedAt?: string | null;
  expiresAt?: string | null;
  rejectedBy?: string | null;
  rejectedAt?: string | null;
  revokedAt?: string | null;
  expiredAt?: string | null;
  consumedAt?: string | null;
  otpIssuedAt?: string | null;
  otpVerifiedAt?: string | null;
  otpExpiresAt?: string | null;
  otpResendAvailableAt?: string | null;
  otpEmailDeliveryState?: string | null;
  otpDispatchStartedAt?: string | null;
  otpDispatchCompletedAt?: string | null;
  otpDispatchLeaseUntil?: string | null;
  otpSendCount?: number;
  otpFailedAttempts?: number;
  cumulativeOtpFailedAttempts?: number;
  dispatchState?: string;
  retryAvailableAt?: string | null;
}

export interface PasswordResetRequestAction {
  userId: string;
  requestId: string;
}

export interface AdminInvitationPayload {
  role: "admin";
  user: {
    firstName: string;
    lastName: string;
    email: string;
    phoneNumber: string;
  };
}

export interface AdminProfileUpdate {
  firstName: string;
  lastName: string;
  phoneNumber: string;
}
