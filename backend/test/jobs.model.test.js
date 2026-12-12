import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import Job from "../src/modules/jobs/jobs.model.js";

const createBranchSnapshot = (branchId, overrides = {}) => ({
  branchId,
  branchCode: "BR-001",
  branchName: "Central Branch",
  address: "10 Main Road",
  city: "Example City",
  bankId: new mongoose.Types.ObjectId(),
  bankName: "Example Bank",
  locationConfigured: false,
  capturedAt: new Date("2026-12-10T10:00:00.000Z"),
  ...overrides,
});

const createJobData = (overrides = {}) => ({
  jobId: "JOB-TARGET-001",
  title: "Target validation work",
  createdBy: new mongoose.Types.ObjectId(),
  ...overrides,
});

test("legacy Job hydration does not implicitly backfill photo revision on save", () => {
  const job = Job.hydrate({
    _id: new mongoose.Types.ObjectId(),
    jobId: "PHOTO-LEGACY-1",
    title: "Legacy photo job",
    atmId: new mongoose.Types.ObjectId(),
    status: "PENDING",
  });

  assert.equal(job.photoFinalizationRevision, undefined);
  assert.equal(job.isModified("photoFinalizationRevision"), false);

  const changes = job.$getChanges();
  assert.equal(
    Object.hasOwn(changes.$set ?? {}, "photoFinalizationRevision"),
    false,
  );
});

test("new ATM Jobs require an explicit ATM target", async () => {
  const atmId = new mongoose.Types.ObjectId();
  const job = new Job(
    createJobData({
      targetType: "ATM",
      atmId,
    }),
  );

  await job.validate();
  assert.equal(job.getTargetType(), "ATM");
});

test("new Jobs with an ATM reference still require an explicit target type", async () => {
  await assert.rejects(
    new Job(
      createJobData({
        atmId: new mongoose.Types.ObjectId(),
      }),
    ).validate(),
  );
});

test("new Branch Jobs require a matching Branch reference and snapshot", async () => {
  const branchId = new mongoose.Types.ObjectId();
  const job = new Job(
    createJobData({
      targetType: "BRANCH",
      branchId,
      branchSnapshot: createBranchSnapshot(branchId, {
        locationConfigured: true,
        location: {
          type: "Point",
          coordinates: [80.27, 13.08],
        },
        locationCapturedAt: new Date("2026-12-01T10:00:00.000Z"),
        locationAccuracy: 8,
      }),
    }),
  );

  await job.validate();
  assert.equal(job.getTargetType(), "BRANCH");
  assert.equal(job.branchSnapshot.branchCode, "BR-001");
  assert.deepEqual(job.branchSnapshot.location.coordinates, [80.27, 13.08]);
});

test("ATM Jobs reject a Branch reference", async () => {
  const atmId = new mongoose.Types.ObjectId();
  const branchId = new mongoose.Types.ObjectId();

  await assert.rejects(
    new Job(
      createJobData({
        targetType: "ATM",
        atmId,
        branchId,
        branchSnapshot: createBranchSnapshot(branchId),
      }),
    ).validate(),
  );
});

test("Branch Jobs reject an ATM reference", async () => {
  const atmId = new mongoose.Types.ObjectId();
  const branchId = new mongoose.Types.ObjectId();

  await assert.rejects(
    new Job(
      createJobData({
        targetType: "BRANCH",
        atmId,
        branchId,
        branchSnapshot: createBranchSnapshot(branchId),
      }),
    ).validate(),
  );
});

test("new Jobs with neither target reference are rejected", async () => {
  await assert.rejects(
    new Job(createJobData({ targetType: "ATM" })).validate(),
  );
});

test("Branch Jobs without a Branch reference are rejected", async () => {
  const branchId = new mongoose.Types.ObjectId();

  await assert.rejects(
    new Job(
      createJobData({
        targetType: "BRANCH",
        branchSnapshot: createBranchSnapshot(branchId),
      }),
    ).validate(),
  );
});

test("Branch Jobs require a snapshot matching their Branch reference", async () => {
  const branchId = new mongoose.Types.ObjectId();

  await assert.rejects(
    new Job(
      createJobData({
        targetType: "BRANCH",
        branchId,
      }),
    ).validate(),
  );

  await assert.rejects(
    new Job(
      createJobData({
        targetType: "BRANCH",
        branchId,
        branchSnapshot: createBranchSnapshot(new mongoose.Types.ObjectId()),
      }),
    ).validate(),
  );
});

test("Branch snapshot geography and location are optional when unmapped", async () => {
  const branchId = new mongoose.Types.ObjectId();
  const job = new Job(
    createJobData({
      targetType: "BRANCH",
      branchId,
      branchSnapshot: createBranchSnapshot(branchId),
    }),
  );

  await job.validate();
  assert.equal(job.branchSnapshot.regionId, undefined);
  assert.equal(job.branchSnapshot.districtId, undefined);
  assert.equal(job.branchSnapshot.location, undefined);
});

test("legacy ATM Jobs resolve as ATM without changing serialized data", async () => {
  const atmId = new mongoose.Types.ObjectId();
  const job = Job.hydrate({
    _id: new mongoose.Types.ObjectId(),
    ...createJobData({ atmId }),
    status: "PENDING",
  });

  assert.equal(job.isNew, false);
  assert.equal(job.targetType, undefined);
  assert.equal(job.getTargetType(), "ATM");
  await job.validate();

  const serialized = job.toObject();
  assert.equal(serialized.targetType, undefined);
  assert.equal(String(serialized.atmId), String(atmId));
  assert.equal(
    Object.hasOwn(job.$getChanges().$set ?? {}, "targetType"),
    false,
  );
});

test("Job target references and Branch snapshot are immutable after hydration", async () => {
  const atmId = new mongoose.Types.ObjectId();
  const job = Job.hydrate({
    _id: new mongoose.Types.ObjectId(),
    ...createJobData({
      targetType: "ATM",
      atmId,
    }),
    status: "PENDING",
  });

  job.targetType = "BRANCH";
  job.atmId = new mongoose.Types.ObjectId();
  assert.equal(job.targetType, "ATM");
  assert.equal(String(job.atmId), String(atmId));
  assert.equal(Object.hasOwn(job.$getChanges().$set ?? {}, "atmId"), false);

  const branchId = new mongoose.Types.ObjectId();
  const branchJob = Job.hydrate({
    _id: new mongoose.Types.ObjectId(),
    ...createJobData({
      targetType: "BRANCH",
      branchId,
      branchSnapshot: createBranchSnapshot(branchId),
    }),
    status: "PENDING",
  });

  branchJob.branchId = new mongoose.Types.ObjectId();
  branchJob.branchSnapshot.address = "Changed address";
  assert.equal(String(branchJob.branchId), String(branchId));
  assert.equal(branchJob.branchSnapshot.address, "10 Main Road");
  branchJob.markModified("branchSnapshot.address");
  await assert.rejects(
    branchJob.validate(),
    (error) =>
      error.errors?.branchSnapshot?.message ===
      "A Job target snapshot cannot be changed after creation",
  );
  assert.equal(Object.hasOwn(branchJob.$getChanges().$set ?? {}, "branchId"), false);
});
