import api from "@/lib/axios";
import type {
  AdminAccount,
  AdminInvitation,
  AdminInvitationPayload,
  AdminProfileUpdate,
  InvitationPagination,
  PasswordResetAuthorization,
} from "./admin-management.types";

const INVITATION_PAGE_SIZE = 100;

interface ApiEnvelope<T> {
  data: T;
}

interface UserRecord extends Omit<AdminAccount, "userType"> {
  userType: string;
}

interface UserListResponse {
  users: UserRecord[];
}

interface InvitationPageResponse {
  invitations: AdminInvitation[];
  pagination: InvitationPagination;
}

const toAdminAccount = (user: UserRecord): AdminAccount => ({
  _id: user._id,
  firstName: user.firstName,
  lastName: user.lastName,
  email: user.email,
  phoneNumber: user.phoneNumber,
  userType: "admin",
  status: user.status,
  emailVerified: user.emailVerified,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

export const getAdminAccounts = async (): Promise<AdminAccount[]> => {
  const response = await api.get<ApiEnvelope<UserListResponse>>("/users");
  return response.data.data.users
    .filter((user) => user.userType === "admin")
    .map(toAdminAccount);
};

export const getAdminAccount = async (id: string): Promise<AdminAccount> => {
  const response = await api.get<ApiEnvelope<{ user: UserRecord }>>(
    `/users/${id}`,
  );
  const user = response.data.data.user;
  if (user.userType !== "admin") {
    throw new Error("Admin account not found.");
  }
  return toAdminAccount(user);
};

export const updateAdminAccount = async ({
  id,
  ...profile
}: AdminProfileUpdate & { id: string }): Promise<void> => {
  await api.put(`/users/${id}`, profile);
};

export const updateAdminAccountStatus = async ({
  id,
  status,
}: {
  id: string;
  status: "active" | "inactive";
}): Promise<void> => {
  await api.put(`/users/${id}/change-status`, { status });
};

const getInvitationPage = async (page: number) => {
  const response = await api.get<ApiEnvelope<InvitationPageResponse>>(
    "/users/invitations",
    { params: { page, limit: INVITATION_PAGE_SIZE } },
  );
  return response.data.data;
};

export const getAdminInvitations = async (): Promise<AdminInvitation[]> => {
  return getAccountInvitations("admin");
};

export const getEmployeeInvitations = async (): Promise<AdminInvitation[]> =>
  getAccountInvitations("employee");

const getAccountInvitations = async (
  role: "admin" | "employee",
): Promise<AdminInvitation[]> => {
  const firstPage = await getInvitationPage(1);
  const allInvitations = [...firstPage.invitations];

  for (let page = 2; page <= firstPage.pagination.totalPages; page += 1) {
    const result = await getInvitationPage(page);
    allInvitations.push(...result.invitations);
  }

  return allInvitations.filter((invitation) => invitation.role === role);
};

export const getAdminInvitation = async (
  id: string,
): Promise<AdminInvitation> => {
  const response = await api.get<ApiEnvelope<{ invitation: AdminInvitation }>>(
    `/users/invitations/${id}`,
  );
  const invitation = response.data.data.invitation;
  if (invitation.role !== "admin") {
    throw new Error("Admin invitation not found.");
  }
  return invitation;
};

export const createAdminInvitation = async (
  payload: AdminInvitationPayload,
): Promise<AdminInvitation> => {
  const response = await api.post<ApiEnvelope<{ invitation: AdminInvitation }>>(
    "/users/invitations",
    payload,
  );
  return response.data.data.invitation;
};

export const resendAdminInvitation = async (
  id: string,
): Promise<AdminInvitation> => {
  const response = await api.post<ApiEnvelope<{ invitation: AdminInvitation }>>(
    `/users/invitations/${id}/resend`,
  );
  return response.data.data.invitation;
};

export const revokeAdminInvitation = async (
  id: string,
): Promise<AdminInvitation> => {
  const response = await api.post<ApiEnvelope<{ invitation: AdminInvitation }>>(
    `/users/invitations/${id}/revoke`,
  );
  return response.data.data.invitation;
};

export const getPasswordResetAuthorization = async (
  id: string,
): Promise<PasswordResetAuthorization | null> => {
  const response = await api.get<
    ApiEnvelope<{ authorization: PasswordResetAuthorization | null }>
  >(`/users/${id}/password-reset/status`);
  return response.data.data.authorization;
};

export const getPasswordResetRequest = async (
  userId: string,
  requestId: string,
): Promise<PasswordResetAuthorization> => {
  const response = await api.get<
    ApiEnvelope<{ request: PasswordResetAuthorization }>
  >(`/users/${userId}/password-reset/requests/${requestId}`);
  return response.data.data.request;
};

export const approvePasswordResetRequest = async ({
  userId,
  requestId,
}: {
  userId: string;
  requestId: string;
}): Promise<PasswordResetAuthorization> => {
  const response = await api.post<
    ApiEnvelope<{ authorization: PasswordResetAuthorization }>
  >(`/users/${userId}/password-reset/requests/${requestId}/approve`);
  return response.data.data.authorization;
};

export const rejectPasswordResetRequest = async ({
  userId,
  requestId,
}: {
  userId: string;
  requestId: string;
}): Promise<PasswordResetAuthorization> => {
  const response = await api.post<
    ApiEnvelope<{ authorization: PasswordResetAuthorization }>
  >(`/users/${userId}/password-reset/requests/${requestId}/reject`);
  return response.data.data.authorization;
};

export const authorizePasswordReset = async (
  id: string,
): Promise<PasswordResetAuthorization> => {
  const response = await api.post<
    ApiEnvelope<{ authorization: PasswordResetAuthorization }>
  >(`/users/${id}/password-reset/authorize`);
  return response.data.data.authorization;
};

export const retryPasswordResetOtp = async (
  id: string,
): Promise<PasswordResetAuthorization> => {
  const response = await api.post<
    ApiEnvelope<{ authorization: PasswordResetAuthorization }>
  >(`/users/${id}/password-reset/retry`);
  return response.data.data.authorization;
};

export const resendPasswordResetOtp = async (
  id: string,
): Promise<PasswordResetAuthorization> => {
  const response = await api.post<
    ApiEnvelope<{ authorization: PasswordResetAuthorization }>
  >(`/users/${id}/password-reset/resend`);
  return response.data.data.authorization;
};

export const renewPasswordResetAuthorization = async (
  id: string,
): Promise<PasswordResetAuthorization> => {
  const response = await api.post<
    ApiEnvelope<{ authorization: PasswordResetAuthorization }>
  >(`/users/${id}/password-reset/renew`);
  return response.data.data.authorization;
};

export const revokePasswordResetAuthorization = async (
  id: string,
): Promise<PasswordResetAuthorization> => {
  const response = await api.post<
    ApiEnvelope<{ authorization: PasswordResetAuthorization }>
  >(`/users/${id}/password-reset/revoke`);
  return response.data.data.authorization;
};
