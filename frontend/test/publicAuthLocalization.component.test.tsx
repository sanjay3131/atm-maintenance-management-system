// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestPasswordReset, verifyPasswordResetOtp, completePasswordReset } from "../src/features/public-auth/public-auth.service";
import LoginPage from "../src/pages/auth/LoginPage";
import AccountSetupPage from "../src/pages/auth/AccountSetupPage";
import ForgotPasswordPage from "../src/pages/auth/ForgotPasswordPage";
import { PublicAuthLanguageProvider } from "../src/features/public-auth/public-auth-i18n";
import OtpInput from "../src/features/public-auth/OtpInput";

const authState = vi.hoisted(() => ({
  user: null,
  isLoading: false,
  hasCompletedInitialAuthentication: true,
  initializationError: null,
  login: vi.fn(),
  retryAuthentication: vi.fn(),
}));

vi.mock("@/features/auth/auth-context", () => ({
  useAuth: () => authState,
}));

vi.mock("@/features/public-auth/public-auth.service", () => ({
  isValidSetupAuthorization: (value: unknown) =>
    typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value),
  validateInvitation: vi.fn(),
  requestInvitationOtp: vi.fn(),
  verifyInvitationOtp: vi.fn(),
  completeInvitationSetup: vi.fn(),
  requestPasswordReset: vi.fn(),
  verifyPasswordResetOtp: vi.fn(),
  completePasswordReset: vi.fn(),
}));

const renderPublic = (
  element: React.ReactNode,
  initialEntry = "/forgot-password",
) =>
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <PublicAuthLanguageProvider>{element}</PublicAuthLanguageProvider>
    </MemoryRouter>,
  );

function CurrentRoute() {
  const location = useLocation();
  return (
    <output data-testid="current-route">
      {location.pathname}
      {location.search}
    </output>
  );
}

const loginError = (status: number | undefined, message?: string) =>
  Object.assign(new Error("Request failed"), {
    isAxiosError: true,
    response:
      status === undefined
        ? undefined
        : { status, data: message ? { message } : {} },
  });

const submitLogin = (emailLabel: string, passwordLabel: string, buttonLabel: string) => {
  fireEvent.change(screen.getByLabelText(emailLabel), {
    target: { value: "employee@example.test" },
  });
  fireEvent.change(screen.getByLabelText(passwordLabel, { selector: "input" }), {
    target: { value: "incorrect-password" },
  });
  fireEvent.click(screen.getByRole("button", { name: buttonLabel }));
};

beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
});

afterEach(() => cleanup());

