import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import CreateComplaintDialog from "../src/features/complaints/components/CreateComplaintDialog";
import type { Complaint } from "../src/features/complaints/types/complaint.types";
import {
  getComplaintCreateJobContext,
  getComplaintCreateJobContextFromRouteState,
} from "../src/features/complaints/utils/complaintJob.utils";
import ComplaintsPage from "../src/pages/admin/ComplaintsPage";
import ComplaintDetailsPage from "../src/pages/admin/ComplaintDetailsPage";

const mocks = vi.hoisted(() => ({
  createComplaint: vi.fn(),
  useScopedATMs: vi.fn(),
  useCustomers: vi.fn(),
  useAdminComplaints: vi.fn(),
  useComplaint: vi.fn(),
  useJob: vi.fn(),
}));

vi.mock("@/features/complaints/hooks/useCreateComplaint", () => ({
  useCreateComplaint: () => ({
    mutateAsync: mocks.createComplaint,
    isPending: false,
  }),
}));

vi.mock("@/features/atms/hooks/useATMs", () => ({
  useATMs: () => ({
    data: [
      {
        _id: "64b000000000000000000001",
        atmId: "ATM-001",
        locationName: "Central",
        status: "ACTIVE",
      },
    ],
    isLoading: false,
    isError: false,
  }),
}));

vi.mock("@/features/atms/hooks/useScopedATMs", () => ({
  useScopedATMs: (params: unknown, enabled: boolean) =>
    mocks.useScopedATMs(params, enabled),
}));

