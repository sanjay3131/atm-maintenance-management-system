import test from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import mongoose from "mongoose";
import ATMLocationRequest from "../src/modules/atms/atmLocationRequest.model.js";
import ATMLocationTask from "../src/modules/atms/atmLocationTask.model.js";
import { approveATMlocationRequest, rejectATMlocationRequest, submitATMlocationRequest } from "../src/modules/atms/atmLocationRequest.service.js";
import Branch from "../src/modules/branches/branch.model.js";
import Employee from "../src/modules/employees/employee.model.js";
import Job from "../src/modules/jobs/jobs.model.js";

const makeIds = () =>
  Object.fromEntries(
    ["branch", "bank", "user", "employee", "admin", "job", "task", "request"].map(
      (key) => [key, new mongoose.Types.ObjectId()],
    ),
  );

const makeRequest = (ids, updates = {}) =>
  new ATMLocationRequest({
    _id: ids.request,
    targetType: "BRANCH",
    branchId: ids.branch,
    jobId: ids.job,
    requestType: "INITIAL_CONFIGURATION",
    requestedBy: ids.user,
    requesterRole: "employee",
    requesterEmployeeId: ids.employee,
    proposedLatitude: 12.5,
    proposedLongitude: 77.6,
    accuracy: 8,
    capturedAt: new Date(),
    inputSource: "GPS",
    officialLocationSnapshot: {
      locationConfigured: false,
      coordinates: null,
      locationCapturedAt: null,
      locationCapturedBy: null,
      locationWorkflowRevision: 1,
    },
    status: "PENDING",
    ...updates,
  });

const makeBranch = (
  ids,
  {
    location,
    locationConfigured = false,
    omitLocationConfigured = false,
  } = {},
) => {
  const branch = {
    _id: ids.branch,
    branchCode: "BR-REVIEW-TEST",
    branchName: "Review test branch",
    bankId: ids.bank,
    address: "1 Test Road",
    city: "Test City",
    createdBy: ids.admin,
    isActive: true,
    isDeleted: false,
    locationWorkflowRevision: 1,
    locationConfigured,
    locationCapturedAt: null,
    locationCapturedBy: null,
  };
  if (omitLocationConfigured) delete branch.locationConfigured;
  if (location !== undefined) branch.location = location;
  return branch;
};

const makeTask = (ids, request) =>
  new ATMLocationTask({
    _id: ids.task,
    targetType: "BRANCH",
    branchId: ids.branch,
    assignedEmployeeId: ids.employee,
    taskType: "INITIAL_COLLECTION",
    status: "PENDING_REVIEW",
    active: true,
    createdBy: ids.admin,
    locationRequestId: request._id,
  });

const queryResult = (value) => ({
  session() {
    return this;
  },
  select() {
    return this;
  },
  then(resolve, reject) {
    return Promise.resolve(value).then(resolve, reject);
  },
});

const readPath = (object, path) => {
  let value = object;
  for (const segment of path.split(".")) {
    if (value == null || !Object.hasOwn(value, segment)) {
      return { exists: false, value: undefined };
    }
    value = value[segment];
  }
  return { exists: true, value };
};

const equalValue = (left, right) => {
  if (left instanceof mongoose.Types.ObjectId || right instanceof mongoose.Types.ObjectId) {
    return String(left) === String(right);
  }
  if (left instanceof Date || right instanceof Date) {
    return left instanceof Date && right instanceof Date && left.getTime() === right.getTime();
  }
  return isDeepStrictEqual(left, right);
};

const matchesValue = ({ exists, value }, expected) => {
  if (
    expected &&
    typeof expected === "object" &&
    !Array.isArray(expected) &&
    "$in" in expected
  ) {
    return expected.$in.some((candidate) =>
      candidate === null
        ? !exists || value == null
        : equalValue(value, candidate),
    );
  }
  if (expected === null) return !exists || value == null;
  return exists && equalValue(value, expected);
};

const matchesFilter = (document, filter) => {
  const plainDocument =
    typeof document?.toObject === "function"
      ? document.toObject({ depopulate: true })
      : document;
  return Object.entries(filter).every(([path, expected]) =>
    matchesValue(readPath(plainDocument, path), expected),
  );
};

const cloneRawBranch = (branch) => ({
  ...branch,
  ...(branch.location
    ? {
        location: {
          ...branch.location,
          ...(Array.isArray(branch.location.coordinates)
            ? { coordinates: [...branch.location.coordinates] }
            : {}),
        },
      }
    : {}),
});

