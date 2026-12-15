import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useState,
} from "react";
import ComplaintTargetPicker from "../src/features/complaints/components/ComplaintTargetPicker";
import type { ATM } from "../src/features/atms/types/atm.types";
import type { Branch } from "../src/features/branches/types/branch.types";

const mocks = vi.hoisted(() => ({
  useScopedATMs: vi.fn(),
  useBranches: vi.fn(),
  useBanks: vi.fn(),
  useRegionsByBank: vi.fn(),
  useDistricts: vi.fn(),
  refetchATMs: vi.fn(),
  refetchBranches: vi.fn(),
}));

vi.mock("@/features/atms/hooks/useScopedATMs", () => ({
  useScopedATMs: (params: unknown, enabled: boolean) =>
    mocks.useScopedATMs(params, enabled),
}));

vi.mock("@/features/branches/hooks/useBranches", () => ({
  useBranches: (params: unknown, options: unknown) =>
    mocks.useBranches(params, options),
}));

vi.mock("@/features/banks/hooks/useBanks", () => ({
  useBanks: () => mocks.useBanks(),
}));

vi.mock("@/features/users/hooks/useRegionsByBank", () => ({
  useRegionsByBank: (bankId: string, includeInactive: boolean) =>
    mocks.useRegionsByBank(bankId, includeInactive),
}));

vi.mock("@/features/users/hooks/useDistricts", () => ({
  useDistricts: (enabled: boolean, regionId?: string) =>
    mocks.useDistricts(enabled, regionId),
}));

vi.mock("@/components/ui/select", () => {
    const SelectValueContext = createContext({
      value: "",
      onValueChange: (_value: string) => {},
    });

    function SelectTriggerMock({
      id,
      children,
    }: {
      id?: string;
      children: React.ReactNode;
    }) {
      return (
        <button id={id} type="button">
          {children}
        </button>
      );
    }

    function SelectContentMock({ children }: { children: React.ReactNode }) {
      return <>{children}</>;
    }

    function SelectItemMock({
      value,
      children,
    }: {
      value: string;
      children: React.ReactNode;
    }) {
      return <option value={value}>{children}</option>;
    }

    function SelectValueMock({
      children,
      placeholder,
    }: {
      children?: React.ReactNode;
      placeholder?: string;
    }) {
      const { value } = useContext(SelectValueContext);
      return <span>{children ?? (value === "__all__" ? placeholder : value)}</span>;
    }

    function SelectMock({
      value,
      onValueChange,
      children,
      disabled,
    }: {
      value: string;
      onValueChange: (value: string) => void;
      children: React.ReactNode;
      disabled?: boolean;
    }) {
      const childElements = Children.toArray(children);
      const trigger = childElements.find(
        (child) =>
          isValidElement(child) && child.type === SelectTriggerMock,
      );
      const content = childElements.filter(
        (child) =>
          isValidElement(child) && child.type === SelectContentMock,
      );

      return (
        <SelectValueContext.Provider value={{ value, onValueChange }}>
          <div>
            {trigger}
            <select
              value={value}
              disabled={disabled}
              onChange={(event) => onValueChange(event.target.value)}
            >
              {content}
            </select>
          </div>
        </SelectValueContext.Provider>
      );
    }

    return {
      Select: SelectMock,
      SelectContent: SelectContentMock,
      SelectItem: SelectItemMock,
      SelectTrigger: SelectTriggerMock,
      SelectValue: SelectValueMock,
    };
});

const atm: ATM = {
  _id: "64b000000000000000000001",
  atmId: "ATM-001",
  clientAtmId: "CLIENT-001",
  locationName: "Central Office",
  city: "Central City",
  address: "12 Main Road",
  installationType: "ONSITE",
  status: "ACTIVE",
  bankId: { _id: "bank-1", bankName: "Bank One" },
  districtId: { _id: "district-1", districtName: "Central District" },
  regionId: { _id: "region-1", name: "Central Region" },
  assignedEmployeeId: [],
};

const branch: Branch = {
  _id: "64b000000000000000000002",
  branchCode: "BR-001",
  branchName: "Central Branch",
  bankId: {
    _id: "bank-1",
    bankName: "Bank One",
    bankCode: "B1",
    isActive: true,
  },
  regionId: { _id: "region-1", name: "Central Region", isActive: true },
  districtId: {
    _id: "district-1",
    districtName: "Central District",
    pinCode: "100001",
    state: "Central State",
    isActive: true,
  },
  geographyStatus: "MAPPED",
  address: "14 Main Road",
  city: "Central City",
  locationConfigured: false,
  isActive: true,
  isDeleted: false,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
};

