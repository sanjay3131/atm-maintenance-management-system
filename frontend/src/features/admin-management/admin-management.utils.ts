import { isAxiosError } from "axios";
import type {
  AdminAccountStatus,
  InvitationState,
} from "./admin-management.types";

export function getAdminManagementErrorMessage(
  error: unknown,
  fallback: string,
) {
  if (isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message || fallback;
  }
  return error instanceof Error ? error.message : fallback;
}

export function formatAdminManagementDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function accountStatusLabel(status: AdminAccountStatus | string) {
  switch (status) {
    case "active":
      return "Active";
    case "inactive":
      return "Inactive";
    case "blocked":
      return "Blocked";
    case "pending":
      return "Pending";
    default:
      return "Unknown";
  }
}

export function invitationStatusLabel(
  status: InvitationState | string,
  expiresAt?: string,
  now = Date.now(),
) {
  if (
    ["pending", "verified"].includes(status) &&
    expiresAt &&
    new Date(expiresAt).getTime() <= now
  ) {
    return "Expired";
  }

  switch (status) {
    case "pending":
      return "Pending verification";
    case "verified":
      return "Email verified";
    case "activation_pending":
      return "Verified setup awaiting recovery";
    case "completed":
      return "Completed";
    case "revoked":
      return "Revoked";
    case "expired":
      return "Expired";
    default:
      return "Unknown";
  }
}

export function isOpenActivationPending(
  invitations: Array<{ email: string; status: string }>,
  email: string,
) {
  const normalizedEmail = email.trim().toLowerCase();
  return invitations.some(
    (invitation) =>
      invitation.email.trim().toLowerCase() === normalizedEmail &&
      invitation.status === "activation_pending",
  );
}

export function canActivateInactiveAdmin({
  status,
  invitationsLoaded,
  hasOpenActivationPending,
}: {
  status: string;
  invitationsLoaded: boolean;
  hasOpenActivationPending: boolean;
}) {
  return (
    status === "inactive" &&
    invitationsLoaded &&
    !hasOpenActivationPending
  );
}