async function withReviewHarness(
  { branchOptions, requestOptions, withTask = false } = {},
  run,
) {
  const ids = makeIds();
  const state = {
    rawBranch: makeBranch(ids, branchOptions),
    request: null,
    task: null,
    resubmitted: null,
    branchUpdateFilter: null,
  };
  state.request = makeRequest(
    ids,
    withTask
      ? { jobId: null, locationTaskId: ids.task, ...requestOptions }
      : requestOptions,
  );
  if (withTask) state.task = makeTask(ids, state.request);

  const employee = {
    _id: ids.employee,
    userId: ids.user,
    status: "active",
  };
  const job = {
    _id: ids.job,
    targetType: "BRANCH",
    branchId: ids.branch,
    assignedEmployeeId: ids.user,
    status: "IN_PROGRESS",
    isDeleted: false,
    branchSnapshot: { branchId: ids.branch },
  };

  const originals = [
    [mongoose, "startSession", mongoose.startSession],
    [ATMLocationRequest, "findOne", ATMLocationRequest.findOne],
    [ATMLocationRequest, "findOneAndUpdate", ATMLocationRequest.findOneAndUpdate],
    [ATMLocationRequest, "create", ATMLocationRequest.create],
    [ATMLocationTask, "findOne", ATMLocationTask.findOne],
    [ATMLocationTask, "findOneAndUpdate", ATMLocationTask.findOneAndUpdate],
    [Branch, "findOne", Branch.findOne],
    [Branch, "bumpLocationWorkflowRevision", Branch.bumpLocationWorkflowRevision],
    [Branch, "findOneAndUpdate", Branch.findOneAndUpdate],
    [Employee, "findOne", Employee.findOne],
    [Job, "findOne", Job.findOne],
  ];

  mongoose.startSession = async () => ({
    async withTransaction(operation) {
      const branchBefore = cloneRawBranch(state.rawBranch);
      const requestBefore = state.request.toObject({ depopulate: true });
      const taskBefore = state.task?.toObject({ depopulate: true });
      try {
        await operation(this);
      } catch (error) {
        state.rawBranch = branchBefore;
        state.request = new ATMLocationRequest(requestBefore);
        state.task = taskBefore ? new ATMLocationTask(taskBefore) : null;
        throw error;
      }
    },
    async endSession() {},
  });
  ATMLocationRequest.findOne = (filter) =>
    queryResult(
      String(state.request._id) === String(filter._id) &&
        Object.entries(filter).every(
          ([key, value]) => String(state.request[key]?._id ?? state.request[key]) === String(value),
        )
        ? state.request
        : null,
    );
  ATMLocationRequest.findOneAndUpdate = async (filter, update) => {
    if (!matchesFilter(state.request, filter)) return null;
    state.request.set(update.$set);
    await state.request.validate();
    return state.request;
  };
  ATMLocationRequest.create = async ([data]) => {
    const document = new ATMLocationRequest(data);
    await document.validate();
    state.resubmitted = document;
    return [document];
  };
  ATMLocationTask.findOne = (filter) =>
    queryResult(state.task && matchesFilter(state.task, filter) ? state.task : null);
  ATMLocationTask.findOneAndUpdate = async (filter, update) => {
    if (!state.task || !matchesFilter(state.task, filter)) return null;
    state.task.set(update.$set);
    await state.task.validate();
    return state.task;
  };
  Branch.findOne = () => queryResult(new Branch(state.rawBranch));
  Branch.bumpLocationWorkflowRevision = async () => {
    state.rawBranch.locationWorkflowRevision =
      (state.rawBranch.locationWorkflowRevision ?? 0) + 1;
    return true;
  };
  Branch.findOneAndUpdate = async (filter, update) => {
    state.branchUpdateFilter = filter;
    if (!matchesFilter(state.rawBranch, filter)) return null;
    const updated = new Branch(state.rawBranch);
    updated.set(update.$set);
    if (update.$inc?.locationWorkflowRevision) {
      updated.locationWorkflowRevision =
        (updated.locationWorkflowRevision ?? 0) +
        update.$inc.locationWorkflowRevision;
    }
    await updated.validate();
    state.rawBranch = updated.toObject({ depopulate: true });
    return updated;
  };
  Employee.findOne = async () => employee;
  Job.findOne = (filter) =>
    queryResult(String(filter._id) === String(job._id) ? job : null);

  try {
    await run({ ids, state, employee });
  } finally {
    for (const [model, key, original] of originals) model[key] = original;
  }
}

test("approves a pending first-visit Branch Job request whose Branch has no location", async () => {
  await withReviewHarness({}, async ({ ids, state }) => {
    const result = await approveATMlocationRequest({
      requestId: ids.request,
      reviewerId: ids.admin,
    });

    assert.equal(result.status, "APPROVED");
    assert.equal(String(result.reviewedBy), String(ids.admin));
    assert.ok(result.reviewedAt instanceof Date);
    assert.equal(state.rawBranch.locationConfigured, true);
    assert.deepEqual(state.rawBranch.location, {
      type: "Point",
      coordinates: [77.6, 12.5],
    });
    assert.equal(state.rawBranch.locationRequestApproved, true);
  });
});

test("approves an existing pending request when an unconfigured Branch has empty coordinates and no raw flag", async () => {
  await withReviewHarness(
    {
      branchOptions: {
        location: { type: "Point", coordinates: [] },
        omitLocationConfigured: true,
      },
    },
    async ({ ids, state }) => {
      const result = await approveATMlocationRequest({
        requestId: ids.request,
        reviewerId: ids.admin,
      });

      assert.equal(result.status, "APPROVED");
      assert.deepEqual(state.branchUpdateFilter.locationConfigured, {
        $in: [false, null],
      });
      assert.deepEqual(state.branchUpdateFilter["location.coordinates"], {
        $in: [null, []],
      });
      assert.deepEqual(state.branchUpdateFilter["location.type"], {
        $in: [null, "Point"],
      });
      assert.deepEqual(state.rawBranch.location.coordinates, [77.6, 12.5]);
    },
  );
});

