// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import NotificationBell from "../src/features/notifications/NotificationBell";
import PasswordResetAuthorizationPanel from "../src/features/admin-management/components/PasswordResetAuthorizationPanel";

const mocks = vi.hoisted(() => ({
  userType: "superAdmin" as string,
  notifications: [] as Array<Record<string, unknown>>,
  markAsRead: vi.fn(),
  markAllAsRead: vi.fn(),
  refreshNotifications: vi.fn(),
  getRequest: vi.fn(),
  getStatus: vi.fn(),
  resetStatus: null as Record<string, unknown> | null,
  approve: { mutateAsync: vi.fn(), isPending: false },
  reject: { mutateAsync: vi.fn(), isPending: false },
  authorize: { mutateAsync: vi.fn(), isPending: false },
  renew: { mutateAsync: vi.fn(), isPending: false },
  revoke: { mutateAsync: vi.fn(), isPending: false },
  retry: { mutateAsync: vi.fn(), isPending: false },
  resend: { mutateAsync: vi.fn(), isPending: false },
  refetch: vi.fn(),
}));

vi.mock("@/features/auth/auth-context", () => ({
  useAuth: () => ({
    user: { userType: mocks.userType },
  }),
}));

vi.mock("../src/features/notifications/use-notifications", () => ({
  useNotifications: () => ({
    notifications: mocks.notifications,
    unreadCount: mocks.notifications.filter((item) => !item.isRead).length,
    connected: true,
    loading: false,
    error: null,
    markAsRead: mocks.markAsRead,
    markAllAsRead: mocks.markAllAsRead,
    refreshNotifications: mocks.refreshNotifications,
  }),
}));

vi.mock("@/features/admin-management/admin-management.service", () => ({
  getPasswordResetRequest: mocks.getRequest,
  getPasswordResetAuthorization: mocks.getStatus,
}));

vi.mock("../src/features/admin-management/admin-management.hooks", () => ({
  adminManagementKeys: {
    passwordReset: (id: string | null) => [
      "admin-management",
      "password-reset",
      id,
    ],
  },
  usePasswordResetAuthorization: () => ({
    data: mocks.resetStatus,
    isLoading: false,
    isError: false,
    refetch: mocks.refetch,
  }),
  useApprovePasswordResetRequest: () => mocks.approve,
  useRejectPasswordResetRequest: () => mocks.reject,
  useAuthorizePasswordReset: () => mocks.authorize,
  useRenewPasswordResetAuthorization: () => mocks.renew,
  useRevokePasswordResetAuthorization: () => mocks.revoke,
  useRetryPasswordResetOtp: () => mocks.retry,
  useResendPasswordResetOtp: () => mocks.resend,
}));

const employeeNotification = {
  id: "64b000000000000000000111",
  type: "password_reset_request",
  title: "Password Reset Requested",
  message:
    "Asha Kumar has requested a password reset. Account role: Employee. Status: pending approval. Employee code: EMP-17.",
  data: {
    requestId: "64b000000000000000000101",
    targetUserId: "64b000000000000000000102",
    targetRole: "employee",
    employeeId: "64b000000000000000000103",
    employeeCode: "EMP-17",
    requestedAt: "2026-10-27T12:00:00.000Z",
    status: "pendingApproval",
    route: "/admin/employees/64b000000000000000000103",
  },
  isRead: false,
  readAt: null,
  createdAt: "2026-10-27T12:00:00.000Z",
};

const account = {
  _id: "64b000000000000000000102",
  status: "active",
  name: "Asha Kumar",
  targetRole: "employee" as const,
  employeeCode: "EMP-17",
};

const renderWithQueryClient = (element: React.ReactNode) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>{element}</QueryClientProvider>,
  );
};

beforeEach(() => {
  window.localStorage.clear();
  mocks.userType = "superAdmin";
  mocks.notifications = [employeeNotification];
  mocks.markAsRead.mockReset().mockResolvedValue(undefined);
  mocks.getRequest.mockReset().mockResolvedValue({
    id: "64b000000000000000000101",
    status: "pendingApproval",
    targetUserId: "64b000000000000000000102",
  });
  mocks.getStatus.mockReset().mockResolvedValue(null);
  mocks.resetStatus = null;
  mocks.refetch.mockReset().mockResolvedValue(undefined);
  for (const mutation of [
    mocks.approve,
    mocks.reject,
    mocks.authorize,
    mocks.renew,
    mocks.revoke,
    mocks.retry,
    mocks.resend,
  ]) {
    mutation.mutateAsync.mockReset().mockResolvedValue({
      id: "64b000000000000000000101",
      status: "authorized",
    });
    mutation.isPending = false;
  }
});

afterEach(() => cleanup());

