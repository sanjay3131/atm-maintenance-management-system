import mongoose from "mongoose";
import Bank from "../src/modules/banks/bank.model.js";
import Region from "../src/modules/region/region.model.js";
import District from "../src/modules/districts/district.models.js";
import User from "../src/modules/users/user.model.js";
import { installPublications } from "./publicationFixtures.js";
import test from "node:test";
import assert from "node:assert/strict";
import PDFDocument from "pdfkit";
import ATM from "../src/modules/atms/atm.model.js";
import AMC from "../src/modules/amc/amc.model.js";
import Customer from "../src/modules/customers/customer.model.js";
import Employee from "../src/modules/employees/employee.model.js";
import Job from "../src/modules/jobs/jobs.model.js";
import JobHistory from "../src/modules/jobs/jobHistory.model.js";
import {
  getCustomerJobDetail,
  getCustomerById,
  getCustomerJobPhotos,
  getCustomerJobs,
} from "../src/modules/customers/customer.controller.js";
import { getJobPhotos } from "../src/modules/jobPhotos/jobPhotos.controller.js";
import {
  createJob,
  getAllJobs,
  getJobById,
  getJobHistory,
} from "../src/modules/jobs/jobs.controller.js";
import {
  downloadAMCReport,
  getAMCById,
} from "../src/modules/amc/amc.controller.js";
import { getAMCPhotos } from "../src/modules/amcPhotos/amcPhoto.controller.js";

const customerAId = "64b000000000000000000001";
const customerBId = "64b000000000000000000002";
const userAId = "64b000000000000000000011";
const userBId = "64b000000000000000000012";
const atmId = "64b000000000000000000021";
const jobAId = "64b000000000000000000031";
const jobBId = "64b000000000000000000032";
const amcAId = "64b000000000000000000041";
const amcBId = "64b000000000000000000042";

const customerA = {
  _id: customerAId,
  userId: userAId,
  isActive: true,
  isDeleted: false,
  atmIds: [atmId],
};
const customerB = {
  _id: customerBId,
  userId: userBId,
  isActive: true,
  isDeleted: false,
  atmIds: [atmId],
};

function query(value) {
  return {
    session() {
      return this;
    },
    lean() {
      return Promise.resolve(value);
    },
    populate() {
      return this;
    },
    sort() {
      return this;
    },
    skip() {
      return this;
    },
    limit() {
      return this;
    },
    select() {
      return this;
    },
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject);
    },
  };
}

function invoke(handler, req) {
  return new Promise((resolve, reject) => {
    const res = {
      headers: {},
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ status: this.statusCode, body });
        return this;
      },
      setHeader(name, value) {
        this.headers[name] = value;
      },
      send(body) {
        resolve({
          status: this.statusCode ?? 200,
          headers: this.headers,
          body,
        });
        return this;
      },
    };
    handler(req, res, reject);
  });
}

function customerRequest(userId, queryParams = {}) {
  return {
    user: { _id: userId, userType: "customer", status: "active" },
    query: queryParams,
    params: {},
  };
}

function customerProfileLookup() {
  return async (filter) =>
    [customerA, customerB].find(
      (customer) =>
        String(customer.userId) === String(filter.userId) &&
        (!filter.isActive || customer.isActive) &&
        customer.isDeleted === filter.isDeleted,
    ) ?? null;
}

function amcRecord(id, ownerId, status = "COMPLETED") {
  return {
    _id: id,
    amcId: `AMC-${id.slice(-3)}`,
    atmId: {
      _id: atmId,
      atmId: "ATM-21",
      locationName: "Branch",
      customer: customerBId,
    },
    customerId: { _id: ownerId },
    employeeId: {
      _id: "64b000000000000000000051",
      firstName: "Private",
      lastName: "Employee",
      email: "employee@example.test",
      phoneNumber: "555-5555",
    },
    status,
    checklist: [{ item: "door", response: "Good" }],
    gpsDistance: 4,
    isDeleted: false,
  };
}

function jobRecord(id, ownerId, status = "APPROVED") {
  const record = {
    _id: id,
    jobId: `JOB-${id.slice(-3)}`,
    title: "ATM repair",
    description: "Replace the card reader",
    atmId: {
      _id: atmId,
      atmId: "ATM-21",
      locationName: "Branch",
      customer: customerBId,
    },
    customerId: ownerId,
    status,
    isDeleted: false,
    workType: "repair",
    priority: "medium",
    employeeRemarks: "Internal employee remark",
    cancellationReason: "Internal reason",
    gpsDistance: 3,
    assignedEmployeeId: { firstName: "Private", phoneNumber: "555-5555" },
    createdBy: { firstName: "Private" },
  };
  Object.defineProperty(record, "toObject", {
    value: () => ({ ...record }),
  });
  return record;
}

