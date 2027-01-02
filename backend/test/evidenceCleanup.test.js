import test from "node:test";
import assert from "node:assert/strict";
import cloudinary from "../src/config/cloudinary.js";
import JobPhoto from "../src/modules/jobPhotos/jobPhotos.model.js";
import AMCPhoto from "../src/modules/amcPhotos/amcPhoto.model.js";
import { cleanupOldPhotos, cleanupPendingAuditPhotos } from "../src/config/cloudinaryCleanup.js";

async function scenario(t, type, result = "ok") {
  const photo = {
    _id: type,
    publicId: "jobs/test",
    ...(type === "authenticated"
      ? {
          storageProvider: "cloudinary",
          deliveryType: "authenticated",
          resourceType: "image",
          assetId: "asset",
          assetVersion: 1,
          format: "jpg",
          url: "https://res.cloudinary.com/fixture/image/authenticated/v1/jobs/test.jpg",
        }
      : {}),
    uploadedAt: new Date(0),
    isExpired: false,
    async save() {
      this.saved = true;
    },
  };
  t.mock.method(JobPhoto, "find", async () => [photo]);
  const calls = [];
  t.mock.method(cloudinary.uploader, "destroy", async (_publicId, options) => {
    calls.push(options);
    return { result };
  });
  return { photo, calls };
}
test("retention cleanup uses authenticated delivery type", async (t) => {
  cloudinary.config({ cloud_name: "fixture", api_secret: "fixture-only" });
  const { photo, calls } = await scenario(t, "authenticated");
  const result = await cleanupOldPhotos();
  assert.equal(calls[0].type, "authenticated");
  assert.equal(result.deleted, 1);
  assert.equal(photo.retentionExpired, true);
});
test("legacy cleanup retains upload delivery and original expiry", async (t) => {
  const { photo, calls } = await scenario(t, "legacy");
  await cleanupOldPhotos();
  assert.equal(calls[0].type, "upload");
  assert.ok(photo.saved);
});
test("temporary provider failure keeps photo active for retry", async (t) => {
  const { photo } = await scenario(t, "authenticated", "error");
  const original = console.error;
  console.error = () => {};
  try {
    const result = await cleanupOldPhotos();
    assert.equal(result.failed, 1);
    assert.equal(photo.isExpired, false);
    assert.ok(!photo.saved);
  } finally {
    console.error = original;
  }
});

test("Audit cleanup retries a failed provider deletion", async (t) => {
  const photo = {
    _id: "audit-photo", publicId: "audits/test",
    storageProvider: "cloudinary", deliveryType: "authenticated",
    resourceType: "image", assetId: "asset", assetVersion: 1,
    format: "jpg",
    url: "https://res.cloudinary.com/fixture/image/authenticated/v1/audits/test.jpg",
    storageDeletionPending: true,
  };
  t.mock.method(AMCPhoto, "find", async () => [photo]);
  t.mock.method(AMCPhoto, "updateOne", async (_filter, update) => {
    photo.storageDeletionPending = update.$set.storageDeletionPending;
    return { matchedCount: 1 };
  });
  let result = "error";
  t.mock.method(cloudinary.uploader, "destroy", async (_id, options) => {
    assert.equal(options.type, "authenticated");
    return { result };
  });
  const first = await cleanupPendingAuditPhotos();
  assert.equal(first.failed, 1);
  assert.equal(photo.storageDeletionPending, true);
  result = "not found";
  const second = await cleanupPendingAuditPhotos();
  assert.equal(second.deleted, 1);
  assert.equal(photo.storageDeletionPending, false);
});
