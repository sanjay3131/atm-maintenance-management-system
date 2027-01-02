import test from "node:test";
import assert from "node:assert/strict";
import cloudinary from "../src/config/cloudinary.js";
import router from "../src/modules/customerPublications/internalEvidence.routes.js";
import JobPhoto from "../src/modules/jobPhotos/jobPhotos.model.js";
import Job from "../src/modules/jobs/jobs.model.js";
import AuditPhoto from "../src/modules/amcPhotos/amcPhoto.model.js";
import Audit from "../src/modules/amc/amc.model.js";
import Employee from "../src/modules/employees/employee.model.js";

cloudinary.config({ cloud_name: "fixture", api_secret: "fixture-only" });
const id = "64b000000000000000000002";
const parentId = "64b000000000000000000001";
const atmId = "64b000000000000000000003";
const employeeId = "64b000000000000000000004";
const photo = {
  _id: id,
  jobId: parentId,
  amcId: parentId,
  atmId,
  photoType: "before",
  isExpired: false,
  publicId: "jobs/test",
  assetId: "asset",
  storageProvider: "cloudinary",
  deliveryType: "authenticated",
  resourceType: "image",
  assetVersion: 123,
  format: "jpg",
  url: "https://res.cloudinary.com/fixture/image/authenticated/v123/jobs/test.jpg",
};
const bytes = Uint8Array.from([255, 216, 255, 217]);
const handler = router.stack.at(-1).route.stack[0].handle;
const invoke = (req, res) =>
  new Promise((resolve, reject) => {
    handler(
      req,
      {
        ...res,
        send(value) {
          res.send(value);
          resolve();
        },
      },
      reject,
    );
  });
async function fixture(t, kind = "service") {
  const current = { ...photo };
  const parent = {
    _id: parentId,
    atmId,
    isDeleted: false,
    assignedEmployeeId: employeeId,
    employeeId,
    beforePhotos: [id],
    photos: [id],
  };
  t.mock.method(
    kind === "service" ? JobPhoto : AuditPhoto,
    "findById",
    async () => current,
  );
  t.mock.method(
    kind === "service" ? Job : Audit,
    "findById",
    async () => parent,
  );
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    assert.equal(options.redirect, "error");
    return new Response(bytes, { headers: { "Content-Type": "image/jpeg" } });
  });
  const req = {
    user: { _id: employeeId, userType: "employee" },
    params: { kind, id, variant: "thumbnail" },
  };
  const res = {
    set() {
      return this;
    },
    type(value) {
      assert.equal(value, "image/jpeg");
      return this;
    },
    send(value) {
      assert.deepEqual(value, Buffer.from(bytes));
    },
  };
  return { current, parent, req, res };
}
test("authorized employee and Admin receive bounded authenticated thumbnails", async (t) => {
  const f = await fixture(t);
  await invoke(f.req, f.res);
  f.req.user.userType = "admin";
  await invoke(f.req, f.res);
});
test("authorized Audit employee receives the same private preview", async (t) => {
  const f = await fixture(t, "audit");
  f.req.params.variant = "preview";
  await invoke(f.req, f.res);
});
for (const [name, change] of [
  ["foreign employee", (f) => (f.req.user._id = "other")],
  ["expired evidence", (f) => (f.current.isExpired = true)],
  ["replaced evidence", (f) => (f.parent.beforePhotos = [])],
  ["wrong source", (f) => (f.current.atmId = "other")],
  ["public asset", (f) => delete f.current.assetId],
])
  test(name + " is denied", async (t) => {
    const f = await fixture(t);
    change(f);
    await assert.rejects(
      invoke(f.req, f.res),
      (error) => error.statusCode === 404,
    );
  });
test("Audit Supervisor access checks employee supervision", async (t) => {
  const f = await fixture(t, "audit");
  f.req.user.userType = "supervisor";
  t.mock.method(Employee, "exists", async () => false);
  await assert.rejects(
    invoke(f.req, f.res),
    (error) => error.statusCode === 404,
  );
});