function publishedFixtures(t) {
  t.mock.method(Customer, "findOne", customerProfileLookup());
  return installPublications(
    (model, k, fn) => t.mock.method(model, k, fn),
    [customerA, customerB],
    [
      jobRecord(jobAId, customerAId),
      jobRecord(jobBId, customerBId),
      jobRecord("64b000000000000000000033", null),
    ],
    [amcRecord(amcAId, customerAId), amcRecord(amcBId, customerBId)],
  );
}
test("customer identity comes from the authenticated user, never a supplied customer ID", async (t) => {
  publishedFixtures(t);
  const result = await invoke(
    getCustomerJobs,
    customerRequest(userBId, { customerId: customerAId }),
  );
  assert.deepEqual(
    result.body.data.jobs.map((j) => j._id),
    [jobBId],
  );
});

test("missing, deleted, and inactive customer profiles fail closed", async () => {
  const originalFindOne = Customer.findOne;
  const lookups = [];
  Customer.findOne = async (filter) => {
    lookups.push(filter);
    return null;
  };

  try {
    for (const userId of [userAId, userBId, "64b000000000000000000013"]) {
      await assert.rejects(
        invoke(getCustomerJobs, customerRequest(userId)),
        (error) => error.statusCode === 404,
      );
    }
    assert.equal(lookups.length, 3);
    assert.ok(
      lookups.every(
        (filter) =>
          filter.isActive === true &&
          filter.isDeleted === false &&
          !Object.hasOwn(filter, "customerId"),
      ),
    );
    for (const status of ["inactive", "blocked"]) {
      await assert.rejects(
        invoke(getCustomerJobs, {
          ...customerRequest(userAId),
          user: {
            _id: userAId,
            userType: "customer",
            status,
          },
        }),
        (error) => error.statusCode === 404,
      );
    }
    assert.equal(lookups.length, 3);
  } finally {
    Customer.findOne = originalFindOne;
  }
});

for (const handler of [getAllJobs, getCustomerJobs]) {
  test("job lists scope filters, pagination and safe fields to published historical ownership", async (t) => {
    const { pubs } = publishedFixtures(t);
    const req = customerRequest(userAId, {
      customerId: customerBId,
      atmId,
      status: "APPROVED",
    });
    const result = await invoke(handler, req);
    assert.deepEqual(
      result.body.data.jobs.map((j) => j._id),
      [jobAId],
    );
    assert.equal(result.body.data.pagination.total, 1);
    assert.equal(result.body.data.jobs[0].employeeRemarks, undefined);
    assert.equal(result.body.data.jobs[0].cancellationReason, undefined);
    await assert.rejects(
      invoke(handler, customerRequest(userAId, { status: "PENDING" })),
      (e) => e.statusCode === 400,
    );
    pubs[0].state = "REVOKED";
    const empty = await invoke(handler, req);
    assert.equal(empty.body.data.pagination.total, 0);
    assert.deepEqual(empty.body.data.jobs, []);
  });
}
for (const handler of [getJobById, getCustomerJobDetail]) {
  test("published job detail preserves original ownership after transfer", async (t) => {
    publishedFixtures(t);
    for (const [user, id] of [
      [userAId, jobAId],
      [userBId, jobBId],
    ]) {
      const result = await invoke(handler, {
        ...customerRequest(user),
        params: { id, jobId: id },
      });
      assert.equal(result.body.data._id, id);
      assert.equal(result.body.data.atmId.customer, undefined);
      assert.equal(result.body.data.assignedEmployeeId, undefined);
    }
    for (const id of [jobBId, "64b000000000000000000033"])
      await assert.rejects(
        invoke(handler, {
          ...customerRequest(userAId),
          params: { id, jobId: id },
        }),
        (e) => e.statusCode === 404,
      );
  });
}

test("admin and employee job lists retain their existing scopes", async () => {
  const originalCustomerFindOne = Customer.findOne;
  const originalJobFind = Job.find;
  const originalCount = Job.countDocuments;
  const filters = [];
  Customer.findOne = async () => null;
  Job.find = (filter) => {
    filters.push(filter);
    return query([]);
  };
  Job.countDocuments = async () => 0;

  try {
    await invoke(getAllJobs, {
      user: { _id: userAId, userType: "admin" },
      query: { customerId: customerBId, status: "PENDING" },
    });
    await invoke(getAllJobs, {
      user: { _id: userAId, userType: "employee" },
      query: { status: "IN_PROGRESS" },
    });
    assert.deepEqual(filters[0], {
      isDeleted: false,
      status: "PENDING",
      customerId: customerBId,
    });
    assert.deepEqual(filters[1], {
      isDeleted: false,
      assignedEmployeeId: userAId,
      status: "IN_PROGRESS",
    });
  } finally {
    Customer.findOne = originalCustomerFindOne;
    Job.find = originalJobFind;
    Job.countDocuments = originalCount;
  }
});

