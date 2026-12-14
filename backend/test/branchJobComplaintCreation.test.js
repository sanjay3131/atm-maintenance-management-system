import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Bank from "../src/modules/banks/bank.model.js";
import Branch from "../src/modules/branches/branch.model.js";
import Complaint from "../src/modules/complaints/complaints.model.js";
import Job from "../src/modules/jobs/jobs.model.js";
import JobHistory from "../src/modules/jobs/jobHistory.model.js";
import Employee from "../src/modules/employees/employee.model.js";
import User from "../src/modules/users/user.model.js";
import { createJob } from "../src/modules/jobs/jobs.controller.js";

const complaintId = "64b000000000000000000011";
const branchId = "64b000000000000000000021";
const bankId = "64b000000000000000000031";
const jobDocumentId = "64b000000000000000000041";
const adminId = "64b000000000000000000051";

const query = (value) => ({
  select() {
    return this;
  },
  populate() {
    return this;
  },
  session() {
    return this;
  },
  then(resolve, reject) {
    return Promise.resolve(value).then(resolve, reject);
  },
});

async function withOverrides(overrides, callback) {
  const originals = overrides.map(([target, key]) => [
    target,
    key,
    target[key],
  ]);
  for (const [target, key, value] of overrides) target[key] = value;
  try {
    return await callback();
  } finally {
    for (const [target, key, original] of originals) target[key] = original;
  }
}

const invoke = (handler, req) =>
  new Promise((resolve, reject) => {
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
    Promise.resolve(handler(req, res, reject)).catch(reject);
  });

test("Branch Job creation links a same-Branch Complaint in the existing geography transaction", async () => {
  const bankObjectId = new mongoose.Types.ObjectId(bankId);
  const branchRecord = {
    _id: new mongoose.Types.ObjectId(branchId),
    branchCode: "BR-021",
    branchName: "Service Branch",
    address: "21 Main Road",
    city: "Example City",
    bankId: bankObjectId,
    geographyStatus: "UNMAPPED",
    locationConfigured: false,
    isActive: true,
    isDeleted: false,
  };
  const branchSnapshotRecord = {
    ...branchRecord,
    bankId: {
      _id: bankObjectId,
      bankName: "Example Bank",
      isActive: true,
    },
  };
  const complaint = {
    _id: new mongoose.Types.ObjectId(complaintId),
    targetType: "BRANCH",
    branchId: new mongoose.Types.ObjectId(branchId),
    status: "OPEN",
    isDeleted: false,
    async save() {
      return this;
    },
  };
  const captures = { jobCreates: [], historyCreates: [], fencedIds: [] };
  const session = {
    async withTransaction(operation) {
      return operation(this);
    },
    async endSession() {},
  };
  let branchLookups = 0;
  let createdJob;

  await withOverrides(
    [
      [mongoose, "startSession", async () => session],
      [
        Branch,
        "findById",
        () => {
          branchLookups += 1;
          return query(
            branchLookups === 1 ? branchRecord : branchSnapshotRecord,
          );
        },
      ],
      [
        Bank,
        "updateOne",
        async (filter, update, options) => {
          captures.fencedIds.push(filter._id);
          assert.ok(options.session);
          assert.equal(update.$inc.geographyFence, 1);
          return { matchedCount: 1 };
        },
      ],
      [Job, "countDocuments", async () => 0],
      [
        Job,
        "create",
        async ([data], options) => {
          captures.jobCreates.push(data);
          assert.equal(options.session, session);
          createdJob = { _id: new mongoose.Types.ObjectId(jobDocumentId), ...data };
          return [createdJob];
        },
      ],
      [Complaint, "findById", () => query(complaint)],
      [Job, "findById", () => query(createdJob)],
      [
        JobHistory,
        "create",
        async (entry) => {
          captures.historyCreates.push(entry);
          return entry;
        },
      ],
      [
        User,
        "find",
        () => ({
          select() {
            return this;
          },
          async lean() {
            return [];
          },
        }),
      ],
      [
        Employee,
        "find",
        () => ({
          select() {
            return this;
          },
          async lean() {
            return [];
          },
        }),
      ],
    ],
    async () => {
      const result = await invoke(createJob, {
        body: {
          title: "Repair branch entrance",
          description: "Repair the service entrance",
          targetType: "BRANCH",
          branchId,
          complaintId,
          workType: "repair",
        },
        user: { _id: adminId, userType: "admin" },
        headers: {},
      });

      assert.equal(result.statusCode, 201);
      assert.equal(captures.jobCreates.length, 1);
      assert.equal(captures.jobCreates[0].targetType, "BRANCH");
      assert.equal(String(captures.jobCreates[0].branchId), branchId);
      assert.equal(String(captures.jobCreates[0].complaintId), complaintId);
      assert.equal(
        String(captures.jobCreates[0].branchSnapshot.branchId),
        branchId,
      );
      assert.equal(String(complaint.jobId), jobDocumentId);
      assert.equal(complaint.status, "ASSIGNED");
      assert.equal(captures.historyCreates.length, 1);
      assert.deepEqual(captures.fencedIds.map(String), [String(bankObjectId)]);
    },
  );
});