function defaultATMQuery(atms: ATM[] = [atm], page = 1, total = atms.length) {
  return {
    data: {
      atms,
      pagination: {
        page,
        limit: 10,
        total,
        totalPages: Math.max(Math.ceil(total / 10), 1),
      },
      summary: {
        total,
        statusCounts: {},
        linkedCustomers: 0,
        linkedEmployees: 0,
      },
    },
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: mocks.refetchATMs,
  };
}

function defaultBranchQuery(
  branches: Branch[] = [branch],
  page = 1,
  total = branches.length,
) {
  return {
    data: {
      branches,
      pagination: {
        page,
        limit: 10,
        total,
        totalPages: Math.max(Math.ceil(total / 10), 1),
      },
    },
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: mocks.refetchBranches,
  };
}

function PickerHarness({ targetType = "ATM" }: { targetType?: "ATM" | "BRANCH" }) {
  const [selectedATM, setSelectedATM] = useState<ATM | null>(null);
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);

  return (
    <>
      <ComplaintTargetPicker
        targetType={targetType}
        selectedATM={selectedATM}
        selectedBranch={selectedBranch}
        onATMChange={setSelectedATM}
        onBranchChange={setSelectedBranch}
      />
      <output data-testid="selected-atm">{selectedATM?._id ?? ""}</output>
      <output data-testid="selected-branch">{selectedBranch?._id ?? ""}</output>
    </>
  );
}

function getFilter(label: string): HTMLSelectElement {
  const labelElement = screen.getByText(label, { exact: true });
  const select = labelElement.parentElement?.querySelector("select");
  if (!(select instanceof HTMLSelectElement)) {
    throw new Error(`Could not find filter select for ${label}`);
  }
  return select;
}

function getFilterTriggerLabel(label: string): string {
  const labelElement = screen.getByText(label, { exact: true });
  const trigger = labelElement.parentElement?.querySelector("button");
  if (!(trigger instanceof HTMLButtonElement)) {
    throw new Error(`Could not find trigger for ${label}`);
  }
  return trigger.textContent?.trim() ?? "";
}

function setFilter(label: string, value: string) {
  fireEvent.change(getFilter(label), { target: { value } });
}

function latestATMParams() {
  return mocks.useScopedATMs.mock.calls.at(-1)?.[0] as Record<string, unknown>;
}

function latestBranchParams() {
  return mocks.useBranches.mock.calls.at(-1)?.[0] as Record<string, unknown>;
}

