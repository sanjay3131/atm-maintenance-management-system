import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import ATMLocationRequestDetailsPage from "../src/pages/admin/ATMLocationRequestDetailsPage";

const mocks = vi.hoisted(() => ({
  approve: vi.fn(),
  auth: vi.fn(),
  branch: vi.fn(),
  atm: vi.fn(),
  refetch: vi.fn(),
  reject: vi.fn(),
  request: vi.fn(),
}));

vi.mock("@/features/atms/hooks/useATMLocationRequests", () => ({
  useApproveATMLocationRequest: () => ({
    isPending: false,
    mutateAsync: mocks.approve,
  }),
  useATMLocationRequest: mocks.request,
  useRejectATMLocationRequest: () => ({
    isPending: false,
    mutateAsync: mocks.reject,
  }),
}));

vi.mock("@/features/atms/hooks/useATM", () => ({
  useATM: mocks.atm,
}));

vi.mock("@/features/branches/hooks/useBranches", () => ({
  useBranch: mocks.branch,
}));

vi.mock("@/features/auth/auth-context", () => ({
  useAuth: mocks.auth,
}));

const requestId = "64b000000000000000000501";
const branchId = "64b000000000000000000502";

const makeRequest = (updates = {}) => ({
  _id: requestId,
  targetType: "BRANCH",
  branchId: {
    _id: branchId,
    branchCode: "BR-501",
    branchName: "Test Branch",
    address: "1 Test Road",
    city: "Test City",
    locationConfigured: false,
    location: undefined,
  },
  atmId: null,
  requestType: "INITIAL_CONFIGURATION",
  requestedBy: { firstName: "Employee", lastName: "One" },
  requesterRole: "employee",
  requesterEmployeeId: { employeeCode: "EMP-501" },
  jobId: { jobId: "JOB-501" },
  locationTaskId: null,
  amcId: null,
  proposedLatitude: 12.5,
  proposedLongitude: 77.6,
  accuracy: 8,
  inputSource: "GPS",
  submittedAt: new Date().toISOString(),
  officialLocationSnapshot: {
    locationConfigured: false,
    coordinates: null,
    locationCapturedAt: null,
    locationCapturedBy: null,
  },
  status: "PENDING",
  reviewedBy: null,
  reviewedAt: null,
  rejectionReason: null,
  ...updates,
});

function renderDetailsPage() {
  return render(
    <MemoryRouter initialEntries={[`/admin/location-requests/${requestId}`]}>
      <Routes>
        <Route
          path="/admin/location-requests/:requestId"
          element={<ATMLocationRequestDetailsPage />}
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Branch location request rejection dialog", () => {
  beforeEach(() => {
    const request = makeRequest();
    vi.clearAllMocks();
    mocks.auth.mockReturnValue({ user: { userType: "admin" } });
    mocks.request.mockReturnValue({
      data: request,
      isLoading: false,
      isError: false,
      error: null,
      refetch: mocks.refetch,
    });
    mocks.branch.mockReturnValue({
      data: request.branchId,
      isLoading: false,
      isError: false,
    });
    mocks.atm.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
    });
    mocks.reject.mockResolvedValue({
      ...request,
      status: "REJECTED",
      rejectionReason: "Please verify the GPS capture",
    });
    mocks.refetch.mockResolvedValue({
      data: {
        ...request,
        status: "REJECTED",
        rejectionReason: "Please verify the GPS capture",
      },
      isError: false,
    });
  });

  afterEach(cleanup);

  it("opens the dialog and submits exactly one rejection with its reason", async () => {
    const user = userEvent.setup();
    renderDetailsPage();

    await user.click(screen.getByRole("button", { name: "Reject request" }));
    const dialog = await screen.findByRole("dialog");
    const reasonInput = within(dialog).getByRole("textbox", {
      name: "Rejection reason",
    });
    await user.type(reasonInput, "Please verify the GPS capture");
    await user.click(
      within(dialog).getByRole("button", { name: "Confirm rejection" }),
    );

    await waitFor(() => {
      expect(mocks.reject).toHaveBeenCalledTimes(1);
    });
    expect(mocks.reject).toHaveBeenCalledWith({
      requestId,
      reason: "Please verify the GPS capture",
    });
    expect(await screen.findByRole("status")).toBeTruthy();
    expect(mocks.refetch).toHaveBeenCalledTimes(1);
  });

  it("shows missing-reason feedback in the open dialog without submitting", async () => {
    const user = userEvent.setup();
    renderDetailsPage();

    await user.click(screen.getByRole("button", { name: "Reject request" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Confirm rejection" }),
    );

    expect(await within(dialog).findByRole("alert")).toBeTruthy();
    expect(mocks.reject).not.toHaveBeenCalled();
  });
});
