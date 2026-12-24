import test from "node:test";
import assert from "node:assert/strict";
import Job from "../src/modules/jobs/jobs.model.js";
import JobHistory from "../src/modules/jobs/jobHistory.model.js";
import ATM from "../src/modules/atms/atm.model.js";
import Branch from "../src/modules/branches/branch.model.js";
import Employee from "../src/modules/employees/employee.model.js";
import User from "../src/modules/users/user.model.js";
import RecurringMaintenancePlan from "../src/modules/jobs/recurringMaintenancePlan.model.js";
import {
  assignJob,
  reassignJob,
} from "../src/modules/jobs/jobs.controller.js";

const jobId = "64b000000000000000000051";
const atmId = "64b000000000000000000052";
const branchTargetId = "64b000000000000000000058";
const employeeId = "64b000000000000000000053";
const employeeUserId = "64b000000000000000000054";
const adminUserId = "64b000000000000000000055";
const otherEmployeeId = "64b000000000000000000056";
const otherEmployeeUserId = "64b000000000000000000057";

const makeQuery = (value) => ({
  populate() {
    return this;
  },
  then(resolve, reject) {
    return Promise.resolve(value).then(resolve, reject);
  },
});

const makeBranchSnapshot = (locationConfigured = true) => ({
  branchId: branchTargetId,
  branchCode: "BR-001",
  branchName: "Central Branch",
  address: "10 Main Road",
  city: "Example City",
  bankId: "64b000000000000000000059",
  bankName: "Example Bank",
  locationConfigured,
  ...(locationConfigured
    ? { location: { type: "Point", coordinates: [80.27, 13.08] } }
    : {}),
  capturedAt: new Date("2026-12-10T10:00:00.000Z"),
});

const invoke = (handler, req) =>
  new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(statusCode) {
        this.statusCode = statusCode;
        return this;
      },
      json(body) {
        resolve({ statusCode: this.statusCode, body });
      },
    };
    handler(req, res, (error) => resolve({ error }));
  });