describe("public authentication localization", () => {
  it.each([
    ["English", "Email address", "Password", "Login", "Invalid email or password."],
    [
      "Tamil",
      "மின்னஞ்சல் முகவரி",
      "கடவுச்சொல்",
      "உள்நுழையவும்",
      "மின்னஞ்சல் முகவரி அல்லது கடவுச்சொல் தவறானது.",
    ],
  ])("shows the localized invalid-credentials message in %s", async (
    language,
    emailLabel,
    passwordLabel,
    buttonLabel,
    expectedMessage,
  ) => {
    authState.login.mockRejectedValueOnce(
      loginError(401, "Invalid email or password"),
    );
    renderPublic(<LoginPage />, "/login");

    if (language === "Tamil") {
      fireEvent.click(screen.getByRole("button", { name: "தமிழில்" }));
    }
    submitLogin(emailLabel, passwordLabel, buttonLabel);

    expect((await screen.findByRole("alert")).textContent).toBe(expectedMessage);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.queryByText("Refresh token required")).toBeNull();
    expect(authState.login).toHaveBeenCalledTimes(1);
    expect(authState.login).toHaveBeenCalledWith({
      email: "employee@example.test",
      password: "incorrect-password",
    });
  });

  it.each([
    [403, "Your account has been blocked", "Your account has been blocked."],
    [403, "Your account has been deactivated", "Your account has been deactivated."],
    [429, undefined, "Too many login attempts. Please wait before trying again."],
    [503, undefined, "Sign-in is temporarily unavailable. Please try again later."],
    [400, "Refresh token required", "Unable to sign in. Please try again."],
  ])("maps login status %s to a safe user-facing message", async (
    status,
    responseMessage,
    expectedMessage,
  ) => {
    authState.login.mockRejectedValueOnce(loginError(status, responseMessage));
    renderPublic(<LoginPage />, "/login");
    submitLogin("Email address", "Password", "Login");

    expect((await screen.findByRole("alert")).textContent).toBe(expectedMessage);
    expect(screen.queryByText(responseMessage ?? "unreachable")).toBeNull();
  });

  it("shows a connection message for network failures", async () => {
    authState.login.mockRejectedValueOnce(loginError(undefined));
    renderPublic(<LoginPage />, "/login");
    submitLogin("Email address", "Password", "Login");

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Unable to connect. Check your connection and try again.",
    );
  });

  it("keeps successful login role navigation intact", async () => {
    authState.login.mockResolvedValueOnce({ userType: "employee" });
    renderPublic(
      <>
        <LoginPage />
        <CurrentRoute />
      </>,
      "/login",
    );
    submitLogin("Email address", "Password", "Login");

    await waitFor(() =>
      expect(screen.getByTestId("current-route").textContent).toBe("/employee"),
    );
  });

  it("defaults to English and switches to Tamil without remounting form state", () => {
    const { rerender } = renderPublic(
      <>
        <LoginPage />
        <p data-testid="state">unchanged</p>
      </>,
    );
    expect(screen.getByRole("heading", { name: "Welcome back" })).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "தமிழில்" }));

    expect(screen.getByRole("heading", { name: "மீண்டும் வருக" })).not.toBeNull();
    expect(screen.getByTestId("state").textContent).toBe("unchanged");
    expect(window.localStorage.getItem("atm-employee-language")).toBe("ta");
    expect(document.documentElement.lang).toBe("ta");

    rerender(
      <MemoryRouter>
        <PublicAuthLanguageProvider>
          <LoginPage />
          <p data-testid="state">unchanged</p>
        </PublicAuthLanguageProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "மீண்டும் வருக" })).not.toBeNull();
  });

  it("renders and switches the account setup screen", () => {
    window.history.replaceState(null, "", "/account-setup");
    renderPublic(<AccountSetupPage />);
    expect(document.documentElement.lang).toBe("en");
    fireEvent.click(screen.getByRole("button", { name: "தமிழில்" }));
    expect(screen.getByRole("heading", { name: "கணக்கை அமைக்கவும்" })).not.toBeNull();
  });

  it("renders Tamil forgot-password guidance without exposing enumeration details", async () => {
    renderPublic(<ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText("Registered email"), {
      target: { value: "employee@example.test" },
    });
    vi.mocked(requestPasswordReset).mockResolvedValueOnce();
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await screen.findByRole("status");
    fireEvent.click(screen.getByRole("button", { name: "தமிழில்" }));
    expect(screen.getByRole("heading", { name: "கோரிக்கை சமர்ப்பிக்கப்பட்டது" })).not.toBeNull();
    expect(
      screen.getByText(/சூப்பர் அட்மின் அனுமதி அளித்த பிறகு/),
    ).not.toBeNull();
  });

  it("submits a reset request and waits for approval instead of opening OTP verification", async () => {
    vi.mocked(requestPasswordReset).mockResolvedValueOnce();
    renderPublic(<ForgotPasswordPage />);

    expect(screen.getByRole("heading", { name: "Forgot Password" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "Submit" })).not.toBeNull();
    expect(screen.getByRole("button", { name: "I Have a Code" })).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Send OTP" })).toBeNull();

    fireEvent.change(screen.getByLabelText("Registered email"), {
      target: { value: " Employee@Example.Test " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));

    expect(await screen.findByText(/after Super Admin approval/)).not.toBeNull();
    expect(vi.mocked(requestPasswordReset)).toHaveBeenCalledWith(
      "employee@example.test",
    );
    expect(screen.queryByRole("group", { name: "Enter OTP" })).toBeNull();
    expect(screen.queryByText(/five minutes/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Resend OTP" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "I Have a Code" }));
    expect(screen.getByRole("heading", { name: "Verify Code" })).not.toBeNull();
    expect(screen.getByText(/valid for five minutes/)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Request submitted" })).not.toBeNull();
  });

  it("opens verification from the trusted URL without putting credentials in the URL", () => {
    renderPublic(
      <>
        <ForgotPasswordPage />
        <CurrentRoute />
      </>,
      "/forgot-password?step=verify",
    );
    expect(screen.getByRole("heading", { name: "Verify Code" })).not.toBeNull();
    expect(screen.getByLabelText("Registered email")).not.toBeNull();
    expect(screen.getByText(/valid for five minutes/)).not.toBeNull();
    expect(screen.getByText(/contact your Super Admin/)).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Resend OTP" })).toBeNull();
    expect(screen.getByTestId("current-route").textContent).toBe(
      "/forgot-password?step=verify",
    );
    expect(screen.getByTestId("current-route").textContent).not.toMatch(
      /otp|authorization|token/i,
    );
  });

  it("keeps reset secondary buttons readable and preserves OTP input when switching language", () => {
    renderPublic(<ForgotPasswordPage />, "/forgot-password?step=verify");

    const backButton = screen.getByRole("button", { name: "Back" });
    expect(backButton.className).toContain("bg-slate-100");
    expect(backButton.className).toContain("text-slate-900");
    expect(backButton.className).toContain("focus-visible:border-blue-400");
    expect(backButton.className).toContain("focus-visible:ring-blue-400");
    expect(backButton.className).toContain("disabled:opacity-100");
    expect(backButton.className).toContain("dark:bg-slate-800");
    expect(backButton.className).toContain("dark:text-slate-100");

    fireEvent.paste(screen.getByRole("group", { name: "Enter OTP" }), {
      clipboardData: { getData: () => "012345" },
    });
    fireEvent.click(screen.getByRole("button", { name: "தமிழில்" }));

    expect(screen.getByRole("button", { name: "பின்செல்" })).not.toBeNull();
    expect(
      Array.from(
        screen
          .getByRole("group", { name: "OTP குறியீட்டை உள்ளிடவும்" })
          .querySelectorAll<HTMLInputElement>("input"),
        (input) => input.value,
      ).join(""),
    ).toBe("012345");

    fireEvent.click(screen.getByRole("button", { name: "English" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    const requestScreenCodeButton = screen.getByRole("button", {
      name: "I Have a Code",
    });
    expect(requestScreenCodeButton.className).toContain("bg-slate-100");
    expect(requestScreenCodeButton.className).toContain("text-slate-900");
  });

  it("keeps the verified completion authorization in component memory only", async () => {
    const authorization = "A".repeat(43);
    vi.mocked(verifyPasswordResetOtp).mockResolvedValueOnce({
      completionAuthorization: authorization,
      expiresAt: "2026-12-28T12:10:00.000Z",
    });
    vi.mocked(completePasswordReset).mockResolvedValueOnce(true);
    renderPublic(<ForgotPasswordPage />, "/forgot-password?step=verify");
    fireEvent.change(screen.getByLabelText("Registered email"), {
      target: { value: "employee@example.test" },
    });
    const otpGroup = screen.getByRole("group", { name: "Enter OTP" });
    fireEvent.paste(otpGroup, {
      clipboardData: { getData: () => "012345" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify Code" }));
    await screen.findByRole("heading", { name: "Create a new password" });

    expect(vi.mocked(verifyPasswordResetOtp)).toHaveBeenCalledWith(
      "employee@example.test",
      "012345",
    );
    const storedValuesBeforeCompletion = [
      window.localStorage,
      window.sessionStorage,
    ]
      .flatMap((storage) =>
        Array.from({ length: storage.length }, (_, index) =>
          storage.getItem(storage.key(index) ?? ""),
        ),
      )
      .join(" ");
    expect(storedValuesBeforeCompletion).not.toContain(authorization);
    expect(storedValuesBeforeCompletion).not.toContain("012345");

    fireEvent.change(screen.getAllByLabelText("New password")[0], {
      target: { value: "StrongPass123!" },
    });
    fireEvent.change(screen.getAllByLabelText("Confirm password")[0], {
      target: { value: "StrongPass123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByRole("heading", { name: "Password reset successful" })).not.toBeNull();
    expect(vi.mocked(completePasswordReset)).toHaveBeenCalledWith({
      completionAuthorization: authorization,
      password: "StrongPass123!",
      confirmPassword: "StrongPass123!",
    });
    expect(screen.getByRole("link", { name: "Go to login" })).not.toBeNull();
    const storedValues = [window.localStorage, window.sessionStorage]
      .flatMap((storage) =>
        Array.from({ length: storage.length }, (_, index) =>
          storage.getItem(storage.key(index) ?? ""),
        ),
      )
      .join(" ");
    expect(storedValues).not.toContain(authorization);
    expect(storedValues).not.toContain("StrongPass123!");
  });

  it("rejects a missing completion authorization instead of advancing", async () => {
    vi.mocked(verifyPasswordResetOtp).mockResolvedValueOnce({
      completionAuthorization: "",
      expiresAt: "2026-12-28T12:10:00.000Z",
    });
    renderPublic(<ForgotPasswordPage />, "/forgot-password?step=verify");
    fireEvent.change(screen.getByLabelText("Registered email"), {
      target: { value: "employee@example.test" },
    });
    fireEvent.paste(screen.getByRole("group", { name: "Enter OTP" }), {
      clipboardData: { getData: () => "000001" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify Code" }));
    expect(await screen.findByRole("alert")).not.toBeNull();
    expect(screen.queryByRole("heading", { name: "Create a new password" })).toBeNull();
  });
});

describe("OTP input", () => {
  it("supports leading zero, paste, arrows and backspace", () => {
    const onChange = vi.fn();
    const { container } = render(
      <OtpInput value="012345" onChange={onChange} />,
    );
    const inputs = container.querySelectorAll<HTMLInputElement>('input[inputmode="numeric"]');
    expect(inputs).toHaveLength(6);
    expect(inputs[0].value).toBe("0");

    fireEvent.paste(container.firstElementChild as HTMLElement, {
      clipboardData: { getData: () => "012345" },
    });
    expect(onChange).toHaveBeenCalledWith("012345");

    fireEvent.keyDown(inputs[3], { key: "ArrowLeft" });
    fireEvent.keyDown(inputs[2], { key: "Backspace" });
  });

  it("uses a screen-reader label and disabled state", () => {
    render(<OtpInput value="" onChange={vi.fn()} disabled label="உறுதிப்படுத்தும் குறியீடு" />);
    const group = screen.getByRole("group", { name: "உறுதிப்படுத்தும் குறியீடு" });
    expect(group).not.toBeNull();
    expect(group.querySelectorAll("input")[0]).toHaveProperty("disabled", true);
  });

  it("applies the reset-only visible OTP slot styling hook", () => {
    const { container } = render(
      <OtpInput
        value="012345"
        onChange={vi.fn()}
        inputClassName="forgot-password-otp-slot"
      />,
    );
    const inputs = container.querySelectorAll<HTMLInputElement>(
      'input[inputmode="numeric"]',
    );
    expect(inputs).toHaveLength(6);
    expect(inputs[0].classList.contains("forgot-password-otp-slot")).toBe(true);
    expect(inputs[0].value).toBe("0");
  });
});
