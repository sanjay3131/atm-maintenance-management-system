import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import cloudinary from "../src/config/cloudinary.js";
import Job from "../src/modules/jobs/jobs.model.js";
import JobPhoto from "../src/modules/jobPhotos/jobPhotos.model.js";
import JobPhotoUploadIntent from "../src/modules/jobPhotos/jobPhotoUploadIntent.model.js";
import {
  createUploadPhotosHandler,
  getJobPhotos,
} from "../src/modules/jobPhotos/jobPhotos.controller.js";
import { resolveJobPhotoTarget } from "../src/modules/jobPhotos/jobPhotoUpload.service.js";

const objectId = () => new mongoose.Types.ObjectId();

const validATMPhoto = (overrides = {}) => ({
  jobId: objectId(),
  atmId: objectId(),
  photoType: "before",
  publicId: `jobs/${objectId()}/before/photo`,
  url: "https://example.invalid/photo.jpg",
  uploadedBy: objectId(),
  ...overrides,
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

test("JobPhoto supports conditional ATM and Branch targets", async () => {
  const legacyATM = new JobPhoto(validATMPhoto());
  await legacyATM.validate();
  assert.equal(legacyATM.targetType, "ATM");

  const branchId = objectId();
  const branchPhoto = new JobPhoto(
    validATMPhoto({
      targetType: "BRANCH",
      atmId: undefined,
      branchId,
    }),
  );
  await branchPhoto.validate();
  assert.equal(String(branchPhoto.branchId), String(branchId));
  assert.equal(branchPhoto.atmId, undefined);
});

test("JobPhoto rejects missing, mismatched, and mixed target references", async (t) => {
  const invalidPhotos = [
    ["ATM without atmId", validATMPhoto({ atmId: undefined })],
    [
      "Branch without branchId",
      validATMPhoto({ targetType: "BRANCH", atmId: undefined }),
    ],
    [
      "Branch with an ATM reference",
      validATMPhoto({ targetType: "BRANCH", branchId: objectId() }),
    ],
    [
      "both target references",
      validATMPhoto({ branchId: objectId() }),
    ],
  ];

  for (const [label, input] of invalidPhotos) {
    await t.test(label, async () => {
      await assert.rejects(new JobPhoto(input).validate(), {
        name: "ValidationError",
      });
    });
  }
});

test("expired photos may clear URLs while active photos still require them", async () => {
  const activePhoto = new JobPhoto(validATMPhoto({ url: null }));
  await assert.rejects(activePhoto.validate(), (error) =>
    Boolean(error.errors.url),
  );

  const expiredPhoto = new JobPhoto(
    validATMPhoto({ isExpired: true, url: null }),
  );
  await expiredPhoto.validate();
});

test("JobPhoto retains ATM indexes and adds no target index", () => {
  const indexes = JobPhoto.schema.indexes().map(([fields]) => fields);
  assert.ok(indexes.some((fields) => fields.atmId === 1));
  assert.ok(
    indexes.some(
      (fields) => fields.atmId === 1 && fields.uploadedAt === 1,
    ),
  );
  assert.ok(indexes.every((fields) => !Object.hasOwn(fields, "branchId")));
});

test("job photo targets come from the Job and fail closed for invalid targets", () => {
  const atmId = objectId();
  assert.deepEqual(resolveJobPhotoTarget({ atmId }), {
    targetType: "ATM",
    atmId,
  });

  const branchId = objectId();
  assert.deepEqual(
    resolveJobPhotoTarget({
      targetType: "BRANCH",
      branchId,
      branchSnapshot: { branchId },
    }),
    { targetType: "BRANCH", branchId },
  );

  for (const job of [
    {},
    { targetType: "BRANCH", branchId },
    {
      targetType: "BRANCH",
      atmId,
      branchId,
      branchSnapshot: { branchId },
    },
    {
      targetType: "BRANCH",
      branchId,
      branchSnapshot: { branchId: objectId() },
    },
  ]) {
    assert.throws(() => resolveJobPhotoTarget(job), { statusCode: 409 });
  }
});

test("invalid Job targets are rejected before upload reservation or Cloudinary calls", async () => {
  const employeeId = objectId();
  const invalidBranchJob = {
    _id: objectId(),
    targetType: "BRANCH",
    assignedEmployeeId: employeeId,
    status: "IN_PROGRESS",
    beforePhotos: [],
    afterPhotos: [],
  };
  const originals = [
    [Job, "findById", Job.findById],
    [JobPhoto, "countDocuments", JobPhoto.countDocuments],
    [JobPhotoUploadIntent, "findOne", JobPhotoUploadIntent.findOne],
    [cloudinary.api, "resource", cloudinary.api.resource],
    [cloudinary.uploader, "upload_stream", cloudinary.uploader.upload_stream],
  ];
  let reservations = 0;
  let cloudinaryCalls = 0;
  Job.findById = async () => invalidBranchJob;
  JobPhoto.countDocuments = async () => 0;
  JobPhotoUploadIntent.findOne = () => {
    reservations += 1;
    throw new Error("invalid target should stop before reservation");
  };
  cloudinary.api.resource = async () => {
    cloudinaryCalls += 1;
  };
  cloudinary.uploader.upload_stream = () => {
    cloudinaryCalls += 1;
  };

  try {
    const result = await invoke(createUploadPhotosHandler(), {
      params: { jobId: String(invalidBranchJob._id) },
      body: {
        photoType: "before",
        clientPhotoId: "7d6f1c1a-6c8e-4e51-9c2a-0b1c2d3e4f50",
      },
      files: [
        {
          buffer: Buffer.from([0xff, 0xd8, 0xff]),
          originalname: "before.jpg",
          mimetype: "image/jpeg",
        },
      ],
      user: { _id: employeeId, userType: "employee" },
    });

    assert.equal(result.error.statusCode, 409);
    assert.equal(reservations, 0);
    assert.equal(cloudinaryCalls, 0);
  } finally {
    for (const [target, key, original] of originals) target[key] = original;
  }
});

test("Branch before and after uploads accept the authoritative Job target", async (t) => {
  const employeeId = objectId();
  const branchId = objectId();
  const job = {
    _id: objectId(),
    targetType: "BRANCH",
    branchId,
    branchSnapshot: { branchId },
    assignedEmployeeId: employeeId,
    status: "IN_PROGRESS",
    beforePhotos: [],
    afterPhotos: [],
  };
  const originals = [
    [Job, "findById", Job.findById],
    [JobPhoto, "countDocuments", JobPhoto.countDocuments],
    [JobPhotoUploadIntent, "findOne", JobPhotoUploadIntent.findOne],
    [cloudinary.api, "resource", cloudinary.api.resource],
    [cloudinary.uploader, "upload_stream", cloudinary.uploader.upload_stream],
  ];
  let reservations = 0;
  let cloudinaryCalls = 0;
  Job.findById = async () => job;
  JobPhoto.countDocuments = async () => 0;
  JobPhotoUploadIntent.findOne = () => {
    reservations += 1;
    throw new Error("invalid file must stop before reservation");
  };
  cloudinary.api.resource = async () => {
    cloudinaryCalls += 1;
  };
  cloudinary.uploader.upload_stream = () => {
    cloudinaryCalls += 1;
  };

  try {
    for (const photoType of ["before", "after"]) {
      await t.test(photoType, async () => {
        const result = await invoke(createUploadPhotosHandler(), {
          params: { jobId: String(job._id) },
          body: {
            photoType,
            clientPhotoId: "7d6f1c1a-6c8e-4e51-9c2a-0b1c2d3e4f50",
          },
          files: [
            {
              buffer: Buffer.from("not an image"),
              originalname: `${photoType}.jpg`,
              mimetype: "image/jpeg",
            },
          ],
          user: { _id: employeeId, userType: "employee" },
        });

        assert.equal(result.error.statusCode, 400);
        assert.match(result.error.message, /malformed or unsupported/);
        assert.equal(reservations, 0);
        assert.equal(cloudinaryCalls, 0);
      });
    }
  } finally {
    for (const [target, key, original] of originals) target[key] = original;
  }
});

test("historical ATM photos remain retrievable without targetType", async () => {
  const jobId = objectId();
  const employeeId = objectId();
  const historicalPhoto = JobPhoto.hydrate({
    _id: objectId(),
    jobId,
    atmId: objectId(),
    photoType: "before",
    publicId: "legacy/atm-photo",
    url: "https://example.invalid/legacy.jpg",
    uploadedBy: employeeId,
    isExpired: false,
  });
  const job = { _id: jobId, isDeleted: false };
  const originalJobFindById = Job.findById;
  const originalPhotoFind = JobPhoto.find;
  let queryFilter;
  Job.findById = async () => job;
  JobPhoto.find = (filter) => {
    queryFilter = filter;
    return {
      sort() {
        return this;
      },
      populate() {
        return this;
      },
      then(resolve, reject) {
        return Promise.resolve([historicalPhoto]).then(resolve, reject);
      },
    };
  };

  try {
    const result = await invoke(getJobPhotos, {
      params: { jobId: String(jobId) },
      user: { _id: employeeId, userType: "admin" },
    });

    assert.equal(result.statusCode, 200);
    assert.equal(queryFilter.jobId, String(jobId));
    assert.equal(result.body.data.photos.length, 1);
    assert.equal(result.body.data.photos[0].targetType, "ATM");
    assert.equal(
      String(result.body.data.photos[0].atmId),
      String(historicalPhoto.atmId),
    );
  } finally {
    Job.findById = originalJobFindById;
    JobPhoto.find = originalPhotoFind;
  }
});
