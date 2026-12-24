import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import test from "node:test";
import cloudinary from "../../src/config/cloudinary.js";
import { getStorageStats } from "../../src/config/cloudinaryCleanup.js";
import ATM from "../../src/modules/atms/atm.model.js";
import Branch from "../../src/modules/branches/branch.model.js";
import Job from "../../src/modules/jobs/jobs.model.js";
import JobPhoto from "../../src/modules/jobPhotos/jobPhotos.model.js";
import JobPhotoUploadAsset from "../../src/modules/jobPhotos/jobPhotoUploadAsset.model.js";
import JobPhotoUploadIntent from "../../src/modules/jobPhotos/jobPhotoUploadIntent.model.js";
import {
  createDeletePhotoHandler,
  getJobPhotos,
} from "../../src/modules/jobPhotos/jobPhotos.controller.js";
import {
  buildPublicId,
  finalizeUploadIntent,
} from "../../src/modules/jobPhotos/jobPhotoUpload.service.js";
import "../../src/modules/users/user.model.js";

const expectedDatabaseName = "atm_job_photo_target_workflow_test";
const testMongoUri = process.env.TEST_MONGODB_URI;
const integrationEnabled =
  testMongoUri && process.env.ALLOW_LOCAL_MONGODB_INTEGRATION_TESTS === "1";
const integrationTest = integrationEnabled
  ? (name, fn) => test(name, fn)
  : (name, fn) => test(name, { skip: true }, fn);

const models = [
  ATM,
  Branch,
  Job,
  JobPhoto,
  JobPhotoUploadIntent,
  JobPhotoUploadAsset,
];
const owned = new Map(models.map((model) => [model, []]));

const remember = (model, document) => {
  owned.get(model).push(document._id);
  return document;
};

const assertSafeUri = (uri) => {
  assert.ok(uri, "TEST_MONGODB_URI is required");
  const parsed = new URL(uri);
  assert.equal(parsed.protocol, "mongodb:");
  assert.ok(["localhost", "127.0.0.1"].includes(parsed.hostname));
  assert.equal(parsed.username, "");
  assert.equal(parsed.password, "");
  assert.equal(
    decodeURIComponent(parsed.pathname.slice(1)),
    expectedDatabaseName,
  );
  assert.deepEqual(parsed.searchParams.getAll("replicaSet"), ["rs0"]);
  assert.deepEqual([...parsed.searchParams.keys()], ["replicaSet"]);
};

const createJobTarget = async (targetType) => {
  const ownerId = new mongoose.Types.ObjectId();
  let targetFields;
  let targetId;

  if (targetType === "ATM") {
    const atm = remember(
      ATM,
      await ATM.create({
        atmId: `PHOTO-IT-${new mongoose.Types.ObjectId()}`,
        customer: new mongoose.Types.ObjectId(),
        bankId: new mongoose.Types.ObjectId(),
        districtId: new mongoose.Types.ObjectId(),
        locationName: "Photo workflow ATM",
        address: "Isolated test fixture",
        installationType: "ONSITE",
        createdBy: ownerId,
      }),
    );
    targetId = atm._id;
    targetFields = { targetType, atmId: atm._id };
  } else {
    const branch = remember(
      Branch,
      await Branch.create({
        branchCode: `PHOTO-IT-${new mongoose.Types.ObjectId()}`,
        branchName: "Photo workflow Branch",
        bankId: new mongoose.Types.ObjectId(),
        address: "Isolated test fixture",
        city: "Test City",
        createdBy: ownerId,
      }),
    );
    targetId = branch._id;
    targetFields = {
      targetType,
      branchId: branch._id,
      branchSnapshot: {
        branchId: branch._id,
        branchCode: branch.branchCode,
        branchName: branch.branchName,
        address: branch.address,
        city: branch.city,
        bankId: branch.bankId,
        bankName: "Photo workflow Bank",
        locationConfigured: false,
        capturedAt: new Date(),
      },
    };
  }

  const job = remember(
    Job,
    await Job.create({
      jobId: `PHOTO-IT-JOB-${new mongoose.Types.ObjectId()}`,
      title: `${targetType} photo workflow`,
      createdBy: ownerId,
      assignedEmployeeId: ownerId,
      status: "IN_PROGRESS",
      ...targetFields,
    }),
  );
  return { job, ownerId, targetId, targetType };
};

const createUploadedIntent = async (fixture, photoType) => {
  const uploadedAt = new Date();
  const clientPhotoId = randomUUID();
  const intent = remember(
    JobPhotoUploadIntent,
    await JobPhotoUploadIntent.create({
      jobId: fixture.job._id,
      clientPhotoId,
      ownerUserId: fixture.ownerId,
      currentOwnerUserId: fixture.ownerId,
      photoType,
      contentSha256: "a".repeat(64),
      byteSize: 1024,
      verifiedMimeType: "image/jpeg",
      originalName: `${photoType}.jpg`,
      state: "uploaded",
      uploadedAt,
      ownerTokenHash: "b".repeat(64),
      ownerVersion: 1,
    }),
  );
  const publicId = buildPublicId({
    jobId: fixture.job._id,
    photoType,
    intentId: intent._id,
    ownerVersion: intent.ownerVersion,
  });
  const asset = remember(
    JobPhotoUploadAsset,
    await JobPhotoUploadAsset.create({
      intentId: intent._id,
      jobId: fixture.job._id,
      clientPhotoId,
      photoType,
      ownerVersion: intent.ownerVersion,
      publicId,
      secureUrl: `https://res.cloudinary.com/test/${publicId}.jpg`,
      expectedSha256: intent.contentSha256,
      verifiedSha256: intent.contentSha256,
      verifiedMimeType: intent.verifiedMimeType,
      cloudinaryBytes: intent.byteSize,
      state: "verified",
      uploadedAt,
      verifiedAt: uploadedAt,
    }),
  );
  return { intent, asset };
};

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

