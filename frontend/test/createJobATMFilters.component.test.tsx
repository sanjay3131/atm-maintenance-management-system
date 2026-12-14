import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CreateJobForm from "../src/features/jobs/components/CreateJobForm";
import type { ATM } from "../src/features/atms/types/atm.types";
import type { Bank } from "../src/features/banks/types/bank.types";
import type { Branch } from "../src/features/branches/types/branch.types";
import type { Region } from "../src/features/users/services/region.service";
import type { District } from "../src/features/users/types/district.types";
import type { Employee } from "../src/services/employee.service";
import type { Job } from "../src/features/jobs/types/job.types";

const mocks = vi.hoisted(() => ({
  atms: [] as ATM[],
  banks: [] as Bank[],
  regions: [] as Region[],
  districts: [] as District[],
  useBranches: vi.fn(),
  useBranch: vi.fn(),
  useBanks: vi.fn(),
  useRegionsByBank: vi.fn(),
  useDistricts: vi.fn(),
  refetchBranches: vi.fn(),
  refetchBranch: vi.fn(),
  refetchBranchResult: null as Branch | null,
  branchDetail: null as Branch | null,
  branchDetailLoading: false,
  branchDetailFetching: false,
  branchDetailError: false,
  branchDetailErrorValue: null as unknown,
  createJob: vi.fn(),
  assignJob: vi.fn(),
  getJobById: vi.fn(),
  employees: [] as Employee[],
  employeesLoading: false,
  employeesError: false,
  employeesFetching: false,
  refetchEmployees: vi.fn(),
  apiGet: vi.fn().mockResolvedValue({ data: { data: { complaints: [] } } }),
}));

vi.mock("@/features/atms/hooks/useATMs", () => ({
  useATMs: () => ({
    data: mocks.atms,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    isFetching: false,
  }),
}));

vi.mock("@/features/branches/hooks/useBranches", () => ({
  useBranches: mocks.useBranches,
  useBranch: mocks.useBranch,
}));

vi.mock("@/features/banks/hooks/useBanks", () => ({
  useBanks: mocks.useBanks,
}));

vi.mock("@/features/users/hooks/useRegionsByBank", () => ({
  useRegionsByBank: mocks.useRegionsByBank,
}));

vi.mock("@/features/users/hooks/useDistricts", () => ({
  useDistricts: mocks.useDistricts,
}));

vi.mock("@/features/jobs/hooks/useCreateJob", () => ({
  useCreateJob: () => ({ mutate: mocks.createJob, isPending: false }),
}));

vi.mock("@/features/jobs/hooks/useAssignJob", () => ({
  useAssignJob: () => ({
    mutate: mocks.assignJob,
    isPending: false,
  }),
}));

vi.mock("@/features/employees/hooks/useEmployees", () => ({
  useEmployees: () => ({
    data: mocks.employees,
    isLoading: mocks.employeesLoading,
    isError: mocks.employeesError,
    refetch: mocks.refetchEmployees,
    isFetching: mocks.employeesFetching,
  }),
}));

vi.mock("@/features/jobs/services/jobs.service", () => ({
  getJobById: mocks.getJobById,
}));

vi.mock("@/features/jobs/components/JobWorkTypeFields", () => ({
  default: () => null,
}));

vi.mock("@/lib/axios", () => ({ default: { get: mocks.apiGet } }));

