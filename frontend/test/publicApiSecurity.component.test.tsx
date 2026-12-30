import {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
  type InternalAxiosRequestConfig,
  type AxiosResponse,
} from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";
import publicApi from "../src/lib/public-api";
import {
  completeInvitationSetup,
  completePasswordReset,
  requestInvitationOtp,
  requestPasswordReset,
  validateInvitation,
  verifyInvitationOtp,
  verifyPasswordResetOtp,
} from "../src/features/public-auth/public-auth.service";

const previousAdapter = publicApi.defaults.adapter;

afterEach(() => {
  publicApi.defaults.adapter = previousAdapter;
});

const unauthorized = (config: InternalAxiosRequestConfig) => {
  const response: AxiosResponse = {
    data: { success: false, message: "Unauthorized" },
    status: 401,
    statusText: "Unauthorized",
    headers: new AxiosHeaders(),
    config,
  };
  return new AxiosError(
    "Unauthorized",
    AxiosError.ERR_BAD_REQUEST,
    config,
    {},
    response,
  );
};

describe("public authentication API client", () => {
  it("does not send credentials or bearer authorization", async () => {
    const adapter = vi.fn(async (config) => ({
      data: {},
      status: 200,
      statusText: "OK",
      headers: {},
      config,
    }));

    await publicApi.post("/auth/invitations/validate", { token: "token" }, {
      adapter,
    });

    const request = adapter.mock.calls[0][0];
    expect(request.withCredentials).toBe(false);
    expect(request.headers.get("Authorization")).toBeUndefined();
  });

  it("keeps invitation and password-reset requests isolated from refresh retries", async () => {
    const calls: string[] = [];
    const adapter: AxiosAdapter = async (config) => {
      calls.push(config.url ?? "");
      throw unauthorized(config);
    };
    publicApi.defaults.adapter = adapter;

    await Promise.allSettled([
      validateInvitation("synthetic-invitation-token"),
      requestInvitationOtp("synthetic-invitation-token"),
      verifyInvitationOtp("synthetic-invitation-token", "012345"),
      completeInvitationSetup({
        authorization: "A".repeat(43),
        password: "synthetic-password",
        confirmPassword: "synthetic-password",
      }),
      requestPasswordReset("employee@example.test"),
      verifyPasswordResetOtp("employee@example.test", "012345"),
      completePasswordReset({
        completionAuthorization: "B".repeat(43),
        password: "synthetic-password",
        confirmPassword: "synthetic-password",
      }),
    ]);

    expect(calls).toEqual([
      "/auth/invitations/validate",
      "/auth/invitations/otp/request",
      "/auth/invitations/otp/verify",
      "/auth/invitations/complete",
      "/auth/password-reset/request",
      "/auth/password-reset/verify",
      "/auth/password-reset/complete",
    ]);
  });
});
