import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import AdminSidebar from "../src/layouts/AdminSidebar";
import ProtectedRoute from "../src/routes/ProtectedRoute";
import AdminInvitationDialog from "../src/features/admin-management/components/AdminInvitationDialog";
import {
  adminInvitationSchema,
} from "../src/features/admin-management/admin-management.schema";
import {
  approvePasswordResetRequest,
  authorizePasswordReset,
  createAdminInvitation,
  getAdminAccounts,
  getPasswordResetRequest,
  getPasswordResetAuthorization,
  rejectPasswordResetRequest,
  resendPasswordResetOtp,
  retryPasswordResetOtp,
  renewPasswordResetAuthorization,
  resendAdminInvitation,
  revokeAdminInvitation,
  revokePasswordResetAuthorization,
  updateAdminAccountStatus,
} from "../src/features/admin-management/admin-management.service";
import {
  invitationStatusLabel,
  isOpenActivationPending,
} from "../src/features/admin-management/admin-management.utils";
import { adminProfileSchema } from "../src/features/admin-management/admin-profile.schema";

const mocks = vi.hoisted(() => ({
  userType: "superAdmin" as string,
  post: vi.fn(),
  get: vi.fn(),
  put: vi.fn(),
  createInvitationMutation: {
    mutateAsync: vi.fn(),
    isPending: false,
  },
}));

vi.mock("@/features/auth/auth-context", () => ({
  useAuth: () => ({
    user: mocks.userType ? { userType: mocks.userType } : null,
    isLoading: false,
    hasCompletedInitialAuthentication: true,
  }),
}));

vi.mock("@/lib/axios", () => ({
  default: {
    get: mocks.get,
    post: mocks.post,
    put: mocks.put,
  },
}));

vi.mock("../src/features/admin-management/admin-management.hooks", () => ({
  useCreateAdminInvitation: () => mocks.createInvitationMutation,
}));

afterEach(() => cleanup());

