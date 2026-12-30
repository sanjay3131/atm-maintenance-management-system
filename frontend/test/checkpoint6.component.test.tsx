import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import AccountSetupPage from "../src/pages/auth/AccountSetupPage";
import { createEmployeeInvitation } from "../src/features/users/services/user.service";
import {
  completeInvitationSetup,
  completePasswordReset,
  requestInvitationOtp,
  requestPasswordReset,
  validateInvitation,
  verifyInvitationOtp,
  verifyPasswordResetOtp,
} from "../src/features/public-auth/public-auth.service";
import {
  canActivateInactiveAdmin,
  isOpenActivationPending,
} from "../src/features/admin-management/admin-management.utils";

const mocks = vi.hoisted(() => ({
  authenticatedPost: vi.fn(),
  publicPost: vi.fn(),
}));

vi.mock("@/lib/axios", () => ({
  default: {
    post: mocks.authenticatedPost,
  },
}));

vi.mock("@/lib/public-api", () => ({
  default: {
    post: mocks.publicPost,
  },
}));

vi.mock("@/features/auth/auth-context", () => ({
  useAuth: () => ({ user: null }),
}));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  mocks.authenticatedPost.mockReset();
  mocks.publicPost.mockReset();
});

describe("Checkpoint 6 Employee invitations", () => {
  it("sends the fixed Employee role and complete employee payload without a password", async () => {
    mocks.authenticatedPost.mockResolvedValue({
      data: {
        data: {
          invitation: {
            id: "inv-employee-1",
            email: "employee@example.test",
            role: "employee",
            status: "pending",
            createdAt: "2026-12-28T00:00:00.000Z",
            expiresAt: "2026-12-29T00:00:00.000Z",
            updatedAt: "2026-12-28T00:00:00.000Z",
          },
        },
      },
    });

    await createEmployeeInvitation({
      role: "employee",
      user: {
        firstName: "Asha",
        lastName: "Kumar",
        email: "employee@example.test",
        phoneNumber: "5550101000",
      },
      employee: {
        designation: "ATM Technician",
        department: "Field Service",
        joiningDate: "2026-12-28",
        employmentType: "full-time",
        districtIds: ["64b000000000000000000001"],
        assignedAtmIds: ["64b000000000000000000002"],
        regionIds: ["64b000000000000000000003"],
        supervisorId: null,
        salary: 25000,
        personalDetails: { bloodGroup: "O+" },
      },
    });

    expect(mocks.authenticatedPost).toHaveBeenCalledWith("/users/invitations", {
      role: "employee",
      user: {
        firstName: "Asha",
        lastName: "Kumar",
        email: "employee@example.test",
        phoneNumber: "5550101000",
      },
      employee: {
        designation: "ATM Technician",
        department: "Field Service",
        joiningDate: "2026-12-28",
        employmentType: "full-time",
        districtIds: ["64b000000000000000000001"],
        assignedAtmIds: ["64b000000000000000000002"],
        regionIds: ["64b000000000000000000003"],
        supervisorId: null,
        salary: 25000,
        personalDetails: { bloodGroup: "O+" },
      },
    });
    expect(JSON.stringify(mocks.authenticatedPost.mock.calls[0])).not.toContain(
      "password",
    );
  });
});