async function withMocks(
  {
    status = "PENDING",
    targetType,
    branchId,
    branchGpsConfigured = true,
    branchLocation = [80.27, 13.08],
    branchSnapshotConfigured = true,
    recurringMaintenance,
    recurringPlan = null,
    selectedEmployeeUserId = employeeUserId,
    employee = {
      _id: employeeId,
      status: "active",
      userId: {
        _id: employeeUserId,
        status: "active",
        userType: "employee",
      },
    },
    assignedEmployeeIds = [],
  } = {},
  callback,
) {
  const isBranchJob = targetType === "BRANCH";
  const job = {
    _id: jobId,
    ...(targetType ? { targetType } : {}),
    ...(isBranchJob
      ? {
          branchId: branchId ?? branchTargetId,
          branchSnapshot: makeBranchSnapshot(branchSnapshotConfigured),
        }
      : { atmId }),
    ...(recurringMaintenance ? { recurringMaintenance } : {}),
    assignedEmployeeId: null,
    assignedBy: null,
    status,
    isDeleted: false,
    reassignmentHistory: [],
    beforePhotos: ["before-photo"],
    afterPhotos: ["after-photo"],
    completedAt: new Date("2025-01-01T02:00:00Z"),
    employeeGpsAtCompletion: { latitude: 1, longitude: 2 },
    gpsValidated: true,
    saveCalls: 0,
    async save() {
      this.saveCalls += 1;
      return this;
    },
  };
  const atm = {
    _id: atmId,
    isDeleted: false,
    assignedEmployeeId: assignedEmployeeIds,
  };
  const branch = {
    _id: branchTargetId,
    locationConfigured: branchGpsConfigured,
    location: branchGpsConfigured
      ? { type: "Point", coordinates: branchLocation }
      : undefined,
  };
  const historyEntries = [];
  let atmLookupCount = 0;
  let branchLookupCount = 0;
  const originals = [
    [Job, "findById", Job.findById],
    [JobHistory, "create", JobHistory.create],
    [ATM, "findById", ATM.findById],
    [Branch, "findById", Branch.findById],
    [Employee, "findOne", Employee.findOne],
    [Employee, "find", Employee.find],
    [User, "find", User.find],
    [RecurringMaintenancePlan, "findById", RecurringMaintenancePlan.findById],
  ];

  JobHistory.create = async (entry) => {
    historyEntries.push(entry);
    return entry;
  };
  ATM.findById = async (id) => {
    atmLookupCount += 1;
    return id === atmId ? atm : null;
  };
  Branch.findById = (id) => {
    branchLookupCount += 1;
    return makeQuery(id === branch._id ? branch : null);
  };
  Employee.findOne = (filter) => ({
    populate: async () =>
      filter.userId === selectedEmployeeUserId ? employee : null,
    select() {
      return this;
    },
    lean: async () => null,
  });
  Employee.find = () => ({
    select() {
      return this;
    },
    lean: async () => [],
  });
  User.find = () => ({
    select() {
      return this;
    },
    lean: async () => [],
  });
  RecurringMaintenancePlan.findById = () => ({
    select: async () => recurringPlan,
  });

  const call = async (handler, requestStatus = status) => {
    let lookupCount = 0;
    Job.findById = () => {
      lookupCount += 1;
      return lookupCount % 2 === 1 ? job : makeQuery(job);
    };
    return invoke(handler, {
      params: { id: jobId },
      body: {
        employeeId: selectedEmployeeUserId,
        reason: "Operational reassignment",
      },
      user: { _id: adminUserId, userType: "admin" },
      headers: {},
      status: requestStatus,
    });
  };

  try {
    await callback({
      job,
      historyEntries,
      call,
      getATMLookupCount: () => atmLookupCount,
      getBranchLookupCount: () => branchLookupCount,
    });
  } finally {
    for (const [target, key, original] of originals) target[key] = original;
  }
}

test("ordinary ATM assignment succeeds for an active employee not assigned to the ATM", async () => {
  await withMocks({}, async ({ job, historyEntries, call }) => {
    const result = await call(assignJob);

    assert.equal(result.error, undefined);
    assert.equal(job.assignedEmployeeId, employeeUserId);
    assert.equal(job.status, "ASSIGNED");
    assert.equal(job.assignedBy, adminUserId);
    assert.ok(job.assignedAt instanceof Date);
    assert.equal(job.saveCalls, 1);
    assert.equal(historyEntries.length, 1);
    assert.equal(historyEntries[0].action, "assigned");
    assert.equal(historyEntries[0].details.assignedTo, employeeUserId);
  });
});

test("Branch assignment succeeds without configured Branch GPS", async () => {
  await withMocks(
    {
      targetType: "BRANCH",
      branchGpsConfigured: false,
      branchSnapshotConfigured: false,
    },
    async ({ job, historyEntries, call }) => {
      const result = await call(assignJob);

      assert.equal(result.error, undefined);
      assert.equal(job.assignedEmployeeId, employeeUserId);
      assert.equal(job.status, "ASSIGNED");
      assert.equal(job.saveCalls, 1);
      assert.equal(historyEntries.length, 1);
      assert.equal(job.branchSnapshot.locationConfigured, false);
      assert.equal(job.branchSnapshot.location, undefined);
    },
  );
});

test("Branch assignment ignores invalid or stale GPS because assignment does not require configured GPS", async () => {
  await withMocks(
    {
      targetType: "BRANCH",
      branchGpsConfigured: true,
      branchLocation: [181, 13.08],
    },
    async ({ job, historyEntries, call }) => {
      const result = await call(assignJob);

      assert.equal(result.error, undefined);
      assert.equal(job.assignedEmployeeId, employeeUserId);
      assert.equal(job.status, "ASSIGNED");
      assert.equal(job.saveCalls, 1);
      assert.equal(historyEntries.length, 1);
    },
  );
});

