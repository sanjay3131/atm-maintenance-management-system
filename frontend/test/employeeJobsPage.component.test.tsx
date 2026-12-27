import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type {
  Job,
  MyJobsListResponse,
} from "../src/features/jobs/types/job.types";
import EmployeeJobsPage from "../src/pages/employee/EmployeeJobsPage";
import {
  EmployeeLanguageContext,
  translate,
  type EmployeeLanguage,
} from "../src/features/employee-portal/i18n";

const mocks = vi.hoisted(() => ({
  useMyJobs: vi.fn(),
  useAuth: vi.fn(),
}));

vi.mock("@/features/jobs/hooks/useMyJobs", () => ({
  useMyJobs: mocks.useMyJobs,
}));

vi.mock("@/features/auth/auth-context", () => ({
  useAuth: mocks.useAuth,
}));
vi.mock("@/features/employees/hooks/useMyEmployeeProfile", () => ({
  useMyEmployeeProfile: () => ({ data: null }),
}));

const atmJob: Job = {
  _id: "atm-job-id",
  jobId: "JOB-ATM-001",
  title: "Preventive maintenance",
  targetType: "ATM",
  atmId: {
    _id: "atm-id",
    clientAtmId: "ATM-104",
    locationName: "Central Market ATM",
    address: "12 Main Road",
    bank: "Example Bank",
  },
  workType: "maintenance",
  priority: "high",
  status: "ASSIGNED",
  createdAt: "2026-01-01T00:00:00.000Z",
  assignedAt: "2026-01-01T08:30:00.000Z",
};

