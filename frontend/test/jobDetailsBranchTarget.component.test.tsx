import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { Complaint } from "../src/features/complaints/types/complaint.types";
import type { Job } from "../src/features/jobs/types/job.types";
import JobDetailsPage from "../src/pages/admin/JobDetailsPage";

const mocks = vi.hoisted(() => ({
  useJob: vi.fn(),
  useJobHistory: vi.fn(),
  useComplaint: vi.fn(),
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

vi.mock("@/features/complaints/hooks/useComplaint", () => ({
  useComplaint: mocks.useComplaint,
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

const complaintId = "64b000000000000000000099";
const embeddedComplaint = {
  _id: complaintId,
  complaintNumber: "COMP-2026-009",
  title: "Embedded complaint summary",
  description: "Embedded legacy description",
  reportedBy: "Summary reporter",
  reportedVia: "phone",
  priority: "medium",
  status: "OPEN",
  reportedAt: "2026-01-02T00:00:00.000Z",
};

const linkedBranchJob: Job = {
  ...branchJob,
  complaintId: embeddedComplaint,
};

const linkedATMJob: Job = {
  ...branchJob,
  _id: "atm-job-id",
  jobId: "JOB-ATM-001",
  targetType: "ATM",
  atmId: {
    _id: "atm-id",
    atmId: "ATM-001",
    clientAtmId: "CLIENT-ATM-001",
    locationName: "Central ATM",
    address: "ATM registered address",
  },
  branchId: null,
  branchSnapshot: undefined,
  complaintId: embeddedComplaint,
};

const fullBranchComplaint: Complaint = {
  _id: complaintId,
  complaintNumber: "COMP-2026-009",
  targetType: "BRANCH",
  branchId: {
    _id: "branch-id",
    branchCode: "BR-001",
    branchName: "Central Branch",
    address: "Branch registered address",
    city: "Example City",
  },
  branchSnapshot: {
    branchId: "branch-id",
    branchCode: "BR-001",
    branchName: "Central Branch",
    address: "Branch registered address",
    city: "Example City",
    bankId: "bank-id",
    bankName: "Example Bank",
    locationConfigured: false,
    capturedAt: "2026-01-01T00:00:00.000Z",
  },
  title: "Branch lighting issue",
  natureOfWork: "Inspect the branch lighting.",
  description: "Legacy branch description",
  complaintRaisingPersonPhone: "+1 555 0100",
  whoToBill: "Example Holdings",
  followUpContactNumber: "+1 555 0101",
  address: "Service entrance, 12 Main Road",
  reportedBy: "Branch Support",
  reportedVia: "email",
  priority: "HIGH",
  status: "OPEN",
  reportedAt: "2026-01-02T00:00:00.000Z",
};

const fullATMComplaint: Complaint = {
  _id: complaintId,
  complaintNumber: "COMP-2026-009",
  atmId: {
    _id: "atm-id",
    atmId: "ATM-001",
    clientAtmId: "CLIENT-ATM-001",
    locationName: "Central ATM",
    address: "ATM registered address",
  },
  title: "ATM power issue",
  natureOfWork: null,
  description: "Inspect the legacy ATM power complaint.",
  complaintRaisingPersonPhone: "+1 555 0200",
  whoToBill: "ATM Billing",
  followUpContactNumber: "+1 555 0201",
  address: "ATM site contact, rear entrance",
  reportedBy: "ATM Support",
  reportedVia: "phone",
  priority: "CRITICAL",
  status: "ASSIGNED",
  reportedAt: "2026-01-03T00:00:00.000Z",
};

function renderJobDetails(job: Job) {
  mocks.useJob.mockReturnValue({
    data: job,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    isFetching: false,
  });
  return render(
    <MemoryRouter initialEntries={["/admin/jobs/job-id"]}>
      <Routes>
        <Route
          path="/admin/jobs/:jobId"
          element={<JobDetailsPage />}
        />
      </Routes>
    </MemoryRouter>,
  );
}

function expectRowContains(label: string, value: string) {
  const row = screen
    .getAllByText(label, { exact: true })
    .find((element) => element.parentElement?.textContent?.includes(value));
  expect(row).toBeTruthy();
}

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
  mocks.useComplaint.mockReturnValue({
    data: undefined,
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

  it("renders full Branch complaint details and separates its contact address", () => {
    mocks.useComplaint.mockReturnValue({
      data: fullBranchComplaint,
      isLoading: false,
      isError: false,
    });

    renderJobDetails(linkedBranchJob);

    expect(mocks.useComplaint).toHaveBeenCalledWith(complaintId);
    expectRowContains("Complaint target", "Branch");
    expectRowContains("Branch code", "BR-001");
    expectRowContains("Branch name", "Central Branch");
    expectRowContains("Title", "Branch lighting issue");
    expectRowContains("Nature of Work", "Inspect the branch lighting.");
    expectRowContains("Complaint Raising Person Phone", "+1 555 0100");
    expectRowContains("Who to Bill", "Example Holdings");
    expectRowContains("Follow-up Contact Number", "+1 555 0101");
    expectRowContains("Complaint contact/site address", "Service entrance");
    expectRowContains("Branch registered address", "10 Main Road");
    expectRowContains("Reported by", "Branch Support");
    expectRowContains("Reported via", "Email");
    expectRowContains("Priority", "High");
    expectRowContains("Status", "Open");
    expectRowContains("Reported at", "2026");
  });

  it("renders full legacy ATM complaint details with description fallback", () => {
    mocks.useComplaint.mockReturnValue({
      data: fullATMComplaint,
      isLoading: false,
      isError: false,
    });

    renderJobDetails(linkedATMJob);

    expectRowContains("Complaint target", "ATM");
    expectRowContains("ATM ID", "CLIENT-ATM-001");
    expectRowContains("ATM location", "Central ATM");
    expectRowContains(
      "Nature of Work",
      "Inspect the legacy ATM power complaint.",
    );
    expectRowContains("Complaint Raising Person Phone", "+1 555 0200");
    expectRowContains("Who to Bill", "ATM Billing");
    expectRowContains("Follow-up Contact Number", "+1 555 0201");
    expectRowContains("Complaint contact/site address", "rear entrance");
    expectRowContains("ATM registered address", "ATM registered address");
    expect(screen.queryByText("BRANCH", { exact: true })).toBeNull();
  });

  it("shows em dashes for empty optional complaint fields", () => {
    mocks.useComplaint.mockReturnValue({
      data: {
        ...fullBranchComplaint,
        complaintRaisingPersonPhone: "",
        whoToBill: null,
        followUpContactNumber: undefined,
        address: "  ",
      },
      isLoading: false,
      isError: false,
    });

    renderJobDetails(linkedBranchJob);

    expectRowContains("Complaint Raising Person Phone", "—");
    expectRowContains("Who to Bill", "—");
    expectRowContains("Follow-up Contact Number", "—");
    expectRowContains("Complaint contact/site address", "—");
  });

  it.each([
    ["loading", true, false],
    ["failed", false, true],
  ])(
    "preserves the embedded complaint summary while the full request is %s",
    (_state, isLoading, isError) => {
      mocks.useComplaint.mockReturnValue({
        data: undefined,
        isLoading,
        isError,
      });

      renderJobDetails(linkedBranchJob);

      expectRowContains("Complaint number", "COMP-2026-009");
      expectRowContains("Title", "Embedded complaint summary");
      expectRowContains("Nature of Work", "Embedded legacy description");
      if (isLoading) {
        expect(screen.getByText("Loading full complaint details...")).toBeTruthy();
      }
      if (isError) {
        expect(
          screen.getByText(
            "Additional complaint details could not be loaded. Showing the available summary.",
          ),
        ).toBeTruthy();
      }
    },
  );
});
