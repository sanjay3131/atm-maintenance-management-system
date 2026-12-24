import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import ATMLocationRequest from "../src/modules/atms/atmLocationRequest.model.js";
import ATMLocationTask from "../src/modules/atms/atmLocationTask.model.js";
import Branch from "../src/modules/branches/branch.model.js";
import Employee from "../src/modules/employees/employee.model.js";
import Job from "../src/modules/jobs/jobs.model.js";
import { submitATMlocationRequest } from "../src/modules/atms/atmLocationRequest.service.js";
import { submitATMLocationRequestSchema } from "../src/modules/atms/atm.validation.js";

const makeIds = () =>
  Object.fromEntries(
    ["user", "employee", "branch", "atm", "job", "task"].map((key) => [
      key,
      new mongoose.Types.ObjectId(),
    ]),
  );

const makeRequestDocument = (targetType, targetId, extra = {}) =>
  new ATMLocationRequest({
    targetType,
    ...(targetType === "BRANCH" ? { branchId: targetId } : { atmId: targetId }),
    requestType: "INITIAL_CONFIGURATION",
    requestedBy: new mongoose.Types.ObjectId(),
    requesterRole: "employee",
    requesterEmployeeId: new mongoose.Types.ObjectId(),
    proposedLatitude: 12.5,
    proposedLongitude: 77.6,
    accuracy: 8,
    capturedAt: new Date(),
    inputSource: "GPS",
    officialLocationSnapshot: { locationConfigured: false },
    ...extra,
  });

test("location request and task documents validate ATM and Branch targets with real middleware", async () => {
  for (const targetType of ["ATM", "BRANCH"]) {
    const targetId = new mongoose.Types.ObjectId();
    const request = makeRequestDocument(targetType, targetId, {
      ...(targetType === "BRANCH"
        ? { jobId: new mongoose.Types.ObjectId() }
        : {}),
    });
    await request.validate();

    const task = new ATMLocationTask({
      targetType,
      ...(targetType === "BRANCH"
        ? { branchId: targetId }
        : { atmId: targetId }),
      assignedEmployeeId: new mongoose.Types.ObjectId(),
      taskType: "INITIAL_COLLECTION",
      createdBy: new mongoose.Types.ObjectId(),
    });
    await task.validate();
  }
});

test("location request and task document validation rejects mixed ATM and Branch targets", async () => {
  assert.equal(
    submitATMLocationRequestSchema.safeParse({
      targetType: "BRANCH",
      atmId: new mongoose.Types.ObjectId().toString(),
      branchId: new mongoose.Types.ObjectId().toString(),
      latitude: 12.5,
      longitude: 77.6,
      accuracy: 8,
      inputSource: "GPS",
    }).success,
    false,
  );

  const request = makeRequestDocument("BRANCH", new mongoose.Types.ObjectId(), {
    atmId: new mongoose.Types.ObjectId(),
  });
  await assert.rejects(request.validate(), (error) => {
    assert.ok(error instanceof mongoose.Error.ValidationError);
    assert.ok(error.errors.targetType);
    return true;
  });

  const task = new ATMLocationTask({
    targetType: "BRANCH",
    branchId: new mongoose.Types.ObjectId(),
    atmId: new mongoose.Types.ObjectId(),
    assignedEmployeeId: new mongoose.Types.ObjectId(),
    taskType: "INITIAL_COLLECTION",
    createdBy: new mongoose.Types.ObjectId(),
  });
  await assert.rejects(task.validate(), (error) => {
    assert.ok(error instanceof mongoose.Error.ValidationError);
    assert.ok(error.errors.targetType);
    return true;
  });
});

const thenableQuery = (result) => ({
  session() {
    return this;
  },
  select() {
    return this;
  },
  then(resolve, reject) {
    return Promise.resolve(result).then(resolve, reject);
  },
});

