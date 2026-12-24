import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import ATM from "../../src/modules/atms/atm.model.js";
import ATMLocationRequest from "../../src/modules/atms/atmLocationRequest.model.js";
import { approveATMlocationRequest } from "../../src/modules/atms/atmLocationRequest.service.js";
import { getOfficialLocationSnapshot } from "../../src/modules/atms/locationWorkflowTarget.service.js";
import Branch from "../../src/modules/branches/branch.model.js";

const expectedDatabaseName = "atm_branch_location_approval_test";
const testMongoUri = process.env.TEST_MONGODB_URI;

if (!testMongoUri) {
  throw new Error(
    "TEST_MONGODB_URI is required for the opt-in MongoDB integration test",
  );
}

let parsedUri;
try {
  parsedUri = new URL(testMongoUri);
} catch {
  throw new Error("TEST_MONGODB_URI is malformed");
}
const replicaSetOptions = parsedUri.searchParams.getAll("replicaSet");
if (
  parsedUri.protocol !== "mongodb:" ||
  !["localhost", "127.0.0.1"].includes(parsedUri.hostname) ||
  parsedUri.username ||
  parsedUri.password ||
  decodeURIComponent(parsedUri.pathname.slice(1)) !== expectedDatabaseName ||
  replicaSetOptions.length !== 1 ||
  replicaSetOptions[0] !== "rs0" ||
  [...parsedUri.searchParams.keys()].some((option) => option !== "replicaSet")
) {
  throw new Error(
    "TEST_MONGODB_URI must target the local atm_branch_location_approval_test database with replicaSet=rs0 and no credentials",
  );
}

const registeredModels = [ATM, Branch, ATMLocationRequest];
const ownedIds = new Map(registeredModels.map((model) => [model, []]));
const remember = (model, document) => {
  ownedIds.get(model).push(document._id);
  return document;
};

const createBranch = async ({ configured = false } = {}) => {
  const branch = new Branch({
    branchCode: `MONGO-IT-${new mongoose.Types.ObjectId()}`,
    branchName: "Approval integration Branch",
    bankId: new mongoose.Types.ObjectId(),
    address: "Isolated test fixture",
    city: "Test City",
    createdBy: new mongoose.Types.ObjectId(),
    ...(configured
      ? {
          location: { type: "Point", coordinates: [77.6, 12.5] },
          locationConfigured: true,
          locationCapturedAt: new Date("2026-01-01T00:00:00.000Z"),
        }
      : {}),
  });
  await branch.save();
  return remember(Branch, branch);
};

const createATM = async () =>
  remember(
    ATM,
    await ATM.create({
      atmId: `MONGO-IT-${new mongoose.Types.ObjectId()}`,
      customer: new mongoose.Types.ObjectId(),
      bankId: new mongoose.Types.ObjectId(),
      districtId: new mongoose.Types.ObjectId(),
      locationName: "Approval integration ATM",
      address: "Isolated test fixture",
      installationType: "ONSITE",
      createdBy: new mongoose.Types.ObjectId(),
    }),
  );

const createRequest = async ({ targetType, target, requesterId }) => {
  const snapshot = getOfficialLocationSnapshot(targetType, target);
  return remember(
    ATMLocationRequest,
    await ATMLocationRequest.create({
      targetType,
      ...(targetType === "BRANCH"
        ? { branchId: target._id }
        : { atmId: target._id }),
      requestType: snapshot.locationConfigured
        ? "LOCATION_CHANGE"
        : "INITIAL_CONFIGURATION",
      requestedBy: requesterId,
      requesterRole: "employee",
      proposedLatitude: 11.0102,
      proposedLongitude: 76.9701,
      accuracy: 1,
      capturedAt: new Date(),
      inputSource: "GPS",
      officialLocationSnapshot: snapshot,
    }),
  );
};

