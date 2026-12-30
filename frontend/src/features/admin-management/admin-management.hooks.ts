import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  approvePasswordResetRequest,
  authorizePasswordReset,
  createAdminInvitation,
  getAdminAccount,
  getAdminAccounts,
  getAdminInvitation,
  getAdminInvitations,
  getEmployeeInvitations,
  getPasswordResetAuthorization,
  rejectPasswordResetRequest,
  renewPasswordResetAuthorization,
  resendAdminInvitation,
  resendPasswordResetOtp,
  revokeAdminInvitation,
  revokePasswordResetAuthorization,
  retryPasswordResetOtp,
  updateAdminAccount,
  updateAdminAccountStatus,
} from "./admin-management.service";
import type {
  AdminInvitationPayload,
  AdminProfileUpdate,
  PasswordResetAuthorization,
  PasswordResetRequestAction,
} from "./admin-management.types";

export const adminManagementKeys = {
  all: ["admin-management"] as const,
  accounts: () => [...adminManagementKeys.all, "accounts"] as const,
  account: (id: string | null) =>
    [...adminManagementKeys.all, "account", id] as const,
  invitations: () => [...adminManagementKeys.all, "invitations"] as const,
  invitation: (id: string | null) =>
    [...adminManagementKeys.all, "invitation", id] as const,
  passwordReset: (id: string | null) =>
    [...adminManagementKeys.all, "password-reset", id] as const,
};

export const useAdminAccounts = () =>
  useQuery({
    queryKey: adminManagementKeys.accounts(),
    queryFn: getAdminAccounts,
  });

export const useAdminAccount = (id: string | null) =>
  useQuery({
    queryKey: adminManagementKeys.account(id),
    queryFn: () => getAdminAccount(id!),
    enabled: Boolean(id),
  });

export const useAdminInvitations = (enabled = true) =>
  useQuery({
    queryKey: adminManagementKeys.invitations(),
    queryFn: getAdminInvitations,
    enabled,
  });

  export const useEmployeeInvitations = (enabled = true) =>
    useQuery({
      queryKey: [...adminManagementKeys.invitations(), "employee"] as const,
      queryFn: getEmployeeInvitations,
      enabled,
    });

export const useAdminInvitation = (id: string | null) =>
  useQuery({
    queryKey: adminManagementKeys.invitation(id),
    queryFn: () => getAdminInvitation(id!),
    enabled: Boolean(id),
  });

export const usePasswordResetAuthorization = (id: string | null) =>
  useQuery({
    queryKey: adminManagementKeys.passwordReset(id),
    queryFn: () => getPasswordResetAuthorization(id!),
    enabled: Boolean(id),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

export const useCreateAdminInvitation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: AdminInvitationPayload) =>
      createAdminInvitation(payload),
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: adminManagementKeys.accounts(),
        }),
        queryClient.invalidateQueries({
          queryKey: adminManagementKeys.invitations(),
        }),
      ]);
    },
  });
};

export const useUpdateAdminAccount = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: AdminProfileUpdate & { id: string }) =>
      updateAdminAccount(payload),
    onSuccess: async (_result, { id }) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: adminManagementKeys.accounts(),
        }),
        queryClient.invalidateQueries({
          queryKey: adminManagementKeys.account(id),
        }),
      ]);
    },
  });
};

export const useUpdateAdminAccountStatus = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateAdminAccountStatus,
    onSuccess: async (_result, { id }) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: adminManagementKeys.accounts(),
        }),
        queryClient.invalidateQueries({
          queryKey: adminManagementKeys.account(id),
        }),
        queryClient.invalidateQueries({
          queryKey: adminManagementKeys.passwordReset(id),
        }),
      ]);
    },
  });
};

export const useResendAdminInvitation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: resendAdminInvitation,
    onSuccess: async (_result, id) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: adminManagementKeys.invitations(),
        }),
        queryClient.invalidateQueries({
          queryKey: adminManagementKeys.invitation(id),
        }),
        queryClient.invalidateQueries({
          queryKey: adminManagementKeys.accounts(),
        }),
      ]);
    },
  });
};

export const useRevokeAdminInvitation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: revokeAdminInvitation,
    onSuccess: async (_result, id) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: adminManagementKeys.invitations(),
        }),
        queryClient.invalidateQueries({
          queryKey: adminManagementKeys.invitation(id),
        }),
      ]);
    },
  });
};

const usePasswordResetMutation = <T,>(
  mutationFn: (id: string) => Promise<T>,
) => {
  const queryClient = useQueryClient();
  return useMutation<T, Error, string>({
    mutationFn,
    onSuccess: (result, id) => {
      queryClient.setQueryData(adminManagementKeys.passwordReset(id), result);
    },
    onSettled: async (_result, _error, id) => {
      await queryClient.invalidateQueries({
        queryKey: adminManagementKeys.passwordReset(id),
      });
    },
  });
};

const usePasswordResetRequestMutation = (
  mutationFn: (
    action: PasswordResetRequestAction,
  ) => Promise<PasswordResetAuthorization>,
) => {
  const queryClient = useQueryClient();
  return useMutation<
    PasswordResetAuthorization,
    Error,
    PasswordResetRequestAction
  >({
    mutationFn,
    onSuccess: (result, { userId }) => {
      queryClient.setQueryData(
        adminManagementKeys.passwordReset(userId),
        result,
      );
    },
    onSettled: async (_result, _error, { userId }) => {
      await queryClient.invalidateQueries({
        queryKey: adminManagementKeys.passwordReset(userId),
      });
    },
  });
};

export const useApprovePasswordResetRequest = () =>
  usePasswordResetRequestMutation(approvePasswordResetRequest);

export const useRejectPasswordResetRequest = () =>
  usePasswordResetRequestMutation(rejectPasswordResetRequest);

export const useAuthorizePasswordReset = () =>
  usePasswordResetMutation(authorizePasswordReset);

export const useRetryPasswordResetOtp = () =>
  usePasswordResetMutation(retryPasswordResetOtp);

export const useResendPasswordResetOtp = () =>
  usePasswordResetMutation(resendPasswordResetOtp);

export const useRenewPasswordResetAuthorization = () =>
  usePasswordResetMutation(renewPasswordResetAuthorization);

export const useRevokePasswordResetAuthorization = () =>
  usePasswordResetMutation(revokePasswordResetAuthorization);