test("Branch assignment allows an unconfigured snapshot after current GPS is configured", async () => {
  await withMocks(
    {
      targetType: "BRANCH",
      branchGpsConfigured: true,
      branchSnapshotConfigured: false,
    },
    async ({ job, historyEntries, call, getATMLookupCount }) => {
      const result = await call(assignJob);

      assert.equal(result.error, undefined);
      assert.equal(job.assignedEmployeeId, employeeUserId);
      assert.equal(job.status, "ASSIGNED");
      assert.equal(job.saveCalls, 1);
      assert.equal(historyEntries.length, 1);
      assert.equal(getATMLookupCount(), 0);
      assert.equal(job.branchSnapshot.locationConfigured, false);
      assert.equal(job.branchSnapshot.location, undefined);
    },
  );
});

test("Branch reassignment succeeds without configured Branch GPS", async () => {
  await withMocks(
    {
      status: "IN_PROGRESS",
      targetType: "BRANCH",
      branchGpsConfigured: false,
      branchSnapshotConfigured: false,
    },
    async ({ job, historyEntries, call }) => {
      const previousAssignee = "64b000000000000000000057";
      job.assignedEmployeeId = previousAssignee;
      const result = await call(reassignJob, "IN_PROGRESS");

      assert.equal(result.error, undefined);
      assert.equal(job.assignedEmployeeId, employeeUserId);
      assert.equal(job.status, "ASSIGNED");
      assert.equal(job.saveCalls, 1);
      assert.equal(job.reassignmentHistory.length, 1);
      assert.equal(historyEntries.length, 1);
    },
  );
});

test("employee assigned to another ATM can be assigned to an ordinary ATM Job", async () => {
  await withMocks(
    { assignedEmployeeIds: ["64b000000000000000000056"] },
    async ({ job, historyEntries, call }) => {
      const result = await call(assignJob);

      assert.equal(result.error, undefined);
      assert.equal(job.assignedEmployeeId, employeeUserId);
      assert.equal(job.saveCalls, 1);
      assert.equal(historyEntries.length, 1);
    },
  );
});

test("initial assignment rejects inactive Employee and invalid linked User records", async (t) => {
  const invalidEmployees = [
    {
      name: "inactive Employee",
      employee: {
        _id: employeeId,
        status: "inactive",
        userId: {
          _id: employeeUserId,
          status: "active",
          userType: "employee",
        },
      },
    },
    {
      name: "Employee on leave",
      employee: {
        _id: employeeId,
        status: "on_leave",
        userId: {
          _id: employeeUserId,
          status: "active",
          userType: "employee",
        },
      },
    },
    {
      name: "resigned Employee",
      employee: {
        _id: employeeId,
        status: "resigned",
        userId: {
          _id: employeeUserId,
          status: "active",
          userType: "employee",
        },
      },
    },
    {
      name: "inactive linked User",
      employee: {
        _id: employeeId,
        status: "active",
        userId: {
          _id: employeeUserId,
          status: "inactive",
          userType: "employee",
        },
      },
    },
    {
      name: "missing linked User",
      employee: { _id: employeeId, status: "active", userId: null },
    },
    {
      name: "non-employee linked User",
      employee: {
        _id: employeeId,
        status: "active",
        userId: {
          _id: employeeUserId,
          status: "active",
          userType: "admin",
        },
      },
    },
  ];

  for (const { name, employee } of invalidEmployees) {
    await t.test(name, async () => {
      await withMocks({ employee }, async ({ job, historyEntries, call }) => {
        const result = await call(assignJob);

        assert.equal(result.error?.statusCode, 400);
        assert.equal(job.saveCalls, 0);
        assert.equal(historyEntries.length, 0);
      });
    });
  }
});