test("admin and assigned employees retain full job-detail access", async () => {
  const originalFindById = Job.findById;
  const originalEmployeeFind = Employee.find;
  const employeeJob = jobRecord(jobAId, customerAId);
  employeeJob.assignedEmployeeId = {
    _id: userAId,
    firstName: "Assigned",
    lastName: "Employee",
  };
  Job.findById = () => query(employeeJob);
  Employee.find = () => ({
    select() {
      return {
        lean: async () => [],
      };
    },
  });

  try {
    const admin = await invoke(getJobById, {
      user: { _id: userBId, userType: "admin", status: "active" },
      params: { id: jobAId },
    });
    assert.equal(admin.status, 200);
    assert.equal(admin.body.data.employeeRemarks, "Internal employee remark");

    const employee = await invoke(getJobById, {
      user: { _id: userAId, userType: "employee", status: "active" },
      params: { id: jobAId },
    });
    assert.equal(employee.status, 200);
    assert.equal(
      employee.body.data.employeeRemarks,
      "Internal employee remark",
    );
  } finally {
    Job.findById = originalFindById;
    Employee.find = originalEmployeeFind;
  }
});

test("new job ownership snapshots derive from the ATM and reject a forged customer ID", async (t) => {
  const geographyStatus = "MAPPED";
  const bankId = "bank",
    regionId = "region",
    districtId = "district";
  t.mock.method(mongoose, "startSession", async () => ({
    withTransaction: (operation) => operation(),
    endSession: async () => {},
  }));
  t.mock.method(Bank, "findById", () => query({ _id: bankId, isActive: true }));
  t.mock.method(Region, "findById", () =>
    query({ _id: regionId, bankId, geographyStatus }),
  );
  t.mock.method(District, "findById", () =>
    query({ _id: districtId, regionId, bankId, geographyStatus }),
  );
  t.mock.method(District, "updateOne", async () => ({ matchedCount: 1 }));
  t.mock.method(User, "find", () => query([]));
  t.mock.method(Employee, "find", () => query([]));
  const originalAtmFindById = ATM.findById;
  const originalJobCount = Job.countDocuments;
  const originalJobCreate = Job.create;
  const originalJobFindById = Job.findById;
  const originalHistoryCreate = JobHistory.create;
  let createdJob;
  ATM.findById = () =>
    query({
      _id: atmId,
      bankId,
      regionId,
      districtId,
      geographyStatus,
      customer: customerBId,
      isDeleted: false,
    });
  Job.countDocuments = async () => 0;
  Job.create = async (data) => {
    [createdJob] = data;
    return [{ _id: jobBId }];
  };
  Job.findById = () => query(jobRecord(jobBId, customerBId, "PENDING"));
  JobHistory.create = async () => {};

  try {
    await assert.rejects(
      invoke(createJob, {
        user: { _id: userAId, userType: "admin", status: "active" },
        body: {
          title: "ATM repair",
          atmId,
          customerId: customerAId,
        },
      }),
      (error) => error.statusCode === 400,
    );
    assert.equal(createdJob, undefined);

    const result = await invoke(createJob, {
      user: { _id: userAId, userType: "admin", status: "active" },
      body: { title: "ATM repair", atmId },
      headers: {},
    });
    assert.equal(result.status, 201);
    assert.equal(String(createdJob.customerId), customerBId);
  } finally {
    ATM.findById = originalAtmFindById;
    Job.countDocuments = originalJobCount;
    Job.create = originalJobCreate;
    Job.findById = originalJobFindById;
    JobHistory.create = originalHistoryCreate;
  }
});