vi.mock("@/components/ui/select", () => ({
  Select: ({
    value,
    onValueChange,
    disabled,
    children,
  }: {
    value: string | null;
    onValueChange: (value: string) => void;
    disabled?: boolean;
    children: React.ReactNode;
  }) => (
    <select
      value={value ?? ""}
      onChange={(event) => onValueChange(event.target.value)}
      disabled={disabled}
    >
      {value === null && <option value="" />}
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

function makeATM(
  _id: string,
  atmId: string,
  bank: { _id: string; bankName: string },
  region: { _id: string; name: string } | null,
  district: { _id: string; districtName: string },
): ATM {
  return {
    _id,
    atmId,
    locationName: `Location ${atmId}`,
    address: "Street",
    installationType: "ONSITE",
    status: "ACTIVE",
    bankId: bank,
    regionId: region,
    districtId: district,
    assignedEmployeeId: [],
  };
}

const bank: Bank = {
  _id: "64b000000000000000000011",
  bankName: "Example Bank",
  bankCode: "EX",
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const region: Region = {
  _id: "64b000000000000000000012",
  name: "Central",
  isActive: true,
  bankId: bank._id,
};

const district: District = {
  _id: "64b000000000000000000013",
  districtName: "North",
  pinCode: "123456",
  state: "Example State",
  isActive: true,
  regionId: region._id,
  createdBy: "64b000000000000000000014",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const unmappedBranch: Branch = {
  _id: "64b000000000000000000021",
  branchCode: "BR-001",
  branchName: "Riverside Branch",
  bankId: bank,
  regionId: null,
  districtId: null,
  geographyStatus: "UNMAPPED",
  address: "10 River Road",
  city: "Riverside",
  locationConfigured: false,
  isActive: true,
  isDeleted: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const mappedBranch: Branch = {
  ...unmappedBranch,
  _id: "64b000000000000000000022",
  branchCode: "BR-002",
  branchName: "Central Branch",
  regionId: region,
  districtId: district,
  geographyStatus: "MAPPED",
};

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

function optionValues(select: HTMLSelectElement): string[] {
  return [...select.options]
    .map((option) => option.value)
    .filter((value) => value !== "");
}

function renderForm(
  initialValues: {
    initialTargetType?: "ATM" | "BRANCH";
    initialAtmId?: string;
    initialBranchId?: string;
    initialComplaintId?: string;
  } = {},
  onCreated: () => void = vi.fn(),
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }),
) {
  render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <CreateJobForm
          {...initialValues}
          onCancel={vi.fn()}
          onCreated={onCreated}
        />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.atms = [];
  mocks.banks = [bank];
  mocks.regions = [region];
  mocks.districts = [district];
  mocks.createJob.mockReset();
  mocks.assignJob.mockReset();
  mocks.getJobById.mockReset();
  mocks.employees = [];
  mocks.employeesLoading = false;
  mocks.employeesError = false;
  mocks.employeesFetching = false;
  mocks.refetchEmployees.mockReset();
  mocks.apiGet.mockReset();
  mocks.apiGet.mockResolvedValue({ data: { data: { complaints: [] } } });
  mocks.refetchBranches.mockReset();
  mocks.refetchBranches.mockResolvedValue({});
  mocks.refetchBranch.mockReset();
  mocks.refetchBranchResult = null;
  mocks.branchDetail = null;
  mocks.branchDetailLoading = false;
  mocks.branchDetailFetching = false;
  mocks.branchDetailError = false;
  mocks.branchDetailErrorValue = null;
  mocks.refetchBranch.mockImplementation(async (id: string) => ({
    data:
      mocks.refetchBranchResult ??
      [unmappedBranch, mappedBranch].find((branch) => branch._id === id),
  }));
  mocks.useBranch.mockImplementation((id: string) => ({
    data: id
      ? mocks.branchDetail ??
        [unmappedBranch, mappedBranch].find((branch) => branch._id === id)
      : undefined,
    isLoading: Boolean(id) && mocks.branchDetailLoading,
    isFetching: Boolean(id) && mocks.branchDetailFetching,
    isError: Boolean(id) && mocks.branchDetailError,
    error: mocks.branchDetailErrorValue,
    refetch: (options: unknown) => mocks.refetchBranch(id, options),
  }));
  mocks.useBranches.mockImplementation((params: { page?: number }) => ({
    data: {
      branches: params.page === 2 ? [mappedBranch] : [unmappedBranch],
      pagination: {
        page: params.page ?? 1,
        limit: 10,
        total: 11,
        totalPages: 2,
      },
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: mocks.refetchBranches,
  }));
  mocks.useBanks.mockReturnValue({
    data: mocks.banks,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  });
  mocks.useRegionsByBank.mockReturnValue({
    data: mocks.regions,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  });
  mocks.useDistricts.mockReturnValue({
    data: mocks.districts,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  });
});

describe("Create job target selection", () => {
  it("defaults to ATM Job and submits an ATM target payload", async () => {
    mocks.atms = [
      makeATM(
        "64b000000000000000000001",
        "ATM-001",
        { _id: "bank-1", bankName: "Bank One" },
        { _id: "region-1", name: "North" },
        { _id: "district-1", districtName: "Central" },
      ),
    ];
    renderForm();

    expect(selectForLabel("Job target").value).toBe("ATM");
    const atmSelect = selectForLabel("ATM");
    expect(screen.queryByText("Branch selection will be available in the next update.")).toBeNull();

    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Replace keypad" },
    });
    fireEvent.change(atmSelect, {
      target: { value: "64b000000000000000000001" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(mocks.createJob).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Replace keypad",
          targetType: "ATM",
          atmId: "64b000000000000000000001",
        }),
        expect.objectContaining({ onSuccess: expect.any(Function) }),
      );
    });
    const payload = mocks.createJob.mock.calls[0][0];
    expect(payload).not.toHaveProperty("branchId");
  });

  it("clears ATM and complaint state when switching to Branch, then clears Branch when switching back", async () => {
    const atmId = "64b000000000000000000001";
    const complaintId = "64b000000000000000000003";
    mocks.atms = [
      makeATM(
        atmId,
        "ATM-001",
        { _id: "bank-1", bankName: "Bank One" },
        { _id: "region-1", name: "North" },
        { _id: "district-1", districtName: "Central" },
      ),
    ];
    mocks.apiGet.mockResolvedValueOnce({
      data: {
        data: {
          complaints: [
            {
              _id: complaintId,
              complaintNumber: "C-001",
              title: "Keypad issue",
              status: "OPEN",
              targetType: "ATM",
              atmId,
            },
          ],
        },
      },
    });
    renderForm({ initialAtmId: atmId, initialComplaintId: complaintId });

    const targetSelect = selectForLabel("Job target");
    await waitFor(() => {
      expect(selectForLabel("ATM").value).toBe(atmId);
      expect(selectForLabel("Complaint").value).toBe(complaintId);
    });
    fireEvent.change(targetSelect, { target: { value: "BRANCH" } });

    expect(screen.getByLabelText("Search branches")).toBeTruthy();
    expect(selectForLabel("Branch")).toBeTruthy();
    expect(selectForLabel("Complaint").value).toBe("");
    expect(
      screen.queryAllByText("ATM", { exact: true }).some((element) =>
        element.matches("label"),
      ),
    ).toBe(false);

    fireEvent.change(targetSelect, { target: { value: "ATM" } });
    await waitFor(() => {
      expect(selectForLabel("ATM").value).toBe("");
      expect(selectForLabel("Complaint").value).toBe("");
    });
    expect(screen.queryByLabelText("Search branches")).toBeNull();
  });

  it("keeps ATM complaint prefill and sends it with an ATM Job", async () => {
    const atmId = "64b000000000000000000001";
    const complaintId = "64b000000000000000000003";
    mocks.atms = [
      makeATM(
        atmId,
        "ATM-001",
        { _id: "bank-1", bankName: "Bank One" },
        { _id: "region-1", name: "North" },
        { _id: "district-1", districtName: "Central" },
      ),
    ];
    mocks.apiGet.mockResolvedValue({
      data: {
        data: {
          complaints: [
            {
              _id: complaintId,
              complaintNumber: "C-001",
              title: "Keypad issue",
              status: "OPEN",
              targetType: "ATM",
              atmId,
            },
          ],
        },
      },
    });
    renderForm({ initialAtmId: atmId, initialComplaintId: complaintId });

    await waitFor(() => {
      expect(selectForLabel("ATM").value).toBe(atmId);
      expect(selectForLabel("Complaint").value).toBe(complaintId);
    });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Resolve keypad complaint" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(mocks.createJob).toHaveBeenCalledWith(
        expect.objectContaining({
          targetType: "ATM",
          atmId,
          complaintId,
        }),
        expect.objectContaining({ onSuccess: expect.any(Function) }),
      );
    });
    const payload = mocks.createJob.mock.calls[0][0];
    expect(payload).not.toHaveProperty("branchId");
  });

  it("prefills a matching Branch complaint and sends its ID with a Branch Job", async () => {
    const complaintId = "64b000000000000000000003";
    mocks.apiGet.mockResolvedValueOnce({
      data: {
        data: {
          complaints: [
            {
              _id: complaintId,
              complaintNumber: "C-BR-001",
              title: "Branch power issue",
              status: "OPEN",
              targetType: "BRANCH",
              branchId: unmappedBranch._id,
            },
          ],
        },
      },
    });
    renderForm({
      initialTargetType: "BRANCH",
      initialBranchId: unmappedBranch._id,
      initialComplaintId: complaintId,
      initialTitle: "Branch power issue",
      initialDescription: "Inspect the branch power supply.",
    });

    await waitFor(() => {
      expect(selectForLabel("Branch").value).toBe(unmappedBranch._id);
      expect(selectForLabel("Complaint").value).toBe(complaintId);
    });
    expect(mocks.apiGet).toHaveBeenCalledWith(
      "/complaints",
      expect.objectContaining({
        params: expect.objectContaining({
          targetType: "BRANCH",
          branchId: unmappedBranch._id,
        }),
      }),
    );
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(
      "Branch power issue",
    );
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => expect(mocks.createJob).toHaveBeenCalledOnce());
    expect(mocks.createJob.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        targetType: "BRANCH",
        branchId: unmappedBranch._id,
        complaintId,
        title: "Branch power issue",
        description: "Inspect the branch power supply.",
      }),
    );
    expect(mocks.createJob.mock.calls[0][0]).not.toHaveProperty("atmId");
  });

  it("waits for refreshed complaint options before allowing a prefilling Job", async () => {
    const complaintId = "64b000000000000000000003";
    let resolveComplaints!: (response: {
      data: { data: { complaints: unknown[] } };
    }) => void;
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(
      ["job-create-complaints", "BRANCH", unmappedBranch._id],
      [],
    );
    mocks.apiGet.mockReturnValue(
      new Promise((resolve) => {
        resolveComplaints = resolve;
      }),
    );
    renderForm(
      {
        initialTargetType: "BRANCH",
        initialBranchId: unmappedBranch._id,
        initialComplaintId: complaintId,
      },
      undefined,
      queryClient,
    );

    await waitFor(() => expect(mocks.apiGet).toHaveBeenCalledOnce());
    expect(
      (screen.getByRole("button", { name: "Create job" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    resolveComplaints({
      data: {
        data: {
          complaints: [
            {
              _id: complaintId,
              complaintNumber: "C-BR-001",
              title: "Branch power issue",
              status: "OPEN",
              targetType: "BRANCH",
              branchId: unmappedBranch._id,
            },
          ],
        },
      },
    });

    await waitFor(() =>
      expect(selectForLabel("Complaint").value).toBe(complaintId),
    );
    expect(
      (screen.getByRole("button", { name: "Create job" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("does not submit a complaint whose target does not match the selected Branch", async () => {
    const complaintId = "64b000000000000000000003";
    mocks.apiGet.mockResolvedValueOnce({
      data: {
        data: {
          complaints: [
            {
              _id: complaintId,
              complaintNumber: "C-ATM-001",
              title: "ATM issue",
              status: "OPEN",
              targetType: "ATM",
              atmId: "64b000000000000000000001",
            },
          ],
        },
      },
    });
    renderForm();
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });
    fireEvent.change(selectForLabel("Branch"), {
      target: { value: unmappedBranch._id },
    });

    await waitFor(() =>
      expect(selectForLabel("Complaint").options.length).toBeGreaterThan(1),
    );
    fireEvent.change(selectForLabel("Complaint"), {
      target: { value: complaintId },
    });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Inspect branch entrance" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => expect(mocks.createJob).not.toHaveBeenCalled());
  });

  it("loads active Branches, keeps unmapped Branches available, and disables that query for ATM Jobs", async () => {
    renderForm();
    expect(mocks.useBranches).toHaveBeenLastCalledWith(
      expect.objectContaining({ isActive: true }),
      { enabled: false },
    );

    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });
    await waitFor(() =>
      expect(mocks.useBranches).toHaveBeenLastCalledWith(
        expect.objectContaining({ isActive: true }),
        { enabled: true },
      ),
    );

    const branchSelect = selectForLabel("Branch");
    expect(optionValues(branchSelect)).toContain(unmappedBranch._id);
    expect(
      [...branchSelect.options].find(
        (option) => option.value === unmappedBranch._id,
      )?.textContent,
    ).toContain("BR-001 · Riverside Branch · Not mapped");
  });

  it("applies optional bank, region, and district filters in order", () => {
    renderForm();
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });

    fireEvent.change(selectForLabel("Bank filter"), {
      target: { value: bank._id },
    });
    expect(mocks.useBranches).toHaveBeenLastCalledWith(
      expect.objectContaining({ bankId: bank._id, isActive: true }),
      { enabled: true },
    );
    expect(mocks.useRegionsByBank).toHaveBeenLastCalledWith(bank._id, true);

    fireEvent.change(selectForLabel("Region filter"), {
      target: { value: region._id },
    });
    expect(mocks.useDistricts).toHaveBeenLastCalledWith(true, region._id);

    fireEvent.change(selectForLabel("District filter"), {
      target: { value: district._id },
    });
    expect(mocks.useBranches).toHaveBeenLastCalledWith(
      expect.objectContaining({
        bankId: bank._id,
        regionId: region._id,
        districtId: district._id,
        isActive: true,
        page: 1,
      }),
      { enabled: true },
    );
  });

  it("searches on the server and can navigate beyond the first result page", async () => {
    renderForm();
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });
    fireEvent.change(screen.getByLabelText("Search branches"), {
      target: { value: "BR-002" },
    });

    await waitFor(() =>
      expect(mocks.useBranches).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "BR-002", page: 1 }),
        { enabled: true },
      ),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Next branch page" }),
    );
    await waitFor(() =>
      expect(mocks.useBranches).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "BR-002", page: 2 }),
        { enabled: true },
      ),
    );
    expect(optionValues(selectForLabel("Branch"))).toContain(mappedBranch._id);
  });

  it("keeps a valid selected Branch across search, pagination, and geography changes", async () => {
    renderForm();
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });
    fireEvent.change(screen.getByLabelText("Search branches"), {
      target: { value: "BR-002" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Next branch page" }));
    await waitFor(() =>
      expect(mocks.useBranches).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "BR-002", page: 2 }),
        { enabled: true },
      ),
    );
    fireEvent.change(selectForLabel("Branch"), {
      target: { value: mappedBranch._id },
    });

    fireEvent.change(screen.getByLabelText("Search branches"), {
      target: { value: "Riverside" },
    });
    await waitFor(() =>
      expect(mocks.useBranches).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "Riverside", page: 1 }),
        { enabled: true },
      ),
    );
    expect(selectForLabel("Branch").value).toBe(mappedBranch._id);

    fireEvent.change(selectForLabel("Bank filter"), {
      target: { value: bank._id },
    });
    fireEvent.change(selectForLabel("Region filter"), {
      target: { value: region._id },
    });
    fireEvent.change(selectForLabel("District filter"), {
      target: { value: district._id },
    });
    expect(selectForLabel("Branch").value).toBe(mappedBranch._id);

    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Inspect central branch" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() =>
      expect(mocks.createJob).toHaveBeenCalledWith(
        expect.objectContaining({
          targetType: "BRANCH",
          branchId: mappedBranch._id,
        }),
        expect.any(Object),
      ),
    );
    expect(mocks.refetchBranch).toHaveBeenCalledWith(
      mappedBranch._id,
      { throwOnError: true },
    );
  });

  it("submits only the selected Branch target and clears it when switching to ATM", async () => {
    renderForm();
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });
    fireEvent.change(selectForLabel("Branch"), {
      target: { value: unmappedBranch._id },
    });
    expect(selectForLabel("Branch").value).toBe(unmappedBranch._id);

    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Inspect branch entrance" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));
    await waitFor(() =>
      expect(mocks.createJob).toHaveBeenCalledWith(
        expect.objectContaining({
          targetType: "BRANCH",
          branchId: unmappedBranch._id,
          title: "Inspect branch entrance",
        }),
        expect.objectContaining({ onSuccess: expect.any(Function) }),
      ),
    );
    const payload = mocks.createJob.mock.calls[0][0];
    expect(payload).toEqual({
      title: "Inspect branch entrance",
      workType: "repair",
      priority: "medium",
      targetType: "BRANCH",
      branchId: unmappedBranch._id,
    });

    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "ATM" },
    });
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });
    expect(selectForLabel("Branch").value).toBe("");
  });

  it("rejects and clears a Branch that became inactive before submission", async () => {
    mocks.refetchBranchResult = { ...unmappedBranch, isActive: false };
    renderForm();
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });
    fireEvent.change(selectForLabel("Branch"), {
      target: { value: unmappedBranch._id },
    });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Inspect inactive branch" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    expect(
      await screen.findByText(
        "The selected Branch is inactive or unavailable. Choose another Branch.",
      ),
    ).toBeTruthy();
    expect(selectForLabel("Branch").value).toBe("");
    expect(mocks.createJob).not.toHaveBeenCalled();
  });

  it("rejects and clears a Branch that became soft-deleted before submission", async () => {
    mocks.refetchBranchResult = { ...unmappedBranch, isDeleted: true };
    renderForm();
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });
    fireEvent.change(selectForLabel("Branch"), {
      target: { value: unmappedBranch._id },
    });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Inspect deleted branch" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    expect(
      await screen.findByText(
        "The selected Branch has been deleted. Choose another Branch.",
      ),
    ).toBeTruthy();
    expect(selectForLabel("Branch").value).toBe("");
    expect(mocks.createJob).not.toHaveBeenCalled();
  });

  it("rejects and clears a Branch that no longer exists", async () => {
    const notFoundError = Object.assign(new Error("Not found"), {
      isAxiosError: true,
      response: { status: 404 },
    });
    mocks.refetchBranch.mockRejectedValue(notFoundError);
    renderForm();
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });
    fireEvent.change(selectForLabel("Branch"), {
      target: { value: unmappedBranch._id },
    });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Inspect missing branch" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    expect(
      await screen.findByText(
        "The selected Branch no longer exists. Choose another Branch.",
      ),
    ).toBeTruthy();
    expect(selectForLabel("Branch").value).toBe("");
    expect(mocks.createJob).not.toHaveBeenCalled();
  });

  it("waits for current Branch verification before submitting", async () => {
    let resolveVerification!: (result: { data: Branch }) => void;
    mocks.refetchBranch.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveVerification = resolve;
        }),
    );
    renderForm();
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });
    fireEvent.change(selectForLabel("Branch"), {
      target: { value: unmappedBranch._id },
    });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Verify branch before creating" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Verifying Branch..." }).disabled,
      ).toBe(true);
    });
    expect(mocks.createJob).not.toHaveBeenCalled();

    resolveVerification({ data: unmappedBranch });
    await waitFor(() => expect(mocks.createJob).toHaveBeenCalledOnce());
  });

  it("fails closed and retains the selection when Branch verification errors", async () => {
    mocks.refetchBranch.mockRejectedValue(new Error("Network unavailable"));
    renderForm();
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });
    fireEvent.change(selectForLabel("Branch"), {
      target: { value: unmappedBranch._id },
    });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Retry branch verification" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    expect(
      await screen.findByText(
        "Could not verify the selected Branch. Try again before creating the Job.",
      ),
    ).toBeTruthy();
    expect(selectForLabel("Branch").value).toBe(unmappedBranch._id);
    expect(mocks.createJob).not.toHaveBeenCalled();
  });

  it("shows a branch loading state and a retryable error", () => {
    const refetch = vi.fn();
    mocks.useBranches.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      isFetching: true,
      refetch,
    });
    renderForm();
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });
    expect(screen.getByText("Loading active branches...")).toBeTruthy();

    mocks.useBranches.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      refetch,
    });
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "ATM" },
    });
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });
    expect(screen.getByText("Active branches could not be loaded.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry branches" }));
    expect(refetch).toHaveBeenCalledOnce();

    mocks.useBranches.mockReturnValue({
      data: {
        branches: [],
        pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
      },
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch,
    });
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "ATM" },
    });
    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });
    expect(screen.getByText("No active branches are available.")).toBeTruthy();
  });
});

