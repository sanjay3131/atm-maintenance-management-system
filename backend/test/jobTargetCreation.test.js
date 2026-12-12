import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import Branch from "../src/modules/branches/branch.model.js";
import { captureBranchTargetSnapshot } from "../src/modules/jobs/jobs.controller.js";

class FakeBranchQuery {
  constructor(value) {
    this.value = value;
  }
  populate() {
    return this;
  }
  session() {
    return this;
  }
  then(resolve, reject) {
    return Promise.resolve(this.value).then(resolve, reject);
  }
}

const validBranch = (overrides = {}) => ({
  _id: new mongoose.Types.ObjectId(),
  branchCode: "BR-001",
  branchName: "Central Branch",
  address: "10 Main Road",
  city: "Example City",
  bankId: {
    _id: new mongoose.Types.ObjectId(),
    bankName: "Example Bank",
    isActive: true,
  },
  geographyStatus: "UNMAPPED",
  locationConfigured: true,
  location: {
    type: "Point",
    coordinates: [80.27, 13.08],
  },
  locationCapturedAt: new Date("2026-12-10T10:00:00.000Z"),
  locationAccuracy: 8,
  isActive: true,
  isDeleted: false,
  ...overrides,
});

const withBranchMock = async (branch, operation) => {
  const original = Branch.findById;
  Branch.findById = () => new FakeBranchQuery(branch);
  try {
    await operation();
  } finally {
    Branch.findById = original;
  }
};

test("Branch target snapshot is generated from database Branch data", async () => {
  const branch = validBranch();
  await withBranchMock(branch, async () => {
    const snapshot = await captureBranchTargetSnapshot(branch._id);
    assert.equal(snapshot.branchId.toString(), branch._id.toString());
    assert.equal(snapshot.branchCode, "BR-001");
    assert.equal(snapshot.branchName, "Central Branch");
    assert.equal(snapshot.bankName, "Example Bank");
    assert.equal(snapshot.locationConfigured, true);
    assert.deepEqual(snapshot.location.coordinates, [80.27, 13.08]);
  });
});

test("Active Branch without configured GPS creates an unconfigured snapshot", async () => {
  const branch = validBranch({
    locationConfigured: false,
    location: undefined,
    locationCapturedAt: null,
    locationAccuracy: null,
  });
  await withBranchMock(branch, async () => {
    const snapshot = await captureBranchTargetSnapshot(branch._id);
    assert.equal(snapshot.locationConfigured, false);
    assert.equal(snapshot.location, undefined);
    assert.equal(snapshot.locationCapturedAt, undefined);
    assert.equal(snapshot.locationAccuracy, undefined);
  });
});

test("Branch target snapshot rejects inactive, deleted, or invalid GPS branches", async () => {
  await withBranchMock(validBranch({ isActive: false }), async () => {
    await assert.rejects(
      captureBranchTargetSnapshot(validBranch()._id),
      { statusCode: 400, message: "Branch is inactive" },
    );
  });
  await withBranchMock(validBranch({ isDeleted: true }), async () => {
    await assert.rejects(
      captureBranchTargetSnapshot(validBranch()._id),
      { statusCode: 404 },
    );
  });
  await withBranchMock(null, async () => {
    await assert.rejects(
      captureBranchTargetSnapshot(validBranch()._id),
      { statusCode: 404, message: "Branch not found" },
    );
  });
  await withBranchMock(
    validBranch({ location: { type: "Point", coordinates: [181, 13] } }),
    async () => {
      await assert.rejects(
        captureBranchTargetSnapshot(validBranch()._id),
        { statusCode: 400, message: "Branch GPS coordinates are invalid" },
      );
    },
  );
});
