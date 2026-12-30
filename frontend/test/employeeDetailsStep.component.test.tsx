// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import EmployeeDetailsStep from "../src/features/users/components/EmployeeDetailsStep";
import { EMPTY_EMPLOYEE_PROFILE } from "../src/features/employees/employeeProfile.schema";

vi.mock("../src/features/users/hooks/useDistricts", () => ({
  useDistricts: () => ({
    data: [],
    isLoading: false,
    isSuccess: true,
    isError: false,
    dataUpdatedAt: 0,
    refetch: vi.fn(),
  }),
}));

vi.mock("../src/features/users/hooks/useAllRegions", () => ({
  useAllRegions: () => ({ data: [], isLoading: false }),
}));

vi.mock("../src/features/atms/hooks/useATMs", () => ({
  useATMs: () => ({
    data: [],
    isLoading: false,
    isSuccess: true,
    dataUpdatedAt: 0,
  }),
}));

vi.mock("../src/features/employees/components/SupervisorSelect", () => ({
  default: () => null,
}));

vi.mock("../src/features/employees/components/EmployeeProfilePhotoInput", () => ({
  default: () => null,
}));

afterEach(() => cleanup());

describe("Employee invitation optional salary", () => {
  it("omits an empty optional salary instead of submitting null", async () => {
    const onSubmit = vi.fn();
    render(
      <EmployeeDetailsStep
        defaultValues={{
          designation: "",
          department: "",
          joiningDate: "",
          employmentType: "full-time",
          districtIds: [],
          assignedAtmIds: [],
          regionIds: [],
          supervisorId: null,
          salary: undefined,
          profile: EMPTY_EMPLOYEE_PROFILE,
          profilePhoto: null,
        }}
        onSubmit={onSubmit}
        onBack={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText("ATM Service Technician"), {
      target: { value: "Integration Test Technician" },
    });
    fireEvent.change(screen.getByPlaceholderText("Field Operations"), {
      target: { value: "Integration Testing" },
    });
    fireEvent.change(document.querySelector('input[type="date"]')!, {
      target: { value: "2026-12-30" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send Employee invitation" }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].salary).toBeUndefined();
  });
});