test("customer job history denies foreign, incomplete, and ambiguous jobs and returns only safe fields", async (t) => {
  publishedFixtures(t);
  const originalCustomerFindOne = Customer.findOne;
  const originalJobFindById = Job.findById;
  const originalHistoryFind = JobHistory.find;
  let historyFilter;
  let historyRecord = {
    _id: "64b000000000000000000061",
    action: "approved",
    fromStatus: "VERIFIED",
    toStatus: "APPROVED",
    performedAt: new Date("2026-10-01T12:00:00.000Z"),
    details: { adminRemarks: "private", employeeId: userAId },
    ipAddress: "192.0.2.1",
    performedBy: { firstName: "Private", phoneNumber: "555-5555" },
  };
  Customer.findOne = customerProfileLookup();
  Job.findById = async (id) =>
    id === jobAId
      ? jobRecord(jobAId, customerAId)
      : id === jobBId
        ? jobRecord(jobBId, customerBId)
        : jobRecord("64b000000000000000000033", null);
  JobHistory.find = (filter) => {
    historyFilter = filter;
    return query([historyRecord]);
  };

  try {
    const own = await invoke(getJobHistory, {
      ...customerRequest(userAId),
      params: { id: jobAId },
    });
    assert.equal(own.status, 200);
    assert.equal(historyFilter, undefined);
    assert.equal(own.body.data[0].action, "Service Completed");
    assert.deepEqual(Object.keys(own.body.data[0]).sort(), [
      "_id",
      "action",
      "performedAt",
    ]);

    const adminHistory = await invoke(getJobHistory, {
      user: { _id: userBId, userType: "admin", status: "active" },
      params: { id: jobAId },
    });
    assert.equal(adminHistory.body.data[0].ipAddress, "192.0.2.1");
    assert.deepEqual(adminHistory.body.data[0].details, {
      adminRemarks: "private",
      employeeId: userAId,
    });
    assert.equal(adminHistory.body.data[0].performedBy.phoneNumber, "555-5555");

    await assert.rejects(
      invoke(getJobHistory, {
        ...customerRequest(userAId),
        params: { id: jobBId },
      }),
      (error) => error.statusCode === 404,
    );
    await assert.rejects(
      invoke(getJobHistory, {
        ...customerRequest(userAId),
        params: { id: "64b000000000000000000033" },
      }),
      (error) => error.statusCode === 404,
    );
  } finally {
    Customer.findOne = originalCustomerFindOne;
    Job.findById = originalJobFindById;
    JobHistory.find = originalHistoryFind;
  }
});

test("customer detail route returns only ATMs currently assigned to that customer", async () => {
  const originalCustomerFindOne = Customer.findOne;
  const originalCustomerFindById = Customer.findById;
  const originalAtmFind = ATM.find;
  const filters = [];
  Customer.findOne = customerProfileLookup();
  Customer.findById = (id) =>
    query({
      ...(id === customerAId ? customerA : customerB),
      userId: { _id: id === customerAId ? userAId : userBId },
      customerName: id === customerAId ? "Customer A" : "Customer B",
      bankName: "",
      toObject() {
        return { ...this };
      },
    });
  ATM.find = (filter) => {
    filters.push(filter);
    return query(
      filter.customer === customerAId
        ? []
        : [{ _id: atmId, atmId: "ATM-21", districtId: null }],
    );
  };

  try {
    const formerOwner = await invoke(getCustomerById, {
      ...customerRequest(userAId),
      params: { id: customerAId },
    });
    const currentOwner = await invoke(getCustomerById, {
      ...customerRequest(userBId),
      params: { id: customerBId },
    });
    assert.deepEqual(formerOwner.body.data.atmIds, []);
    assert.deepEqual(
      currentOwner.body.data.atmIds.map((atm) => atm._id),
      [atmId],
    );
    assert.deepEqual(filters, [
      { customer: customerAId, isDeleted: false },
      { customer: customerBId, isDeleted: false },
    ]);

    await assert.rejects(
      invoke(getCustomerById, {
        ...customerRequest(userBId),
        params: { id: customerAId },
      }),
      (error) => error.statusCode === 404,
    );
  } finally {
    Customer.findOne = originalCustomerFindOne;
    Customer.findById = originalCustomerFindById;
    ATM.find = originalAtmFind;
  }
});