vi.mock("@/features/banks/hooks/useBanks", () => ({
  useBanks: () => ({
    data: [],
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/features/users/hooks/useRegionsByBank", () => ({
  useRegionsByBank: () => ({
    data: [],
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/features/users/hooks/useDistricts", () => ({
  useDistricts: () => ({
    data: [],
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/features/customers/hooks/useCustomers", () => ({
  useCustomers: () => mocks.useCustomers(),
}));

vi.mock("@/features/branches/hooks/useBranches", () => ({
  useBranches: () => ({
    data: {
      branches: [
        {
          _id: "64b000000000000000000002",
          branchCode: "BR-001",
          branchName: "Central Branch",
          isActive: true,
          isDeleted: false,
        },
      ],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/features/complaints/hooks/useAdminComplaints", () => ({
  useAdminComplaints: mocks.useAdminComplaints,
}));

vi.mock("@/features/complaints/hooks/useComplaint", () => ({
  useComplaint: mocks.useComplaint,
}));

vi.mock("@/features/jobs/hooks/useJob", () => ({
  useJob: mocks.useJob,
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({
    open,
    children,
  }: {
    open: boolean;
    children: React.ReactNode;
  }) => (open ? <>{children}</> : null),
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    className: _className,
    variant: _variant,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: string;
  }) => (
    <button {...props}>{children}</button>
  ),
  buttonVariants: () => "",
}));

vi.mock("@/components/ui/card", () => ({
  Card: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  CardTitle: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  CardContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("@/components/ui/select", () => ({
  Select: ({
    value,
    onValueChange,
    children,
    disabled,
  }: {
    value: string | null;
    onValueChange: (value: string) => void;
    children: React.ReactNode;
    disabled?: boolean;
  }) => (
    <select
      value={value ?? ""}
      disabled={disabled}
      onChange={(event) => onValueChange(event.target.value)}
    >
      {children}
    </select>
  ),
  SelectContent: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  SelectItem: ({
    value,
    children,
  }: {
    value: string;
    children: React.ReactNode;
  }) => <option value={value}>{children}</option>,
  SelectTrigger: () => null,
  SelectValue: () => null,
}));

vi.mock("@/features/complaints/components/ComplaintBadges", () => ({
  ComplaintPriorityBadge: () => null,
  ComplaintStatusBadge: () => null,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const createdComplaint: Complaint = {
  _id: "complaint-1",
  atmId: "64b000000000000000000001",
  title: "ATM screen is blank",
  description: "The screen stopped working.",
  status: "OPEN",
  complaintNumber: "CMP-001",
};

function LocationReader() {
  const location = useLocation();
  return (
    <output data-testid="location">
      {JSON.stringify({ pathname: location.pathname, state: location.state })}
    </output>
  );
}

function renderComplaintDialog(
  onCreated = vi.fn(),
  onOpenChange = vi.fn(),
) {
  render(
    <MemoryRouter>
      <CreateComplaintDialog
        open
        onOpenChange={onOpenChange}
        onPostCreationChoice={onCreated}
      />
    </MemoryRouter>,
  );
  return { onCreated, onOpenChange };
}

async function submitValidComplaint() {
  await fillComplaintForm();
  clickComplaintSubmit();
}

async function fillComplaintForm() {
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "ATM screen is blank" },
  });
  fireEvent.change(screen.getByLabelText("Nature of Work"), {
    target: { value: "The screen stopped working." },
  });
  const atmCombobox = screen.getByRole("combobox", { name: "ATM" });
  fireEvent.focus(atmCombobox);
  fireEvent.click(await screen.findByRole("option", { name: /ATM-001/ }));
  fireEvent.change(screen.getByLabelText("Reported by"), {
    target: { value: "Alex Admin" },
  });
}

function selectForLabel(label: string): HTMLSelectElement {
  const select = screen
    .getAllByText(label, { exact: true })
    .map((element) => element.parentElement?.querySelector("select"))
    .find((candidate) => candidate instanceof HTMLSelectElement);
  if (!(select instanceof HTMLSelectElement)) {
    throw new Error(`Could not find select for ${label}`);
  }
  return select;
}

function clickComplaintSubmit() {
  const submitButtons = screen.getAllByRole("button", {
    name: "Create Complaint",
  });
  fireEvent.click(submitButtons[submitButtons.length - 1]);
}

function renderComplaintsPage() {
  render(
    <MemoryRouter initialEntries={["/admin/complaints"]}>
      <ComplaintsPage />
      <LocationReader />
    </MemoryRouter>,
  );
}

function renderComplaintDetailsPage(complaint: Complaint) {
  mocks.useComplaint.mockReturnValue({
    data: complaint,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  });
  render(
    <MemoryRouter initialEntries={["/admin/complaints/64b000000000000000000005"]}>
      <Routes>
        <Route
          path="/admin/complaints/:id"
          element={
            <>
              <ComplaintDetailsPage />
              <LocationReader />
            </>
          }
        />
        <Route path="/admin/jobs" element={<LocationReader />} />
      </Routes>
    </MemoryRouter>,
  );
}

function getDetailValue(label: string) {
  const term = screen
    .getAllByText(label, { exact: true })
    .find((element) => element.tagName === "DT");
  return (
    term?.parentElement?.querySelector("dd")?.textContent ??
    null
  );
}

beforeEach(() => {
  mocks.createComplaint.mockReset();
  mocks.useCustomers.mockReset();
  mocks.useCustomers.mockReturnValue({
    data: [],
    isLoading: false,
    isError: false,
  });
  mocks.useScopedATMs.mockReset();
  mocks.useScopedATMs.mockReturnValue({
    data: {
      atms: [
        {
          _id: "64b000000000000000000001",
          atmId: "ATM-001",
          clientAtmId: "CLIENT-ATM-001",
          locationName: "Central",
          city: "Central City",
          address: "ATM address",
          status: "ACTIVE",
          bankId: { _id: "bank-1", bankName: "Bank One" },
          districtId: { _id: "district-1", districtName: "Central District" },
          regionId: { _id: "region-1", name: "Central Region" },
          assignedEmployeeId: [],
        },
      ],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      summary: {
        total: 1,
        statusCounts: { ACTIVE: 1 },
        linkedCustomers: 0,
        linkedEmployees: 0,
      },
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  });
  mocks.useAdminComplaints.mockReturnValue({
    data: {
      complaints: [],
      stats: { statusCounts: {}, today: 0, total: 0 },
      pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  });
  mocks.useComplaint.mockReturnValue({
    data: undefined,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  });
  mocks.useJob.mockReturnValue({
    data: undefined,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
});

describe("complaint creation and details", () => {
  it("offers Now and Later only after complaint creation succeeds", async () => {
    mocks.createComplaint.mockResolvedValue(createdComplaint);
    const { onCreated } = renderComplaintDialog();

    expect(screen.queryByText(/What would you like to do next/)).toBeNull();
    await submitValidComplaint();

    expect(
      await screen.findByText("Complaint submitted successfully."),
    ).toBeTruthy();
    expect(screen.getByText("What would you like to do next?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Create Job Now" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Create Job Later" }),
    ).toBeTruthy();
    expect(onCreated).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(mocks.createComplaint).toHaveBeenCalledTimes(1),
    );
  });

  it("prevents duplicate complaint submissions while creation is pending", async () => {
    let resolveComplaint!: (complaint: Complaint) => void;
    mocks.createComplaint.mockReturnValue(
      new Promise<Complaint>((resolve) => {
        resolveComplaint = resolve;
      }),
    );
    renderComplaintDialog();

    await fillComplaintForm();
    clickComplaintSubmit();
    clickComplaintSubmit();
    await waitFor(() =>
      expect(mocks.createComplaint).toHaveBeenCalledTimes(1),
    );
    resolveComplaint(createdComplaint);
    expect(
      await screen.findByRole("button", { name: "Create Job Now" }),
    ).toBeTruthy();
  });

  it("keeps the selected ATM and associated Customer while searching again", async () => {
    mocks.createComplaint.mockResolvedValue(createdComplaint);
    mocks.useCustomers.mockReturnValue({
      data: [
        {
          _id: "64b000000000000000000003",
          customerName: "Central Customer",
          customerEmail: "central@example.test",
        },
      ],
      isLoading: false,
      isError: false,
    });
    const atmRecord = {
      _id: "64b000000000000000000001",
      atmId: "ATM-001",
      clientAtmId: "CLIENT-ATM-001",
      locationName: "Central",
      city: "Central City",
      address: "ATM address",
      status: "ACTIVE",
      bankId: { _id: "bank-1", bankName: "Bank One" },
      districtId: { _id: "district-1", districtName: "Central District" },
      regionId: { _id: "region-1", name: "Central Region" },
      assignedEmployeeId: [],
      customer: "64b000000000000000000003",
    };
    mocks.useScopedATMs.mockReturnValue({
      data: {
        atms: [atmRecord],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
        summary: {
          total: 1,
          statusCounts: { ACTIVE: 1 },
          linkedCustomers: 1,
          linkedEmployees: 0,
        },
      },
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    });
    renderComplaintDialog();

    await fillComplaintForm();
    const customerSelect = selectForLabel("Customer");
    expect(customerSelect.value).toBe("64b000000000000000000003");

    const atmCombobox = screen.getByRole("combobox", { name: "ATM" });
    fireEvent.focus(atmCombobox);
    fireEvent.change(atmCombobox, {
      target: { value: "search after selection" },
    });
    expect(customerSelect.value).toBe("64b000000000000000000003");

    clickComplaintSubmit();
    await waitFor(() => {
      expect(mocks.createComplaint).toHaveBeenCalledWith(
        expect.objectContaining({
          atmId: atmRecord._id,
          customerId: "64b000000000000000000003",
        }),
      );
    });
  });

  it("keeps the saved OPEN complaint and does not resubmit for Create Job Later", async () => {
    mocks.createComplaint.mockResolvedValue(createdComplaint);
    const { onCreated, onOpenChange } = renderComplaintDialog();
    await submitValidComplaint();

    fireEvent.click(
      await screen.findByRole("button", { name: "Create Job Later" }),
    );

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onCreated).toHaveBeenCalledWith(createdComplaint, "later");
    expect(createdComplaint.status).toBe("OPEN");
    expect(mocks.createComplaint).toHaveBeenCalledTimes(1);
  });

  it("forwards the saved complaint once for Create Job Now", async () => {
    mocks.createComplaint.mockResolvedValue(createdComplaint);
    const { onCreated } = renderComplaintDialog();
    await submitValidComplaint();

    fireEvent.click(
      await screen.findByRole("button", { name: "Create Job Now" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Create Job Later" }));

    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(onCreated).toHaveBeenCalledWith(createdComplaint, "now");
    expect(mocks.createComplaint).toHaveBeenCalledTimes(1);
  });

  it("does not show the choices after complaint creation fails", async () => {
    mocks.createComplaint.mockRejectedValue(new Error("Request failed"));
    const { onCreated } = renderComplaintDialog();
    await submitValidComplaint();

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Request failed",
    );
    expect(screen.queryByRole("button", { name: "Create Job Now" })).toBeNull();
    expect(onCreated).not.toHaveBeenCalled();
    expect(mocks.createComplaint).toHaveBeenCalledTimes(1);
  });

  it("navigates to the existing Jobs route state with complaint and ATM details", async () => {
    mocks.createComplaint.mockResolvedValue(createdComplaint);
    renderComplaintsPage();

    fireEvent.click(screen.getByRole("button", { name: /Create Complaint/ }));
    await submitValidComplaint();
    fireEvent.click(
      await screen.findByRole("button", { name: "Create Job Now" }),
    );

    await waitFor(() => {
      expect(JSON.parse(screen.getByTestId("location").textContent ?? "")).toEqual(
        {
          pathname: "/admin/jobs",
          state: {
            createJobContext: {
              targetType: "ATM",
              atmId: "64b000000000000000000001",
              complaintId: "complaint-1",
              title: "ATM screen is blank",
              description: "The screen stopped working.",
            },
          },
        },
      );
    });
  });

  describe("complaint details presentation", () => {
    it("shows ATM details and prefers Nature of Work over legacy description", () => {
      renderComplaintDetailsPage({
        _id: "64b000000000000000000005",
        targetType: "ATM",
        atmId: {
          _id: "64b000000000000000000001",
          atmId: "ATM-001",
          clientAtmId: "CLIENT-ATM-001",
          locationName: "Central",
          address: "ATM registered address",
        },
        title: "ATM fault",
        natureOfWork: "Inspect the ATM.",
        description: "Legacy description.",
        status: "OPEN",
        jobId: null,
        address: "Complaint site address",
      });

      expect(getDetailValue("Nature of Work")).toBe("Inspect the ATM.");
      expect(getDetailValue("Complaint contact/site address")).toBe(
        "Complaint site address",
      );
      expect(getDetailValue("ATM registered address")).toBe(
        "ATM registered address",
      );
      expect(screen.queryByText("Branch code")).toBeNull();
    });

    it("shows Branch reference and snapshot details with all optional contact fields", () => {
      renderComplaintDetailsPage({
        _id: "64b000000000000000000005",
        targetType: "BRANCH",
        branchId: {
          _id: "64b000000000000000000002",
          branchCode: "BR-001",
          branchName: "Central Branch",
          address: "Current registered address",
          city: "Bengaluru",
          bankId: { _id: "64b000000000000000000003", bankName: "Example Bank" },
        },
        branchSnapshot: {
          branchId: "64b000000000000000000002",
          branchCode: "BR-001",
          branchName: "Central Branch",
          address: "Snapshot registered address",
          city: "Bengaluru",
          bankId: "64b000000000000000000003",
          bankName: "Example Bank",
          regionName: "South",
          districtName: "Central District",
          capturedAt: "2026-12-01T10:00:00.000Z",
        },
        title: "Branch power issue",
        description: "Inspect the branch power supply.",
        status: "OPEN",
        jobId: null,
        complaintRaisingPersonPhone: "+1 555 010 1234",
        whoToBill: "Example Bank",
        followUpContactNumber: "0123 456 789",
        address: "Complaint contact address",
      });

      expect(screen.getByText("Branch")).toBeTruthy();
      expect(getDetailValue("Branch code")).toBe("BR-001");
      expect(getDetailValue("Branch name")).toBe("Central Branch");
      expect(getDetailValue("Bank")).toBe("Example Bank");
      expect(getDetailValue("Region")).toBe("South");
      expect(getDetailValue("District")).toBe("Central District");
      expect(getDetailValue("Branch registered address")).toBe(
        "Snapshot registered address",
      );
      expect(getDetailValue("Complaint Raising Person Phone")).toBe(
        "+1 555 010 1234",
      );
      expect(getDetailValue("Who to Bill")).toBe("Example Bank");
      expect(getDetailValue("Follow-up Contact Number")).toBe("0123 456 789");
      expect(getDetailValue("Complaint contact/site address")).toBe(
        "Complaint contact address",
      );
      expect(getDetailValue("Nature of Work")).toBe(
        "Inspect the branch power supply.",
      );
      expect(screen.queryByText("ATM ID")).toBeNull();
    });

    it("treats a complaint without targetType as a legacy ATM complaint and shows placeholders", () => {
      renderComplaintDetailsPage({
        _id: "64b000000000000000000005",
        atmId: {
          _id: "64b000000000000000000001",
          atmId: "ATM-001",
          clientAtmId: "CLIENT-ATM-001",
        },
        title: "Legacy ATM complaint",
        description: "Legacy work description.",
        status: "OPEN",
        jobId: null,
      });

      expect(screen.getByText("ATM ID")).toBeTruthy();
      expect(screen.queryByText("Branch code")).toBeNull();
      expect(getDetailValue("Nature of Work")).toBe("Legacy work description.");
      expect(getDetailValue("Complaint Raising Person Phone")).toBe("—");
      expect(getDetailValue("Who to Bill")).toBe("—");
      expect(getDetailValue("Follow-up Contact Number")).toBe("—");
      expect(getDetailValue("Complaint contact/site address")).toBe("—");
    });

    it("shows the target for a matching ATM linked Job", () => {
      const complaintId = "64b000000000000000000005";
      mocks.useJob.mockReturnValue({
        data: {
          _id: "64b000000000000000000010",
          jobId: "JOB-ATM-001",
          jobNumber: "JOB-ATM-001",
          title: "Inspect ATM",
          targetType: "ATM",
          atmId: {
            _id: "64b000000000000000000001",
            clientAtmId: "CLIENT-ATM-001",
          },
          complaintId,
          status: "IN_PROGRESS",
        },
        isLoading: false,
        isError: false,
        isFetching: false,
        refetch: vi.fn(),
      });
      renderComplaintDetailsPage({
        _id: complaintId,
        targetType: "ATM",
        atmId: "64b000000000000000000001",
        title: "ATM fault",
        status: "IN_PROGRESS",
        jobId: "64b000000000000000000010",
      });

      expect(getDetailValue("Job target")).toBe("ATM Job · CLIENT-ATM-001");
      expect(
        screen.getByRole("link", { name: "JOB-ATM-001" }),
      ).toBeTruthy();
      expect(
        screen.queryByText("The linked Job could not be verified."),
      ).toBeNull();
    });

    it("shows the target for a matching Branch linked Job", () => {
      const complaintId = "64b000000000000000000005";
      mocks.useJob.mockReturnValue({
        data: {
          _id: "64b000000000000000000010",
          jobId: "JOB-BR-001",
          jobNumber: "JOB-BR-001",
          title: "Inspect branch",
          targetType: "BRANCH",
          branchId: "64b000000000000000000002",
          branchSnapshot: {
            branchId: "64b000000000000000000002",
            branchCode: "BR-001",
            branchName: "Central Branch",
            address: "Registered address",
            city: "Bengaluru",
            bankId: "64b000000000000000000003",
            bankName: "Example Bank",
            locationConfigured: true,
            capturedAt: "2026-12-01T10:00:00.000Z",
          },
          complaintId,
          status: "IN_PROGRESS",
        },
        isLoading: false,
        isError: false,
        isFetching: false,
        refetch: vi.fn(),
      });
      renderComplaintDetailsPage({
        _id: complaintId,
        targetType: "BRANCH",
        branchId: "64b000000000000000000002",
        title: "Branch power issue",
        status: "IN_PROGRESS",
        jobId: "64b000000000000000000010",
      });

      expect(getDetailValue("Job target")).toBe(
        "Branch Job · BR-001 — Central Branch",
      );
      expect(
        screen.getByRole("link", { name: "JOB-BR-001" }),
      ).toBeTruthy();
      expect(
        screen.queryByText("The linked Job could not be verified."),
      ).toBeNull();
    });

    it("does not present a mismatched linked Job as valid", () => {
      const complaintId = "64b000000000000000000005";
      mocks.useJob.mockReturnValue({
        data: {
          _id: "64b000000000000000000010",
          jobId: "JOB-WRONG-TARGET",
          jobNumber: "JOB-WRONG-TARGET",
          title: "ATM Job",
          targetType: "ATM",
          atmId: "64b000000000000000000001",
          complaintId,
          status: "IN_PROGRESS",
        },
        isLoading: false,
        isError: false,
        isFetching: false,
        refetch: vi.fn(),
      });
      renderComplaintDetailsPage({
        _id: complaintId,
        targetType: "BRANCH",
        branchId: "64b000000000000000000002",
        title: "Branch power issue",
        status: "IN_PROGRESS",
        jobId: "64b000000000000000000010",
      });

      expect(
        screen.getByText(/The linked Job could not be verified/),
      ).toBeTruthy();
      expect(
        screen.getByText("Linked Job unavailable or relationship invalid."),
      ).toBeTruthy();
      expect(screen.queryByText("Job ID", { exact: true })).toBeNull();
      expect(
        screen.queryByRole("link", { name: "JOB-WRONG-TARGET" }),
      ).toBeNull();
    });
  });

  it("keeps the complaint page open for Create Job Later", async () => {
    mocks.createComplaint.mockResolvedValue(createdComplaint);
    renderComplaintsPage();

    fireEvent.click(screen.getByRole("button", { name: /Create Complaint/ }));
    await submitValidComplaint();
    fireEvent.click(
      await screen.findByRole("button", { name: "Create Job Later" }),
    );

    expect(screen.getByTestId("location").textContent).toContain(
      '"pathname":"/admin/complaints"',
    );
    expect(mocks.createComplaint).toHaveBeenCalledTimes(1);
  });

  it("builds the same complaint context for the existing details-page workflow", () => {
    expect(getComplaintCreateJobContext(createdComplaint)).toEqual({
      targetType: "ATM",
      atmId: "64b000000000000000000001",
      complaintId: "complaint-1",
      title: "ATM screen is blank",
      description: "The screen stopped working.",
    });
    expect(
      getComplaintCreateJobContext({
        ...createdComplaint,
        atmId: { _id: "atm-populated" },
      }),
    ).toEqual({
      targetType: "ATM",
      atmId: "atm-populated",
      complaintId: "complaint-1",
      title: "ATM screen is blank",
      description: "The screen stopped working.",
    });
  });

  it("accepts legacy ATM route state without targetType", () => {
    expect(
      getComplaintCreateJobContextFromRouteState({
        createJobContext: {
          atmId: "64b000000000000000000001",
          complaintId: "complaint-1",
          title: "ATM screen is blank",
          description: "The screen stopped working.",
        },
      }),
    ).toEqual({
      targetType: "ATM",
      atmId: "64b000000000000000000001",
      complaintId: "complaint-1",
      title: "ATM screen is blank",
      description: "The screen stopped working.",
    });
  });

  it("creates a Branch complaint without a Customer and keeps optional fields blank", async () => {
    mocks.createComplaint.mockResolvedValue({
      _id: "branch-complaint",
      targetType: "BRANCH",
      branchId: "64b000000000000000000002",
      status: "OPEN",
    });
    renderComplaintDialog();
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Branch power issue" },
    });
    fireEvent.change(screen.getByLabelText("Nature of Work"), {
      target: { value: "Inspect the branch power supply." },
    });
    const atmCombobox = screen.getByRole("combobox", { name: "ATM" });
    fireEvent.focus(atmCombobox);
    fireEvent.click(await screen.findByRole("option", { name: /ATM-001/ }));
    expect(screen.getByText("Customer", { exact: true })).toBeTruthy();
    fireEvent.change(selectForLabel("Complaint target"), {
      target: { value: "BRANCH" },
    });
    const branchCombobox = screen.getByRole("combobox", { name: "Branch" });
    fireEvent.focus(branchCombobox);
    fireEvent.click(await screen.findByRole("option", { name: /BR-001/ }));
    fireEvent.change(screen.getByLabelText("Reported by"), {
      target: { value: "Alex Admin" },
    });
    expect(screen.queryByText("Customer", { exact: true })).toBeNull();
    clickComplaintSubmit();

    await waitFor(() => {
      expect(mocks.createComplaint).toHaveBeenCalledWith(
        expect.objectContaining({
          targetType: "BRANCH",
          branchId: "64b000000000000000000002",
          title: "Branch power issue",
          natureOfWork: "Inspect the branch power supply.",
        }),
      );
    });
    const payload = mocks.createComplaint.mock.calls[0][0];
    expect(payload).not.toHaveProperty("atmId");
    expect(payload).not.toHaveProperty("customerId");
    expect(payload).not.toHaveProperty("complaintRaisingPersonPhone");
    expect(payload).not.toHaveProperty("whoToBill");
    expect(payload).not.toHaveProperty("followUpContactNumber");
    expect(payload).not.toHaveProperty("address");
  });

  it("submits optional complaint contact fields as strings", async () => {
    mocks.createComplaint.mockResolvedValue(createdComplaint);
    renderComplaintDialog();
    await fillComplaintForm();
    fireEvent.change(screen.getByLabelText("Complaint Raising Person Phone"), {
      target: { value: "+1 (555) 010-1234" },
    });
    fireEvent.change(screen.getByLabelText("Who to Bill"), {
      target: { value: "Example Holdings" },
    });
    fireEvent.change(screen.getByLabelText("Follow-up Contact Number"), {
      target: { value: "0123 456 789" },
    });
    fireEvent.change(screen.getByLabelText("Address"), {
      target: { value: "Service entrance" },
    });
    clickComplaintSubmit();

    await waitFor(() => {
      expect(mocks.createComplaint).toHaveBeenCalledWith(
        expect.objectContaining({
          complaintRaisingPersonPhone: "+1 (555) 010-1234",
          whoToBill: "Example Holdings",
          followUpContactNumber: "0123 456 789",
          address: "Service entrance",
        }),
      );
    });
  });

  it("builds target-aware Branch context from an existing complaint", () => {
    expect(
      getComplaintCreateJobContext({
        _id: "branch-complaint",
        targetType: "BRANCH",
        branchId: { _id: "branch-id" },
        title: "Branch power issue",
        natureOfWork: "Inspect the branch power supply.",
      }),
    ).toEqual({
      targetType: "BRANCH",
      branchId: "branch-id",
      complaintId: "branch-complaint",
      title: "Branch power issue",
      description: "Inspect the branch power supply.",
    });
  });

  it("navigates with Branch complaint details for Create Job Now", async () => {
    const branchComplaint: Complaint = {
      _id: "branch-complaint",
      targetType: "BRANCH",
      branchId: "64b000000000000000000002",
      title: "Branch power issue",
      natureOfWork: "Inspect the branch power supply.",
      status: "OPEN",
    };
    mocks.createComplaint.mockResolvedValue(branchComplaint);
    renderComplaintsPage();

    fireEvent.click(screen.getByRole("button", { name: /Create Complaint/ }));
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Branch power issue" },
    });
    fireEvent.change(screen.getByLabelText("Nature of Work"), {
      target: { value: "Inspect the branch power supply." },
    });
    fireEvent.change(selectForLabel("Complaint target"), {
      target: { value: "BRANCH" },
    });
    const branchCombobox = screen.getByRole("combobox", { name: "Branch" });
    fireEvent.focus(branchCombobox);
    fireEvent.click(await screen.findByRole("option", { name: /BR-001/ }));
    fireEvent.change(screen.getByLabelText("Reported by"), {
      target: { value: "Alex Admin" },
    });
    clickComplaintSubmit();
    fireEvent.click(
      await screen.findByRole("button", { name: "Create Job Now" }),
    );

    await waitFor(() => {
      expect(JSON.parse(screen.getByTestId("location").textContent ?? "")).toEqual(
        {
          pathname: "/admin/jobs",
          state: {
            createJobContext: {
              targetType: "BRANCH",
              branchId: "64b000000000000000000002",
              complaintId: "branch-complaint",
              title: "Branch power issue",
              description: "Inspect the branch power supply.",
            },
          },
        },
      );
    });
  });

  it("keeps the existing Complaint Details → Branch Job entry point", async () => {
    renderComplaintDetailsPage({
      _id: "64b000000000000000000005",
      targetType: "BRANCH",
      branchId: "64b000000000000000000002",
      title: "Branch power issue",
      description: "Inspect the branch power supply.",
      status: "OPEN",
      jobId: null,
    });

    fireEvent.click(screen.getByRole("link", { name: /Create \/ link Job/ }));

    await waitFor(() => {
      expect(JSON.parse(screen.getByTestId("location").textContent ?? "")).toEqual(
        {
          pathname: "/admin/jobs",
          state: {
            createJobContext: {
              targetType: "BRANCH",
              branchId: "64b000000000000000000002",
              complaintId: "64b000000000000000000005",
              title: "Branch power issue",
              description: "Inspect the branch power supply.",
            },
          },
        },
      );
    });
  });
});