const withBranchSubmissionMocks = async (
  { locationTask, duplicateRequest = false },
  run,
) => {
  const ids = makeIds();
  const branch = {
    _id: ids.branch,
    isDeleted: false,
    isActive: true,
    locationConfigured: false,
    locationWorkflowRevision: 0,
  };
  const employee = {
    _id: ids.employee,
    userId: ids.user,
    status: "active",
  };
  const job = {
    _id: ids.job,
    branchId: ids.branch,
    branchSnapshot: { branchId: ids.branch },
  };
  const task = locationTask
    ? {
        _id: ids.task,
        targetType: "BRANCH",
        branchId: ids.branch,
        assignedEmployeeId: ids.employee,
        taskType: "INITIAL_COLLECTION",
        status: "IN_PROGRESS",
        active: true,
        locationRequestId: null,
      }
    : null;
  const originals = [
    [mongoose, "startSession", mongoose.startSession],
    [Branch, "findOne", Branch.findOne],
    [Branch, "bumpLocationWorkflowRevision", Branch.bumpLocationWorkflowRevision],
    [Employee, "findOne", Employee.findOne],
    [Job, "findOne", Job.findOne],
    [ATMLocationTask, "findOne", ATMLocationTask.findOne],
    [ATMLocationTask, "findOneAndUpdate", ATMLocationTask.findOneAndUpdate],
    [ATMLocationRequest, "create", ATMLocationRequest.create],
  ];
  const replace = (target, key, value) => {
    target[key] = value;
  };

  replace(mongoose, "startSession", async () => ({
    withTransaction: async (operation) => operation(),
    endSession: async () => {},
  }));
  replace(Branch, "findOne", () => thenableQuery(branch));
  replace(Branch, "bumpLocationWorkflowRevision", async () => true);
  replace(Employee, "findOne", async () => employee);
  replace(Job, "findOne", () => thenableQuery(job));
  replace(ATMLocationTask, "findOne", (filter) =>
    thenableQuery(filter._id ? task : locationTask ? task : null),
  );
  replace(ATMLocationTask, "findOneAndUpdate", async () => ({
    ...task,
    status: "PENDING_REVIEW",
  }));
  replace(ATMLocationRequest, "create", async ([data]) => {
    if (duplicateRequest) {
      throw Object.assign(new Error("duplicate key"), { code: 11000 });
    }
    const document = new ATMLocationRequest(data);
    await document.validate();
    return [document];
  });

  try {
    return await run({ ids, employee });
  } finally {
    for (const [target, key, original] of originals) {
      target[key] = original;
    }
  }
};

test("Branch Job first-visit request validates and submits without database writes", async () => {
  await withBranchSubmissionMocks({ locationTask: false }, async ({ ids }) => {
    const submittedAt = new Date();
    const request = await submitATMlocationRequest({
      targetType: "BRANCH",
      branchId: ids.branch,
      jobId: ids.job,
      requester: { _id: ids.user, userType: "employee" },
      latitude: 12.5,
      longitude: 77.6,
      accuracy: 8,
      capturedAt: submittedAt.toISOString(),
      inputSource: "GPS",
    });

    assert.equal(request.targetType, "BRANCH");
    assert.equal(String(request.branchId), String(ids.branch));
    assert.equal(String(request.jobId), String(ids.job));
    assert.equal(request.requestType, "INITIAL_CONFIGURATION");
    assert.equal(request.status, "PENDING");
    assert.equal(request.officialLocationSnapshot.locationConfigured, false);
  });
});

test("Branch Location Task request validates and submits without database writes", async () => {
  await withBranchSubmissionMocks({ locationTask: true }, async ({ ids }) => {
    const request = await submitATMlocationRequest({
      targetType: "BRANCH",
      branchId: ids.branch,
      locationTaskId: ids.task,
      requester: { _id: ids.user, userType: "employee" },
      latitude: 12.5,
      longitude: 77.6,
      accuracy: 8,
      capturedAt: new Date().toISOString(),
      inputSource: "GPS",
    });

    assert.equal(request.targetType, "BRANCH");
    assert.equal(String(request.branchId), String(ids.branch));
    assert.equal(String(request.locationTaskId), String(ids.task));
    assert.equal(request.status, "PENDING");
  });
});

test("duplicate pending Branch requests are rejected", async () => {
  await withBranchSubmissionMocks(
    { locationTask: false, duplicateRequest: true },
    async ({ ids }) => {
      await assert.rejects(
        submitATMlocationRequest({
          targetType: "BRANCH",
          branchId: ids.branch,
          jobId: ids.job,
          requester: { _id: ids.user, userType: "employee" },
          latitude: 12.5,
          longitude: 77.6,
          accuracy: 8,
          capturedAt: new Date().toISOString(),
          inputSource: "GPS",
        }),
        (error) => error.statusCode === 409,
      );
    },
  );
});
