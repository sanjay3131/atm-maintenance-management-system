import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type { Complaint } from "../src/features/complaints/types/complaint.types";
import ComplaintsPage from "../src/pages/admin/ComplaintsPage";

const mocks = vi.hoisted(() => ({
  useAdminComplaints: vi.fn(),
  useBranches: vi.fn(),
}));

vi.mock("@/features/complaints/components/CreateComplaintDialog", () => ({
  default: () => null,
}));

vi.mock("@/features/complaints/hooks/useAdminComplaints", () => ({
  useAdminComplaints: mocks.useAdminComplaints,
}));

vi.mock("@/features/atms/hooks/useATMs", () => ({
  useATMs: () => ({
    data: [
      {
        _id: "64b000000000000000000001",
        atmId: "ATM-001",
        clientAtmId: "CLIENT-ATM-001",
        locationName: "Central",
      },
    ],
    isLoading: false,
    isError: false,
  }),
}));

vi.mock("@/features/branches/hooks/useBranches", () => ({
  useBranches: mocks.useBranches,
}));

vi.mock("@/features/customers/hooks/useCustomers", () => ({
  useCustomers: () => ({
    data: [
      {
        _id: "64b000000000000000000004",
        customerName: "Example Customer",
      },
    ],
    isLoading: false,
    isError: false,
  }),
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    className: _className,
    variant: _variant,
    size: _size,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: string;
    size?: string;
  }) => <button {...props}>{children}</button>,
  buttonVariants: () => "",
}));

