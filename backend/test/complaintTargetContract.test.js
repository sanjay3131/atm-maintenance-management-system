import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import ATM from "../src/modules/atms/atm.model.js";
import Branch from "../src/modules/branches/branch.model.js";
import Complaint from "../src/modules/complaints/complaints.model.js";
import Customer from "../src/modules/customers/customer.model.js";
import {
  createComplaint,
  getAllComplaints,
} from "../src/modules/complaints/complaints.controller.js";
import {
  createComplaintSchema,
  updateComplaintSchema,
} from "../src/modules/complaints/complaints.validation.js";

const atmId = "64b000000000000000000001";
const branchId = "64b000000000000000000002";
const customerId = "64b000000000000000000003";
const actorId = "64b000000000000000000004";
const savedComplaintId = "64b000000000000000000005";
const bankId = "64b000000000000000000006";
const regionId = "64b000000000000000000007";
const districtId = "64b000000000000000000008";

const branch = (overrides = {}) => ({
  _id: new mongoose.Types.ObjectId(branchId),
  branchCode: "BR-001",
  branchName: "Central Branch",
  address: "10 Main Road",
  city: "Example City",
  geographyStatus: "MAPPED",
  locationConfigured: false,
  bankId: {
    _id: new mongoose.Types.ObjectId(bankId),
    bankName: "Example Bank",
    bankCode: "EX",
    isActive: true,
  },
  regionId: {
    _id: new mongoose.Types.ObjectId(regionId),
    name: "Central",
    isActive: true,
    geographyStatus: "MAPPED",
    bankId: new mongoose.Types.ObjectId(bankId),
  },
  districtId: {
    _id: new mongoose.Types.ObjectId(districtId),
    districtName: "North",
    isActive: true,
    geographyStatus: "MAPPED",
    bankId: new mongoose.Types.ObjectId(bankId),
    regionId: new mongoose.Types.ObjectId(regionId),
  },
  isActive: true,
  isDeleted: false,
  ...overrides,
});

function queryChain(value, captures = {}) {
  return {
    populate(path, fields) {
      captures.populates ??= [];
      captures.populates.push({ path, fields });
      return this;
    },
    sort(sort) {
      captures.sort = sort;
      return this;
    },
    skip(skip) {
      captures.skip = skip;
      return this;
    },
    limit(limit) {
      captures.limit = limit;
      return this;
    },
    lean() {
      return Promise.resolve(value);
    },
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject);
    },
  };
}

async function withOverrides(overrides, callback) {
  const originals = overrides.map(([target, key]) => [
    target,
    key,
    target[key],
  ]);
  for (const [target, key, value] of overrides) target[key] = value;
  try {
    return await callback();
  } finally {
    for (const [target, key, original] of originals) target[key] = original;
  }
}

function invoke(handler, req) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ status: this.statusCode, body });
        return this;
      },
    };
    Promise.resolve(handler(req, res, reject)).catch(reject);
  });
}

const createRequest = (body) => ({
  body,
  user: { _id: actorId, userType: "admin" },
});

async function createComplaintWith(body, { atmRecord, branchRecord } = {}) {
  const captures = { customerLookups: 0 };
  const parsedBody = createComplaintSchema.parse(body);
  const savedComplaint = {
    _id: savedComplaintId,
    ...parsedBody,
  };

  return withOverrides(
    [
      [ATM, "findById", async () => atmRecord ?? { _id: atmId, isDeleted: false }],
      [
        Branch,
        "findById",
        (id) => {
          captures.branchLookupId = id;
          return queryChain(branchRecord ?? null, captures);
        },
      ],
      [
        Customer,
        "findById",
        async (id) => {
          captures.customerLookups += 1;
          return id === customerId ? { _id: customerId } : null;
        },
      ],
      [Complaint, "countDocuments", async () => 0],
      [
        Complaint,
        "create",
        async (data) => {
          captures.created = data;
          return { _id: savedComplaintId };
        },
      ],
      [
        Complaint,
        "findById",
        (id) => {
          captures.complaintLookupId = id;
          return queryChain(savedComplaint, captures);
        },
      ],
    ],
    async () => {
      const response = await invoke(
        createComplaint,
        createRequest(parsedBody),
      );
      return { ...response, captures };
    },
  );
}

