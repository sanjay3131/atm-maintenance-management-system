import assert from "node:assert/strict";
import test from "node:test";
import ATM from "../src/modules/atms/atm.model.js";
import CleaningRecord from "../src/modules/cleaningRecords/cleaningRecord.model.js";
import Employee from "../src/modules/employees/employee.model.js";
import Job from "../src/modules/jobs/jobs.model.js";
import JobHistory from "../src/modules/jobs/jobHistory.model.js";
import { getEmployeeWorkHistory } from "../src/modules/employees/employeeWorkHistory.service.js";

const employeeId = "640000000000000000000001";
const employeeUserId = "640000000000000000000002";
const jobId = "640000000000000000000003";
const atmId = "640000000000000000000004";
const planId = "640000000000000000000005";

const makeQuery = (value) => ({
  select() {
    return this;
  },
  sort() {
    return this;
  },
  skip() {
    return this;
  },
  limit() {
    return this;
  },
  lean() {
    return Promise.resolve(value);
  },
});

const withStubs = async (stubs, callback) => {
  const originals = Object.entries(stubs).map(([name, [model, method]]) => [
    model,
    method,
    model[method],
  ]);
  for (const [name, [model, method, implementation]] of Object.entries(stubs)) {
    model[method] = implementation;
  }
  try {
    await callback();
  } finally {
    for (const [model, method, original] of originals) {
      model[method] = original;
    }
  }
};

test("ordinary work history uses IST day boundaries and keeps an employee's past activity after reassignment", async () => {
  const firstWorkedAt = new Date("2026-02-28T20:00:00.000Z");
  const pausedAt = new Date("2026-02-28T22:00:00.000Z");
  const dayEvents = [
    {
      jobId,
      action: "status_changed",
      toStatus: "IN_PROGRESS",
      performedBy: employeeUserId,
      performedAt: firstWorkedAt,
    },
    {
      jobId,
      action: "status_changed",
      toStatus: "ON_HOLD",
      performedBy: employeeUserId,
      performedAt: pausedAt,
    },
  ];
  const historicalEvents = [
    {
      jobId,
      toStatus: "ASSIGNED",
      performedAt: new Date("2026-02-27T12:00:00.000Z"),
    },
    ...dayEvents,
  ];
  const jobQueries = [];
  const historyQueries = [];

  await withStubs(
    {
      employee: [Employee, "findById", (id) => {
        assert.equal(id, employeeId);
        return makeQuery({ _id: employeeId, userId: employeeUserId });
      }],
      history: [JobHistory, "find", (filter) => {
        historyQueries.push(filter);
        return makeQuery(historyQueries.length === 1 ? dayEvents : historicalEvents);
      }],
      job: [Job, "find", (filter) => {
        jobQueries.push(filter);
        if (jobQueries.length === 1) return makeQuery([]);
        return makeQuery([
          {
            _id: jobId,
            jobId: "JOB-001",
            title: "Repair",
            targetType: "ATM",
            atmId,
            workType: "repair",
            branchSnapshot: null,
          },
        ]);
      }],
      atm: [ATM, "find", () =>
        makeQuery([
          {
            _id: atmId,
            atmId: "ATM-001",
            clientAtmId: "CLIENT-001",
            locationName: "Central",
          },
        ])],
    },
    async () => {
      const result = await getEmployeeWorkHistory({
        employeeId,
        date: "2026-03-01",
        category: "jobs",
        page: 1,
        limit: 20,
      });

      assert.equal(
        historyQueries[0].performedAt.$gte.toISOString(),
        "2026-02-28T18:30:00.000Z",
      );
      assert.equal(
        historyQueries[0].performedAt.$lt.toISOString(),
        "2026-03-01T18:30:00.000Z",
      );
      assert.equal(historyQueries[0].$or[0].performedBy, employeeUserId);
      assert.equal(jobQueries[0].assignedEmployeeId, employeeUserId);
      assert.equal(result.items.length, 1);
      assert.deepEqual(result.items[0], {
        _id: jobId,
        jobId: "JOB-001",
        title: "Repair",
        targetType: "ATM",
        targetId: "ATM-001",
        clientAtmId: "CLIENT-001",
        locationName: "Central",
        natureOfWork: "repair",
        status: "ON_HOLD",
        startedAt: firstWorkedAt.toISOString(),
        completedAt: null,
        activityDate: "2026-03-01",
      });
    },
  );
});

test("recurring history includes actual work on its recorded date and emits one occurrence row", async () => {
  const record = {
    recurringJobId: jobId,
    occurrenceKey: "plan-occurrence-1",
    atmId,
    responsibleEmployeeId: employeeId,
    actualCleanerType: "OUTSOURCED",
    actualCleanerEmployeeId: null,
    outsourcedCleanerName: "Ravi",
    cleaningDate: "2026-03-02",
    submittedAt: new Date("2026-03-02T09:30:00.000Z"),
    validityStatus: "VALID",
  };
  let historyFindCount = 0;
  let jobFindCount = 0;
  let cleaningFindCount = 0;

  await withStubs(
    {
      employee: [Employee, "findById", () =>
        makeQuery({ _id: employeeId, userId: employeeUserId })],
      history: [JobHistory, "find", () => {
        historyFindCount += 1;
        return makeQuery([]);
      }],
      job: [Job, "find", () => {
        jobFindCount += 1;
        if (jobFindCount === 1) return makeQuery([]);
        return makeQuery([
          {
            _id: jobId,
            jobId: "RM-001",
            status: "ASSIGNED",
            recurringMaintenance: {
              source: "RECURRING",
              planId,
              occurrenceKey: "plan-occurrence-1",
              maintenanceType: "DAILY_CLEANING",
              scheduledDate: new Date("2026-03-01T00:00:00.000Z"),
            },
            atmId,
          },
        ]);
      }],
      cleaningRecord: [CleaningRecord, "find", () => {
        cleaningFindCount += 1;
        return makeQuery([record]);
      }],
      atm: [ATM, "find", () =>
        makeQuery([
          {
            _id: atmId,
            atmId: "ATM-001",
            clientAtmId: "CLIENT-001",
            locationName: "Central",
          },
        ])],
    },
    async () => {
      const result = await getEmployeeWorkHistory({
        employeeId,
        date: "2026-03-02",
        category: "recurringMaintenance",
        page: 1,
        limit: 20,
      });

      assert.equal(historyFindCount, 2);
      assert.equal(cleaningFindCount, 2);
      assert.equal(result.items.length, 1);
      assert.deepEqual(result.items[0], {
        _id: "plan-occurrence-1",
        planId,
        occurrenceKey: "plan-occurrence-1",
        maintenanceType: "DAILY_CLEANING",
        atmId: "ATM-001",
        clientAtmId: "CLIENT-001",
        locationName: "Central",
        scheduledDate: "2026-03-01T00:00:00.000Z",
        actualCleaningDate: "2026-03-02",
        recordedAt: record.submittedAt.toISOString(),
        status: "COMPLETED",
        cleanerType: "OUTSOURCED",
        outsourcedCleanerName: "Ravi",
        detailPath: `/admin/recurring-maintenance/${planId}`,
      });
    },
  );
});
