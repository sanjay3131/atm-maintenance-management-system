import test from "node:test";
import assert from "node:assert/strict";
import cloudinary from "../src/config/cloudinary.js";
import {
  aged,
  protectedVersion,
  imageBytes,
} from "../src/modules/customerPublications/evidenceStorage.js";
cloudinary.config({ cloud_name: "fixture", api_secret: "fixture-only" });
const photo = {
  publicId: "jobs/test",
  storageProvider: "cloudinary",
  deliveryType: "authenticated",
  resourceType: "image",
  assetId: "asset",
  assetVersion: 123,
  format: "jpg",
  url: "https://res.cloudinary.com/fixture/image/authenticated/v123/jobs/test.jpg",
};
test("trusted versioned authenticated image", () =>
  assert.equal(protectedVersion(photo), "123"));
for (const url of [
  photo.url.replace("authenticated", "upload"),
  photo.url.replace("fixture", "other"),
  photo.url.replace("res.cloudinary.com", "example.org"),
  photo.url.replace("test.jpg", "other.jpg"),
])
  test("rejects mismatched storage " + url, () =>
    assert.equal(protectedVersion({ ...photo, url }), null),
  );
test("job age independent of audit retention", () => {
  assert.ok(aged("service", { uploadedAt: new Date(0) }));
  assert.ok(!aged("audit", { uploadedAt: new Date(0) }));
});
test("bounded JPEG proxy with redirects disabled", async () => {
  const jpg = Uint8Array.from([255, 216, 255, 217]);
  assert.deepEqual(
    await imageBytes(photo, "thumbnail", async (url, options) => {
      assert.equal(options.redirect, "error");
      assert.ok(options.signal);
      return new Response(jpg, { headers: { "Content-Type": "image/jpeg" } });
    }),
    Buffer.from(jpg),
  );
});
for (const response of [
  () => Promise.reject(Error()),
  () => new Response("invalid"),
  () => new Response("wrong", { headers: { "Content-Type": "image/jpeg" } }),
  () =>
    new Response("", {
      headers: { "Content-Type": "image/jpeg", "Content-Length": "99999999" },
    }),
])
  test("upstream errors are rejected", () =>
    assert.rejects(imageBytes(photo, "preview", response)));