beforeEach(() => {
  mocks.refetchATMs.mockReset();
  mocks.refetchBranches.mockReset();
  mocks.useScopedATMs.mockReset();
  mocks.useBranches.mockReset();
  mocks.useBanks.mockReset();
  mocks.useRegionsByBank.mockReset();
  mocks.useDistricts.mockReset();

  mocks.useScopedATMs.mockReturnValue(defaultATMQuery());
  mocks.useBranches.mockReturnValue(defaultBranchQuery());
  mocks.useBanks.mockReturnValue({
    data: [
      {
        _id: "bank-1",
        bankName: "Bank One",
        bankCode: "B1",
        isActive: true,
      },
      {
        _id: "bank-2",
        bankName: "Bank Two",
        bankCode: "B2",
        isActive: true,
      },
    ],
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  });
  mocks.useRegionsByBank.mockReturnValue({
    data: [
      { _id: "region-1", name: "Central Region", isActive: true },
      { _id: "region-2", name: "Coastal Region", isActive: true },
    ],
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  });
  mocks.useDistricts.mockReturnValue({
    data: [
      {
        _id: "district-1",
        districtName: "Central District",
        pinCode: "100001",
        state: "Central State",
        isActive: true,
      },
      {
        _id: "district-2",
        districtName: "Harbour District",
        pinCode: "200002",
        state: "Coastal State",
        isActive: true,
      },
    ],
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
});

describe("ComplaintTargetPicker", () => {
  it.each(["ATM-001", "CLIENT-001", "Central Office"])(
    "forwards ATM search terms for matching by %s",
    async (search) => {
      render(<PickerHarness />);
      const input = screen.getByRole("combobox", { name: "ATM" });
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: search } });

      await waitFor(() => {
        expect(latestATMParams()).toMatchObject({
          search,
          assignmentStatus: "all",
          page: 1,
          limit: 10,
        });
      });
    },
  );

  it("combines ATM search and all geography filters in the scoped query", async () => {
    render(<PickerHarness />);
    const input = screen.getByRole("combobox", { name: "ATM" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "CLIENT-001" } });
    setFilter("Bank", "bank-1");
    setFilter("Region", "region-1");
    setFilter("District", "district-1");

    await waitFor(() => {
      expect(latestATMParams()).toMatchObject({
        search: "CLIENT-001",
        bankId: "bank-1",
        regionId: "region-1",
        districtId: "district-1",
      });
    });
  });

  it("shows selected geography labels and retains them during option refetches", async () => {
    const { rerender } = render(<PickerHarness />);
    setFilter("Bank", "bank-1");
    setFilter("Region", "region-1");
    setFilter("District", "district-1");

    await waitFor(() => {
      expect(getFilterTriggerLabel("Bank")).toBe("Bank One (B1)");
      expect(getFilterTriggerLabel("Region")).toBe("Central Region");
      expect(getFilterTriggerLabel("District")).toBe(
        "Central District · 100001",
      );
    });
    expect(getFilter("Bank").value).toBe("bank-1");
    expect(getFilter("Region").value).toBe("region-1");
    expect(getFilter("District").value).toBe("district-1");
    expect(latestATMParams()).toMatchObject({
      bankId: "bank-1",
      regionId: "region-1",
      districtId: "district-1",
    });

    mocks.useBanks.mockReturnValue({
      data: [],
      isLoading: true,
      isFetching: true,
      isError: false,
      refetch: vi.fn(),
    });
    mocks.useRegionsByBank.mockReturnValue({
      data: [],
      isLoading: true,
      isFetching: true,
      isError: false,
      refetch: vi.fn(),
    });
    mocks.useDistricts.mockReturnValue({
      data: [],
      isLoading: true,
      isFetching: true,
      isError: false,
      refetch: vi.fn(),
    });
    rerender(<PickerHarness />);

    expect(getFilterTriggerLabel("Bank")).toBe("Bank One (B1)");
    expect(getFilterTriggerLabel("Region")).toBe("Central Region");
    expect(getFilterTriggerLabel("District")).toBe(
      "Central District · 100001",
    );
    expect(latestATMParams()).toMatchObject({
      bankId: "bank-1",
      regionId: "region-1",
      districtId: "district-1",
    });
  });

  it("resets dependent geography filters and page when a parent filter changes", async () => {
    mocks.useScopedATMs.mockImplementation((params: { page: number }) =>
      defaultATMQuery([atm], params.page, 25),
    );
    render(<PickerHarness />);
    fireEvent.focus(screen.getByRole("combobox", { name: "ATM" }));
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    await waitFor(() => expect(latestATMParams().page).toBe(2));

    setFilter("Bank", "bank-1");
    setFilter("Region", "region-1");
    setFilter("District", "district-1");
    setFilter("Region", "region-2");

    expect(getFilter("District").value).toBe("__all__");
    await waitFor(() => {
      expect(latestATMParams()).toMatchObject({
        bankId: "bank-1",
        regionId: "region-2",
        districtId: undefined,
      });
    });

    setFilter("District", "district-2");
    setFilter("Bank", "bank-2");

    expect(getFilter("Region").value).toBe("__all__");
    expect(getFilter("District").value).toBe("__all__");
    await waitFor(() => {
      expect(latestATMParams()).toMatchObject({
        bankId: "bank-2",
        regionId: undefined,
        districtId: undefined,
        page: 1,
      });
    });
  });

  it("forwards Branch search together with geography filters", async () => {
    render(<PickerHarness targetType="BRANCH" />);
    const input = screen.getByRole("combobox", { name: "Branch" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "BR-001" } });
    setFilter("Bank", "bank-1");
    setFilter("Region", "region-1");
    setFilter("District", "district-1");

    await waitFor(() => {
      expect(latestBranchParams()).toMatchObject({
        search: "BR-001",
        bankId: "bank-1",
        regionId: "region-1",
        districtId: "district-1",
        isActive: true,
        page: 1,
        limit: 10,
      });
    });
    expect(
      await screen.findByRole("option", { name: /BR-001 · Central Branch/ }),
    ).toBeTruthy();
  });

  it("searches Branches by name as well as code", async () => {
    render(<PickerHarness targetType="BRANCH" />);
    const input = screen.getByRole("combobox", { name: "Branch" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Central Branch" } });

    await waitFor(() => {
      expect(latestBranchParams()).toMatchObject({
        search: "Central Branch",
        isActive: true,
        page: 1,
      });
    });
  });

  it("paginates Branch results and resets the page when search changes", async () => {
    mocks.useBranches.mockImplementation((params: { page: number }) =>
      defaultBranchQuery([branch], params.page, 25),
    );
    render(<PickerHarness targetType="BRANCH" />);
    const input = screen.getByRole("combobox", { name: "Branch" });
    fireEvent.focus(input);
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    await waitFor(() => expect(latestBranchParams().page).toBe(2));

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Central Branch" } });
    await waitFor(() => {
      expect(latestBranchParams()).toMatchObject({
        search: "Central Branch",
        page: 1,
      });
    });
  });

  it("preserves the selected ATM while search results change", async () => {
    mocks.useScopedATMs.mockImplementation((params: { search?: string }) =>
      defaultATMQuery(params.search ? [] : [atm]),
    );
    render(<PickerHarness />);
    const input = screen.getByRole("combobox", { name: "ATM" });
    fireEvent.focus(input);
    fireEvent.click(await screen.findByRole("option", { name: /CLIENT-001/ }));
    expect(screen.getByTestId("selected-atm").textContent).toBe(atm._id);
    expect((input as HTMLInputElement).value).toBe("CLIENT-001 · Central Office");

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "no matching ATM" } });
    expect(
      await screen.findByText(`Selected: CLIENT-001 · Central Office`),
    ).toBeTruthy();
    expect(await screen.findByText(/No ATMs match this search/)).toBeTruthy();
    expect(screen.getByTestId("selected-atm").textContent).toBe(atm._id);
  });

  it("allows keyboard selection from the ATM results", async () => {
    render(<PickerHarness />);
    const input = screen.getByRole("combobox", { name: "ATM" });
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(screen.getByTestId("selected-atm").textContent).toBe(atm._id);
  });

  it("preserves the selected Branch when search results change", async () => {
    mocks.useBranches.mockImplementation((params: { search?: string }) =>
      defaultBranchQuery(params.search ? [] : [branch]),
    );
    render(<PickerHarness targetType="BRANCH" />);
    const input = screen.getByRole("combobox", { name: "Branch" });
    fireEvent.focus(input);
    fireEvent.click(await screen.findByRole("option", { name: /BR-001/ }));
    expect(screen.getByTestId("selected-branch").textContent).toBe(branch._id);

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "no matching branch" } });
    expect(
      await screen.findByText("Selected: BR-001 · Central Branch"),
    ).toBeTruthy();
    expect(
      await screen.findByText(/No active Branches match this search/),
    ).toBeTruthy();
    expect(screen.getByTestId("selected-branch").textContent).toBe(branch._id);
  });

  it("shows loading, empty, and retryable error states", async () => {
    mocks.useScopedATMs.mockReturnValue({
      ...defaultATMQuery([]),
      isLoading: true,
    });
    const loading = render(<PickerHarness />);
    fireEvent.focus(screen.getByRole("combobox", { name: "ATM" }));
    expect(await screen.findByText(/Loading atm options/)).toBeTruthy();
    loading.unmount();

    mocks.useScopedATMs.mockReturnValue(defaultATMQuery([]));
    const empty = render(<PickerHarness />);
    fireEvent.focus(screen.getByRole("combobox", { name: "ATM" }));
    expect(await screen.findByText("No ATMs are available.")).toBeTruthy();
    empty.unmount();

    mocks.useScopedATMs.mockReturnValue({
      ...defaultATMQuery([]),
      isError: true,
    });
    render(<PickerHarness />);
    fireEvent.focus(screen.getByRole("combobox", { name: "ATM" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    expect(mocks.refetchATMs).toHaveBeenCalledTimes(1);
  });
});
