import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { Job } from "../src/features/jobs/types/job.types";
import JobDetailsPage from "../src/pages/admin/JobDetailsPage";

const mocks = vi.hoisted(() => ({
  useJob: vi.fn(),
  useJobHistory: vi.fn(),
  useATM: vi.fn(),
  useAuth: vi.fn(),
  mutation: { mutate: vi.fn(), isPending: false },
}));

vi.mock("@/features/jobs/hooks/useJob", () => ({
  useJob: mocks.useJob,
}));

vi.mock("@/features/jobs/hooks/useJobHistory", () => ({
  useJobHistory: mocks.useJobHistory,
}));

vi.mock("@/features/jobs/hooks/useJobLifecycle", () => ({
  useAcceptJob: () => mocks.mutation,
  useApproveJob: () => mocks.mutation,
  useCancelJob: () => mocks.mutation,
  useCloseJob: () => mocks.mutation,
  useCompleteJobWithoutPhotos: () => mocks.mutation,
  useHoldJob: () => mocks.mutation,
  useStartJob: () => mocks.mutation,
  useVerifyJob: () => mocks.mutation,
}));

vi.mock("@/features/atms/hooks/useATM", () => ({
  useATM: mocks.useATM,
}));

vi.mock("@/features/auth/auth-context", () => ({
  useAuth: mocks.useAuth,
}));

vi.mock("@/features/employee-portal/i18n", () => ({
  employeeDisplayLabel: (value: string) => value,
  employeeErrorMessage: (value: string) => value,
  employeeJobStatusLabel: (value: string) => value,
  employeeLanguageClasses: () => "",
  useEmployeeLanguage: () => ({
    language: "en",
    t: (value: string) => value,
  }),
}));

vi.mock("@/features/jobs/components/AssignJobDialog", () => ({
  default: () => null,
}));
vi.mock("@/features/jobs/components/EditJobForm", () => ({
  default: () => null,
}));
vi.mock("@/features/jobs/components/AdminMaterialUsageSection", () => ({
  default: () => null,
}));
vi.mock("@/features/jobs/components/AdminAdditionalWorkersSection", () => ({
  default: () => null,
}));
vi.mock("@/features/job-cost-reports/components/JobCostReportSection", () => ({
  default: () => null,
}));
vi.mock("@/features/jobs/components/EmployeeFieldWorkPanel", () => ({
  default: () => null,
}));
vi.mock("@/features/jobs/components/EmployeeMaterialUsageSection", () => ({
  default: () => null,
}));
vi.mock("@/features/jobs/components/JobPhotoGallery", () => ({
  default: () => null,
}));
vi.mock("@/features/jobs/components/JobPhotoDownloadActions", () => ({
  default: () => null,
}));

vi.mock("@/components/ui/badge", () => ({
  Badge: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
}));

vi.mock("@/components/ui/card", () => ({
  Card: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
  CardContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardHeader: ({ children }: { children: React.ReactNode }) => <header>{children}</header>,
  CardTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({
    open,
    children,
  }: {
    open?: boolean;
    children: React.ReactNode;
  }) => (open ? <>{children}</> : null),
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <p>{children}</p>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
}));

const branchJob: Job = {
  _id: "job-id",
  jobId: "JOB-BR-001",
  title: "Branch maintenance",
  targetType: "BRANCH",
  branchId: {
    _id: "branch-id",
    branchCode: "BR-001",
    branchName: "Central Branch",
    address: "10 Main Road",
    city: "Example City",
  },
  branchSnapshot: {
    branchId: "branch-id",
    branchCode: "BR-001",
    branchName: "Central Branch",
    address: "10 Main Road",
    city: "Example City",
    bankId: "bank-id",
    bankName: "Example Bank",
    locationConfigured: false,
    capturedAt: "2026-01-01T00:00:00.000Z",
  },
  workType: "repair",
  priority: "medium",
  status: "PENDING",
  createdAt: "2026-01-01T00:00:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.useJob.mockReturnValue({
    data: branchJob,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
  });
  mocks.useJobHistory.mockReturnValue({
    data: [],
    isLoading: false,
    isError: false,
  });
  mocks.useATM.mockReturnValue({ data: undefined, isLoading: false });
  mocks.useAuth.mockReturnValue({ user: { userType: "admin" } });
});

afterEach(cleanup);

describe("Admin Job Details Branch target", () => {
  it("renders Branch snapshot information and skips ATM lookup", () => {
    render(
      <MemoryRouter initialEntries={["/admin/jobs/job-id"]}>
        <Routes>
          <Route path="/admin/jobs/:jobId" element={<JobDetailsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("Branch Information")).toBeTruthy();
    expect(screen.getByText("BR-001")).toBeTruthy();
    expect(screen.getByText("Central Branch")).toBeTruthy();
    expect(screen.getByText("10 Main Road")).toBeTruthy();
    expect(screen.getByText("Example City")).toBeTruthy();
    expect(screen.getByText("Example Bank")).toBeTruthy();
    expect(screen.queryByText("ATM Information")).toBeNull();
    expect(screen.getByRole("button", { name: "Assign Job" })).toBeTruthy();
    expect(mocks.useATM).toHaveBeenCalledWith("", false);
  });

  it("keeps assignment unavailable for a closed Job", () => {
    const closedJob = { ...branchJob, status: "CLOSED" as const };
    mocks.useJob.mockReturnValue({
      data: closedJob,
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
      isFetching: false,
    });

    render(
      <MemoryRouter initialEntries={["/admin/jobs/job-id"]}>
        <Routes>
          <Route path="/admin/jobs/:jobId" element={<JobDetailsPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(
      screen.queryByRole("button", { name: /Assign Job|Reassign Job/ }),
    ).toBeNull();
  });
});
