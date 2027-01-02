import test from "node:test";
import assert from "node:assert/strict";
import cloudinary from "../src/config/cloudinary.js";
import router from "../src/modules/customerPublications/evidence.routes.js";
import { installPublications } from "./publicationFixtures.js";
import { Publication } from "../src/modules/customerPublications/publication.model.js";
import { sourceVersion } from "../src/modules/customerPublications/publication.service.js";
import Job from "../src/modules/jobs/jobs.model.js";
import Customer from "../src/modules/customers/customer.model.js";
import JobPhoto from "../src/modules/jobPhotos/jobPhotos.model.js";
cloudinary.config({ cloud_name: "fixture", api_secret: "fixture-only" });
const query = (value) => ({
  session() {
    return this;
  },
  lean: async () => value,
});
async function fixture(t) {
  const id = "64b000000000000000000001",
    pid = "64b000000000000000000002",
    owner = { _id: "64b000000000000000000003", userId: "user" };
  const { pubs, sources } = installPublications(
    (m, k, f) => t.mock.method(m, k, f),
    [owner],
    [
      {
        _id: id,
        status: "APPROVED",
        isDeleted: false,
        customerId: owner._id,
        beforePhotos: [pid],
      },
    ],
    [],
  );
  const source = sources.service[0],
    pub = pubs[0],
    photo = {
      _id: pid,
      jobId: id,
      atmId: source.atmId,
      uploadedAt: new Date(),
      photoType: "before",
      publicId: "fixture/image",
      storageProvider: "cloudinary",
      deliveryType: "authenticated",
      resourceType: "image",
      assetId: "asset",
      assetVersion: 123,
      format: "jpg",
      url: "https://res.cloudinary.com/fixture/image/authenticated/v123/fixture/image.jpg",
      isExpired: false,
    };
  t.mock.method(Job, "findById", () => query(source));
  t.mock.method(Publication, "find", () => query([pub]));
  t.mock.method(Customer, "findOne", async () => owner);
  t.mock.method(JobPhoto, "find", (q) =>
    query(q.jobId.$in.includes(photo.jobId) ? [photo] : []),
  );
  pub.review.selectedEvidence = [pid];
  pub.review.assetVersions = {
    [pid]: [
      pid,
      "before",
      photo.publicId,
      photo.url,
      photo.assetVersion,
      photo.assetId,
      false,
      photo.updatedAt,
    ],
  };
  pub.review.sourceVersion = sourceVersion({
    source,
    photos: [photo],
    kind: "service",
    publication: pub,
  });
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(Uint8Array.from([255, 216, 255, 217]), {
        headers: { "Content-Type": "image/jpeg" },
      }),
  );
  const req = {
    params: {
      id,
      kind: "service",
      revision: "2",
      variant: "thumbnail",
      photo: pid,
    },
    user: { _id: "user", userType: "customer", status: "active" },
  };
  const handler = router.stack.at(-1).route.stack[0].handle;
  const send = () =>
    handler(req, {
      type() {
        return this;
      },
      send(bytes) {
        assert.equal(bytes.length, 4);
      },
    });
  return { source, pub, photo, req, send };
}
test("selected authenticated evidence reaches binary handler", async (t) => {
  await (await fixture(t)).send();
});
for (const [label, change] of Object.entries({
  anonymous: (f) => delete f.req.user,
  foreign: (f) => (f.pub.customerId = "another"),
  unpublished: (f) => (f.pub.state = "READY"),
  revoked: (f) => (f.pub.state = "REVOKED"),
  unselected: (f) => (f.pub.review.selectedEvidence = []),
  superseded: (f) => (f.req.params.revision = "1"),
  expired: (f) => (f.photo.uploadedAt = new Date(0)),
  deleted: (f) => (f.photo.isExpired = true),
  replaced: (f) => (f.photo.publicId = "replacement"),
  unrelated: (f) => (f.photo.jobId = "unrelated"),
  reopened: (f) => (f.source.status = "OPEN"),
  variant: (f) => (f.req.params.variant = "original"),
}))
  test(label + " request denied", async (t) => {
    const f = await fixture(t);
    change(f);
    await assert.rejects(f.send(), (e) => e.statusCode === 404);
  });
test("retention expiry preserves the record fingerprint", async (t) => {
  const f = await fixture(t);
  f.photo.uploadedAt = new Date(Date.now() - 31 * 86400000);
  f.pub.review.sourceVersion = sourceVersion({
    source: f.source,
    photos: [f.photo],
    publication: f.pub,
    kind: "service",
  });
  Object.assign(f.photo, {
    retentionExpired: true,
    isExpired: true,
    expiredAt: new Date(),
    url: null,
  });
  assert.equal(
    sourceVersion({
      source: f.source,
      photos: [f.photo],
      publication: f.pub,
      kind: "service",
    }),
    f.pub.review.sourceVersion,
  );
});
