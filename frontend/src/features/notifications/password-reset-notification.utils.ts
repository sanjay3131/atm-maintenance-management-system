export interface PasswordResetNotificationDetails {
  accountName: string;
  employeeCode: string | null;
  requestId: string;
  requestedAt: string;
  targetRole: "admin" | "employee";
  targetUserId: string;
  href: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isObjectId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-fA-F0-9]{24}$/.test(value);

export const getPasswordResetNotificationDetails = (
  notification: {
    type?: unknown;
    message?: unknown;
    data?: unknown;
  },
  userType?: string,
): PasswordResetNotificationDetails | null => {
  if (notification.type !== "password_reset_request") return null;
  if (!isRecord(notification.data)) return null;

  const {
    employeeCode,
    employeeId,
    requestId,
    requestedAt,
    route,
    targetRole,
    targetUserId,
  } = notification.data;
  if (
    (targetRole !== "admin" && targetRole !== "employee") ||
    !isObjectId(targetUserId) ||
    !isObjectId(requestId) ||
    typeof requestedAt !== "string" ||
    Number.isNaN(Date.parse(requestedAt))
  ) {
    return null;
  }

  const expectedRoute =
    targetRole === "employee" && isObjectId(employeeId)
      ? `/admin/employees/${employeeId}`
      : targetRole === "admin"
        ? `/super-admin/admins/${targetUserId}`
        : null;
  if (
    !expectedRoute ||
    typeof route !== "string" ||
    route !== expectedRoute
  ) {
    return null;
  }

  const marker = " has requested a password reset.";
  const message =
    typeof notification.message === "string" ? notification.message : "";
  const markerIndex = message.lastIndexOf(marker);
  const accountName =
    markerIndex > 0 ? message.slice(0, markerIndex).trim() : "";
  if (!accountName) return null;

  return {
    accountName,
    employeeCode:
      typeof employeeCode === "string" && employeeCode.trim()
        ? employeeCode.trim()
        : null,
    requestId,
    requestedAt,
    targetRole,
    targetUserId,
    href: userType === "superAdmin" ? expectedRoute : null,
  };
};

export const formatPasswordResetNotificationMessage = (
  details: PasswordResetNotificationDetails,
  language: "en" | "ta",
) => {
  if (language === "ta") {
    const role = details.targetRole === "employee" ? "பணியாளர்" : "நிர்வாகி";
    return `${details.accountName} கடவுச்சொல் மீட்டமைப்பைக் கோரியுள்ளார். கணக்கு வகை: ${role}. நிலை: அனுமதிக்காக காத்திருக்கிறது.${details.employeeCode ? ` பணியாளர் குறியீடு: ${details.employeeCode}.` : ""}`;
  }
  const role = details.targetRole === "employee" ? "Employee" : "Admin";
  return `${details.accountName} has requested a password reset. Account role: ${role}. Status: pending approval.${details.employeeCode ? ` Employee code: ${details.employeeCode}.` : ""}`;
};
