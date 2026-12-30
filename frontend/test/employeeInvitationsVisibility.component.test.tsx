// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import EmployeesPage from "../src/pages/admin/EmployeesPage";

vi.mock("@/features/employees/hooks/useEmployees", () => ({
  useEmployees: () => ({ data: [], isLoading: false, isError: false }),
}));

vi.mock("@/features/admin-management/admin-management.hooks", () => ({
  useEmployeeInvitations: () => ({
    data: [],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useResendAdminInvitation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRevokeAdminInvitation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/features/users/components/CreateUserWizard", () => ({
  default: () => null,
}));

afterEach(() => cleanup());

describe("Employee invitations on the Employees page", () => {
  it("shows pending invitations when employee records load successfully", () => {
    render(
      <MemoryRouter>
        <EmployeesPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("heading", { name: "Pending Employee invitations" }),
    ).not.toBeNull();
    expect(screen.getByText("No open Employee invitations.")).not.toBeNull();
  });
});