test("preserves the conflict when a Branch location changed after submission", async () => {
  await withReviewHarness(
    {
      branchOptions: {
        location: { type: "Point", coordinates: [77.7, 12.6] },
        locationConfigured: true,
      },
    },
    async ({ ids, state }) => {
      await assert.rejects(
        approveATMlocationRequest({
          requestId: ids.request,
          reviewerId: ids.admin,
        }),
        (error) =>
          error.statusCode === 409 &&
          /Refresh the request/.test(error.message),
      );
      assert.equal(state.request.status, "PENDING");
      assert.deepEqual(state.rawBranch.location.coordinates, [77.7, 12.6]);
      assert.equal(state.branchUpdateFilter, null);
    },
  );
});

test("does not treat malformed coordinates as an unconfigured Branch", async () => {
  await withReviewHarness(
    {
      branchOptions: {
        location: { type: "Point", coordinates: [77.7] },
      },
    },
    async ({ ids, state }) => {
      await assert.rejects(
        approveATMlocationRequest({
          requestId: ids.request,
          reviewerId: ids.admin,
        }),
        { statusCode: 409 },
      );
      assert.equal(state.request.status, "PENDING");
      assert.deepEqual(state.rawBranch.location.coordinates, [77.7]);
      assert.equal(state.branchUpdateFilter, null);
    },
  );
});

test("completes a linked Branch Location Task when its request is approved", async () => {
  await withReviewHarness(
    {
      requestOptions: {
        jobId: null,
      },
      withTask: true,
    },
    async ({ ids, state }) => {
      state.request.locationTaskId = ids.task;
      state.task.locationRequestId = ids.request;
      await state.request.validate();

      await approveATMlocationRequest({
        requestId: ids.request,
        reviewerId: ids.admin,
      });

      assert.equal(state.task.status, "COMPLETED");
      assert.equal(state.task.active, false);
      assert.equal(String(state.task.completedBy), String(ids.admin));
      assert.ok(state.task.completedAt instanceof Date);
    },
  );
});

test("rejects a Branch Location Task request without changing configured Branch coordinates", async () => {
  const originalCoordinates = [77.1, 12.1];
  await withReviewHarness(
    {
      branchOptions: {
        location: { type: "Point", coordinates: originalCoordinates },
      },
      requestOptions: {
        jobId: null,
        requestType: "LOCATION_CHANGE",
        officialLocationSnapshot: {
          locationConfigured: true,
          coordinates: originalCoordinates,
          locationCapturedAt: null,
          locationCapturedBy: null,
          locationWorkflowRevision: 1,
        },
      },
      withTask: true,
    },
    async ({ ids, state }) => {
      state.rawBranch.locationConfigured = true;
      state.request.locationTaskId = ids.task;
      state.task.locationRequestId = ids.request;
      state.task.taskType = "LOCATION_CORRECTION";
      await state.request.validate();
      await state.task.validate();
      const branchBefore = cloneRawBranch(state.rawBranch);

      const result = await rejectATMlocationRequest({
        requestId: ids.request,
        reviewerId: ids.admin,
        reason: "  Verify the new coordinates  ",
      });

      assert.equal(result.status, "REJECTED");
      assert.equal(result.rejectionReason, "Verify the new coordinates");
      assert.equal(String(result.reviewedBy), String(ids.admin));
      assert.ok(result.reviewedAt instanceof Date);
      assert.deepEqual(state.rawBranch, branchBefore);
      assert.equal(state.task.status, "REJECTED");
      assert.equal(state.task.active, true);
    },
  );
});

test("allows a valid Branch Job request after a prior Branch request was rejected", async () => {
  await withReviewHarness({}, async ({ ids, state, employee }) => {
    const branchBefore = cloneRawBranch(state.rawBranch);
    await rejectATMlocationRequest({
      requestId: ids.request,
      reviewerId: ids.admin,
      reason: "Please verify the GPS capture",
    });
    assert.deepEqual(state.rawBranch, branchBefore);

    const resubmitted = await submitATMlocationRequest({
      targetType: "BRANCH",
      branchId: ids.branch,
      jobId: ids.job,
      requester: { _id: ids.user, userType: "employee" },
      latitude: 12.5,
      longitude: 77.6,
      accuracy: 8,
      capturedAt: new Date().toISOString(),
      inputSource: "GPS",
    });

    assert.equal(state.request.status, "REJECTED");
    assert.equal(resubmitted.status, "PENDING");
    assert.equal(String(resubmitted.branchId), String(ids.branch));
    assert.equal(String(resubmitted.jobId), String(ids.job));
    assert.equal(resubmitted.officialLocationSnapshot.locationConfigured, false);
    assert.equal(resubmitted.officialLocationSnapshot.locationWorkflowRevision, 2);
  });
});