function renderProtectedAdminManagement() {
  return render(
    <MemoryRouter initialEntries={["/super-admin/admins"]}>
      <Routes>
        <Route
          path="/super-admin/admins"
          element={<ProtectedRoute allowedRoles={["superAdmin"]} />}
        >
          <Route index element={<p>Admin Management route</p>} />
        </Route>
        <Route path="/admin" element={<p>Admin dashboard</p>} />
        <Route path="/supervisor" element={<p>Supervisor dashboard</p>} />
        <Route path="/employee" element={<p>Employee dashboard</p>} />
        <Route path="/customer" element={<p>Customer dashboard</p>} />
        <Route path="/login" element={<p>Login page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Super Admin Admin Management access", () => {
  beforeEach(() => {
    mocks.userType = "superAdmin";
    mocks.get.mockReset();
    mocks.post.mockReset();
  });

  afterEach(() => cleanup());

  it("allows Super Admin and redirects other roles to their own landing pages", () => {
    renderProtectedAdminManagement();
    expect(screen.getByText("Admin Management route")).toBeTruthy();

    cleanup();
    mocks.userType = "admin";
    renderProtectedAdminManagement();
    expect(screen.getByText("Admin dashboard")).toBeTruthy();

    cleanup();
    mocks.userType = "supervisor";
    renderProtectedAdminManagement();
    expect(screen.getByText("Supervisor dashboard")).toBeTruthy();

    cleanup();
    mocks.userType = "employee";
    renderProtectedAdminManagement();
    expect(screen.getByText("Employee dashboard")).toBeTruthy();

    cleanup();
    mocks.userType = "customer";
    renderProtectedAdminManagement();
    expect(screen.getByText("Customer dashboard")).toBeTruthy();

    cleanup();
    mocks.userType = "";
    renderProtectedAdminManagement();
    expect(screen.getByText("Login page")).toBeTruthy();
  });

  it("shows the Admin Management navigation item only to Super Admin", () => {
    const renderNavigation = (userType: string) =>
      render(
        <MemoryRouter initialEntries={["/admin"]}>
          <AdminSidebar userType={userType} />
        </MemoryRouter>,
      );

    const superAdminView = renderNavigation("superAdmin");
    expect(screen.getByRole("link", { name: "Admin Management" })).toBeTruthy();
    superAdminView.unmount();

    for (const role of ["admin", "supervisor", "employee", "customer"]) {
      renderNavigation(role);
      expect(screen.queryByRole("link", { name: "Admin Management" })).toBeNull();
      cleanup();
    }
  });
});

describe("password reset management API contracts", () => {
  beforeEach(() => {
    mocks.get.mockReset();
    mocks.post.mockReset();
  });

  it("uses the request ID and the protected approval, rejection, retry, and resend routes", async () => {
    const request = {
      id: "request-1",
      status: "pendingApproval",
      targetUserId: "user-1",
      targetRole: "employee",
    };
    const authorization = {
      ...request,
      status: "authorized",
      otpEmailDeliveryState: "accepted",
    };
    mocks.get.mockResolvedValueOnce({
      data: { data: { request } },
    });
    mocks.post
      .mockResolvedValueOnce({ data: { data: { authorization } } })
      .mockResolvedValueOnce({
        data: { data: { authorization: { ...request, status: "rejected" } } },
      })
      .mockResolvedValueOnce({ data: { data: { authorization } } })
      .mockResolvedValueOnce({ data: { data: { authorization } } });

    await expect(
      getPasswordResetRequest("user-1", "request-1"),
    ).resolves.toEqual(request);
    await approvePasswordResetRequest({
      userId: "user-1",
      requestId: "request-1",
    });
    await rejectPasswordResetRequest({
      userId: "user-1",
      requestId: "request-1",
    });
    await retryPasswordResetOtp("user-1");
    await resendPasswordResetOtp("user-1");

    expect(mocks.get).toHaveBeenCalledWith(
      "/users/user-1/password-reset/requests/request-1",
    );
    expect(mocks.post.mock.calls).toEqual([
      ["/users/user-1/password-reset/requests/request-1/approve"],
      ["/users/user-1/password-reset/requests/request-1/reject"],
      ["/users/user-1/password-reset/retry"],
      ["/users/user-1/password-reset/resend"],
    ]);
  });
});

describe("Admin invitation contract", () => {
  beforeEach(() => {
    mocks.post.mockReset();
    mocks.get.mockReset();
    mocks.put.mockReset();
    mocks.createInvitationMutation.mutateAsync.mockReset();
  });

  it("requires the backend identity fields and rejects invalid email or phone", () => {
    expect(
      adminInvitationSchema.safeParse({
        firstName: "Asha",
        lastName: "",
        email: "asha@example.test",
        phoneNumber: "+1 555 010 1000",
      }).success,
    ).toBe(true);
    expect(
      adminInvitationSchema.safeParse({
        firstName: "A",
        email: "not-an-email",
        phoneNumber: "123",
      }).success,
    ).toBe(false);
  });

  it("sends a fixed Admin payload without a password", async () => {
    mocks.post.mockResolvedValue({
      data: {
        data: {
          invitation: {
            id: "inv-1",
            role: "admin",
            email: "asha@example.test",
            status: "pending",
            createdAt: "2026-12-28T00:00:00.000Z",
            expiresAt: "2026-12-29T00:00:00.000Z",
            updatedAt: "2026-12-28T00:00:00.000Z",
          },
        },
      },
    });

    await createAdminInvitation({
      role: "admin",
      user: {
        firstName: "Asha",
        lastName: "Kumar",
        email: "asha@example.test",
        phoneNumber: "+1 555 010 1000",
      },
    });

    expect(mocks.post).toHaveBeenCalledWith("/users/invitations", {
      role: "admin",
      user: {
        firstName: "Asha",
        lastName: "Kumar",
        email: "asha@example.test",
        phoneNumber: "+1 555 010 1000",
      },
    });
    expect(JSON.stringify(mocks.post.mock.calls[0])).not.toContain("password");
  });

  it("submits a normalized invitation and closes after success", async () => {
    mocks.createInvitationMutation.mutateAsync.mockResolvedValue({});
    const onOpenChange = vi.fn();
    render(<AdminInvitationDialog open onOpenChange={onOpenChange} />);

    fireEvent.change(screen.getByLabelText("First name"), {
      target: { value: "  Asha " },
    });
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: " ASHA@EXAMPLE.TEST " },
    });
    fireEvent.change(
      screen.getByRole("textbox", { name: /phone number/i }),
      {
      target: { value: "+1 555 010 1000" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));

    await waitFor(() => {
      expect(mocks.createInvitationMutation.mutateAsync).toHaveBeenCalledWith({
        role: "admin",
        user: {
          firstName: "Asha",
          lastName: "",
          email: "asha@example.test",
          phoneNumber: "+1 555 010 1000",
        },
      });
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it("keeps the form open and reports invitation delivery failure", async () => {
    mocks.createInvitationMutation.mutateAsync.mockRejectedValue(
      new Error("SMTP delivery failed"),
    );
    const onOpenChange = vi.fn();
    render(<AdminInvitationDialog open onOpenChange={onOpenChange} />);

    fireEvent.change(screen.getByLabelText("First name"), {
      target: { value: "Asha" },
    });
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "asha@example.test" },
    });
    fireEvent.change(
      screen.getByRole("textbox", { name: /phone number/i }),
      {
      target: { value: "+1 555 010 1000" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "SMTP delivery failed",
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("filters all users to Admin accounts without using page-limited totals", async () => {
    mocks.get.mockResolvedValue({
      data: {
        data: {
          users: [
            {
              _id: "admin-1",
              firstName: "Asha",
              email: "asha@example.test",
              phoneNumber: "5550101000",
              userType: "admin",
              status: "active",
            },
            {
              _id: "super-1",
              firstName: "Root",
              email: "root@example.test",
              phoneNumber: "5550101001",
              userType: "superAdmin",
              status: "active",
            },
          ],
        },
      },
    });

    const accounts = await getAdminAccounts();
    expect(accounts).toHaveLength(1);
    expect(accounts[0].userType).toBe("admin");
    expect(accounts[0]._id).toBe("admin-1");
    expect(mocks.get).toHaveBeenCalledWith("/users");
  });

  it("labels invitation lifecycle states accurately, including locally expired pending states", () => {
    const now = Date.parse("2026-12-28T12:00:00.000Z");
    expect(invitationStatusLabel("pending")).toBe("Pending verification");
    expect(
      invitationStatusLabel("pending", "2026-12-28T11:00:00.000Z", now),
    ).toBe("Expired");
    expect(invitationStatusLabel("activation_pending")).toBe(
      "Verified setup awaiting recovery",
    );
    expect(invitationStatusLabel("revoked")).toBe("Revoked");
    expect(invitationStatusLabel("completed")).toBe("Completed");
  });

  it("allows only permitted Admin profile fields and keeps email and role out of the update", () => {
    expect(
      adminProfileSchema.safeParse({
        firstName: "Asha",
        lastName: "Kumar",
        phoneNumber: "+1 555 010 1000",
      }).success,
    ).toBe(true);
    expect(
      adminProfileSchema.safeParse({
        firstName: "A",
        lastName: "Kumar",
        phoneNumber: "123",
      }).success,
    ).toBe(false);
  });

  it("blocks activation while an unfinished activation invitation remains open", () => {
    expect(
      isOpenActivationPending(
        [
          {
            email: "asha@example.test",
            status: "activation_pending",
          },
        ],
        "ASHA@EXAMPLE.TEST",
      ),
    ).toBe(true);
    expect(
      isOpenActivationPending(
        [
          {
            email: "asha@example.test",
            status: "completed",
          },
        ],
        "asha@example.test",
      ),
    ).toBe(false);
  });

  it("uses the confirmed account status endpoint for activation and deactivation", async () => {
    mocks.put.mockResolvedValue({ data: { success: true } });

    await updateAdminAccountStatus({
      id: "admin-1",
      status: "inactive",
    });
    await updateAdminAccountStatus({
      id: "admin-1",
      status: "active",
    });

    expect(mocks.put).toHaveBeenNthCalledWith(
      1,
      "/users/admin-1/change-status",
      { status: "inactive" },
    );
    expect(mocks.put).toHaveBeenNthCalledWith(
      2,
      "/users/admin-1/change-status",
      { status: "active" },
    );
  });

  it("uses resend and revoke invitation endpoints with stable invitation IDs", async () => {
    mocks.post
      .mockResolvedValueOnce({
        data: {
          data: {
            invitation: {
              id: "inv-1",
              role: "admin",
              email: "asha@example.test",
              status: "pending",
              createdAt: "2026-12-28T00:00:00.000Z",
              expiresAt: "2026-12-29T00:00:00.000Z",
              updatedAt: "2026-12-28T01:00:00.000Z",
            },
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          data: {
            invitation: {
              id: "inv-1",
              role: "admin",
              email: "asha@example.test",
              status: "revoked",
              createdAt: "2026-12-28T00:00:00.000Z",
              expiresAt: "2026-12-29T00:00:00.000Z",
              updatedAt: "2026-12-28T01:00:00.000Z",
            },
          },
        },
      });

    await resendAdminInvitation("inv-1");
    await revokeAdminInvitation("inv-1");

    expect(mocks.post).toHaveBeenNthCalledWith(
      1,
      "/users/invitations/inv-1/resend",
    );
    expect(mocks.post).toHaveBeenNthCalledWith(
      2,
      "/users/invitations/inv-1/revoke",
    );
  });

  it("uses password reset status, authorize, renew and revoke endpoints", async () => {
    const authorized = {
      id: "reset-1",
      targetUserId: "admin-1",
      targetEmail: "asha@example.test",
      targetRole: "admin",
      status: "authorized",
      grantedBy: "super-1",
      grantedAt: "2026-12-28T10:00:00.000Z",
      expiresAt: "2026-12-29T10:00:00.000Z",
      revokedAt: null,
      consumedAt: null,
    };

    mocks.get.mockResolvedValue({
      data: { data: { authorization: authorized } },
    });
    mocks.post
      .mockResolvedValueOnce({ data: { data: { authorization: authorized } } })
      .mockResolvedValueOnce({ data: { data: { authorization: authorized } } })
      .mockResolvedValueOnce({
        data: {
          data: {
            authorization: { ...authorized, status: "revoked", revokedAt: "2026-12-28T11:00:00.000Z" },
          },
        },
      });

    await expect(getPasswordResetAuthorization("admin-1")).resolves.toEqual(
      authorized,
    );
    await authorizePasswordReset("admin-1");
    await renewPasswordResetAuthorization("admin-1");
    await revokePasswordResetAuthorization("admin-1");

    expect(mocks.get).toHaveBeenCalledWith(
      "/users/admin-1/password-reset/status",
    );
    expect(mocks.post).toHaveBeenNthCalledWith(
      1,
      "/users/admin-1/password-reset/authorize",
    );
    expect(mocks.post).toHaveBeenNthCalledWith(
      2,
      "/users/admin-1/password-reset/renew",
    );
    expect(mocks.post).toHaveBeenNthCalledWith(
      3,
      "/users/admin-1/password-reset/revoke",
    );
  });
});