test("initial assignment rejects when the linked User has no Employee document", async () => {
  await withMocks({ employee: null }, async ({ job, historyEntries, call }) => {
    const result = await call(assignJob);

    assert.equal(result.error?.statusCode, 404);
    assert.equal(job.saveCalls, 0);
    assert.equal(historyEntries.length, 0);
  });
});

test("reassignment succeeds for an active employee not assigned to the Job ATM and records history", async () => {
  await withMocks(
    { status: "IN_PROGRESS" },
    async ({ job, historyEntries, call }) => {
      job.assignedEmployeeId = "64b000000000000000000057";
      const result = await call(reassignJob, "IN_PROGRESS");

      assert.equal(result.error, undefined);
      assert.equal(job.assignedEmployeeId, employeeUserId);
      assert.equal(job.status, "ASSIGNED");
      assert.equal(job.saveCalls, 1);
      assert.equal(job.reassignmentHistory.length, 1);
      assert.equal(historyEntries.length, 1);
      assert.equal(historyEntries[0].action, "reassigned");
      assert.equal(
        historyEntries[0].details.fromEmployee,
        "64b000000000000000000057",
      );
      assert.equal(historyEntries[0].details.toEmployee, employeeUserId);
      assert.deepEqual(job.beforePhotos, ["before-photo"]);
      assert.deepEqual(job.afterPhotos, ["after-photo"]);
      assert.ok(job.completedAt instanceof Date);
      assert.deepEqual(job.employeeGpsAtCompletion, {
        latitude: 1,
        longitude: 2,
      });
      assert.equal(job.gpsValidated, true);
    },
  );
});

test("rejected Job can be explicitly reassigned to another eligible ATM employee", async () => {
  await withMocks(
    { status: "REJECTED", assignedEmployeeIds: [employeeId] },
    async ({ job, call, historyEntries }) => {
      const originalATM = job.atmId;
      job.assignedEmployeeId = "64b000000000000000000057";

      const result = await call(reassignJob, "REJECTED");

      assert.equal(result.error, undefined);
      assert.equal(job.assignedEmployeeId, employeeUserId);
      assert.equal(job.atmId, originalATM);
      assert.equal(job.status, "ASSIGNED");
      assert.equal(historyEntries[0].action, "reassigned");
    },
  );
});

test("reassignment rejects a closed Job", async () => {
  await withMocks(
    { status: "CLOSED" },
    async ({ job, call, historyEntries }) => {
      job.assignedEmployeeId = "64b000000000000000000057";
      const result = await call(reassignJob, "CLOSED");
      assert.equal(result.error?.statusCode, 400);
      assert.equal(job.assignedEmployeeId, "64b000000000000000000057");
      assert.equal(job.saveCalls, 0);
      assert.equal(historyEntries.length, 0);
    },
  );
});

test("reassignment is rejected after the Job enters review or approval", async (t) => {
  for (const status of ["COMPLETED", "VERIFIED", "APPROVED"]) {
    await t.test(status, async () => {
      await withMocks({ status }, async ({ job, call, historyEntries }) => {
        const originalAssignee = "64b000000000000000000057";
        job.assignedEmployeeId = originalAssignee;
        const result = await call(reassignJob, status);
        assert.equal(result.error?.statusCode, 400);
        assert.equal(job.assignedEmployeeId, originalAssignee);
        assert.equal(job.saveCalls, 0);
        assert.equal(historyEntries.length, 0);
      });
    });
  }
});

test("reassignment succeeds for an active employee unrelated to the Job ATM", async () => {
  await withMocks(
    { status: "IN_PROGRESS", assignedEmployeeIds: [] },
    async ({ job, historyEntries, call }) => {
      job.assignedEmployeeId = "64b000000000000000000057";
      const result = await call(reassignJob, "IN_PROGRESS");

      assert.equal(result.error, undefined);
      assert.equal(job.assignedEmployeeId, employeeUserId);
      assert.equal(job.saveCalls, 1);
      assert.equal(job.reassignmentHistory.length, 1);
      assert.equal(historyEntries.length, 1);
    },
  );
});