async function listComplaintsWith(query) {
  const captures = { counts: [], aggregates: [] };
  return withOverrides(
    [
      [
        Complaint,
        "find",
        (filter) => {
          captures.findFilter = filter;
          return queryChain([], captures);
        },
      ],
      [
        Complaint,
        "countDocuments",
        async (filter) => {
          captures.counts.push(filter);
          return 0;
        },
      ],
      [
        Complaint,
        "aggregate",
        async (pipeline) => {
          captures.aggregates.push(pipeline);
          return [];
        },
      ],
      [
        ATM,
        "distinct",
        async (field, filter) => {
          captures.atmDistinct = { field, filter };
          return [atmId];
        },
      ],
      [Customer, "findById", async (id) => ({ _id: id })],
    ],
    async () => {
      const response = await invoke(getAllComplaints, {
        query,
        user: { userType: "admin" },
      });
      return { ...response, captures };
    },
  );
}

test("legacy ATM payload without targetType is accepted and stored as ATM", async () => {
  const body = {
    title: "ATM screen issue",
    description: "The screen is not responding",
    atmId,
    reportedBy: "Support desk",
  };
  const { status, captures } = await createComplaintWith(body);

  assert.equal(status, 201);
  assert.equal(captures.created.targetType, "ATM");
  assert.equal(String(captures.created.atmId), atmId);
  assert.equal(captures.created.branchId, undefined);
  assert.equal(captures.created.description, body.description);
});

test("explicit ATM target retains the existing Customer validation behavior", async () => {
  const { status, captures } = await createComplaintWith({
    title: "ATM screen issue",
    natureOfWork: "The screen is not responding",
    targetType: "ATM",
    atmId,
    customerId,
    reportedBy: "Support desk",
  });

  assert.equal(status, 201);
  assert.equal(captures.created.targetType, "ATM");
  assert.equal(captures.customerLookups, 1);
  assert.equal(String(captures.created.customerId), customerId);
});

test("Branch complaint captures canonical Branch data and does not require Customer", async () => {
  const branchRecord = branch();
  const { status, body, captures } = await createComplaintWith(
    {
      title: "Branch power issue",
      natureOfWork: "Inspect the branch power supply",
      targetType: "BRANCH",
      branchId,
      reportedBy: "Support desk",
      complaintRaisingPersonPhone: " +1 (555) 010-1234 ",
      whoToBill: "  Example Holdings  ",
      followUpContactNumber: " +44 20 1234 5678 ",
      address: "  Service entrance, 10 Main Road  ",
    },
    { branchRecord },
  );

  assert.equal(status, 201);
  assert.equal(captures.created.targetType, "BRANCH");
  assert.equal(captures.created.atmId, undefined);
  assert.equal(String(captures.created.branchId), branchId);
  assert.equal(captures.customerLookups, 0);
  assert.equal(captures.created.branchSnapshot.branchCode, "BR-001");
  assert.equal(captures.created.branchSnapshot.branchName, "Central Branch");
  assert.equal(captures.created.branchSnapshot.bankName, "Example Bank");
  assert.equal(captures.created.branchSnapshot.regionName, "Central");
  assert.equal(captures.created.branchSnapshot.districtName, "North");
  assert.equal(captures.created.branchSnapshot.locationConfigured, false);
  assert.equal(captures.created.complaintRaisingPersonPhone, "+1 (555) 010-1234");
  assert.equal(captures.created.whoToBill, "Example Holdings");
  assert.equal(captures.created.followUpContactNumber, "+44 20 1234 5678");
  assert.equal(captures.created.address, "Service entrance, 10 Main Road");
  assert.ok(captures.created.branchSnapshot.capturedAt instanceof Date);
  assert.ok(body.data);
  assert.equal(body.data.targetType, "BRANCH");
  assert.equal(body.data.complaintRaisingPersonPhone, "+1 (555) 010-1234");
  assert.equal(body.data.whoToBill, "Example Holdings");
  assert.equal(body.data.followUpContactNumber, "+44 20 1234 5678");
  assert.equal(body.data.address, "Service entrance, 10 Main Road");
  assert.ok(
    captures.populates.some(({ path }) => path === "branchId"),
    "Branch target is populated in the create response",
  );
});

