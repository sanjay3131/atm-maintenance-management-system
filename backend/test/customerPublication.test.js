import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  Publication,
  Revision,
} from "../src/modules/customerPublications/publication.model.js";
import {
  commands,
  parse,
  sourceVersion,
  transition,
  visible,
  customerView,
  describe,
  change,
  published,
} from "../src/modules/customerPublications/publication.service.js";
import { pageOf } from "../src/modules/customerPublications/customerReads.js";
import { reportRows } from "../src/modules/customers/customerReports.controller.js";
import { installPublications } from "./publicationFixtures.js";
import User from "../src/modules/users/user.model.js";
import Customer from "../src/modules/customers/customer.model.js";
import ATM from "../src/modules/atms/atm.model.js";
import Job from "../src/modules/jobs/jobs.model.js";
import Notification from "../src/modules/notification/notification.model.js";
const id = () => String(new mongoose.Types.ObjectId());
const admin = { _id: id(), userType: "admin", firstName: "Reviewer" };
const now = new Date();
const bill = {
  invoice: "C-2026",
  gstPercent: "18",
  gstAmount: "18.00",
  total: "118.00",
};
function fixture(kind = "service") {
  const owner = { _id: id(), userId: id(), customerName: "First Bank" };
  const atm = {
    _id: id(),
    atmId: "A1",
    customer: id(),
    internalNotes: "private",
  };
  const source = {
    _id: id(),
    customerId: owner._id,
    atmId: atm._id,
    status: kind === "audit" ? "COMPLETED" : "APPROVED",
    completedAt: now,
    isDeleted: false,
    visitDate: now,
    gpsValidated: true,
    checklistCompleted: true,
    checklist: [{ item: "Door", response: "Good", remarks: "private" }],
    title: "Service",
    employeeRemarks: "private",
    laborCost: 400,
  };
  return {
    kind,
    source,
    owner,
    atm,
    photos: [{ _id: id(), url: "private", photoType: "before" }],
  };
}
function request(c, action, fields = {}) {
  return parse(commands, {
    action,
    revision: c.publication?.revision ?? 0,
    sourceVersion: sourceVersion(c),
    ...fields,
  });
}
function apply(c, action, fields = {}, actor = admin) {
  const next = transition(c, request(c, action, fields), actor, now);
  c.publication = {
    _id: c.kind + ":" + c.source._id,
    kind: c.kind,
    sourceId: c.source._id,
    customerId: c.owner._id,
    atmId: c.atm._id,
    ...c.publication,
    ...next,
  };
}
const review = { description: "Customer work", selectedEvidence: [] };
function publish(c) {
  apply(c, "review", c.kind === "audit" ? review : { ...review, bill });
  apply(c, "publish");
}
for (const kind of ["service", "audit"]) {
  test(kind + " hidden without explicit review and publication", () => {
    const c = fixture(kind);
    assert.equal(visible(c, c.owner._id), false);
    assert.throws(() => apply(c, "publish"));
    apply(c, "review", kind === "audit" ? review : { ...review, bill });
    assert.equal(visible(c, c.owner._id), false);
    apply(c, "publish");
    assert.equal(visible(c, c.owner._id), true);
    assert.equal(visible(c, c.atm.customer), false);
    c.atm.customer = id();
    assert.equal(visible(c, c.owner._id), true);
    assert.equal(visible(c, c.atm.customer), false);
    delete c.publication.publishedBy;
    assert.equal(visible(c, c.owner._id), false);
  });
  test(kind + " can be revoked and explicitly republished", () => {
    const c = fixture(kind);
    publish(c);
    apply(c, "revoke", { reason: "Correct details" });
    assert.equal(visible(c, c.owner._id), false);
    assert.throws(() => apply(c, "publish"));
    publish(c);
    assert.equal(c.publication.publishedRevision, 5);
    assert.equal(visible(c, c.owner._id), true);
  });
}
for (const status of [
  "COMPLETED",
  "VERIFIED",
  "REJECTED",
  "CANCELLED",
  "IN_PROGRESS",
]) {
  test(status + " cannot authorize a normal service", () => {
    const c = fixture();
    c.source.status = status;
    assert.throws(() => publish(c), /approval/);
  });
}
test("incomplete Audit, ambiguous owner and Branch fail closed", () => {
  const c = fixture("audit");
  c.source.gpsValidated = false;
  assert.throws(() => publish(c), /completed Audit/);
  const j = fixture();
  delete j.source.customerId;
  assert.throws(() => publish(j), /ownership/);
  j.source.branchId = id();
  assert.throws(() => publish(j), /ATM/);
});
test("normal services require reviewed billing and reject internal fields", () => {
  const c = fixture();
  assert.throws(() => apply(c, "review", review), /bill/);
  assert.throws(() =>
    apply(c, "review", { ...review, bill: { ...bill, labor: 100 } }),
  );
  assert.throws(() =>
    apply(c, "review", { ...review, bill: { ...bill, total: "-10" } }),
  );
  publish(c);
  const out = customerView(c.kind, c.publication.review.snapshot);
  assert.deepEqual(out.bill, bill);
  assert.doesNotMatch(
    JSON.stringify(out),
    /private|laborCost|customerId|approved|APPROVED/,
  );
});
test("No Bill Required needs a reason and an independent publish by an authorized user", () => {
  const c = fixture();
  for (const role of ["employee", "customer", "supervisor"])
    assert.throws(
      () =>
        apply(
          c,
          "no-bill",
          { ...review, reason: "Contract" },
          { ...admin, userType: role },
        ),
      (e) => e.statusCode === 403,
    );
  assert.throws(() => apply(c, "no-bill", { ...review, reason: " " }));
  apply(c, "no-bill", { ...review, reason: "Contract" });
  assert.equal(c.publication.review.reviewedBy, admin._id);
  assert.equal(visible(c, c.owner._id), false);
  apply(c, "publish", {}, { ...admin, userType: "superAdmin" });
  assert.equal(visible(c, c.owner._id), true);
  assert.equal(c.publication.review.snapshot.bill, undefined);
  assert.equal(c.publication.review.snapshot.reason, undefined);
});
test("recurring cleaning binds the valid occurrence and revision", () => {
  const c = fixture();
  c.source.recurringMaintenance = { planId: id(), occurrenceKey: "day" };
  assert.throws(() => publish(c), /cleaning/);
  c.cleaning = {
    _id: id(),
    revision: 1,
    recurringPlanId: c.source.recurringMaintenance.planId,
    recurringJobId: c.source._id,
    occurrenceKey: "day",
    atmId: c.atm._id,
    validityStatus: "VALID",
  };
  publish(c);
  assert.equal(visible(c, c.owner._id), true);
  c.cleaning.revision++;
  assert.equal(visible(c, c.owner._id), false);
  c.cleaning.validityStatus = "VOID";
  assert.throws(() => publish(c), /cleaning/);
});
test("bill revision, rework and stale or duplicate requests", () => {
  const c = fixture();
  c.cost = { _id: id(), draftRevision: 2 };
  apply(c, "review", { ...review, bill });
  const first = request(c, "publish");
  apply(c, "publish");
  assert.throws(
    () => transition(c, first, admin, now),
    (e) => e.statusCode === 409,
  );
  assert.throws(() => apply(c, "publish"));
  c.cost.draftRevision++;
  assert.equal(describe(c).state, "REVIEW_REQUIRED");
  assert.equal(visible(c, c.owner._id), false);
  assert.throws(() => apply(c, "publish"));
  apply(c, "review", { ...review, bill });
  const stale = request(c, "publish");
  c.cost.draftRevision++;
  assert.throws(() => transition(c, stale, admin, now));
  publish(c);
  c.source.status = "IN_PROGRESS";
  assert.equal(visible(c, c.owner._id), false);
});
test("stores only selected references and never exposes original URLs", () => {
  const c = fixture();
  assert.throws(() =>
    apply(c, "review", { ...review, bill, selectedEvidence: [id()] }),
  );
  apply(c, "review", { ...review, bill, selectedEvidence: [c.photos[0]._id] });
  apply(c, "publish");
  assert.deepEqual(c.publication.review.selectedEvidence, [c.photos[0]._id]);
  assert.doesNotMatch(
    JSON.stringify(c.publication.review.snapshot),
    /private|publicId|url/,
  );
  c.photos[0]._id = id();
  assert.equal(visible(c, c.owner._id), false);
});
test("immutable revision validation and publication schema accept reviewed snapshots", async () => {
  const c = fixture();
  publish(c);
  await new Publication(c.publication).validate();
  await new Revision({
    _id: id(),
    publicationId: c.publication._id,
    revision: 1,
    actor: admin._id,
    at: now,
    action: "review",
    customerId: c.owner._id,
    atmId: c.atm._id,
    review: c.publication.review,
  }).validate();
  await assert.rejects(
    Revision.updateOne({}, { action: "publish" }),
    /Immutable/,
  );
});
test("committed command flow, idempotent notifications and authorized reads", async (t) => {
  const c = fixture();
  c.photos = [];
  const { pubs } = installPublications(
    (model, k, fn) => t.mock.method(model, k, fn),
    [c.owner],
    [{ ...c.source, atmId: c.atm }],
    [],
    () => false,
  );
  const docs = [],
    events = [],
    notes = [];
  const mock = (target, key, fn) => t.mock.method(target, key, fn);
  mock(mongoose, "startSession", async () => ({
    id: { id: "test" },
    withTransaction: async (cb) => cb(),
    endSession: async () => {},
  }));
  const query = (value) => ({
    session() {
      return this;
    },
    sort() {
      return this;
    },
    lean: async () => value,
  });
  mock(Job, "findById", () => query(c.source));
  mock(Publication, "find", (q) =>
    query(
      docs.filter(
        (d) =>
          q.sourceId?.$in ||
          (q.customerId === d.customerId &&
            d.state === q.state &&
            (!q.sourceId || q.sourceId === d.sourceId)),
      ),
    ),
  );
  mock(Publication, "create", async ([d]) => docs.push(d));
  mock(Publication, "updateOne", async (q, u) => {
    assert.equal(q.revision, docs[0].revision);
    Object.assign(docs[0], u.$set);
    return { matchedCount: 1 };
  });
  mock(Revision, "create", async ([d]) => events.push(d));
  mock(Customer, "findById", () => query(c.owner));
  mock(User, "exists", () => ({ session: async () => true }));
  for (const m of [ATM, Job, Customer])
    mock(m.collection, "updateOne", async () => ({ matchedCount: 1 }));
  mock(Notification, "create", async (rows) => notes.push(...rows));
  const changeState = async (action, fields = {}) => {
    const cmd = request(c, action, fields);
    await change("service", c.source._id, cmd, admin);
    c.publication = docs[0];
    return cmd;
  };
  await changeState("review", { ...review, bill });
  assert.equal(notes.length, 0);
  const cmd = await changeState("publish");
  assert.deepEqual(
    notes.map((n) => n.title),
    ["Service Completed", "Bill Available"],
  );
  assert.ok(notes.every((n) => n.userId === c.owner.userId));
  await assert.rejects(change("service", c.source._id, cmd, admin));
  assert.equal(notes.length, 2);
  const rows = (await published(c.owner._id, "service")).map((r) => r.data);
  assert.equal(
    pageOf(rows, { page: 1, limit: 1 }, "service").pagination.total,
    1,
  );
  assert.equal(reportRows(rows, { dateFilter: {} }).length, 1);
  assert.deepEqual(await published(id(), "service", c.source._id), []);
  await changeState("revoke", { reason: "Correction" });
  assert.deepEqual(await published(c.owner._id, "service"), []);
  assert.deepEqual(
    events.map((e) => e.action),
    ["review", "publish", "revoke"],
  );
  assert.equal(pubs.length, 0);
});