describe("password reset notifications", () => {
  it("renders account details, fetches the latest request, marks read, and navigates safely", async () => {
    renderWithQueryClient(
      <MemoryRouter initialEntries={["/admin"]}>
        <Routes>
          <Route
            path="/admin"
            element={<NotificationBell />}
          />
          <Route
            path="/admin/employees/:employeeId"
            element={<p>Employee details destination</p>}
          />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Notifications/ }));
    expect(screen.getByText("Password Reset Requested")).not.toBeNull();
    expect(screen.getByText(/Asha Kumar has requested/)).not.toBeNull();
    expect(screen.getByText("EMP-17")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View Request" }));

    expect(await screen.findByText("Employee details destination")).not.toBeNull();
    expect(mocks.getRequest).toHaveBeenCalledWith(
      "64b000000000000000000102",
      "64b000000000000000000101",
    );
    expect(mocks.markAsRead).toHaveBeenCalledWith(employeeNotification.id);
  });

  it("does not show privileged navigation controls to other roles", () => {
    mocks.userType = "admin";
    renderWithQueryClient(
      <MemoryRouter>
        <NotificationBell />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Notifications/ }));
    expect(screen.queryByRole("button", { name: "View Request" })).toBeNull();
    expect(mocks.getRequest).not.toHaveBeenCalled();
  });

  it("localizes reset notifications using the saved Tamil preference", () => {
    window.localStorage.setItem("atm-employee-language", "ta");
    renderWithQueryClient(
      <MemoryRouter>
        <NotificationBell />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /அறிவிப்புகள்/ }));
    expect(
      screen.getByText("கடவுச்சொல் மீட்டமைப்பு கோரிக்கை"),
    ).not.toBeNull();
    expect(screen.getByText(/கணக்கு வகை: பணியாளர்/)).not.toBeNull();
    expect(screen.getByRole("button", { name: "கோரிக்கையைப் பார்க்கவும்" })).not.toBeNull();
  });
});

describe("Super Admin password reset security panel", () => {
  it("confirms approval and sends the actual pending request identifier", async () => {
    mocks.resetStatus = {
      id: "64b000000000000000000101",
      status: "pendingApproval",
      targetRole: "employee",
      requestedAt: "2026-10-27T12:00:00.000Z",
    };
    renderWithQueryClient(
      <PasswordResetAuthorizationPanel account={account} />,
    );

    expect(screen.getByText("Requested by Asha Kumar")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Authorize & Send OTP" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/immediately asks the email service/)).not.toBeNull();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Authorize & Send OTP" }),
    );

    await waitFor(() =>
      expect(mocks.approve.mutateAsync).toHaveBeenCalledWith({
        userId: account._id,
        requestId: "64b000000000000000000101",
      }),
    );
  });

  it("confirms rejection without invoking approval", async () => {
    mocks.resetStatus = {
      id: "64b000000000000000000101",
      status: "pendingApproval",
      targetRole: "employee",
      requestedAt: "2026-10-27T12:00:00.000Z",
    };
    renderWithQueryClient(
      <PasswordResetAuthorizationPanel account={account} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Reject Request" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/pending request will be rejected/)).not.toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reject Request" }));

    await waitFor(() =>
      expect(mocks.reject.mutateAsync).toHaveBeenCalledWith({
        userId: account._id,
        requestId: "64b000000000000000000101",
      }),
    );
    expect(mocks.approve.mutateAsync).not.toHaveBeenCalled();
  });

  it("keeps direct Super Admin authorization separate and confirms automatic dispatch", async () => {
    mocks.resetStatus = null;
    renderWithQueryClient(
      <PasswordResetAuthorizationPanel account={account} />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Initiate password reset" }),
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/automatically sends a new OTP/)).not.toBeNull();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Initiate password reset" }),
    );
    await waitFor(() =>
      expect(mocks.authorize.mutateAsync).toHaveBeenCalledWith(account._id),
    );
  });

  it("shows SMTP acceptance accurately and protects OTP-verified workflows", () => {
    mocks.resetStatus = {
      id: "64b000000000000000000101",
      status: "authorized",
      expiresAt: "2026-12-29T10:00:00.000Z",
      otpExpiresAt: "2026-12-28T12:05:00.000Z",
      otpEmailDeliveryState: "accepted",
      otpSendCount: 1,
      otpResendAvailableAt: "1970-01-01T00:00:00.000Z",
    };
    const accepted = renderWithQueryClient(
      <PasswordResetAuthorizationPanel account={account} />,
    );
    expect(screen.getByText("OTP email accepted for sending")).not.toBeNull();
    expect(screen.getByText(/does not confirm delivery/)).not.toBeNull();
    accepted.unmount();

    mocks.resetStatus = {
      id: "64b000000000000000000101",
      status: "otpVerified",
    };
    renderWithQueryClient(
      <PasswordResetAuthorizationPanel account={account} />,
    );
    expect(screen.getByText(/Password completion is in progress/)).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Renew authorization" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Revoke authorization" })).toBeNull();
  });

  it("offers a controlled retry after failed dispatch and warns that the old code is invalidated", async () => {
    mocks.resetStatus = {
      id: "64b000000000000000000101",
      status: "authorized",
      expiresAt: "2026-12-29T10:00:00.000Z",
      otpEmailDeliveryState: "failed",
      otpSendCount: 2,
      otpResendAvailableAt: "1970-01-01T00:00:00.000Z",
    };
    renderWithQueryClient(
      <PasswordResetAuthorizationPanel account={account} />,
    );

    expect(screen.getByText("Email dispatch failed")).not.toBeNull();
    expect(screen.getByText(/invalidates the previous code/)).not.toBeNull();
    expect(screen.getByText("4 OTP sends remaining")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry Send OTP" }));
    await waitFor(() =>
      expect(mocks.retry.mutateAsync).toHaveBeenCalledWith(account._id),
    );
  });
});