test("rejects missing, inactive, and deleted Branches", async () => {
  const body = {
    title: "Branch issue",
    natureOfWork: "Inspect the branch",
    targetType: "BRANCH",
    branchId,
    reportedBy: "Support desk",
  };

  await assert.rejects(
    createComplaintWith(body, { branchRecord: null }),
    { statusCode: 404 },
  );
  await assert.rejects(
    createComplaintWith(body, {
      branchRecord: branch({ isActive: false }),
    }),
    { statusCode: 400, message: "Branch is inactive" },
  );
  await assert.rejects(
    createComplaintWith(body, {
      branchRecord: branch({
        bankId: {
          _id: new mongoose.Types.ObjectId(bankId),
          bankName: "Example Bank",
          isActive: false,
        },
      }),
    }),
    { statusCode: 400, message: "Branch Bank is inactive" },
  );
  await assert.rejects(
    createComplaintWith(body, {
      branchRecord: branch({ isDeleted: true }),
    }),
    { statusCode: 404 },
  );
});

test("create validation rejects mismatched target references and client snapshots", () => {
  const base = {
    title: "Target issue",
    natureOfWork: "Inspect the target",
    reportedBy: "Support desk",
  };

  assert.equal(
    createComplaintSchema.safeParse({
      ...base,
      targetType: "ATM",
      atmId,
      branchId,
    }).success,
    false,
  );
  assert.equal(
    createComplaintSchema.safeParse({
      ...base,
      targetType: "BRANCH",
      branchId,
      atmId,
    }).success,
    false,
  );
  assert.equal(
    createComplaintSchema.safeParse({
      ...base,
      targetType: "BRANCH",
      branchId,
      branchSnapshot: {},
    }).success,
    false,
  );
});

test("model enforces target references and requires Branch snapshots", async () => {
  const atmWithBranch = new Complaint({
    complaintNumber: "COMP-20261214-002",
    targetType: "ATM",
    atmId,
    branchId,
    reportedBy: "Support desk",
    title: "ATM issue",
    description: "Inspect the ATM",
    createdBy: actorId,
  });
  await assert.rejects(atmWithBranch.validate());

  const branchWithoutSnapshot = new Complaint({
    complaintNumber: "COMP-20261214-003",
    targetType: "BRANCH",
    branchId,
    reportedBy: "Support desk",
    title: "Branch issue",
    description: "Inspect the branch",
    createdBy: actorId,
  });
  await assert.rejects(branchWithoutSnapshot.validate());
});

test("Nature of Work and optional contact fields validate as trimmed strings", () => {
  const parsed = createComplaintSchema.safeParse({
    title: "Branch issue",
    natureOfWork: "  Inspect the branch  ",
    targetType: "BRANCH",
    branchId,
    reportedBy: "  Support desk  ",
    complaintRaisingPersonPhone: "  +1 (555) 010-1234  ",
    whoToBill: "  Example Holdings  ",
    followUpContactNumber: "  +44 20 1234 5678  ",
    address: "  Service entrance  ",
  });

  assert.equal(parsed.success, true);
  if (!parsed.success) return;
  assert.equal(parsed.data.natureOfWork, "Inspect the branch");
  assert.equal(parsed.data.complaintRaisingPersonPhone, "+1 (555) 010-1234");
  assert.equal(parsed.data.whoToBill, "Example Holdings");
  assert.equal(parsed.data.followUpContactNumber, "+44 20 1234 5678");
  assert.equal(parsed.data.address, "Service entrance");
  assert.equal(
    createComplaintSchema.safeParse({
      title: "Branch issue",
      natureOfWork: "Inspect the branch",
      targetType: "BRANCH",
      branchId,
      reportedBy: "Support desk",
      complaintRaisingPersonPhone: 15550101234,
    }).success,
    false,
  );
  assert.equal(
    createComplaintSchema.safeParse({
      title: "Branch issue",
      natureOfWork: "Inspect the branch",
      targetType: "BRANCH",
      branchId,
      reportedBy: "Support desk",
      customerId: "not-an-id",
    }).success,
    false,
  );
  const updateParsed = updateComplaintSchema.safeParse({
    natureOfWork: "  Repair the door  ",
    complaintRaisingPersonPhone: "  0123 456 789  ",
    whoToBill: "  Company  ",
    followUpContactNumber: "  0987 654 321  ",
    address: "  Main entrance  ",
  });
  assert.equal(updateParsed.success, true);
  if (updateParsed.success) {
    assert.deepEqual(updateParsed.data, {
      natureOfWork: "Repair the door",
      complaintRaisingPersonPhone: "0123 456 789",
      whoToBill: "Company",
      followUpContactNumber: "0987 654 321",
      address: "Main entrance",
    });
  }
});