test("Branch approval uses real Mongoose query validation", async (t) => {
  await mongoose.connect(testMongoUri, {
    serverSelectionTimeoutMS: 5000,
    autoIndex: false,
    autoCreate: false,
  });
  t.after(async () => {
    for (const model of registeredModels) {
      const ids = ownedIds.get(model);
      if (ids.length) await model.deleteMany({ _id: { $in: ids } });
    }
    await mongoose.disconnect();
  });

  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  assert.equal(hello.setName, "rs0");
  assert.equal(hello.isWritablePrimary, true);
  assert.equal(mongoose.connection.db.databaseName, expectedDatabaseName);

  const existingCollections = await mongoose.connection.db
    .listCollections({}, { nameOnly: true })
    .toArray();
  const expectedCollections = new Set(
    registeredModels.map((model) => model.collection.collectionName),
  );
  for (const { name } of existingCollections) {
    assert.ok(expectedCollections.has(name));
    assert.equal(
      await mongoose.connection.db.collection(name).countDocuments(),
      0,
      "the isolated test database must start empty",
    );
  }
  for (const model of registeredModels) await model.init();

  const requesterId = new mongoose.Types.ObjectId();
  const reviewerId = new mongoose.Types.ObjectId();

  await t.test("first-time Branch approval persists valid GeoJSON atomically", async () => {
    const branch = await createBranch();
    const request = await createRequest({
      targetType: "BRANCH",
      target: branch,
      requesterId,
    });

    const result = await approveATMlocationRequest({
      requestId: String(request._id),
      reviewerId,
    });

    assert.equal(result.status, "APPROVED");
    assert.equal(String(result.reviewedBy), String(reviewerId));
    assert.ok(result.reviewedAt instanceof Date);
    const approvedBranch = await Branch.findById(branch._id);
    assert.deepEqual(approvedBranch.location.toObject(), {
      type: "Point",
      coordinates: [76.9701, 11.0102],
    });
    assert.equal(approvedBranch.locationConfigured, true);
    assert.equal(
      String(approvedBranch.locationCapturedBy),
      String(reviewerId),
    );
    assert.equal(approvedBranch.locationAccuracy, 1);
    assert.equal(approvedBranch.locationRequestApproved, true);
  });

  await t.test("configured Branch requests can approve a replacement location", async () => {
    const branch = await createBranch({ configured: true });
    const request = await createRequest({
      targetType: "BRANCH",
      target: branch,
      requesterId,
    });

    await approveATMlocationRequest({
      requestId: String(request._id),
      reviewerId,
    });

    const approvedBranch = await Branch.findById(branch._id);
    assert.equal(approvedBranch.locationConfigured, true);
    assert.deepEqual(approvedBranch.location.coordinates, [76.9701, 11.0102]);
    assert.equal(
      String(approvedBranch.locationCapturedBy),
      String(reviewerId),
    );
  });

  await t.test("query updates reject missing or invalid configured locations", async () => {
    const branch = await createBranch();
    const missingLocationUpdate = Branch.findOneAndUpdate(
      { _id: branch._id },
      { $set: { locationConfigured: true } },
      { new: true, runValidators: true },
    );
    await assert.rejects(missingLocationUpdate, (error) => {
      assert.ok(error instanceof mongoose.Error.ValidationError);
      assert.match(
        error.errors.locationConfigured.message,
        /requires GeoJSON coordinates/,
      );
      return true;
    });

    const invalidLocationUpdate = Branch.findOneAndUpdate(
      { _id: branch._id },
      {
        $set: {
          locationConfigured: true,
          location: { type: "Point", coordinates: [181, 95] },
        },
      },
      { new: true, runValidators: true },
    );
    await assert.rejects(
      invalidLocationUpdate,
      (error) => error instanceof mongoose.Error.ValidationError,
    );
    await assert.rejects(
      Branch.updateOne(
        { _id: branch._id },
        { $set: { locationConfigured: true } },
        { runValidators: true },
      ),
      (error) => error instanceof mongoose.Error.ValidationError,
    );
    const unchanged = await Branch.findById(branch._id);
    assert.equal(unchanged.locationConfigured, false);
    assert.equal(unchanged.location, undefined);
  });

  await t.test("partial updates cannot remove configured Branch coordinates", async () => {
    const branch = await createBranch({ configured: true });
    await assert.rejects(
      Branch.findOneAndUpdate(
        { _id: branch._id },
        { $unset: { location: 1 } },
        { new: true, runValidators: true },
      ),
      (error) => error instanceof mongoose.Error.ValidationError,
    );
    const unchanged = await Branch.findById(branch._id);
    assert.equal(unchanged.locationConfigured, true);
    assert.deepEqual(unchanged.location.coordinates, [77.6, 12.5]);

    const update = await Branch.findOneAndUpdate(
      { _id: branch._id },
      {
        $set: {
          location: { type: "Point", coordinates: [78.6, 13.5] },
        },
      },
      { new: true, runValidators: true },
    );
    assert.deepEqual(update.location.coordinates, [78.6, 13.5]);
    assert.equal(update.locationConfigured, true);

    const cleared = await Branch.findOneAndUpdate(
      { _id: branch._id },
      {
        $set: { locationConfigured: false },
        $unset: { location: 1 },
      },
      { new: true, runValidators: true },
    );
    assert.equal(cleared.locationConfigured, false);
    assert.equal(cleared.location, undefined);
  });

  await t.test("stale Branch snapshots remain conflicts without partial approval", async () => {
    const branch = await createBranch();
    const request = await createRequest({
      targetType: "BRANCH",
      target: branch,
      requesterId,
    });
    branch.location = { type: "Point", coordinates: [77.5, 12.4] };
    branch.locationConfigured = true;
    branch.locationCapturedAt = new Date();
    await branch.save();

    await assert.rejects(
      approveATMlocationRequest({
        requestId: String(request._id),
        reviewerId,
      }),
      { statusCode: 409 },
    );
    assert.equal(
      (await ATMLocationRequest.findById(request._id)).status,
      "PENDING",
    );
    const unchangedBranch = await Branch.findById(branch._id);
    assert.deepEqual(unchangedBranch.location.coordinates, [77.5, 12.4]);
    assert.equal(unchangedBranch.locationConfigured, true);
  });

  await t.test("ATM approval remains compatible", async () => {
    const atm = await createATM();
    const request = await createRequest({
      targetType: "ATM",
      target: atm,
      requesterId,
    });
    const result = await approveATMlocationRequest({
      requestId: String(request._id),
      reviewerId,
    });

    assert.equal(result.status, "APPROVED");
    const approvedATM = await ATM.findById(atm._id);
    assert.deepEqual(approvedATM.location.coordinates, [76.9701, 11.0102]);
    assert.equal(approvedATM.locationConfigured, true);
  });
});
