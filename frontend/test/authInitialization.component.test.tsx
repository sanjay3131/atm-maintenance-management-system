// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import AuthInitializationGate from "../src/components/feedback/AuthInitializationGate";
import { AuthProvider, useAuth } from "../src/features/auth/auth-context";
import LoginPage from "../src/pages/auth/LoginPage";
import { PublicAuthLanguageProvider } from "../src/features/public-auth/public-auth-i18n";
import {
  clearAccessToken,
  getAccessToken,
} from "../src/lib/access-token";

const authServices = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  loginAdmin: vi.fn(),
  logout: vi.fn(),
  refreshAccessToken: vi.fn(),
}));

vi.mock("@/services/auth.service", () => authServices);

function AuthenticationStatus() {
  const { user, initializationError, hasCompletedInitialAuthentication } =
    useAuth();

  return (
    <div>
      <p>{user ? `Authenticated as ${user.userType}` : "No active session"}</p>
      <p>{initializationError}</p>
      <p>{hasCompletedInitialAuthentication ? "Initialization resolved" : ""}</p>
    </div>
  );
}

function AuthenticationControls() {
  const { user, accessToken, hasCompletedInitialAuthentication, login, logout } =
    useAuth();

  return (
    <div>
      <p>{user ? `Authenticated as ${user.userType}` : "No active session"}</p>
      <p>{accessToken ? "Memory token present" : "No memory token"}</p>
      {hasCompletedInitialAuthentication ? (
        <p>Initialization resolved</p>
      ) : null}
      <button
        onClick={() =>
          void login({ email: "tech@example.test", password: "passphrase" })
        }
      >
        Log in
      </button>
      <button onClick={() => void logout()}>Log out</button>
    </div>
  );
}

function renderAuthenticationStatus() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AuthInitializationGate>
          <AuthenticationStatus />
        </AuthInitializationGate>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

function renderAuthenticationControls() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AuthenticationControls />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

function renderLoginPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={["/login"]}>
          <PublicAuthLanguageProvider>
            <LoginPage />
          </PublicAuthLanguageProvider>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  clearAccessToken();
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  clearAccessToken();
});

describe("authentication initialization", () => {
  it("shows the loader while restoring a session, then reveals the authenticated app", async () => {
    authServices.refreshAccessToken.mockResolvedValue({
      accessToken: "restored-access-token",
    });
    authServices.getCurrentUser.mockResolvedValue({
      user: {
        _id: "employee-1",
        firstName: "Technician",
        email: "tech@example.test",
        userType: "employee",
      },
    });

    renderAuthenticationStatus();

    expect(screen.getByRole("main").getAttribute("aria-busy")).toBe("true");
    expect(await screen.findByText("Authenticated as employee")).not.toBeNull();
    expect(screen.queryByRole("main")).toBeNull();
    expect(
      screen.getByText("Initialization resolved"),
    ).not.toBeNull();
    expect(getAccessToken()).toBe("restored-access-token");
    expect(window.localStorage.getItem("accessToken")).toBeNull();
  });

  it("ends the loader and exposes the existing recovery message on request failure", async () => {
    window.localStorage.setItem("accessToken", "existing-token");
    authServices.refreshAccessToken.mockResolvedValue({
      accessToken: "temporary-access-token",
    });
    authServices.getCurrentUser.mockRejectedValue(new Error("network unavailable"));

    renderAuthenticationStatus();

    expect(
      await screen.findByText(
        "Unable to verify your session. Check your connection and retry.",
      ),
    ).not.toBeNull();
    expect(screen.queryByRole("main")).toBeNull();
    expect(getAccessToken()).toBe("temporary-access-token");
    expect(window.localStorage.getItem("accessToken")).toBeNull();
  });

  it("keeps the existing expired-session cleanup behavior", async () => {
    window.localStorage.setItem("accessToken", "expired-token");
    authServices.refreshAccessToken.mockResolvedValue({
      accessToken: "expired-access-token",
    });
    const expiredSession = Object.assign(new Error("expired"), {
      isAxiosError: true,
      response: { status: 401 },
    });
    authServices.getCurrentUser.mockRejectedValue(expiredSession);

    renderAuthenticationStatus();

    expect(await screen.findByText("No active session")).not.toBeNull();
    expect(await screen.findByText("Initialization resolved")).not.toBeNull();
    expect(getAccessToken()).toBeNull();
    expect(window.localStorage.getItem("accessToken")).toBeNull();
  });

  it("keeps login and logout access tokens in memory only", async () => {
    authServices.refreshAccessToken.mockRejectedValue(
      new Error("no existing session"),
    );
    authServices.loginAdmin.mockResolvedValue({
      accessToken: "login-access-token",
      user: {
        _id: "employee-1",
        firstName: "Technician",
        email: "tech@example.test",
        userType: "employee",
      },
    });
    authServices.logout.mockResolvedValue({});

    renderAuthenticationControls();
    await screen.findByText("Initialization resolved");

    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    await waitFor(() =>
      expect(screen.getByText("Authenticated as employee")).not.toBeNull(),
    );
    expect(getAccessToken()).toBe("login-access-token");
    expect(window.localStorage.getItem("accessToken")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Log out" }));
    await waitFor(() => expect(getAccessToken()).toBeNull());
    expect(window.localStorage.getItem("accessToken")).toBeNull();
  });

  it("does not let a later session-restoration failure replace the login error", async () => {
    const expiredRefresh = Object.assign(new Error("Refresh token required"), {
      isAxiosError: true,
      response: { status: 400 },
    });
    authServices.refreshAccessToken.mockRejectedValueOnce(expiredRefresh);

    let rejectRefresh: ((error: unknown) => void) | undefined;
    authServices.refreshAccessToken.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectRefresh = reject;
        }),
    );
    authServices.loginAdmin.mockRejectedValueOnce(
      Object.assign(new Error("Invalid email or password"), {
        isAxiosError: true,
        response: {
          status: 401,
          data: { message: "Invalid email or password" },
        },
      }),
    );

    renderLoginPage();
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(authServices.refreshAccessToken).toHaveBeenCalledTimes(2),
    );

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "employee@example.test" },
    });
    fireEvent.change(screen.getByLabelText("Password", { selector: "input" }), {
      target: { value: "incorrect-password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Login" }));

    expect((await screen.findByText("Invalid email or password.")).textContent).toBe(
      "Invalid email or password.",
    );
    rejectRefresh?.(expiredRefresh);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Retry" }).hasAttribute("disabled")).toBe(
        false,
      ),
    );
    expect(screen.getByText("Invalid email or password.")).not.toBeNull();
    expect(authServices.loginAdmin).toHaveBeenCalledTimes(1);
    expect(authServices.logout).not.toHaveBeenCalled();
  });
});