describe("Checkpoint 6 public account setup", () => {
  const setupAuthorization = "A".repeat(43);

  it("captures and removes the invitation token once under Strict Mode", async () => {
    window.history.replaceState(
      null,
      "",
      "/account-setup#one-time-invitation-token",
    );
    mocks.publicPost.mockResolvedValue({
      data: {
        data: {
          invitation: {
            email: "e***@example.test",
            role: "employee",
            expiresAt: "2026-12-29T00:00:00.000Z",
          },
        },
      },
    });

    render(
      <StrictMode>
        <MemoryRouter>
          <AccountSetupPage />
        </MemoryRouter>
      </StrictMode>,
    );

    expect(
      await screen.findByText(/Request a verification code to continue/),
    ).not.toBeNull();
    expect(mocks.publicPost).toHaveBeenCalledTimes(1);
    expect(mocks.publicPost).toHaveBeenCalledWith(
      "/auth/invitations/validate",
      { token: "one-time-invitation-token" },
    );
    expect(window.location.hash).toBe("");
    expect(
      document
        .querySelector('meta[name="referrer"]')
        ?.getAttribute("content"),
    ).toBe("no-referrer");
  });

  it("validates, requests and verifies invitation OTPs through purpose-bound public endpoints", async () => {
    mocks.publicPost
      .mockResolvedValueOnce({
        data: {
          data: {
            invitation: {
              email: "e***@example.test",
              role: "employee",
              expiresAt: "2026-12-29T00:00:00.000Z",
            },
          },
        },
      })
      .mockResolvedValueOnce({ data: { data: { accepted: true } } })
      .mockResolvedValueOnce({
        data: {
          data: {
            setupAuthorization: {
              authorization: setupAuthorization,
              expiresAt: "2026-12-28T00:10:00.000Z",
            },
          },
        },
      });

    await expect(validateInvitation("valid-token")).resolves.toMatchObject({
      role: "employee",
    });
    await requestInvitationOtp("valid-token");
    await expect(verifyInvitationOtp("valid-token", "012345")).resolves.toBe(
      setupAuthorization,
    );

    expect(mocks.publicPost).toHaveBeenNthCalledWith(
      1,
      "/auth/invitations/validate",
      { token: "valid-token" },
    );
    expect(mocks.publicPost).toHaveBeenNthCalledWith(
      2,
      "/auth/invitations/otp/request",
      { token: "valid-token" },
    );
    expect(mocks.publicPost).toHaveBeenNthCalledWith(
      3,
      "/auth/invitations/otp/verify",
      { token: "valid-token", code: "012345" },
    );
  });

  it.each([
    ["missing", { expiresAt: "2026-12-28T00:10:00.000Z" }],
    ["non-string", { authorization: { token: setupAuthorization }, expiresAt: "2026-12-28T00:10:00.000Z" }],
    ["invalid format", { authorization: "short", expiresAt: "2026-12-28T00:10:00.000Z" }],
  ])("rejects a %s setup authorization response", async (_description, authorization) => {
    mocks.publicPost.mockResolvedValue({
      data: { data: { setupAuthorization: authorization } },
    });

    await expect(verifyInvitationOtp("valid-token", "012345")).rejects.toThrow(
      "Invalid account setup authorization response",
    );
  });

  it("completes setup with the nested authorization string and keeps credentials out of storage", async () => {
    window.history.replaceState(null, "", "/account-setup#one-time-invitation-token");
    mocks.publicPost
      .mockResolvedValueOnce({
        data: {
          data: {
            invitation: {
              email: "e***@example.test",
              role: "employee",
              expiresAt: "2026-12-29T00:00:00.000Z",
            },
          },
        },
      })
      .mockResolvedValueOnce({ data: { data: { accepted: true } } })
      .mockResolvedValueOnce({
        data: {
          data: {
            setupAuthorization: {
              authorization: setupAuthorization,
              expiresAt: "2026-12-28T00:10:00.000Z",
            },
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          data: {
            account: {
              id: "user-1",
              email: "employee@example.test",
              userType: "employee",
              status: "active",
            },
          },
        },
      });

    render(
      <MemoryRouter>
        <AccountSetupPage />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Send OTP" }));
    const otpGroup = await screen.findByRole("group", { name: "Enter OTP" });
    fireEvent.paste(otpGroup, {
      clipboardData: { getData: () => "012345" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify OTP" }));

    fireEvent.change(
      await screen.findByLabelText("New password", { selector: "input" }),
      {
      target: { value: "Password123!" },
      },
    );
    fireEvent.change(
      screen.getByLabelText("Confirm password", { selector: "input" }),
      {
      target: { value: "Password123!" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "Create password" }));

    expect(await screen.findByRole("heading", { name: "Account ready" })).not.toBeNull();
    expect(mocks.publicPost).toHaveBeenNthCalledWith(
      4,
      "/auth/invitations/complete",
      {
        authorization: setupAuthorization,
        password: "Password123!",
        confirmPassword: "Password123!",
      },
    );
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("does not advance when the OTP response has no usable setup authorization", async () => {
    window.history.replaceState(null, "", "/account-setup#one-time-invitation-token");
    mocks.publicPost
      .mockResolvedValueOnce({
        data: {
          data: {
            invitation: {
              email: "e***@example.test",
              role: "employee",
              expiresAt: "2026-12-29T00:00:00.000Z",
            },
          },
        },
      })
      .mockResolvedValueOnce({ data: { data: { accepted: true } } })
      .mockResolvedValueOnce({
        data: { data: { setupAuthorization: { expiresAt: "2026-12-28T00:10:00.000Z" } } },
      });

    render(
      <MemoryRouter>
        <AccountSetupPage />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Send OTP" }));
    const otpGroup = await screen.findByRole("group", { name: "Enter OTP" });
    fireEvent.paste(otpGroup, {
      clipboardData: { getData: () => "012345" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify OTP" }));

    expect(await screen.findByRole("alert")).not.toBeNull();
    expect(
      screen.queryByLabelText("New password", { selector: "input" }),
    ).toBeNull();
    expect(mocks.publicPost).toHaveBeenCalledTimes(3);
  });

  it("completes setup only with setup authorization and no role or employment fields", async () => {
    mocks.publicPost.mockResolvedValue({
      data: {
        data: {
          account: {
            id: "user-1",
            email: "employee@example.test",
            userType: "employee",
            status: "inactive",
          },
        },
      },
    });

    await expect(
      completeInvitationSetup({
        authorization: "setup-authorization",
        password: "Password123!",
        confirmPassword: "Password123!",
      }),
    ).resolves.toMatchObject({ status: "inactive" });

    const payload = mocks.publicPost.mock.calls[0][1];
    expect(payload).toEqual({
      authorization: "setup-authorization",
      password: "Password123!",
      confirmPassword: "Password123!",
    });
  });
});

describe("Checkpoint 6 public password reset", () => {
  it("uses the generic reset request and purpose-bound verify/complete endpoints", async () => {
    const completionAuthorization = "A".repeat(43);
    mocks.publicPost
      .mockResolvedValueOnce({ data: { data: { accepted: true } } })
      .mockResolvedValueOnce({
        data: {
          data: {
            completionAuthorization,
            expiresAt: "2026-12-28T00:10:00.000Z",
          },
        },
      })
      .mockResolvedValueOnce({
        data: { data: { passwordChanged: true } },
      });

    await requestPasswordReset("employee@example.test");
    await expect(
      verifyPasswordResetOtp("employee@example.test", "012345"),
    ).resolves.toMatchObject({
      completionAuthorization,
    });
    await expect(
      completePasswordReset({
        completionAuthorization,
        password: "Password123!",
        confirmPassword: "Password123!",
      }),
    ).resolves.toBe(true);

    expect(mocks.publicPost.mock.calls.map((call) => call[0])).toEqual([
      "/auth/password-reset/request",
      "/auth/password-reset/verify",
      "/auth/password-reset/complete",
    ]);
    expect(mocks.publicPost).toHaveBeenNthCalledWith(
      3,
      "/auth/password-reset/complete",
      {
        completionAuthorization,
        password: "Password123!",
        confirmPassword: "Password123!",
      },
    );
  });
});

describe("Checkpoint 6 legacy activation compatibility", () => {
  it("allows legacy inactive Admin activation but blocks unfinished invitations", () => {
    expect(
      canActivateInactiveAdmin({
        status: "inactive",
        invitationsLoaded: true,
        hasOpenActivationPending: false,
      }),
    ).toBe(true);
    expect(
      canActivateInactiveAdmin({
        status: "inactive",
        invitationsLoaded: true,
        hasOpenActivationPending: true,
      }),
    ).toBe(false);
    expect(
      isOpenActivationPending(
        [{ email: "legacy@example.test", status: "activation_pending" }],
        "legacy@example.test",
      ),
    ).toBe(true);
  });
});

describe("Employee details ID presentation", () => {
  it("hides document IDs while preserving Employee code and linked User ID reset usage", () => {
    const sourcePath = resolve("src/pages/admin/EmployeeDetailsPage.tsx");
    const source = readFileSync(sourcePath, "utf8");

    expect(source).not.toContain('label="Employee document ID"');
    expect(source).not.toContain('label="Linked User ID"');
    expect(source).toContain(
      '<DetailRow label="Employee code" value={employee.employeeCode} />',
    );
    expect(source).toContain("_id: employee.userId._id");
  });
});