test("Branch Job assignment succeeds without an ATM lookup", async () => {
  await withMocks(
    { targetType: "BRANCH", branchId: "64b000000000000000000058" },
    async ({ job, historyEntries, call, getATMLookupCount }) => {
      job.atmId = undefined;
      const result = await call(assignJob);

      assert.equal(result.error, undefined);
      assert.equal(getATMLookupCount(), 0);
      assert.equal(job.assignedEmployeeId, employeeUserId);
      assert.equal(job.status, "ASSIGNED");
      assert.equal(job.saveCalls, 1);
      assert.equal(historyEntries.length, 1);
    },
  );
});

test("Branch Job reassignment succeeds for an active employee", async () => {
  await withMocks(
    {
      status: "IN_PROGRESS",
      targetType: "BRANCH",
      branchId: "64b000000000000000000058",
    },
    async ({ job, historyEntries, call, getATMLookupCount }) => {
      job.atmId = undefined;
      job.assignedEmployeeId = "64b000000000000000000057";
      const result = await call(reassignJob, "IN_PROGRESS");

      assert.equal(result.error, undefined);
      assert.equal(getATMLookupCount(), 0);
      assert.equal(job.assignedEmployeeId, employeeUserId);
      assert.equal(job.status, "ASSIGNED");
      assert.equal(job.saveCalls, 1);
      assert.equal(job.reassignmentHistory.length, 1);
      assert.equal(historyEntries.length, 1);
    },
  );
});

test("legacy ATM Job without targetType remains assignable", async () => {
  await withMocks(
    { assignedEmployeeIds: [] },
    async ({ job, historyEntries, call }) => {
      delete job.targetType;
      const result = await call(assignJob);

      assert.equal(result.error, undefined);
      assert.equal(job.assignedEmployeeId, employeeUserId);
      assert.equal(job.saveCalls, 1);
      assert.equal(historyEntries.length, 1);
    },
  );
});

test("recurring cleaning reassignment cannot replace the plan responsible employee", async () => {
  await withMocks(
    {
      status: "IN_PROGRESS",
      recurringMaintenance: {
        source: "RECURRING",
        maintenanceType: "DAILY_CLEANING",
        planId: "64b000000000000000000059",
      },
      recurringPlan: { assignedEmployeeId: "64b000000000000000000056" },
    },
    async ({ job, historyEntries, call }) => {
      job.assignedEmployeeId = "64b000000000000000000057";
      const result = await call(reassignJob, "IN_PROGRESS");

      assert.equal(result.error?.statusCode, 400);
      assert.match(
        result.error.message,
        /must remain assigned to its responsible employee/,
      );
      assert.equal(job.assignedEmployeeId, "64b000000000000000000057");
      assert.equal(job.saveCalls, 0);
      assert.equal(job.reassignmentHistory.length, 0);
      assert.equal(historyEntries.length, 0);
    },
  );
});

test("recurring cleaning reassignment accepts the plan's actual responsible employee", async () => {
  await withMocks(
    {
      status: "IN_PROGRESS",
      recurringMaintenance: {
        source: "RECURRING",
        maintenanceType: "WEEKLY_MOPPING",
        planId: "64b000000000000000000059",
      },
      recurringPlan: { assignedEmployeeId: employeeId },
    },
    async ({ job, historyEntries, call }) => {
      job.assignedEmployeeId = otherEmployeeUserId;
      const result = await call(reassignJob, "IN_PROGRESS");

      assert.equal(result.error, undefined);
      assert.equal(job.assignedEmployeeId, employeeUserId);
      assert.equal(job.status, "ASSIGNED");
      assert.equal(job.saveCalls, 1);
      assert.equal(job.reassignmentHistory.length, 1);
      assert.equal(job.reassignmentHistory[0].fromEmployee, otherEmployeeUserId);
      assert.equal(job.reassignmentHistory[0].toEmployee, employeeUserId);
      assert.equal(historyEntries.length, 1);
      assert.equal(historyEntries[0].action, "reassigned");
      assert.equal(historyEntries[0].details.toEmployee, employeeUserId);
    },
  );
});