function makeEmployee(
  employeeId: string,
  userId: string,
  overrides: Partial<Employee> = {},
): Employee {
  return {
    _id: employeeId,
    employeeCode: `E-${employeeId}`,
    designation: "Technician",
    department: "Maintenance",
    joiningDate: "2026-01-01",
    employmentType: "full-time",
    status: "active",
    userId: {
      _id: userId,
      firstName: `Employee ${employeeId}`,
      email: `${userId}@example.test`,
      userType: "employee",
      status: "active",
    },
    districtIds: [],
    assignedAtmIds: [],
    regionIds: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("Optional employee assignment", () => {
  it("keeps unchecked assignment as Job creation only", async () => {
    const atmId = "64b000000000000000000001";
    mocks.atms = [
      makeATM(
        atmId,
        "ATM-001",
        { _id: "bank-1", bankName: "Bank One" },
        { _id: "region-1", name: "North" },
        { _id: "district-1", districtName: "Central" },
      ),
    ];
    renderForm();

    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Replace keypad" },
    });
    fireEvent.change(selectForLabel("ATM"), {
      target: { value: atmId },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => expect(mocks.createJob).toHaveBeenCalledOnce());
    expect(mocks.assignJob).not.toHaveBeenCalled();
  });

  it("requires an employee before submission when assignment is checked", async () => {
    mocks.employees = [makeEmployee("employee-1", "user-1")];
    mocks.atms = [
      makeATM(
        "64b000000000000000000001",
        "ATM-001",
        { _id: "bank-1", bankName: "Bank One" },
        { _id: "region-1", name: "North" },
        { _id: "district-1", districtName: "Central" },
      ),
    ];
    renderForm();

    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Replace keypad" },
    });
    fireEvent.change(selectForLabel("ATM"), {
      target: { value: "64b000000000000000000001" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Assign employee now" }));
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    expect(
      await screen.findByText("Select an eligible employee to continue."),
    ).toBeTruthy();
    expect(mocks.createJob).not.toHaveBeenCalled();
  });

  it("creates an ATM Job before assigning the selected employee linked User ID", async () => {
    const atmId = "64b000000000000000000001";
    mocks.employees = [makeEmployee("employee-1", "linked-user-1")];
    mocks.atms = [
      makeATM(
        atmId,
        "ATM-001",
        { _id: "bank-1", bankName: "Bank One" },
        { _id: "region-1", name: "North" },
        { _id: "district-1", districtName: "Central" },
      ),
    ];
    renderForm();

    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Replace keypad" },
    });
    fireEvent.change(selectForLabel("ATM"), {
      target: { value: atmId },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Assign employee now" }));
    fireEvent.change(selectForLabel("Employee"), {
      target: { value: "linked-user-1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => expect(mocks.createJob).toHaveBeenCalledOnce());
    expect(mocks.assignJob).not.toHaveBeenCalled();

    const createOptions = mocks.createJob.mock.calls[0][1];
    createOptions.onSuccess({
      _id: "job-created-1",
      jobId: "JOB-001",
      jobNumber: "JOB-001",
      title: "Replace keypad",
      targetType: "ATM",
      workType: "repair",
      priority: "medium",
      status: "PENDING",
      createdAt: "2026-12-14T00:00:00.000Z",
    } satisfies Job);

    await waitFor(() =>
      expect(mocks.assignJob).toHaveBeenCalledWith(
        { jobId: "job-created-1", employeeId: "linked-user-1" },
        expect.any(Object),
      ),
    );
  });

  it("supports Branch Job assignment with the existing Branch verification", async () => {
    mocks.employees = [makeEmployee("employee-branch", "branch-user")];
    renderForm();

    fireEvent.change(selectForLabel("Job target"), {
      target: { value: "BRANCH" },
    });
    fireEvent.change(selectForLabel("Branch"), {
      target: { value: unmappedBranch._id },
    });
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Inspect branch entrance" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Assign employee now" }));
    fireEvent.change(selectForLabel("Employee"), {
      target: { value: "branch-user" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => expect(mocks.createJob).toHaveBeenCalledOnce());
    const payload = mocks.createJob.mock.calls[0][0];
    expect(payload.targetType).toBe("BRANCH");
    expect(payload.branchId).toBe(unmappedBranch._id);
  });

  it("keeps complaint prefill and assignment in the same Job payload", async () => {
    const atmId = "64b000000000000000000001";
    const complaintId = "64b000000000000000000003";
    mocks.employees = [makeEmployee("employee-complaint", "complaint-user")];
    mocks.atms = [
      makeATM(
        atmId,
        "ATM-001",
        { _id: "bank-1", bankName: "Bank One" },
        { _id: "region-1", name: "North" },
        { _id: "district-1", districtName: "Central" },
      ),
    ];
    mocks.apiGet.mockResolvedValue({
      data: {
        data: {
          complaints: [{
            _id: complaintId,
            complaintNumber: "C-001",
            title: "Keypad issue",
            status: "OPEN",
            targetType: "ATM",
            atmId,
          }],
        },
      },
    });
    renderForm({ initialAtmId: atmId, initialComplaintId: complaintId });

    await waitFor(() => expect(selectForLabel("Complaint").value).toBe(complaintId));
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Resolve keypad complaint" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Assign employee now" }));
    fireEvent.change(selectForLabel("Employee"), {
      target: { value: "complaint-user" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => expect(mocks.createJob).toHaveBeenCalledOnce());
    expect(mocks.createJob.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        targetType: "ATM",
        atmId,
        complaintId,
      }),
    );
  });

  it("retains the Job and provides retry when assignment fails", async () => {
    const atmId = "64b000000000000000000001";
    mocks.employees = [makeEmployee("employee-1", "linked-user-1")];
    mocks.atms = [
      makeATM(
        atmId,
        "ATM-001",
        { _id: "bank-1", bankName: "Bank One" },
        { _id: "region-1", name: "North" },
        { _id: "district-1", districtName: "Central" },
      ),
    ];
    mocks.getJobById.mockResolvedValue({
      _id: "job-created-1",
      jobId: "JOB-001",
      jobNumber: "JOB-001",
      title: "Replace keypad",
      workType: "repair",
      priority: "medium",
      status: "PENDING",
      assignedEmployeeId: null,
      createdAt: "2026-12-14T00:00:00.000Z",
    } satisfies Job);
    renderForm();

    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Replace keypad" },
    });
    fireEvent.change(selectForLabel("ATM"), { target: { value: atmId } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Assign employee now" }));
    fireEvent.change(selectForLabel("Employee"), {
      target: { value: "linked-user-1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    const createOptions = await waitFor(() => mocks.createJob.mock.calls[0]?.[1]).then(
      () => mocks.createJob.mock.calls[0][1],
    );
    createOptions.onSuccess({
      _id: "job-created-1",
      jobId: "JOB-001",
      jobNumber: "JOB-001",
      title: "Replace keypad",
      workType: "repair",
      priority: "medium",
      status: "PENDING",
      createdAt: "2026-12-14T00:00:00.000Z",
    } satisfies Job);

    const assignOptions = await waitFor(() => mocks.assignJob.mock.calls[0]?.[1]).then(
      () => mocks.assignJob.mock.calls[0][1],
    );
    assignOptions.onError(new Error("Assignment unavailable"));

    expect(
      await screen.findByText(/The Job was created, but assignment failed/i),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry Assignment" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Job Details" })).toBeTruthy();
  });

  it("retry uses the same Job ID and does not create another Job", async () => {
    const atmId = "64b000000000000000000001";
    mocks.employees = [makeEmployee("employee-1", "linked-user-1")];
    mocks.atms = [
      makeATM(
        atmId,
        "ATM-001",
        { _id: "bank-1", bankName: "Bank One" },
        { _id: "region-1", name: "North" },
        { _id: "district-1", districtName: "Central" },
      ),
    ];
    mocks.getJobById.mockResolvedValue({
      _id: "job-created-1",
      jobId: "JOB-001",
      jobNumber: "JOB-001",
      title: "Replace keypad",
      workType: "repair",
      priority: "medium",
      status: "PENDING",
      assignedEmployeeId: null,
      createdAt: "2026-12-14T00:00:00.000Z",
    } satisfies Job);
    renderForm();

    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Replace keypad" },
    });
    fireEvent.change(selectForLabel("ATM"), { target: { value: atmId } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Assign employee now" }));
    fireEvent.change(selectForLabel("Employee"), {
      target: { value: "linked-user-1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => expect(mocks.createJob).toHaveBeenCalledOnce());
    const createOptions = mocks.createJob.mock.calls[0][1];
    createOptions.onSuccess({
      _id: "job-created-1",
      jobId: "JOB-001",
      jobNumber: "JOB-001",
      title: "Replace keypad",
      workType: "repair",
      priority: "medium",
      status: "PENDING",
      createdAt: "2026-12-14T00:00:00.000Z",
    } satisfies Job);
    const assignOptions = mocks.assignJob.mock.calls[0][1];
    assignOptions.onError(new Error("Assignment unavailable"));
    await screen.findByRole("button", { name: "Retry Assignment" });

    fireEvent.click(screen.getByRole("button", { name: "Retry Assignment" }));

    await waitFor(() => expect(mocks.assignJob).toHaveBeenCalledTimes(2));
    expect(mocks.createJob).toHaveBeenCalledOnce();
    expect(mocks.assignJob.mock.calls[1][0]).toEqual({
      jobId: "job-created-1",
      employeeId: "linked-user-1",
    });
  });

  it("does not repeat assignment when a fetch confirms the employee was assigned already", async () => {
    const atmId = "64b000000000000000000001";
    mocks.employees = [makeEmployee("employee-1", "linked-user-1")];
    mocks.atms = [
      makeATM(
        atmId,
        "ATM-001",
        { _id: "bank-1", bankName: "Bank One" },
        { _id: "region-1", name: "North" },
        { _id: "district-1", districtName: "Central" },
      ),
    ];
    const onCreated = vi.fn();
    mocks.getJobById.mockResolvedValue({
      _id: "job-created-1",
      jobId: "JOB-001",
      jobNumber: "JOB-001",
      title: "Replace keypad",
      workType: "repair",
      priority: "medium",
      status: "ASSIGNED",
      assignedEmployeeId: "linked-user-1",
      createdAt: "2026-12-14T00:00:00.000Z",
    } satisfies Job);
    renderForm({}, onCreated);

    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Replace keypad" },
    });
    fireEvent.change(selectForLabel("ATM"), { target: { value: atmId } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Assign employee now" }));
    fireEvent.change(selectForLabel("Employee"), {
      target: { value: "linked-user-1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() => expect(mocks.createJob).toHaveBeenCalledOnce());
    const createOptions = mocks.createJob.mock.calls[0][1];
    createOptions.onSuccess({
      _id: "job-created-1",
      jobId: "JOB-001",
      jobNumber: "JOB-001",
      title: "Replace keypad",
      workType: "repair",
      priority: "medium",
      status: "PENDING",
      createdAt: "2026-12-14T00:00:00.000Z",
    } satisfies Job);
    mocks.assignJob.mock.calls[0][1].onError(new Error("Response lost"));

    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
    expect(mocks.assignJob).toHaveBeenCalledOnce();
  });
});

describe("Create job ATM geographic filters", () => {
  it("filters ATM choices through bank, region, and district and resets dependent filters", () => {
    mocks.atms = [
      makeATM(
        "atm-1",
        "ATM-001",
        { _id: "bank-1", bankName: "Bank One" },
        { _id: "region-1", name: "North" },
        { _id: "district-1", districtName: "Central" },
      ),
      makeATM(
        "atm-2",
        "ATM-002",
        { _id: "bank-1", bankName: "Bank One" },
        { _id: "region-2", name: "South" },
        { _id: "district-2", districtName: "Coastal" },
      ),
      makeATM(
        "atm-3",
        "ATM-003",
        { _id: "bank-2", bankName: "Bank Two" },
        { _id: "region-3", name: "East" },
        { _id: "district-3", districtName: "Hill" },
      ),
    ];
    renderForm();

    const bankSelect = selectForLabel("Bank filter");
    const regionSelect = selectForLabel("Region filter");
    const districtSelect = selectForLabel("District filter");
    const atmSelect = selectForLabel("ATM");

    fireEvent.change(bankSelect, { target: { value: "bank-1" } });
    expect(optionValues(atmSelect)).toEqual(["atm-1", "atm-2"]);
    expect(optionValues(regionSelect)).toContain("region-2");

    fireEvent.change(regionSelect, { target: { value: "region-2" } });
    expect(optionValues(districtSelect)).toEqual([
      "__all__",
      "district-2",
    ]);
    expect(optionValues(atmSelect)).toEqual(["atm-2"]);

    fireEvent.change(districtSelect, { target: { value: "district-2" } });
    expect(optionValues(atmSelect)).toEqual(["atm-2"]);

    fireEvent.change(bankSelect, { target: { value: "__all__" } });
    expect(regionSelect.value).toBe("__all__");
    expect(districtSelect.value).toBe("__all__");
    expect(optionValues(atmSelect)).toEqual(["atm-1", "atm-2", "atm-3"]);
  });
});
