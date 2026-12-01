import assert from "node:assert/strict";
import mongoose from "mongoose";
import test from "node:test";
import CleaningRecord from "../src/modules/cleaningRecords/cleaningRecord.model.js";
import { createAdminCleaningRecord } from "../src/modules/cleaningRecords/cleaningRecord.service.js";
import Employee from "../src/modules/employees/employee.model.js";
import Job from "../src/modules/jobs/jobs.model.js";
import JobHistory from "../src/modules/jobs/jobHistory.model.js";
import { completeRecurringCleaningWithoutPhotosSchema } from "../src/modules/jobs/jobs.validation.js";
import {
  completeRecurringCleaningJobWithoutPhotos,
  verifyJob,
} from "../src/modules/jobs/jobs.controller.js";
import JobPhoto from "../src/modules/jobPhotos/jobPhotos.model.js";
import User from "../src/modules/users/user.model.js";

const jobId = "64b000000000000000000201";
const planId = "64b000000000000000000202";
const atmId = "64b000000000000000000203";
const assignedUserId = "64b000000000000000000204";
const employeeId = "64b000000000000000000205";
const adminId = "64b000000000000000000206";

const makeQuery = (result) => ({
  session() {
    return this;
  },
  populate() {
    return this;
  },
  select() {
    return this;
  },
  lean() {
    return Promise.resolve(result);
  },
  then(resolve, reject) {
    return Promise.resolve(result).then(resolve, reject);
  },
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

const makeRecurringCleaningJob = (overrides = {}) => ({
  _id: jobId,
  atmId,
  assignedEmployeeId: assignedUserId,
  recurringMaintenance: {
    source: "RECURRING",
    planId,
    occurrenceKey: "plan-2026-12-01",
    maintenanceType: "DAILY_CLEANING",
  },
  status: "ASSIGNED",
  isDeleted: false,
  beforePhotos: [],
  afterPhotos: [],
  async save(options) {
    this.saveOptions = options;
    return this;
  },
  ...overrides,
});

test("admin completion schema requires explicit confirmation and non-empty notes", () => {
  assert.equal(
    completeRecurringCleaningWithoutPhotosSchema.safeParse({
      completedWithoutPhotos: true,
      completionNotes: "Shop cleaner confirmed the work",
    }).success,
    true,
  );
  for (const data of [
    { completionNotes: "Details" },
    { completedWithoutPhotos: false, completionNotes: "Details" },
    { completedWithoutPhotos: true, completionNotes: "   " },
  ]) {
    assert.equal(
      completeRecurringCleaningWithoutPhotosSchema.safeParse(data).success,
      false,
    );
  }
});

test("admin completion writes Job, CleaningRecord, and history in one transaction", async () => {
  const job = makeRecurringCleaningJob();
  const historyEntries = [];
  const createdRecords = [];
  const session = {
    async withTransaction(operation) {
      await operation(this);
    },
    async endSession() {},
  };
  const originals = [
    [mongoose, "startSession", mongoose.startSession],
    [Job, "findById", Job.findById],
    [JobHistory, "create", JobHistory.create],
    [CleaningRecord, "findOne", CleaningRecord.findOne],
    [CleaningRecord, "create", CleaningRecord.create],
    [Employee, "findOne", Employee.findOne],
    [Employee, "find", Employee.find],
    [User, "find", User.find],
  ];

  mongoose.startSession = async () => session;
  Job.findById = () => makeQuery(job);
  JobHistory.create = async (entries) => {
    historyEntries.push(...(Array.isArray(entries) ? entries : [entries]));
  };
  CleaningRecord.findOne = () => makeQuery(null);
  CleaningRecord.create = async (entries, options) => {
    createdRecords.push({ entries, options });
    return entries;
  };
  Employee.findOne = (filter) => {
    assert.deepEqual(filter, { userId: assignedUserId });
    return makeQuery({ _id: employeeId });
  };
  Employee.find = () => makeQuery([]);
  User.find = () => makeQuery([]);

  try {
    const completionNotes =
      "Shop cleaner Ravi; phone 9876543210; admin confirmed work on site.";
    const result = await invoke(completeRecurringCleaningJobWithoutPhotos, {
      params: { id: jobId },
      body: {
        completedWithoutPhotos: true,
        completionNotes,
      },
      user: { _id: adminId, userType: "admin" },
      headers: {},
    });

    assert.equal(result.error, undefined);
    assert.equal(result.statusCode, 200);
    assert.equal(job.status, "COMPLETED");
    assert.equal(job.completionMethod, "ADMIN_WITHOUT_PHOTOS");
    assert.equal(job.completionNotes, completionNotes);
    assert.equal(job.completionRecordedBy, adminId);
    assert.ok(job.completedAt instanceof Date);
    assert.equal(job.acceptedAt, undefined);
    assert.equal(job.startedAt, undefined);
    assert.equal(job.employeeGpsAtCompletion, undefined);
    assert.notEqual(job.gpsValidated, true);
    assert.deepEqual(job.beforePhotos, []);
    assert.deepEqual(job.afterPhotos, []);
    assert.equal(job.saveOptions.session, session);

    assert.equal(createdRecords.length, 1);
    const [record] = createdRecords[0].entries;
    assert.equal(createdRecords[0].options.session, session);
    assert.equal(record.reportingMethod, "ADMIN");
    assert.equal(record.actualCleanerType, "OUTSOURCED");
    assert.equal(record.responsibleEmployeeId, employeeId);
    assert.notEqual(record.responsibleEmployeeId, assignedUserId);
    assert.equal(record.submittedBy, adminId);
    assert.equal(record.remarks, completionNotes);
    assert.deepEqual(record.evidencePhotoIds, []);

    assert.equal(historyEntries.length, 1);
    assert.equal(historyEntries[0].action, "admin_completed_without_photos");
    assert.equal(historyEntries[0].performedBy, adminId);
    assert.equal(historyEntries[0].performedAt, job.completedAt);
    assert.equal(
      historyEntries[0].details.completionMethod,
      "ADMIN_WITHOUT_PHOTOS",
    );
    assert.equal(historyEntries[0].details.completionNotes, completionNotes);
  } finally {
    for (const [target, key, original] of originals) target[key] = original;
  }
});

test("photo-less verification bypass depends on persisted admin completion method", async () => {
  const job = makeRecurringCleaningJob({
    status: "COMPLETED",
    completionMethod: "ADMIN_WITHOUT_PHOTOS",
    completionNotes: "Admin confirmed the shop cleaner completed the work.",
    completionRecordedBy: adminId,
    completedAt: new Date(),
  });
  const historyEntries = [];
  const originals = [
    [Job, "findById", Job.findById],
    [JobHistory, "create", JobHistory.create],
    [JobPhoto, "countDocuments", JobPhoto.countDocuments],
    [Employee, "findOne", Employee.findOne],
    [Employee, "find", Employee.find],
    [User, "find", User.find],
  ];
  let photoCountQueries = 0;
  Job.findById = () => makeQuery(job);
  JobHistory.create = async (entries) => {
    historyEntries.push(...(Array.isArray(entries) ? entries : [entries]));
  };
  JobPhoto.countDocuments = async () => {
    photoCountQueries += 1;
    return 0;
  };
  Employee.findOne = () =>
    makeQuery({
      status: "active",
      userId: { status: "active", userType: "employee" },
    });
  Employee.find = () => makeQuery([]);
  User.find = () => makeQuery([]);

  try {
    const adminRequest = {
      params: { id: jobId },
      body: {
        action: "verify",
        completionMethod: "ADMIN_WITHOUT_PHOTOS",
      },
      user: { _id: adminId, userType: "admin" },
      headers: {},
    };
    const result = await invoke(verifyJob, adminRequest);
    assert.equal(result.error, undefined);
    assert.equal(job.status, "VERIFIED");
    assert.equal(photoCountQueries, 0);

    job.status = "COMPLETED";
    job.completionMethod = "EMPLOYEE_EVIDENCE";
    job.verifiedAt = undefined;
    const employeeMethodResult = await invoke(verifyJob, adminRequest);
    assert.equal(employeeMethodResult.error?.statusCode, 400);
    assert.equal(job.status, "COMPLETED");
    assert.equal(photoCountQueries, 2);

    historyEntries.length = 0;
    job.completionMethod = "ADMIN_WITHOUT_PHOTOS";
    job.completionNotes = "Admin confirmed the shop cleaner completed the work.";
    const rejectResult = await invoke(verifyJob, {
      ...adminRequest,
      body: { action: "reject", remarks: "Please repeat the work" },
    });
    assert.equal(rejectResult.error, undefined);
    assert.equal(job.status, "ASSIGNED");
    assert.equal(job.completionMethod, undefined);
    assert.equal(job.completionNotes, undefined);
    assert.equal(
      historyEntries[0].details.previousAttempt.completionMethod,
      "ADMIN_WITHOUT_PHOTOS",
    );
    assert.equal(
      historyEntries[0].details.previousAttempt.completionNotes,
      "Admin confirmed the shop cleaner completed the work.",
    );
  } finally {
    for (const [target, key, original] of originals) target[key] = original;
  }
});

test("ADMIN CleaningRecords can omit a separate outsourced cleaner name", async () => {
  const record = new CleaningRecord({
    recurringJobId: jobId,
    recurringPlanId: planId,
    occurrenceKey: "plan-2026-12-01",
    atmId,
    actualCleanerType: "OUTSOURCED",
    cleaningDate: "2026-12-01",
    submittedBy: adminId,
    reportingMethod: "ADMIN",
    submittedAt: new Date(),
    remarks: "Cleaner details are included in the admin notes.",
    evidencePhotoIds: [],
    submissionHistory: [
      {
        actualCleanerType: "OUTSOURCED",
        cleaningDate: "2026-12-01",
        submittedBy: adminId,
        reportingMethod: "ADMIN",
        submittedAt: new Date(),
        remarks: "Cleaner details are included in the admin notes.",
        evidencePhotoIds: [],
      },
    ],
  });
  await assert.doesNotReject(record.validate());

  record.reportingMethod = "EMPLOYEE";
  await assert.rejects(
    record.validate(),
    /An outsourced cleaner name is required/,
  );
});
