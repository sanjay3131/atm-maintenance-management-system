import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { Branch } from "../src/features/branches/types/branch.types";
import BranchesPage from "../src/pages/admin/BranchesPage";
import BranchFormDialog from "../src/features/branches/components/BranchFormDialog";

const mocks = vi.hoisted(() => ({
  useBranches: vi.fn(),
  useCreateBranch: vi.fn(),
  useUpdateBranch: vi.fn(),
  useUpdateBranchStatus: vi.fn(),
  useDeleteBranch: vi.fn(),
  useBanks: vi.fn(),
  useRegionsByBank: vi.fn(),
  useDistricts: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  updateStatus: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@/features/branches/hooks/useBranches", () => ({
  useBranches: mocks.useBranches,
  useCreateBranch: mocks.useCreateBranch,
  useUpdateBranch: mocks.useUpdateBranch,
  useUpdateBranchStatus: mocks.useUpdateBranchStatus,
  useDeleteBranch: mocks.useDeleteBranch,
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

vi.mock("@/components/ui/select", async () => {
  const React = await import("react");
  function collectItems(children: React.ReactNode): React.ReactNode[] {
    return React.Children.toArray(children).flatMap((child) => {
      if (!React.isValidElement<{ children?: React.ReactNode }>(child)) return [];
      if (child.type === SelectItem) {
        return [
          React.createElement(
            "option",
            { key: String(child.props.value), value: child.props.value },
            child.props.children,
          ),
        ];
      }
      return collectItems(child.props.children);
    });
  }
  function findTrigger(children: React.ReactNode): Record<string, unknown> {
    for (const child of React.Children.toArray(children)) {
      if (!React.isValidElement<{ children?: React.ReactNode }>(child)) continue;
      if (child.type === SelectTrigger) return child.props;
      const nested = findTrigger(child.props.children);
      if (Object.keys(nested).length) return nested;
    }
    return {};
  }
  function Select({
    value,
    onValueChange,
    disabled,
    children,
  }: {
    value?: string;
    onValueChange?: (value: string) => void;
    disabled?: boolean;
    children: React.ReactNode;
  }) {
    const trigger = findTrigger(children);
    return React.createElement(
      "select",
      {
        "aria-labelledby": trigger["aria-labelledby"],
        disabled,
        value: value ?? "",
        onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
          onValueChange?.(event.target.value),
      },
      collectItems(children),
    );
  }
  function SelectItem() {
    return null;
  }
  function SelectTrigger() {
    return null;
  }
  function SelectPart({ children }: { children?: React.ReactNode }) {
    return React.createElement(React.Fragment, null, children);
  }
  return {
    Select,
    SelectContent: SelectPart,
    SelectItem,
    SelectTrigger,
    SelectValue: SelectPart,
  };
});

const bank = {
  _id: "64b000000000000000000001",
  bankName: "Example Bank",
  bankCode: "EX",
  isActive: true,
};
const region = {
  _id: "64b000000000000000000002",
  name: "Central",
  isActive: true,
};
const district = {
  _id: "64b000000000000000000003",
  districtName: "North",
  pinCode: "123456",
  state: "Example State",
  isActive: true,
};

const branch: Branch = {
  _id: "64b000000000000000000004",
  branchCode: "BR-001",
  branchName: "Central Branch",
  bankId: bank,
  regionId: region,
  districtId: district,
  geographyStatus: "MAPPED",
  address: "10 Main Road",
  city: "Example City",
  locationConfigured: false,
  isActive: true,
  isDeleted: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.useBranches.mockReturnValue({
    data: {
      branches: [branch],
      pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn().mockResolvedValue({
      data: { pagination: { totalPages: 1 } },
    }),
  });
  mocks.useBanks.mockReturnValue({
    data: [bank],
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  });
  mocks.useRegionsByBank.mockReturnValue({
    data: [region],
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  });
  mocks.useDistricts.mockReturnValue({
    data: [district],
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  });
  mocks.create.mockResolvedValue(branch);
  mocks.update.mockResolvedValue(branch);
  mocks.updateStatus.mockResolvedValue(branch);
  mocks.remove.mockResolvedValue(branch);
  mocks.useCreateBranch.mockReturnValue({ mutateAsync: mocks.create, isPending: false });
  mocks.useUpdateBranch.mockReturnValue({ mutateAsync: mocks.update, isPending: false });
  mocks.useUpdateBranchStatus.mockReturnValue({
    mutateAsync: mocks.updateStatus,
    isPending: false,
  });
  mocks.useDeleteBranch.mockReturnValue({ mutateAsync: mocks.remove, isPending: false });
});

describe("Branches administration", () => {
  it("renders the branch registry and filters the list by search", async () => {
    render(<BranchesPage />);
    expect(screen.getByText("Central Branch")).toBeTruthy();
    expect(screen.getByText("BR-001")).toBeTruthy();

    fireEvent.change(screen.getByRole("searchbox", { name: "Search branches" }), {
      target: { value: "BR-001" },
    });
    await waitFor(
      () =>
        expect(mocks.useBranches).toHaveBeenLastCalledWith(
          expect.objectContaining({ search: "BR-001" }),
        ),
      { timeout: 1000 },
    );
  });

  it("applies dependent bank, region, and district filters", () => {
    render(<BranchesPage />);
    fireEvent.change(screen.getByLabelText("Bank"), {
      target: { value: bank._id },
    });
    fireEvent.change(screen.getByLabelText("Region"), {
      target: { value: region._id },
    });
    fireEvent.change(screen.getByLabelText("District"), {
      target: { value: district._id },
    });

    expect(mocks.useBranches).toHaveBeenLastCalledWith(
      expect.objectContaining({
        bankId: bank._id,
        regionId: region._id,
        districtId: district._id,
      }),
    );
  });

  it("clears dependent geography selections when a parent changes", () => {
    const secondBank = { ...bank, _id: "64b000000000000000000011" };
    const secondRegion = { ...region, _id: "64b000000000000000000012" };
    mocks.useBanks.mockReturnValue({
      data: [bank, secondBank],
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    });
    mocks.useRegionsByBank.mockReturnValue({
      data: [region, secondRegion],
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    });
    mocks.useDistricts.mockReturnValue({
      data: [district],
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    });

    render(
      <BranchFormDialog open branch={null} onOpenChange={vi.fn()} />,
    );
    fireEvent.change(screen.getByLabelText("Bank *"), {
      target: { value: bank._id },
    });
    fireEvent.change(screen.getByLabelText("Region"), {
      target: { value: region._id },
    });
    fireEvent.change(screen.getByLabelText("District"), {
      target: { value: district._id },
    });
    fireEvent.change(screen.getByLabelText("Bank *"), {
      target: { value: secondBank._id },
    });
    expect(screen.getByLabelText("Region")).toHaveProperty(
      "value",
      "unmapped",
    );
    expect(screen.getByLabelText("District")).toHaveProperty(
      "value",
      "unmapped",
    );

    fireEvent.change(screen.getByLabelText("Region"), {
      target: { value: region._id },
    });
    fireEvent.change(screen.getByLabelText("District"), {
      target: { value: district._id },
    });
    fireEvent.change(screen.getByLabelText("Region"), {
      target: { value: secondRegion._id },
    });
    expect(screen.getByLabelText("District")).toHaveProperty(
      "value",
      "unmapped",
    );
  });

  it("confirms soft deletion before sending the delete request", async () => {
    render(<BranchesPage />);
    fireEvent.click(screen.getByRole("button", { name: "Delete BR-001" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/will be soft deleted/)).toBeTruthy();
    expect(mocks.remove).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete branch" }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith(branch._id));
  });

  it("asks for confirmation before changing Branch status", async () => {
    render(<BranchesPage />);
    fireEvent.click(
      screen.getByRole("button", { name: "Deactivate BR-001" }),
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/Central Branch \(BR-001\)/)).toBeTruthy();
    expect(within(dialog).getByText(/will be inactive/)).toBeTruthy();
    expect(mocks.updateStatus).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mocks.updateStatus).not.toHaveBeenCalled();
  });

  it("changes Branch status only after confirmation", async () => {
    render(<BranchesPage />);
    fireEvent.click(
      screen.getByRole("button", { name: "Deactivate BR-001" }),
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Confirm",
      }),
    );
    await waitFor(() =>
      expect(mocks.updateStatus).toHaveBeenCalledWith({
        id: branch._id,
        isActive: false,
      }),
    );
  });

  it("moves to the last valid page when a status change empties the current page", async () => {
    let statusChanged = false;
    const refetchBranches = vi.fn().mockResolvedValue({
      data: { pagination: { totalPages: 0 } },
    });
    mocks.useBranches.mockImplementation((params) => ({
      data: {
        branches: statusChanged ? [] : [branch],
        pagination: {
          page: params.page,
          limit: 10,
          total: statusChanged ? 0 : 11,
          totalPages: statusChanged ? 0 : 2,
        },
      },
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: refetchBranches,
    }));
    mocks.updateStatus.mockImplementation(async () => {
      statusChanged = true;
      return branch;
    });

    render(<BranchesPage />);
    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "active" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("Page 2 of 2")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Deactivate BR-001" }),
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Confirm",
      }),
    );

    await waitFor(() =>
      expect(mocks.updateStatus).toHaveBeenCalledWith({
        id: branch._id,
        isActive: false,
      }),
    );
    expect(refetchBranches).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(mocks.useBranches).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, isActive: true }),
      ),
    );
    expect(screen.getByText("Page 1 of 1")).toBeTruthy();
    expect(screen.getByText("No branches match these filters.")).toBeTruthy();
    expect(screen.queryByText("Page 2 of 1")).toBeNull();
  });

  it("shows retryable Branch form lookup errors", async () => {
    const refetchBanks = vi.fn();
    const refetchRegions = vi.fn();
    const refetchDistricts = vi.fn();
    mocks.useBanks.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      refetch: refetchBanks,
    });
    mocks.useRegionsByBank.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      refetch: refetchRegions,
    });
    mocks.useDistricts.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      refetch: refetchDistricts,
    });

    render(
      <BranchFormDialog open branch={branch} onOpenChange={vi.fn()} />,
    );

    expect(await screen.findByText("Banks could not be loaded.")).toBeTruthy();
    expect(screen.getByText("Regions could not be loaded.")).toBeTruthy();
    expect(screen.getByText("Districts could not be loaded.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry banks" }));
    fireEvent.click(screen.getByRole("button", { name: "Retry regions" }));
    fireEvent.click(screen.getByRole("button", { name: "Retry districts" }));
    expect(refetchBanks).toHaveBeenCalledOnce();
    expect(refetchRegions).toHaveBeenCalledOnce();
    expect(refetchDistricts).toHaveBeenCalledOnce();
  });

  it("distinguishes empty Branch form geography lookups from failures", () => {
    mocks.useBanks.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    });
    mocks.useRegionsByBank.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    });
    mocks.useDistricts.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    });

    render(
      <BranchFormDialog open branch={branch} onOpenChange={vi.fn()} />,
    );

    expect(screen.getByText("No banks are available.")).toBeTruthy();
    expect(screen.getByText("No regions are available for this bank.")).toBeTruthy();
    expect(screen.getByText("No districts are available for this region.")).toBeTruthy();
    expect(screen.queryByText("Banks could not be loaded.")).toBeNull();
  });

  it("shows a retryable error when the Branch list Bank filter lookup fails", () => {
    const refetchBanks = vi.fn();
    mocks.useBanks.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      isFetching: false,
      refetch: refetchBanks,
    });

    render(<BranchesPage />);

    expect(screen.getByText("Banks could not be loaded.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry banks" }));
    expect(refetchBanks).toHaveBeenCalledOnce();
  });

  it("validates and submits a branch using the selected geography chain", async () => {
    render(
      <BranchFormDialog open branch={null} onOpenChange={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Create branch" }));
    expect(await screen.findByText("Branch code is required")).toBeTruthy();
    expect(screen.getByText("Bank is required")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Branch code *"), {
      target: { value: " br-002 " },
    });
    fireEvent.change(screen.getByLabelText("Branch name *"), {
      target: { value: "West Branch" },
    });
    fireEvent.change(screen.getByLabelText("Bank *"), {
      target: { value: bank._id },
    });
    fireEvent.change(screen.getByLabelText("Region"), {
      target: { value: region._id },
    });
    fireEvent.change(screen.getByLabelText("District"), {
      target: { value: district._id },
    });
    fireEvent.change(screen.getByLabelText("City *"), {
      target: { value: "Example City" },
    });
    fireEvent.change(screen.getByLabelText("Address *"), {
      target: { value: "20 Main Road" },
    });
    fireEvent.change(screen.getByLabelText("Longitude"), {
      target: { value: "76.2" },
    });
    fireEvent.change(screen.getByLabelText("Latitude"), {
      target: { value: "10.1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create branch" }));

    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith({
        branchCode: "BR-002",
        branchName: "West Branch",
        bankId: bank._id,
        regionId: region._id,
        districtId: district._id,
        address: "20 Main Road",
        city: "Example City",
        location: {
          type: "Point",
          coordinates: [76.2, 10.1],
        },
      }),
    );
  });
});