test("recurring cleaning reassignment rejects a different eligible active Employee", async () => {
  await withMocks(
    {
      status: "IN_PROGRESS",
      selectedEmployeeUserId: otherEmployeeUserId,
      employee: {
        _id: otherEmployeeId,
        status: "active",
        userId: {
          _id: otherEmployeeUserId,
          status: "active",
          userType: "employee",
        },
      },
      recurringMaintenance: {
        source: "RECURRING",
        maintenanceType: "DAILY_CLEANING",
        planId: "64b000000000000000000059",
      },
      recurringPlan: { assignedEmployeeId: employeeId },
    },
    async ({ job, historyEntries, call }) => {
      job.assignedEmployeeId = employeeUserId;
      const result = await call(reassignJob, "IN_PROGRESS");

      assert.equal(result.error?.statusCode, 400);
      assert.equal(
        result.error.message,
        "Recurring cleaning Job must remain assigned to its responsible employee",
      );
      assert.equal(job.assignedEmployeeId, employeeUserId);
      assert.equal(job.saveCalls, 0);
      assert.equal(job.reassignmentHistory.length, 0);
      assert.equal(historyEntries.length, 0);
    },
  );
});

test("recurring cleaning reassignment rejects a missing plan reference", async () => {
  await withMocks(
    {
      status: "IN_PROGRESS",
      recurringMaintenance: {
        source: "RECURRING",
        maintenanceType: "DAILY_CLEANING",
      },
    },
    async ({ job, historyEntries, call }) => {
      job.assignedEmployeeId = otherEmployeeUserId;
      const result = await call(reassignJob, "IN_PROGRESS");

      assert.equal(result.error?.statusCode, 409);
      assert.equal(
        result.error.message,
        "Recurring cleaning responsibility is missing",
      );
      assert.equal(job.saveCalls, 0);
      assert.equal(historyEntries.length, 0);
    },
  );
});

test("recurring cleaning reassignment rejects a plan that cannot be found", async () => {
  await withMocks(
    {
      status: "IN_PROGRESS",
      recurringMaintenance: {
        source: "RECURRING",
        maintenanceType: "DAILY_CLEANING",
        planId: "64b000000000000000000059",
      },
      recurringPlan: null,
    },
    async ({ job, historyEntries, call }) => {
      job.assignedEmployeeId = otherEmployeeUserId;
      const result = await call(reassignJob, "IN_PROGRESS");

      assert.equal(result.error?.statusCode, 404);
      assert.equal(result.error.message, "Recurring maintenance plan not found");
      assert.equal(job.saveCalls, 0);
      assert.equal(historyEntries.length, 0);
    },
  );
});

test("recurring cleaning reassignment rejects a plan without a responsible Employee", async () => {
  await withMocks(
    {
      status: "IN_PROGRESS",
      recurringMaintenance: {
        source: "RECURRING",
        maintenanceType: "DAILY_CLEANING",
        planId: "64b000000000000000000059",
      },
      recurringPlan: { assignedEmployeeId: null },
    },
    async ({ job, historyEntries, call }) => {
      job.assignedEmployeeId = otherEmployeeUserId;
      const result = await call(reassignJob, "IN_PROGRESS");

      assert.equal(result.error?.statusCode, 409);
      assert.equal(
        result.error.message,
        "Recurring cleaning Job has no responsible employee",
      );
      assert.equal(job.saveCalls, 0);
      assert.equal(historyEntries.length, 0);
    },
  );
});