test("rework hides job details and history and prevents direct photo access", async (t) => {
  const { sources } = publishedFixtures(t);
  sources.service[0].status = "IN_PROGRESS";
  for (const handler of [
    getJobHistory,
    getCustomerJobDetail,
    getJobPhotos,
    getCustomerJobPhotos,
  ])
    await assert.rejects(
      invoke(handler, {
        ...customerRequest(userAId),
        params: { id: jobAId, jobId: jobAId },
      }),
      (e) => e.statusCode === 404,
    );
});
test("neither job photo route returns public originals or unrelated assets", async (t) => {
  publishedFixtures(t);
  for (const handler of [getJobPhotos, getCustomerJobPhotos]) {
    const res = await invoke(handler, {
      ...customerRequest(userAId),
      params: { jobId: jobAId },
    });
    assert.deepEqual(
      res.body.data,
      handler === getJobPhotos
        ? { photos: [] }
        : { beforePhotos: [], afterPhotos: [] },
    );
    await assert.rejects(
      invoke(handler, {
        ...customerRequest(userAId),
        params: { jobId: jobBId },
      }),
      (e) => e.statusCode === 404,
    );
  }
});
test("Audit details and photos require completed published ownership", async (t) => {
  const { sources } = publishedFixtures(t);
  for (const handler of [getAMCPhotos, getAMCById]) {
    const res = await invoke(handler, {
      ...customerRequest(userAId),
      params: { id: amcAId, amcId: amcAId },
    });
    assert.equal(res.body.data.employeeId, undefined);
    if (handler === getAMCPhotos) assert.deepEqual(res.body.data.photos, []);
    else assert.equal(res.body.data.status, "Completed");
    await assert.rejects(
      invoke(handler, {
        ...customerRequest(userBId),
        params: { id: amcAId, amcId: amcAId },
      }),
      (e) => e.statusCode === 404,
    );
  }
  sources.audit[0].status = "IN_PROGRESS";
  await assert.rejects(
    invoke(getAMCById, { ...customerRequest(userAId), params: { id: amcAId } }),
    (e) => e.statusCode === 404,
  );
});

test("admin and supervisor AMC details retain authorization and role-specific projections", async () => {
  const originalAmcFindById = AMC.findById;
  const originalEmployeeFindOne = Employee.findOne;
  const record = amcRecord(amcAId, customerAId);
  AMC.findById = () => query(record);
  Employee.findOne = (filter) =>
    query(
      filter.userId === record.employeeId._id && filter.supervisorId === userBId
        ? { userId: record.employeeId._id }
        : null,
    );

  try {
    const admin = await invoke(getAMCById, {
      user: { _id: userBId, userType: "admin", status: "active" },
      params: { id: amcAId },
    });
    assert.equal(admin.status, 200);
    assert.equal(admin.body.data.employeeId.email, "employee@example.test");

    const supervisor = await invoke(getAMCById, {
      user: { _id: userBId, userType: "supervisor", status: "active" },
      params: { id: amcAId },
    });
    assert.equal(supervisor.status, 200);
    assert.equal(supervisor.body.data.amcId, `AMC-${amcAId.slice(-3)}`);
    assert.deepEqual(Object.keys(supervisor.body.data.employeeId).sort(), [
      "_id",
      "firstName",
      "lastName",
    ]);
    assert.equal(supervisor.body.data.employeeId.firstName, "Private");
    assert.equal(supervisor.body.data.employeeId.email, undefined);
    assert.equal(supervisor.body.data.employeeId.phoneNumber, undefined);
  } finally {
    AMC.findById = originalAmcFindById;
    Employee.findOne = originalEmployeeFindOne;
  }
});

test("Audit PDF rejects foreign, revoked, missing and incomplete sources", async (t) => {
  const { pubs, sources } = publishedFixtures(t);
  const pdf = (id) =>
    invoke(downloadAMCReport, { ...customerRequest(userAId), params: { id } });
  for (const id of [amcBId, "64b000000000000000000033"])
    await assert.rejects(pdf(id), (e) => e.statusCode === 404);
  sources.audit[0].status = "IN_PROGRESS";
  await assert.rejects(pdf(amcAId), (e) => e.statusCode === 404);
  sources.audit[0].status = "COMPLETED";
  pubs.find((p) => p.sourceId === amcAId).state = "REVOKED";
  await assert.rejects(pdf(amcAId), (e) => e.statusCode === 404);
});
test("published Audit PDF contains reviewed checklist and excludes employee information", async (t) => {
  publishedFixtures(t);
  const text = [];
  const original = PDFDocument.prototype.text;
  t.mock.method(PDFDocument.prototype, "text", function (value, ...args) {
    text.push(value);
    return original.call(this, value, ...args);
  });
  const { PassThrough } = await import("node:stream");
  const response = new PassThrough();
  response.setHeader = () => {};
  const chunks = [];
  response.on("data", (b) => chunks.push(b));
  await new Promise((resolve, reject) => {
    response.on("end", resolve);
    downloadAMCReport(
      { ...customerRequest(userAId), params: { id: amcAId } },
      response,
      reject,
    );
  });
  assert.equal(Buffer.concat(chunks).subarray(0, 4).toString(), "%PDF");
  assert.ok(text.includes("door - Good"));
  assert.ok(text.includes("Reviewed work"));
  assert.doesNotMatch(
    text.join(" "),
    /Private|Employee|example.test|555-5555|GPS|internal remark/,
  );
});