test("Complaint schema exposes Nature of Work while preserving Description", async () => {
  const complaint = new Complaint({
    complaintNumber: "COMP-20261214-001",
    targetType: "ATM",
    atmId,
    reportedBy: "Support desk",
    title: "ATM issue",
    description: "Inspect the ATM",
    createdBy: actorId,
  });
  await complaint.validate();

  const serialized = complaint.toJSON();
  assert.equal(serialized.description, "Inspect the ATM");
  assert.equal(serialized.natureOfWork, "Inspect the ATM");
  assert.equal(serialized.targetType, "ATM");
  assert.equal(Complaint.schema.path("complaintRaisingPersonPhone").instance, "String");
  assert.equal(Complaint.schema.path("whoToBill").instance, "String");
  assert.equal(Complaint.schema.path("followUpContactNumber").instance, "String");
  assert.equal(Complaint.schema.path("address").instance, "String");
});

test("ATM target filter includes legacy records without targetType", async () => {
  const { status, captures } = await listComplaintsWith({
    targetType: "ATM",
    atmId,
    status: "OPEN",
    priority: "HIGH",
    customerId,
    fromDate: "2026-12-01T00:00:00.000Z",
    toDate: "2026-12-14T23:59:59.999Z",
    search: "ATM.*",
    page: "2",
    limit: "5",
    sortBy: "title",
    sortOrder: "asc",
  });

  assert.equal(status, 200);
  const filter = captures.findFilter;
  assert.equal(filter.targetType, undefined);
  assert.equal(filter.atmId, atmId);
  assert.equal(filter.status, "OPEN");
  assert.equal(filter.priority, "HIGH");
  assert.equal(String(filter.customerId), customerId);
  assert.equal(filter.createdAt.$gte.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(filter.createdAt.$lte.toISOString(), "2026-12-14T23:59:59.999Z");
  assert.deepEqual(filter.$and[0].$or, [
    { targetType: "ATM" },
    { targetType: { $exists: false }, atmId: { $exists: true } },
  ]);
  assert.equal(captures.skip, 5);
  assert.equal(captures.limit, 5);
  assert.deepEqual(captures.sort, { title: 1 });
  assert.equal(captures.counts[0], filter);
  assert.equal(captures.atmDistinct.field, "_id");
});

test("Branch target filter and code/name search use the Branch snapshot", async () => {
  const { status, captures } = await listComplaintsWith({
    targetType: "BRANCH",
    branchId,
    search: "BR-001",
  });

  assert.equal(status, 200);
  assert.equal(captures.findFilter.targetType, "BRANCH");
  assert.equal(captures.findFilter.branchId, branchId);
  const searchOr = captures.findFilter.$and[0].$or;
  assert.ok(searchOr.some((entry) => entry["branchSnapshot.branchCode"]));
  assert.ok(searchOr.some((entry) => entry["branchSnapshot.branchName"]));
  assert.equal(
    searchOr.find((entry) => entry.complaintNumber)?.complaintNumber.$regex,
    "BR-001",
  );
  assert.ok(
    captures.populates.some(({ path }) => path === "branchId"),
    "Branch target fields are populated in list responses",
  );
});

test("all-target listing remains unfiltered and conflicting target filters are rejected", async () => {
  const { captures } = await listComplaintsWith({ targetType: "ALL" });
  assert.equal(captures.findFilter.targetType, undefined);
  assert.equal(captures.findFilter.$and, undefined);

  await assert.rejects(
    listComplaintsWith({ targetType: "BRANCH", atmId }),
    { statusCode: 400 },
  );
  await assert.rejects(
    listComplaintsWith({ atmId, branchId }),
    { statusCode: 400 },
  );
});
