// @vitest-environment jsdom

import {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
  type AxiosInstance,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from "axios";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import api, { loginApi, wasAuthCleanupHandled } from "../src/lib/axios";
import { clearAccessToken, getAccessToken, storeAccessToken } from "../src/lib/access-token";
import { loginAdmin } from "../src/services/auth.service";

const makeResponse = <T,>(
  config: InternalAxiosRequestConfig,
  status: number,
  data: T,
): AxiosResponse<T> => ({
  data,
  status,
  statusText: status === 200 ? "OK" : "Unauthorized",
  headers: new AxiosHeaders(),
  config,
});

const makeAxiosError = (
  config: InternalAxiosRequestConfig,
  status: number,
  message: string,
) =>
  new AxiosError(
    message,
    AxiosError.ERR_BAD_REQUEST,
    config,
    {},
    makeResponse(config, status, { success: false, message }),
  );

const withAdapter = async <T,>(
  client: AxiosInstance,
  adapter: AxiosAdapter,
  run: () => Promise<T>,
) => {
  const previousAdapter = client.defaults.adapter;
  client.defaults.adapter = adapter;
  try {
    return await run();
  } finally {
    client.defaults.adapter = previousAdapter;
  }
};

beforeEach(() => {
  clearAccessToken();
});

afterEach(() => {
  clearAccessToken();
  window.history.replaceState(null, "", "/");
});

describe("authentication HTTP clients", () => {
  it("keeps successful login on the credentialed login client", async () => {
    const requestConfigs: InternalAxiosRequestConfig[] = [];
    const loginResponse = {
      data: {
        accessToken: "login-access-token",
        user: { userType: "employee" },
      },
    };

    const result = await withAdapter(
      loginApi,
      async (config) => {
        requestConfigs.push(config);
        return makeResponse(config, 200, loginResponse);
      },
      () =>
        loginAdmin({
          email: "employee@example.test",
          password: "correct-password",
        }),
    );

    expect(result).toEqual(loginResponse.data);
    expect(requestConfigs).toHaveLength(1);
    expect(requestConfigs[0].withCredentials).toBe(true);
  });

  it("preserves a failed login response without attaching a stale token or refreshing", async () => {
    storeAccessToken("stale-access-token");
    const requests: Array<{
      url: string | undefined;
      authorization: string | undefined;
      withCredentials: boolean | undefined;
    }> = [];
    let loginError: AxiosError | undefined;

    await withAdapter(
      loginApi,
      async (config) => {
        requests.push({
          url: config.url,
          authorization: config.headers.get("Authorization") as string | undefined,
          withCredentials: config.withCredentials,
        });
        loginError = makeAxiosError(config, 401, "Invalid email or password");
        throw loginError;
      },
      async () => {
        let caught: unknown;
        try {
          await loginAdmin({ email: "employee@example.test", password: "wrong" });
        } catch (error) {
          caught = error;
        }
        expect(caught).toBe(loginError);
      },
    );

    expect(requests).toEqual([
      {
        url: "/auth/login",
        authorization: undefined,
        withCredentials: true,
      },
    ]);
    expect(getAccessToken()).toBe("stale-access-token");
  });

  it("refreshes and retries an expired protected request", async () => {
    storeAccessToken("expired-access-token");
    const protectedCalls: Array<string | undefined> = [];
    let refreshCalls = 0;

    await withAdapter(
      api,
      async (config) => {
        if (config.url === "/auth/refresh") {
          refreshCalls += 1;
          return makeResponse(config, 200, {
            data: { accessToken: "fresh-access-token" },
          });
        }

        protectedCalls.push(
          config.headers.get("Authorization") as string | undefined,
        );
        if (protectedCalls.length === 1) {
          throw makeAxiosError(config, 401, "Unauthorized");
        }
        return makeResponse(config, 200, { success: true });
      },
      async () => {
        const response = await api.get("/protected");
        expect(response.data).toEqual({ success: true });
      },
    );

    expect(refreshCalls).toBe(1);
    expect(protectedCalls).toEqual([
      "Bearer expired-access-token",
      "Bearer fresh-access-token",
    ]);
    expect(getAccessToken()).toBe("fresh-access-token");
  });

  it("cleans up after refresh failure without looping", async () => {
    window.history.replaceState(null, "", "/login");
    storeAccessToken("expired-access-token");
    let protectedCalls = 0;
    let refreshCalls = 0;
    let refreshError: AxiosError | undefined;

    await withAdapter(
      api,
      async (config) => {
        if (config.url === "/auth/refresh") {
          refreshCalls += 1;
          refreshError = makeAxiosError(config, 401, "Refresh token required");
          throw refreshError;
        }
        protectedCalls += 1;
        throw makeAxiosError(config, 401, "Unauthorized");
      },
      async () => {
        let caught: unknown;
        try {
          await api.get("/protected");
        } catch (error) {
          caught = error;
        }
        expect(caught).toBe(refreshError);
        expect(wasAuthCleanupHandled(caught)).toBe(true);
      },
    );

    expect(protectedCalls).toBe(1);
    expect(refreshCalls).toBe(1);
    expect(getAccessToken()).toBeNull();
  });

  it("coordinates concurrent protected requests through one refresh", async () => {
    storeAccessToken("expired-access-token");
    const callsByUrl = new Map<string, number>();
    let refreshCalls = 0;
    let onRefreshStarted: (() => void) | undefined;
    let releaseRefresh: (() => void) | undefined;
    let onInitialRequestsStarted: (() => void) | undefined;
    let initialRequests = 0;
    const refreshStarted = new Promise<void>((resolve) => {
      onRefreshStarted = resolve;
    });
    const initialRequestsStarted = new Promise<void>((resolve) => {
      onInitialRequestsStarted = resolve;
    });
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });

    await withAdapter(
      api,
      async (config) => {
        if (config.url === "/auth/refresh") {
          refreshCalls += 1;
          onRefreshStarted?.();
          await refreshGate;
          return makeResponse(config, 200, {
            data: { accessToken: "fresh-access-token" },
          });
        }

        const url = config.url ?? "";
        const count = (callsByUrl.get(url) ?? 0) + 1;
        callsByUrl.set(url, count);
        if (count === 1) {
          initialRequests += 1;
          if (initialRequests === 2) onInitialRequestsStarted?.();
          throw makeAxiosError(config, 401, "Unauthorized");
        }
        return makeResponse(config, 200, { url });
      },
      async () => {
        const first = api.get("/protected/one");
        const second = api.get("/protected/two");
        await Promise.all([refreshStarted, initialRequestsStarted]);
        await new Promise((resolve) => setTimeout(resolve, 0));
        releaseRefresh?.();
        const responses = await Promise.all([first, second]);
        expect(responses.map((response) => response.status)).toEqual([200, 200]);
      },
    );

    expect(refreshCalls).toBe(1);
    expect(callsByUrl).toEqual(
      new Map([
        ["/protected/one", 2],
        ["/protected/two", 2],
      ]),
    );
    expect(getAccessToken()).toBe("fresh-access-token");
  });
});
