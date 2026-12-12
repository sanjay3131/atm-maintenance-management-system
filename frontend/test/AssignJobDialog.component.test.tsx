import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { Employee } from "../src/services/employee.service";
import type { Job } from "../src/features/jobs/types/job.types";
import type { RecurringMaintenancePlan } from "../src/features/recurring-maintenance/types/recurring-maintenance.types";
import AssignJobDialog from "../src/features/jobs/components/AssignJobDialog";

const mocks = vi.hoisted(() => ({
  employeeQuery: {
    data: [] as Employee[],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    isFetching: false,
  },
  plansQuery: {
    data: [] as RecurringMaintenancePlan[],
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    isFetching: false,
  },
  useRecurringPlans: vi.fn(),
  useATMs: vi.fn(),
  assign: vi.fn(),
  reassign: vi.fn(),
}));

vi.mock("@/features/employees/hooks/useEmployees", () => ({
  useEmployees: () => mocks.employeeQuery,
}));

vi.mock("@/features/recurring-maintenance/hooks/useRecurringPlans", () => ({
  useRecurringPlans: mocks.useRecurringPlans,
}));

vi.mock("@/features/atms/hooks/useATMs", () => ({
  useATMs: mocks.useATMs,
}));

vi.mock("@/features/jobs/hooks/useAssignJob", () => ({
  useAssignJob: () => ({ mutate: mocks.assign, isPending: false }),
}));

