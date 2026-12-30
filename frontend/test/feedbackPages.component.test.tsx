// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import AuthInitializationGate from "../src/components/feedback/AuthInitializationGate";
import AppLoadingScreen from "../src/components/feedback/AppLoadingScreen";
import NotFoundPage from "../src/components/feedback/NotFoundPage";
import ProtectedRoute from "../src/routes/ProtectedRoute";
import {
  getRoleHomePath,
} from "../src/features/auth/role-home-path";
import {
  AppRouteHistoryProvider,
  RememberValidAppRoute,
} from "../src/routes/AppRouteHistory";

const authState = vi.hoisted(() => ({
  isLoading: true,
  hasCompletedInitialAuthentication: false,
  user: null as null | { userType: string },
}));

vi.mock("@/features/auth/auth-context", () => ({
  useAuth: () => authState,
}));

const renderNotFoundRoutes = (initialEntries: string[] = ["/missing"]) =>
  render(
    <MemoryRouter initialEntries={initialEntries}>
      <AppRouteHistoryProvider>
        <Routes>
          <Route element={<RememberValidAppRoute />}>
            <Route
              path="/valid"
              element={
                <>
                  <p>Valid in-app page</p>
                  <Link to="/missing">Open missing page</Link>
                </>
              }
            />
            <Route path="/admin" element={<p>Dashboard /admin</p>} />
            <Route path="/supervisor" element={<p>Dashboard /supervisor</p>} />
            <Route path="/employee" element={<p>Dashboard /employee</p>} />
            <Route path="/customer" element={<p>Dashboard /customer</p>} />
            <Route path="/login" element={<p>Login page</p>} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </AppRouteHistoryProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  authState.isLoading = true;
  authState.hasCompletedInitialAuthentication = false;
  authState.user = null;
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("authentication loading screen", () => {
  it("shows the accessible ATM loader only during initial authentication", () => {
    const { rerender } = render(
      <AuthInitializationGate>
        <p>Application content</p>
      </AuthInitializationGate>,
    );

    expect(screen.getByRole("main").getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("status").textContent).toContain(
      "Please wait while we get everything ready.",
    );
    expect(screen.queryByText("Application content")).toBeNull();

    authState.isLoading = false;
    authState.hasCompletedInitialAuthentication = true;
    rerender(
      <AuthInitializationGate>
        <p>Application content</p>
      </AuthInitializationGate>,
    );
    expect(screen.getByText("Application content")).not.toBeNull();

    authState.isLoading = true;
    rerender(
      <AuthInitializationGate>
        <p>Application content</p>
      </AuthInitializationGate>,
    );
    expect(screen.getByText("Application content")).not.toBeNull();
  });

  it("uses the saved Tamil preference and English when none is saved", () => {
    const firstRender = render(<AppLoadingScreen />);
    expect(screen.getByText("Initializing your workspace…")).not.toBeNull();

    firstRender.unmount();
    window.localStorage.setItem("atm-employee-language", "ta");
    const tamilRender = render(<AppLoadingScreen />);
    expect(screen.getByText("உங்கள் பணித்தளம் தயாராகிறது…")).not.toBeNull();

    tamilRender.unmount();
    window.localStorage.setItem("atm-employee-language", "invalid");
    render(<AppLoadingScreen />);
    expect(screen.getByText("Initializing your workspace…")).not.toBeNull();
  });

  it("keeps a protected route mounted during a later authentication retry", () => {
    authState.isLoading = true;
    authState.hasCompletedInitialAuthentication = true;
    authState.user = { userType: "employee" };

    render(
      <MemoryRouter initialEntries={["/protected"]}>
        <Routes>
          <Route
            path="/protected"
            element={<ProtectedRoute allowedRoles={["employee"]} />}
          >
            <Route index element={<p>Existing protected workflow</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Existing protected workflow")).not.toBeNull();
    expect(screen.queryByRole("main")).toBeNull();
  });
});

describe("role dashboard destinations", () => {
  it.each([
    ["admin", "/admin"],
    ["superAdmin", "/admin"],
    ["supervisor", "/supervisor"],
    ["employee", "/employee"],
    ["customer", "/customer"],
  ])("maps %s to %s", (userType, destination) => {
    expect(getRoleHomePath(userType)).toBe(destination);
  });

  it("returns no dashboard for an unknown role", () => {
    expect(getRoleHomePath("unknown")).toBeNull();
  });
});

describe("custom 404 page", () => {
  it.each([
    ["admin", "/admin"],
    ["superAdmin", "/admin"],
    ["supervisor", "/supervisor"],
    ["employee", "/employee"],
    ["customer", "/customer"],
  ])("returns %s to its dashboard", (userType, destination) => {
    authState.user = { userType };
    renderNotFoundRoutes();

    fireEvent.click(screen.getByRole("link", { name: "Return to Dashboard" }));

    expect(screen.getByText(`Dashboard ${destination}`)).not.toBeNull();
  });

  it.each([null, { userType: "unknown" }])(
    "returns an unauthenticated or unknown user to login",
    (user) => {
      authState.user = user;
      renderNotFoundRoutes();

      fireEvent.click(screen.getByRole("link", { name: "Return to Dashboard" }));

      expect(screen.getByText("Login page")).not.toBeNull();
    },
  );

  it("returns to the last valid in-app route, or uses the dashboard fallback", () => {
    authState.user = { userType: "employee" };
    renderNotFoundRoutes(["/valid"]);

    fireEvent.click(screen.getByRole("link", { name: "Open missing page" }));
    fireEvent.click(screen.getByRole("button", { name: "Go Back" }));

    expect(screen.getByText("Valid in-app page")).not.toBeNull();
  });

  it("uses the role dashboard when there is no valid in-app history", () => {
    authState.user = { userType: "employee" };
    renderNotFoundRoutes();

    fireEvent.click(screen.getByRole("button", { name: "Go Back" }));

    expect(screen.getByText("Dashboard /employee")).not.toBeNull();
  });

  it("renders the Tamil error copy when Tamil is saved", () => {
    authState.user = null;
    window.localStorage.setItem("atm-employee-language", "ta");
    renderNotFoundRoutes();

    expect(
      screen.getByRole("heading", {
        name: "மன்னிக்கவும்! இந்தப் பக்கம் கிடைக்கவில்லை.",
      }),
    ).not.toBeNull();
    expect(screen.getByText("சேவையில் இல்லை")).not.toBeNull();
  });
});
