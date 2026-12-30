import publicApi from "@/lib/public-api";

export const isValidSetupAuthorization = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);

export interface InvitationValidation {
  email: string;
  role: "admin" | "employee";
  expiresAt: string;
}

export const validateInvitation = async (token: string) => {
  const response = await publicApi.post<{
    data: { invitation: InvitationValidation };
  }>("/auth/invitations/validate", { token });
  return response.data.data.invitation;
};

export const requestInvitationOtp = async (token: string) => {
  await publicApi.post("/auth/invitations/otp/request", { token });
};

export const verifyInvitationOtp = async (token: string, code: string) => {
  const response = await publicApi.post<{
    data?: {
      setupAuthorization?: {
        authorization?: unknown;
        expiresAt?: string;
      } | null;
    } | null;
  }>("/auth/invitations/otp/verify", { token, code });
  const authorization = response.data?.data?.setupAuthorization?.authorization;
  if (!isValidSetupAuthorization(authorization)) {
    throw new Error("Invalid account setup authorization response");
  }
  return authorization;
};

export const completeInvitationSetup = async ({
  authorization,
  password,
  confirmPassword,
}: {
  authorization: string;
  password: string;
  confirmPassword: string;
}) => {
  const response = await publicApi.post<{
    data: {
      account: {
        id: string;
        email: string;
        userType: "admin" | "employee";
        status: "active" | "inactive" | string;
      };
    };
  }>("/auth/invitations/complete", {
    authorization,
    password,
    confirmPassword,
  });
  return response.data.data.account;
};

export const requestPasswordReset = async (email: string) => {
  const response = await publicApi.post<{
    data?: { accepted?: unknown } | null;
  }>("/auth/password-reset/request", { email });
  if (response.data?.data?.accepted !== true) {
    throw new Error("Invalid password reset request response");
  }
};

export const verifyPasswordResetOtp = async (email: string, code: string) => {
  const response = await publicApi.post<{
    data?: {
      completionAuthorization?: unknown;
      expiresAt?: unknown;
    } | null;
  }>("/auth/password-reset/verify", { email, code });
  const completionAuthorization =
    response.data?.data?.completionAuthorization;
  const expiresAt = response.data?.data?.expiresAt;
  if (
    !isValidSetupAuthorization(completionAuthorization) ||
    typeof expiresAt !== "string" ||
    Number.isNaN(Date.parse(expiresAt))
  ) {
    throw new Error("Invalid password reset verification response");
  }
  return { completionAuthorization, expiresAt };
};

export const completePasswordReset = async ({
  completionAuthorization,
  password,
  confirmPassword,
}: {
  completionAuthorization: string;
  password: string;
  confirmPassword: string;
}) => {
  const response = await publicApi.post<{
    data?: { passwordChanged?: unknown } | null;
  }>("/auth/password-reset/complete", {
    completionAuthorization,
    password,
    confirmPassword,
  });
  if (response.data?.data?.passwordChanged !== true) {
    throw new Error("Invalid password reset completion response");
  }
  return true;
};
