// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import EmployeeWorkHistoryPanel from "../src/features/attendance/components/EmployeeWorkHistoryPanel";

const mocks = vi.hoisted(() => ({
  useEmployeeWorkHistory: vi.fn(),
}));

vi.mock("@/features/employees/hooks/useEmployeeWorkHistory", () => ({
  useEmployeeWorkHistory: mocks.useEmployeeWorkHistory,
}));

const jobActivity = {
  _id: "job-doc-1",
  jobId: "JOB-001",
  title: "Repair",
  targetType: "ATM" as const,
  targetId: "ATM-001",
  clientAtmId: "CLIENT-001",
  locationName: "Central",
  natureOfWork: "Repair",
  status: "IN_PROGRESS",
  startedAt: "2026-03-01T04:30:00.000Z",
  completedAt: null,
  activityDate: "2026-03-01",
};

const recurringActivity = {
  _id: "occurrence-1",
  planId: "plan-1",
  occurrenceKey: "occurrence-1",
  maintenanceType: "DAILY_CLEANING" as const,
  atmId: "ATM-001",
  clientAtmId: "CLIENT-001",
  locationName: "Central",
  scheduledDate: "2026-03-01T00:00:00.000Z",
  actualCleaningDate: "2026-03-01",
  recordedAt: "2026-03-01T04:30:00.000Z",
  status: "COMPLETED",
  cleanerType: "INTERNAL" as const,
  outsourcedCleanerName: null,
  detailPath: "/admin/recurring-maintenance/plan-1",
};

const response = (items: unknown[]) => ({
  data: {
    items,
    pagination: { page: 1, limit: 20, total: items.length, totalPages: 1 },
  },
  isLoading: false,
  isError: false,
  isFetching: false,
  refetch: vi.fn(),
});

function renderPanel(date = "2026-03-01") {
  return render(
    <MemoryRouter>
      <EmployeeWorkHistoryPanel
        key={`employee-1:${date}`}
        employeeId="640000000000000000000001"
        date={date}
      />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Employee selected-date work history", () => {
  it("defaults to Jobs and renders only the selected category", () => {
    mocks.useEmployeeWorkHistory.mockImplementation(
      (_employeeId, _date, category) =>
        response(category === "jobs" ? [jobActivity] : [recurringActivity]),
    );

    renderPanel();

    expect(
      screen.getByRole("button", { name: "Jobs" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByText("JOB-001")).not.toBeNull();
    expect(screen.queryByText("Daily Cleaning")).toBeNull();
    expect(mocks.useEmployeeWorkHistory).toHaveBeenLastCalledWith(
      "640000000000000000000001",
      "2026-03-01",
      "jobs",
      1,
      20,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Recurring Maintenance" }),
    );

    expect(screen.getByText("Daily Cleaning")).not.toBeNull();
    expect(screen.queryByText("JOB-001")).toBeNull();
    expect(mocks.useEmployeeWorkHistory).toHaveBeenLastCalledWith(
      "640000000000000000000001",
      "2026-03-01",
      "recurringMaintenance",
      1,
      20,
    );
  });

  it("returns to Jobs when a new date is opened", () => {
    mocks.useEmployeeWorkHistory.mockImplementation(() => response([]));
    const { rerender } = renderPanel();
    fireEvent.click(
      screen.getByRole("button", { name: "Recurring Maintenance" }),
    );
    rerender(
      <MemoryRouter>
        <EmployeeWorkHistoryPanel
          key="employee-1:2026-03-02"
          employeeId="640000000000000000000001"
          date="2026-03-02"
        />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("button", { name: "Jobs" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(mocks.useEmployeeWorkHistory).toHaveBeenLastCalledWith(
      "640000000000000000000001",
      "2026-03-02",
      "jobs",
      1,
      20,
    );
  });
});