vi.mock("@/components/ui/card", () => ({
  Card: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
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
  ComplaintPriorityBadge: ({ priority }: { priority: string }) => (
    <span>{priority}</span>
  ),
  ComplaintStatusBadge: ({ status }: { status: string }) => (
    <span>{status}</span>
  ),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const atmId = "64b000000000000000000001";
const branchId = "64b000000000000000000002";
const customerId = "64b000000000000000000004";

const complaints: Complaint[] = [
  {
    _id: "64b000000000000000000011",
    complaintNumber: "CMP-ATM",
    targetType: "ATM",
    atmId: {
      _id: atmId,
      atmId: "ATM-001",
      clientAtmId: "CLIENT-ATM-001",
      locationName: "Central",
    },
    customerId: { _id: customerId, customerName: "Example Customer" },
    title: "ATM screen issue",
    status: "OPEN",
    priority: "HIGH",
  },
  {
    _id: "64b000000000000000000012",
    complaintNumber: "CMP-BR",
    targetType: "BRANCH",
    branchId: {
      _id: branchId,
      branchCode: "BR-001",
      branchName: "Central Branch",
    },
    branchSnapshot: {
      branchId,
      branchCode: "BR-001",
      branchName: "Central Branch",
      address: "Registered address",
      city: "Bengaluru",
      bankId: "64b000000000000000000003",
      bankName: "Example Bank",
      capturedAt: "2026-12-01T10:00:00.000Z",
    },
    title: "Branch power issue",
    status: "ASSIGNED",
    priority: "MEDIUM",
  },
  {
    _id: "64b000000000000000000013",
    complaintNumber: "CMP-LEGACY",
    atmId: {
      _id: "64b000000000000000000014",
      atmId: "ATM-LEGACY",
      clientAtmId: "CLIENT-LEGACY",
    },
    title: "Legacy ATM complaint",
    status: "OPEN",
    priority: "LOW",
  },
];

const response = {
  complaints,
  stats: {
    statusCounts: { OPEN: 2, ASSIGNED: 1 },
    priorityCounts: { LOW: 1, MEDIUM: 1, HIGH: 1 },
    today: 1,
    total: 3,
  },
  pagination: {
    page: 1,
    limit: 10,
    total: 3,
    totalPages: 1,
    hasNext: true,
    hasPrev: false,
  },
};

function renderPage() {
  render(
    <MemoryRouter initialEntries={["/admin/complaints"]}>
      <ComplaintsPage />
    </MemoryRouter>,
  );
}

function selectForLabel(label: string): HTMLSelectElement {
  const select = screen
    .getAllByText(label, { exact: true })
    .find((element) => element.tagName === "LABEL")
    ?.parentElement?.querySelector("select");
  if (!(select instanceof HTMLSelectElement)) {
    throw new Error(`Could not find select for ${label}`);
  }
  return select;
}

function latestFilters() {
  const calls = mocks.useAdminComplaints.mock.calls;
  return calls[calls.length - 1]?.[0] as Record<string, unknown> | undefined;
}

beforeEach(() => {
  mocks.useAdminComplaints.mockReset();
  mocks.useAdminComplaints.mockReturnValue({
    data: response,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  });
  mocks.useBranches.mockReset();
  mocks.useBranches.mockReturnValue({
    data: {
      branches: [
        {
          _id: branchId,
          branchCode: "BR-001",
          branchName: "Central Branch",
          isActive: true,
          isDeleted: false,
        },
      ],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    },
    isLoading: false,
    isError: false,
  });
});

afterEach(() => {
  cleanup();
});

describe("ComplaintsPage target-aware list", () => {
  it("filters by target type and the matching target ID", async () => {
    renderPage();

    expect(latestFilters()).not.toHaveProperty("targetType");
    fireEvent.change(selectForLabel("Target type"), {
      target: { value: "ATM" },
    });
    expect(await screen.findByText("All ATMs")).toBeTruthy();
    fireEvent.change(selectForLabel("ATM"), { target: { value: atmId } });

    await waitFor(() => {
      expect(latestFilters()).toMatchObject({
        targetType: "ATM",
        atmId,
        page: 1,
      });
    });
    expect(latestFilters()).not.toHaveProperty("branchId");

    fireEvent.change(selectForLabel("Target type"), {
      target: { value: "BRANCH" },
    });
    expect(await screen.findByText("All branches")).toBeTruthy();
    fireEvent.change(selectForLabel("Branch"), {
      target: { value: branchId },
    });

    await waitFor(() => {
      expect(latestFilters()).toMatchObject({
        targetType: "BRANCH",
        branchId,
        page: 1,
      });
    });
    expect(latestFilters()).not.toHaveProperty("atmId");
  });

  it("searches Branch filter options through the existing Branch API", async () => {
    renderPage();
    fireEvent.change(selectForLabel("Target type"), {
      target: { value: "BRANCH" },
    });

    fireEvent.change(screen.getByLabelText("Search branches"), {
      target: { value: "BR-001" },
    });

    await waitFor(
      () => {
        expect(mocks.useBranches).toHaveBeenLastCalledWith(
          expect.objectContaining({ search: "BR-001" }),
          { enabled: true },
        );
      },
      { timeout: 1000 },
    );
    expect(latestFilters()).toMatchObject({ targetType: "BRANCH" });
  });

  it("renders ATM, Branch, and legacy ATM rows with the correct target labels", () => {
    renderPage();

    const atmRow = screen.getByText("CMP-ATM").closest("tr");
    const branchRow = screen.getByText("CMP-BR").closest("tr");
    const legacyRow = screen.getByText("CMP-LEGACY").closest("tr");
    expect(atmRow).not.toBeNull();
    expect(branchRow).not.toBeNull();
    expect(legacyRow).not.toBeNull();
    expect(within(atmRow as HTMLTableRowElement).getByText("ATM")).toBeTruthy();
    expect(
      within(atmRow as HTMLTableRowElement).getByText("CLIENT-ATM-001"),
    ).toBeTruthy();
    expect(
      within(branchRow as HTMLTableRowElement).getByText("Branch"),
    ).toBeTruthy();
    expect(
      within(branchRow as HTMLTableRowElement).getByText(
        "BR-001 — Central Branch",
      ),
    ).toBeTruthy();
    expect(
      within(legacyRow as HTMLTableRowElement).getByText("ATM"),
    ).toBeTruthy();
    expect(
      within(legacyRow as HTMLTableRowElement).getByText("CLIENT-LEGACY"),
    ).toBeTruthy();
    expect(
      within(branchRow as HTMLTableRowElement).getByText("Not required"),
    ).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Target" })).toBeTruthy();
  });

  it("advertises and sends the existing server-side Branch search term", async () => {
    renderPage();

    const search = screen.getByLabelText("Search complaints");
    expect(search.getAttribute("placeholder")).toContain("ATM ID/client ID");
    expect(search.getAttribute("placeholder")).toContain("Branch code/name");

    fireEvent.change(search, { target: { value: "BR-001" } });
    await waitFor(
      () => {
        expect(latestFilters()).toMatchObject({ search: "BR-001", page: 1 });
      },
      { timeout: 1000 },
    );
  });

  it("resets pagination on filters and preserves clear, status, date, and page-size behavior", async () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(latestFilters()).toMatchObject({ page: 2 }));

    fireEvent.change(selectForLabel("Target type"), {
      target: { value: "ATM" },
    });
    await waitFor(() =>
      expect(latestFilters()).toMatchObject({ targetType: "ATM", page: 1 }),
    );

    fireEvent.change(selectForLabel("Status"), {
      target: { value: "OPEN" },
    });
    fireEvent.change(screen.getByLabelText("From date"), {
      target: { value: "2026-12-01" },
    });
    fireEvent.change(screen.getByLabelText("Search complaints"), {
      target: { value: "CMP-OPEN" },
    });
    await waitFor(() =>
      expect(latestFilters()).toMatchObject({
        targetType: "ATM",
        status: "OPEN",
        fromDate: expect.any(String),
        search: "CMP-OPEN",
        page: 1,
      }),
      { timeout: 1000 },
    );

    fireEvent.change(screen.getByLabelText("Rows"), {
      target: { value: "25" },
    });
    await waitFor(() =>
      expect(latestFilters()).toMatchObject({ limit: 25, page: 1 }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => {
      expect(latestFilters()).toMatchObject({ page: 1, limit: 25 });
      expect(latestFilters()).not.toHaveProperty("targetType");
      expect(latestFilters()).not.toHaveProperty("status");
      expect(latestFilters()).not.toHaveProperty("fromDate");
      expect(latestFilters()).not.toHaveProperty("search");
    });
  });
});