const cleanupOwned = async () => {
  if (mongoose.connection.readyState !== 1) return;
  for (const model of [
    JobPhoto,
    JobPhotoUploadAsset,
    JobPhotoUploadIntent,
    Job,
    ATM,
    Branch,
  ]) {
    const ids = owned.get(model);
    if (ids.length) await model.deleteMany({ _id: { $in: ids } });
  }
  await mongoose.disconnect();
};

integrationTest(
  "ATM and Branch JobPhotos finalize, retrieve, delete, and report with real MongoDB",
  async (t) => {
    assertSafeUri(testMongoUri);
    await mongoose.connect(testMongoUri, {
      autoIndex: false,
      autoCreate: false,
      serverSelectionTimeoutMS: 5000,
    });
    t.after(cleanupOwned);

    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    assert.equal(hello.setName, "rs0");
    assert.equal(hello.isWritablePrimary, true);
    assert.equal(
      mongoose.connection.db.databaseName,
      expectedDatabaseName,
    );
    for (const model of models) {
      assert.equal(
        await model.countDocuments(),
        0,
        `${model.modelName} fixtures must start empty`,
      );
    }

    const atmFixture = await createJobTarget("ATM");
    const branchFixture = await createJobTarget("BRANCH");
    const finalizedPhotos = new Map();

    for (const fixture of [atmFixture, branchFixture]) {
      for (const photoType of ["before", "after"]) {
        const { intent } = await createUploadedIntent(fixture, photoType);
        const result = await finalizeUploadIntent({
          jobId: fixture.job._id,
          uploadIntentId: intent._id,
          userId: fixture.ownerId,
          userType: "employee",
        });
        const photo = await JobPhoto.findById(result.jobPhoto._id);
        owned.get(JobPhoto).push(photo._id);

        assert.equal(photo.targetType, fixture.targetType);
        if (fixture.targetType === "BRANCH") {
          assert.equal(String(photo.branchId), String(fixture.targetId));
          assert.equal(photo.atmId, undefined);
        } else {
          assert.equal(String(photo.atmId), String(fixture.targetId));
          assert.equal(photo.branchId, undefined);
        }
        assert.ok(
          (await Job.findById(fixture.job._id))[
            photoType === "before" ? "beforePhotos" : "afterPhotos"
          ].some((photoId) => photoId.equals(photo._id)),
        );
        finalizedPhotos.set(`${fixture.targetType}-${photoType}`, photo);
      }
    }

    const legacyPhotoId = new mongoose.Types.ObjectId();
    await JobPhoto.collection.insertOne({
      _id: legacyPhotoId,
      jobId: atmFixture.job._id,
      atmId: atmFixture.targetId,
      photoType: "before",
      publicId: "legacy/atm-job-photo",
      url: "https://res.cloudinary.com/test/legacy.jpg",
      uploadedBy: atmFixture.ownerId,
      uploadedAt: new Date(),
      isExpired: false,
    });
    owned.get(JobPhoto).push(legacyPhotoId);

    const retrieved = await invoke(getJobPhotos, {
      params: { jobId: String(atmFixture.job._id) },
      user: { _id: atmFixture.ownerId, userType: "admin" },
    });
    assert.equal(retrieved.statusCode, 200);
    const legacyRetrieved = retrieved.body.data.photos.find((photo) =>
      photo._id.equals(legacyPhotoId),
    );
    assert.ok(legacyRetrieved);
    assert.equal(legacyRetrieved.targetType, "ATM");
    assert.equal(String(legacyRetrieved.atmId), String(atmFixture.targetId));

    const storageStats = await getStorageStats();
    assert.ok(
      storageStats.some(
        (row) =>
          row.targetType === "ATM" &&
          String(row.targetId) === String(atmFixture.targetId),
      ),
    );
    assert.ok(
      storageStats.some(
        (row) =>
          row.targetType === "BRANCH" &&
          String(row.targetId) === String(branchFixture.targetId),
      ),
    );

    const branchAfterPhoto = finalizedPhotos.get("BRANCH-after");
    const deletedCloudinaryIds = [];
    const originalDestroy = cloudinary.uploader.destroy;
    cloudinary.uploader.destroy = async (publicId) => {
      deletedCloudinaryIds.push(publicId);
      return { result: "ok" };
    };
    try {
      const deleted = await invoke(
        createDeletePhotoHandler(),
        {
          params: { photoId: String(branchAfterPhoto._id) },
          user: {
            _id: branchFixture.ownerId,
            userType: "employee",
          },
        },
      );
      assert.equal(deleted.statusCode, 200);
    } finally {
      cloudinary.uploader.destroy = originalDestroy;
    }

    const deletedPhoto = await JobPhoto.findById(branchAfterPhoto._id);
    assert.equal(deletedPhoto.isExpired, true);
    assert.equal(deletedPhoto.url, null);
    assert.deepEqual(deletedCloudinaryIds, [branchAfterPhoto.publicId]);
    const updatedBranchJob = await Job.findById(branchFixture.job._id);
    assert.ok(
      !updatedBranchJob.afterPhotos.some((photoId) =>
        photoId.equals(branchAfterPhoto._id),
      ),
    );
  },
);