const branchJob: Job = {
  _id: "branch-job-id",
  jobId: "JOB-BR-002",
  title: "Branch maintenance",
  targetType: "BRANCH",
  branchId: {
    _id: "branch-id",
    branchCode: "BR-002",
    branchName: "East Branch",
    address: "10 Main Road",
    city: "Example City",
  },
  workType: "repair",
  priority: "medium",
  status: "IN_PROGRESS",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const jobsResponse: MyJobsListResponse = {
  jobs: [atmJob, branchJob],
  statusCounts: {
    ASSIGNED: 1,
    ACCEPTED: 2,
    IN_PROGRESS: 3,
    COMPLETED: 4,
  },
  pagination: {
    page: 1,
    limit: 10,
    total: 2,
    totalPages: 1,
  },
};

function LocationMarker() {
  const location = useLocation();
  return <p>Current route: {location.pathname}</p>;
}

function renderJobsPage({
  language = "en",
  initialEntry = "/employee/jobs",
}: {
  language?: EmployeeLanguage;
  initialEntry?: string;
} = {}) {
  return render(
    <EmployeeLanguageContext.Provider
      value={{
        language,
        setLanguage: vi.fn(),
        t: (key, values) => translate(language, key, values),
      }}
    >
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/employee/jobs" element={<EmployeeJobsPage />} />
          <Route path="/employee/jobs/:jobId" element={<LocationMarker />} />
        </Routes>
      </MemoryRouter>
    </EmployeeLanguageContext.Provider>,
  );
}

function setJobsState(options: {
  data?: MyJobsListResponse;
  isLoading?: boolean;
  isError?: boolean;
  error?: Error | null;
  isFetching?: boolean;
} = {}) {
  const {
    isLoading = false,
    isError = false,
    error = null,
    isFetching = false,
  } = options;
  const data = Object.hasOwn(options, "data") ? options.data : jobsResponse;

  mocks.useMyJobs.mockReturnValue({
    data,
    isLoading,
    isError,
    error,
    isFetching,
    refetch: vi.fn(),
  });
}

describe("EmployeeJobsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.useAuth.mockReturnValue({
      user: {
        _id: "employee-id",
        firstName: "Arun",
        lastName: "R",
        email: "arun@example.test",
        userType: "EMPLOYEE",
      },
    });
    setJobsState();
  });

  afterEach(() => cleanup());

  it("renders the profile greeting, all status metrics, and ATM and Branch job details", () => {
    renderJobsPage();

    screen.getByRole("heading", {
      name: /good morning, arun|good afternoon, arun|good evening, arun/i,
    });
    screen.getByText("Assigned jobs: 10");

    const summary = screen.getByRole("region", { name: "Job status summary" });
    within(summary).getByText("Assigned");
    within(summary).getByText("Accepted");
    within(summary).getByText("In progress");
    within(summary).getByText("Completed");
    within(summary).getByText("1");
    within(summary).getByText("2");
    within(summary).getByText("3");
    within(summary).getByText("4");

    screen.getByText("ATM: ATM-104");
    screen.getByText("Branch: East Branch");
    screen.getByText("Branch code: BR-002");
  });

  it("keeps the existing View Details route", async () => {
    const user = userEvent.setup();
    renderJobsPage();

    await user.click(
      screen.getByRole("button", {
        name: "View details for job JOB-ATM-001",
      }),
    );
    screen.getByText("Current route: /employee/jobs/atm-job-id");
  });

  it("updates the existing status query when a quick filter is selected", async () => {
    const user = userEvent.setup();
    renderJobsPage();

    await user.click(screen.getByRole("button", { name: "In progress" }));

    await waitFor(() => {
      expect(mocks.useMyJobs).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "IN_PROGRESS" }),
        true,
      );
    });
    screen.getByText("Status: In progress");
  });

  it("filters only the current page locally and shows the no-match recovery action", async () => {
    const user = userEvent.setup();
    renderJobsPage();
    const search = screen.getByRole("searchbox", { name: "Search this page" });

    await user.type(search, "East Branch");
    screen.getByText("Branch: East Branch");
    expect(screen.queryByText("Preventive maintenance")).toBeNull();

    await user.clear(search);
    await user.type(search, "no matching job");
    screen.getByText("No jobs on this page match your search.");
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    screen.getByText("Branch: East Branch");
  });

  it("keeps loading, error, and empty states available", async () => {
    setJobsState({ data: undefined, isLoading: true });
    const { rerender } = renderJobsPage();
    screen.getByText("Loading your jobs...");

    setJobsState({
      data: undefined,
      isError: true,
      error: new Error("network unavailable"),
    });
    rerender(
      <EmployeeLanguageContext.Provider
        value={{
          language: "en",
          setLanguage: vi.fn(),
          t: (key, values) => translate("en", key, values),
        }}
      >
        <MemoryRouter initialEntries={["/employee/jobs"]}>
          <Routes>
            <Route path="/employee/jobs" element={<EmployeeJobsPage />} />
          </Routes>
        </MemoryRouter>
      </EmployeeLanguageContext.Provider>,
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "Could not load your jobs.",
    );
    screen.getByRole("button", { name: "Retry" });

    setJobsState({
      data: {
        ...jobsResponse,
        jobs: [],
        statusCounts: {},
        pagination: { page: 1, limit: 10, total: 0, totalPages: 1 },
      },
    });
    rerender(
      <EmployeeLanguageContext.Provider
        value={{
          language: "en",
          setLanguage: vi.fn(),
          t: (key, values) => translate("en", key, values),
        }}
      >
        <MemoryRouter initialEntries={["/employee/jobs"]}>
          <Routes>
            <Route path="/employee/jobs" element={<EmployeeJobsPage />} />
          </Routes>
        </MemoryRouter>
      </EmployeeLanguageContext.Provider>,
    );
    screen.getByText("No jobs assigned yet.");
  });

  it("renders Tamil greeting, search, filters, and details text", () => {
    mocks.useAuth.mockReturnValue({
      user: {
        _id: "employee-id",
        firstName: "அருண்",
        lastName: "ஆர்",
        email: "employee@example.test",
        userType: "EMPLOYEE",
      },
    });
    renderJobsPage({ language: "ta" });

    expect(
      screen.getByRole("heading", { level: 1 }).textContent,
    ).toContain("அருண்");
    screen.getByRole("button", { name: "அனைத்தும்" });
    expect(
      screen.getAllByRole("button", {
        name: /வேலையின் விவரங்களைப் பார்க்கவும்/,
      }),
    ).toHaveLength(2);
  });
});