vi.mock("@/features/jobs/hooks/useReassignJob", () => ({
  useReassignJob: () => ({ mutate: mocks.reassign, isPending: false }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
}));

vi.mock("@/components/ui/select", () => ({
  Select: ({
    value,
    onValueChange,
    disabled,
    children,
  }: {
    value?: string | null;
    onValueChange: (value: string | null) => void;
    disabled?: boolean;
    children: React.ReactNode;
  }) => (
    <select
      aria-label="Employee"
      value={value ?? ""}
      onChange={(event) => onValueChange(event.target.value)}
      disabled={disabled}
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

const makeEmployee = (
  id: string,
  userId: string,
  overrides: Partial<Employee> = {},
): Employee => ({
  _id: id,
  employeeCode: `E-${id}`,
  designation: "Technician",
  department: "Maintenance",
  joiningDate: "2025-01-01",
  employmentType: "full-time",
  status: "active",
  userId: {
    _id: userId,
    firstName: `Employee ${id}`,
    email: `${userId}@example.test`,
    userType: "employee",
    status: "active",
  },
  districtIds: [],
  assignedAtmIds: [],
  regionIds: [],
  createdAt: "2025-01-01T00:00:00.000Z",
  updatedAt: "2025-01-01T00:00:00.000Z",
  ...overrides,
});

const makeJob = (overrides: Partial<Job> = {}): Job => ({
  _id: "job-id",
  jobId: "JOB-001",
  title: "Repair service",
  targetType: "ATM",
  atmId: {
    _id: "atm-id",
    atmId: "ATM-001",
    locationName: "Other district ATM",
  },
  workType: "repair",
  priority: "medium",
  status: "PENDING",
  createdAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const makePlan = (
  assignedEmployeeId: RecurringMaintenancePlan["assignedEmployeeId"],
): RecurringMaintenancePlan => ({
  _id: "plan-id",
  atmId: "atm-id",
  assignedEmployeeId,
  maintenanceType: "DAILY_CLEANING",
  startDate: "2026-01-01",
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

function renderDialog(job: Job) {
  return render(<AssignJobDialog job={job} onClose={vi.fn()} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.employeeQuery.data = [];
  mocks.employeeQuery.isLoading = false;
  mocks.employeeQuery.isError = false;
  mocks.employeeQuery.isFetching = false;
  mocks.plansQuery.data = [];
  mocks.plansQuery.isLoading = false;
  mocks.plansQuery.isError = false;
  mocks.plansQuery.isFetching = false;
  mocks.useRecurringPlans.mockImplementation(
    () => mocks.plansQuery,
  );
});

afterEach(cleanup);

describe("AssignJobDialog employee eligibility", () => {
  it("offers an active employee without ATM membership or matching geography", () => {
    const employee = makeEmployee("employee-a", "user-a", {
      assignedAtmIds: ["another-atm"],
      districtIds: ["another-district"],
      regionIds: ["another-region"],
    });
    mocks.employeeQuery.data = [employee];

    renderDialog(
      makeJob({
        atmId: {
          _id: "atm-id",
          atmId: "ATM-001",
          locationName: "Other district ATM",
          assignedEmployeeId: ["different-employee"],
        },
      }),
    );

    expect(screen.getByRole("option", { name: /Employee employee-a/ })).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Assign job" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(mocks.useRecurringPlans).toHaveBeenCalledWith(false);
  });

  it("assigns an eligible employee to a Branch Job without an ATM", () => {
    mocks.employeeQuery.data = [makeEmployee("branch-employee", "branch-user")];
    renderDialog(
      makeJob({
        targetType: "BRANCH",
        atmId: undefined,
        branchId: {
          _id: "branch-id",
          branchCode: "BR-001",
          branchName: "Central Branch",
          address: "10 Main Road",
          city: "Example City",
        },
      }),
    );

    expect(screen.getByText("BR-001 · Central Branch")).toBeTruthy();
    expect(screen.getByText("10 Main Road · Example City")).toBeTruthy();
    expect(mocks.useATMs).not.toHaveBeenCalled();
    expect(
      (screen.getByRole("button", { name: "Assign job" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Assign job" }));

    expect(mocks.assign).toHaveBeenCalledWith(
      { jobId: "job-id", employeeId: "branch-user" },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
  });

  it("allows Branch Job reassignment to any eligible active Employee", () => {
    mocks.employeeQuery.data = [
      makeEmployee("current-employee", "current-user"),
      makeEmployee("branch-employee", "branch-user", {
        assignedAtmIds: ["unrelated-atm"],
        districtIds: ["unrelated-district"],
      }),
    ];

    renderDialog(
      makeJob({
        targetType: "BRANCH",
        atmId: undefined,
        branchId: {
          _id: "branch-id",
          branchCode: "BR-001",
          branchName: "Central Branch",
          address: "10 Main Road",
          city: "Example City",
        },
        status: "ASSIGNED",
        assignedEmployeeId: "current-user",
      }),
    );

    const submit = screen.getByRole("button", { name: "Reassign job" });
    fireEvent.change(screen.getByRole("combobox", { name: "Employee" }), {
      target: { value: "branch-user" },
    });
    fireEvent.change(screen.getByLabelText("Reassignment reason"), {
      target: { value: "Branch workload reassignment" },
    });

    expect((submit as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(submit);

    expect(mocks.reassign).toHaveBeenCalledWith(
      {
        jobId: "job-id",
        employeeId: "branch-user",
        reason: "Branch workload reassignment",
      },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
    expect(mocks.useATMs).not.toHaveBeenCalled();
  });

  it("offers only the recurring plan's responsible Employee and submits the linked User ID", () => {
    mocks.employeeQuery.data = [
      makeEmployee("responsible-employee", "responsible-user"),
      makeEmployee("other-employee", "other-user"),
    ];
    mocks.plansQuery.data = [
      makePlan({
        _id: "responsible-employee",
        employeeCode: "E-responsible",
        status: "active",
        userId: {
          _id: "responsible-user",
          status: "active",
          userType: "employee",
        },
      }),
    ];

    renderDialog(
      makeJob({
        recurringMaintenance: {
          source: "RECURRING",
          planId: "plan-id",
          maintenanceType: "DAILY_CLEANING",
          occurrenceKey: "occurrence-1",
          scheduledDate: "2026-01-01",
          dueAt: "2026-01-01T00:00:00.000Z",
        },
      }),
    );

    expect(screen.getByRole("option", { name: /Employee responsible-employee/ })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /Employee other-employee/ })).toBeNull();
    expect(
      (screen.getByRole("button", { name: "Assign job" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Assign job" }));

    expect(mocks.assign).toHaveBeenCalledWith(
      { jobId: "job-id", employeeId: "responsible-user" },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
    expect(mocks.useRecurringPlans).toHaveBeenCalledWith(true);
  });

  it("allows recurring Job reassignment only to the referenced plan's responsible Employee", () => {
    mocks.employeeQuery.data = [
      makeEmployee("responsible-employee", "responsible-user"),
      makeEmployee("other-employee", "other-user"),
    ];
    mocks.plansQuery.data = [
      makePlan({
        _id: "responsible-employee",
        employeeCode: "E-responsible",
        status: "active",
        userId: {
          _id: "responsible-user",
          status: "active",
          userType: "employee",
        },
      }),
    ];

    renderDialog(
      makeJob({
        status: "ASSIGNED",
        assignedEmployeeId: "other-user",
        recurringMaintenance: {
          source: "RECURRING",
          planId: "plan-id",
          maintenanceType: "DAILY_CLEANING",
          occurrenceKey: "occurrence-1",
          scheduledDate: "2026-01-01",
          dueAt: "2026-01-01T00:00:00.000Z",
        },
      }),
    );

    expect(screen.getByRole("option", { name: /Employee responsible-employee/ })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /Employee other-employee/ })).toBeNull();

    fireEvent.change(screen.getByLabelText("Reassignment reason"), {
      target: { value: "Recurring responsibility reassignment" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reassign job" }));

    expect(mocks.reassign).toHaveBeenCalledWith(
      {
        jobId: "job-id",
        employeeId: "responsible-user",
        reason: "Recurring responsibility reassignment",
      },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
  });

  it.each([
    {
      name: "missing plan reference",
      jobPlanId: undefined,
      plans: [],
      employees: [makeEmployee("responsible-employee", "responsible-user")],
      message: "no plan reference",
    },
    {
      name: "unresolved plan",
      jobPlanId: "missing-plan",
      plans: [],
      employees: [makeEmployee("responsible-employee", "responsible-user")],
      message: "could not be found",
    },
    {
      name: "plan without a responsible Employee",
      jobPlanId: "plan-id",
      plans: [makePlan(null)],
      employees: [makeEmployee("responsible-employee", "responsible-user")],
      message: "no responsible Employee",
    },
    {
      name: "inactive responsible Employee",
      jobPlanId: "plan-id",
      plans: [makePlan("responsible-employee")],
      employees: [
        makeEmployee("responsible-employee", "responsible-user", {
          status: "inactive",
        }),
      ],
      message: "no longer active and eligible",
    },
    {
      name: "responsible Employee with an inactive linked User",
      jobPlanId: "plan-id",
      plans: [makePlan("responsible-employee")],
      employees: [
        makeEmployee("responsible-employee", "responsible-user", {
          userId: {
            _id: "responsible-user",
            firstName: "Responsible Employee",
            email: "responsible@example.test",
            userType: "employee",
            status: "inactive",
          },
        }),
      ],
      message: "no longer active and eligible",
    },
    {
      name: "responsible Employee with a non-Employee linked User",
      jobPlanId: "plan-id",
      plans: [makePlan("responsible-employee")],
      employees: [
        makeEmployee("responsible-employee", "responsible-user", {
          userId: {
            _id: "responsible-user",
            firstName: "Responsible Employee",
            email: "responsible@example.test",
            userType: "admin",
            status: "active",
          },
        }),
      ],
      message: "no longer active and eligible",
    },
  ])("fails closed for $name", ({ jobPlanId, plans, employees, message }) => {
    mocks.employeeQuery.data = employees;
    mocks.plansQuery.data = plans;

    const recurringMaintenance = (
      jobPlanId
        ? {
            source: "RECURRING" as const,
            planId: jobPlanId,
            maintenanceType: "DAILY_CLEANING" as const,
            occurrenceKey: "occurrence-1",
            scheduledDate: "2026-01-01",
            dueAt: "2026-01-01T00:00:00.000Z",
          }
        : ({
            source: "RECURRING",
            maintenanceType: "DAILY_CLEANING",
            occurrenceKey: "occurrence-1",
            scheduledDate: "2026-01-01",
            dueAt: "2026-01-01T00:00:00.000Z",
          } as unknown as NonNullable<Job["recurringMaintenance"]>)
    );

    renderDialog(
      makeJob({
        recurringMaintenance,
      }),
    );

    expect(screen.getByText(new RegExp(message, "i"))).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Assign job" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(mocks.assign).not.toHaveBeenCalled();
  });

  it("uses the same unrestricted candidates for reassignment and requires a valid reason", () => {
    mocks.employeeQuery.data = [
      makeEmployee("current-employee", "current-user"),
      makeEmployee("other-atm-employee", "other-atm-user", {
        assignedAtmIds: ["unrelated-atm"],
      }),
    ];
    renderDialog(
      makeJob({
        status: "ASSIGNED",
        assignedEmployeeId: "current-user",
      }),
    );

    const submit = screen.getByRole("button", { name: "Reassign job" });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole("combobox", { name: "Employee" }), {
      target: { value: "other-atm-user" },
    });
    fireEvent.change(screen.getByLabelText("Reassignment reason"), {
      target: { value: "four" },
    });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    expect(mocks.reassign).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Reassignment reason"), {
      target: { value: "valid reason" },
    });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(submit);

    expect(mocks.reassign).toHaveBeenCalledWith(
      {
        jobId: "job-id",
        employeeId: "other-atm-user",
        reason: "valid reason",
      },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
    expect(mocks.assign).not.toHaveBeenCalled();
  });

  it("does not offer Employees whose linked User is inactive or not an Employee", () => {
    mocks.employeeQuery.data = [
      makeEmployee("inactive-employee", "inactive-employee-user", {
        status: "inactive",
      }),
      makeEmployee("inactive-user", "inactive-user-id", {
        userId: {
          _id: "inactive-user-id",
          firstName: "Inactive User",
          email: "inactive@example.test",
          userType: "employee",
          status: "inactive",
        },
      }),
      makeEmployee("wrong-user-type", "wrong-user-id", {
        userId: {
          _id: "wrong-user-id",
          firstName: "Wrong Type",
          email: "wrong@example.test",
          userType: "admin",
          status: "active",
        },
      }),
      makeEmployee("missing-user-id", "", {
        userId: {
          _id: "",
          firstName: "Missing ID",
          email: "missing@example.test",
          userType: "employee",
          status: "active",
        },
      }),
    ];

    renderDialog(makeJob());

    expect(screen.queryByRole("option", { name: /Inactive User/ })).toBeNull();
    expect(screen.queryByRole("option", { name: /Wrong Type/ })).toBeNull();
    expect(screen.queryByRole("option", { name: /Missing ID/ })).toBeNull();
    expect(
      screen.queryByRole("option", { name: /Employee inactive-employee/ }),
    ).toBeNull();
    expect(
      (screen.getByRole("button", { name: "Assign job" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("fails closed with a retry option if recurring plans cannot be loaded", () => {
    mocks.employeeQuery.data = [
      makeEmployee("responsible-employee", "responsible-user"),
    ];
    mocks.plansQuery.isError = true;

    renderDialog(
      makeJob({
        recurringMaintenance: {
          source: "RECURRING",
          planId: "plan-id",
          maintenanceType: "DAILY_CLEANING",
          occurrenceKey: "occurrence-1",
          scheduledDate: "2026-01-01",
          dueAt: "2026-01-01T00:00:00.000Z",
        },
      }),
    );

    expect(
      screen.getByText("Could not load the recurring plan responsibility."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Assign job" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("does not use cached recurring responsibility while the plan list refreshes", () => {
    mocks.employeeQuery.data = [
      makeEmployee("responsible-employee", "responsible-user"),
    ];
    mocks.plansQuery.data = [makePlan("responsible-employee")];
    mocks.plansQuery.isFetching = true;

    renderDialog(
      makeJob({
        recurringMaintenance: {
          source: "RECURRING",
          planId: "plan-id",
          maintenanceType: "DAILY_CLEANING",
          occurrenceKey: "occurrence-1",
          scheduledDate: "2026-01-01",
          dueAt: "2026-01-01T00:00:00.000Z",
        },
      }),
    );

    expect(
      screen.getByText("Loading recurring plan responsibility..."),
    ).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Assign job" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("combobox", { name: "Employee" }) as HTMLSelectElement)
        .disabled,
    ).toBe(true);
  });
});
