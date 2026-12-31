import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  monday,
  upcoming,
  items,
  defaults,
  Report,
  Policy,
  Completion,
} from "../src/modules/vehicles/maintenance.js";
import { toAsiaKolkataDateKey } from "../src/modules/vehicles/vehicle.utils.js";
import router, {
  responses,
  validatePhoto,
} from "../src/modules/vehicles/maintenance.routes.js";
import Vehicle from "../src/modules/vehicles/vehicle.model.js";
import Daily from "../src/modules/vehicles/vehicleDailyMileage.model.js";
import Usage from "../src/modules/vehicles/vehicleUsageSession.model.js";
import Employee from "../src/modules/employees/employee.model.js";
import Attendance from "../src/modules/attendance/attendance.model.js";
import { checkInForEmployee } from "../src/modules/attendance/attendance.service.js";
import User from "../src/modules/users/user.model.js";
import Notification from "../src/modules/notification/notification.model.js";

test("Monday starts at Kolkata midnight, absent employees keep the same week", () => {
  for (const [utc, expected] of [
    ["2026-10-04T18:29Z", "2026-09-28"],
    ["2026-10-04T18:30Z", "2026-10-05"],
    ["2026-10-11T18:29Z", "2026-10-05"],
  ])
    assert.equal(monday(toAsiaKolkataDateKey(new Date(utc))), expected);
});
test("independent intervals, corrections, shared completions and invalid files", () => {
  const v = { initialOdometerKm: 50, currentOdometerKm: 1050 };
  const records = [{ item: "chain", km: 900, week: "2026-10-05" }];
  const rows = upcoming(
    v,
    records,
    { ...defaults, filter: 2000, brake: null },
    "2026-10-05",
  );
  assert.deepEqual(
    rows.slice(0, 4).map((r) => r.remaining),
    [1000, 0, null, 850],
  );
  assert.equal(rows[2].status, "Not configured");
  assert.equal(rows[4].status, "Pending");
  assert.throws(() => responses(rows, { chain: "Completed" }));
  assert.throws(() => responses(rows, { clutch: "Not due" }));
  assert.throws(() =>
    validatePhoto({ mimetype: "image/jpeg", buffer: Buffer.from("text") }),
  );
  v.currentOdometerKm = 800;
  assert.equal(
    upcoming(v, records, defaults, "2026-10-12")[3].status,
    "Review required",
  );
});
test("employee gate, optional bill, shared bike, transfer and issue reporting", async (t) => {
  const id = () => new mongoose.Types.ObjectId().toString();
  let employee = id();
  const bike = {
    _id: id(),
    initialOdometerKm: 0,
    currentOdometerKm: 1000,
    serviceStateRevision: 1,
    registrationNumber: "TN01",
    primaryAssignedEmployeeId: employee,
  };
  let vehicles = [bike];
  const reports = [],
    services = [],
    notifications = [];
  const query = (value) => ({
    populate() {
      return this;
    },
    sort() {
      return this;
    },
    session() {
      return this;
    },
    select() {
      return this;
    },
    lean: async () => value,
    then: (a, b) => Promise.resolve(value).then(a, b),
  });
  const mock = (model, key, fn) => t.mock.method(model, key, fn);
  mock(mongoose, "startSession", async () => ({
    withTransaction: (fn) => fn(),
    endSession: async () => {},
  }));
  mock(Employee, "findOne", () =>
    query({
      _id: employee,
      status: "active",
      userId: {
        _id: employee,
        status: "active",
        userType: "employee",
        firstName: "Tester",
      },
    }),
  );
  mock(Attendance, "findOne", async () => null);
  mock(Attendance, "create", async (a) => a);
  for (const m of [Daily, Usage]) mock(m, "find", () => query([]));
  mock(Vehicle, "find", () => query(vehicles));
  mock(Vehicle, "findById", () => query(bike));
  mock(Vehicle, "updateOne", async () => ({ matchedCount: 1 }));
  mock(Policy, "findById", () => query(null));
  mock(Report, "exists", ({ _id }) =>
    query(reports.find((r) => r._id === _id)),
  );
  mock(Report, "create", async ([r]) => {
    await new Report(r).validate();
    reports.push(r);
  });
  mock(Report, "find", ({ vehicleId }) =>
    query(reports.filter((r) => r.vehicleId === vehicleId)),
  );
  mock(Report, "findById", (key) => query(reports.find((r) => r._id === key)));
  mock(Completion, "aggregate", () =>
    query(services.map((latest) => ({ latest }))),
  );
  mock(Completion, "insertMany", async (rows) => services.push(...rows));
  mock(User, "find", () => query([{ _id: id() }, { _id: id() }]));
  mock(Notification, "create", async (docs, options) => {
    assert.equal(options.ordered, true);
    notifications.push(...docs);
    return [];
  });
  async function request(path, body, params = {}, file, role = "employee") {
    const stack = router.stack.find((r) => r.route.path === path).route.stack;
    const req = { user: { _id: employee, userType: role }, body, params, file };
    let result;
    const res = {
      json: (v) => (result = v),
      sendStatus: (v) => (result = v),
      set() {
        return this;
      },
      type() {
        return this;
      },
      send: (v) => (result = v),
    };
    stack[0].handle(req, res, () => {});
    await stack.at(-1).handle(req, res);
    return result;
  }
  const check = () => checkInForEmployee({ _id: employee });
  await assert.rejects(check(), /weekly vehicle checklist/);
  const { week, submitted } = await request("/mine");
  assert.equal(submitted, false);
  const body = {
    week,
    vehicleId: bike._id,
    km: 1000,
    ...Object.fromEntries(items.map((i) => [i, "Pending"])),
  };
  assert.equal(await request("/checklist", body), 201);
  assert.equal(services.length, 0);
  assert.equal((await check()).employeeId, employee);
  await assert.rejects(request("/checklist", body), /Already submitted/);
  const original = employee;
  employee = id();
  bike.primaryAssignedEmployeeId = employee;
  const file = {
    mimetype: "image/png",
    buffer: Buffer.from("89504e470d0a1a0a", "hex"),
  };
  await request(
    "/checklist",
    { ...body, filter: "Completed", clutch: "Completed" },
    {},
    file,
  );
  assert.equal(services.length, 2);
  assert.equal(services[0].reportId, services[1].reportId);
  employee = id();
  bike.primaryAssignedEmployeeId = employee;
  await assert.rejects(
    request("/checklist", { ...body, filter: "Completed" }),
    /Maintenance changed/,
  );
  await request("/issue", {
    ...body,
    description: "Loose mirror",
    token: crypto.randomUUID(),
  });
  assert.equal(notifications.length, 2);
  const history = await request(
    "/history/:id",
    null,
    { id: bike._id },
    null,
    "admin",
  );
  assert.equal(history.reports[0].employeeId, original);
  assert.equal(history.reports.at(-1).status, "Open");
  const params = { key: services[0].reportId };
  await assert.rejects(request("/photo/:key", null, params), /permission/);
  assert.deepEqual(
    await request("/photo/:key", null, params, null, "superAdmin"),
    file.buffer,
  );
  const issue = reports.at(-1);
  mock(Report, "updateOne", async (filter, update) => {
    assert.equal(filter._id, issue._id);
    assert.equal(filter.kind, "issue");
    issue.status = update.$set.status;
    return { matchedCount: 1 };
  });
  const issueKey = { key: issue._id };
  await assert.rejects(request("/issues/:key", {status:"Resolved"}, issueKey), /permission/);
  for (const status of ["In progress", "Resolved"]) {
    await request("/issues/:key", {status}, issueKey, null, "admin");
    assert.equal(issue.status, status);
  }
  vehicles = [];
  assert.equal((await check()).employeeId, employee);
});
