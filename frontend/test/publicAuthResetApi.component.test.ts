import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  completePasswordReset,
  requestPasswordReset,
  verifyPasswordResetOtp,
} from "../src/features/public-auth/public-auth.service";

const mockPost = vi.hoisted(() => vi.fn());

vi.mock("@/lib/public-api", () => ({
  default: { post: mockPost },
}));

beforeEach(() => mockPost.mockReset());

describe("approval-based password reset API contract", () => {
  it("accepts the generic request response without issuing a code", async () => {
    mockPost.mockResolvedValueOnce({
      data: { data: { accepted: true } },
    });

    await expect(
      requestPasswordReset("employee@example.test"),
    ).resolves.toBeUndefined();
    expect(mockPost).toHaveBeenCalledWith(
      "/auth/password-reset/request",
      { email: "employee@example.test" },
    );
  });

  it("rejects a malformed generic request response", async () => {
    mockPost.mockResolvedValueOnce({ data: { data: { accepted: false } } });
    await expect(
      requestPasswordReset("employee@example.test"),
    ).rejects.toThrow(/Invalid password reset request response/);
  });

  it("validates the exact completion authorization and expiry fields", async () => {
    mockPost.mockResolvedValueOnce({
      data: {
        data: {
          completionAuthorization: "A".repeat(43),
          expiresAt: "2026-12-28T12:10:00.000Z",
        },
      },
    });

    await expect(
      verifyPasswordResetOtp("employee@example.test", "012345"),
    ).resolves.toEqual({
      completionAuthorization: "A".repeat(43),
      expiresAt: "2026-12-28T12:10:00.000Z",
    });
    expect(mockPost).toHaveBeenCalledWith(
      "/auth/password-reset/verify",
      { email: "employee@example.test", code: "012345" },
    );
  });

  it.each([
    { completionAuthorization: "short", expiresAt: "2026-12-28T12:10:00.000Z" },
    { completionAuthorization: "A".repeat(43), expiresAt: "invalid" },
    { completionAuthorization: undefined, expiresAt: undefined },
  ])("rejects malformed verification data", async (data) => {
    mockPost.mockResolvedValueOnce({ data: { data } });
    await expect(
      verifyPasswordResetOtp("employee@example.test", "012345"),
    ).rejects.toThrow(/Invalid password reset verification response/);
  });

  it("requires the backend to confirm successful completion", async () => {
    mockPost.mockResolvedValueOnce({
      data: { data: { passwordChanged: true } },
    });
    await expect(
      completePasswordReset({
        completionAuthorization: "A".repeat(43),
        password: "StrongPass123!",
        confirmPassword: "StrongPass123!",
      }),
    ).resolves.toBe(true);

    mockPost.mockResolvedValueOnce({
      data: { data: { passwordChanged: false } },
    });
    await expect(
      completePasswordReset({
        completionAuthorization: "A".repeat(43),
        password: "StrongPass123!",
        confirmPassword: "StrongPass123!",
      }),
    ).rejects.toThrow(/Invalid password reset completion response/);
  });
});
