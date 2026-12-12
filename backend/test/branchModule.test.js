import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import Bank from "../src/modules/banks/bank.model.js";
import Branch from "../src/modules/branches/branch.model.js";
import {
  createBranchSchema,
  listBranchesQuerySchema,
  updateBranchSchema,
} from "../src/modules/branches/branch.validation.js";
import {
  createBranch,
  getBranchById,
  listBranches,
  softDeleteBranch,
  updateBranch,
  updateBranchStatus,
} from "../src/modules/branches/branch.service.js";
import branchRouter from "../src/modules/branches/branch.routes.js";
import District from "../src/modules/districts/district.models.js";
import Region from "../src/modules/region/region.model.js";
import { verifyAccessToken } from "../src/middlewares/auth.middleware.js";

const bankId = "64b000000000000000000001";
const regionId = "64b000000000000000000002";
const districtId = "64b000000000000000000003";
const branchId = "64b000000000000000000004";
const actorId = "64b000000000000000000005";

const validBranch = {
  branchCode: "  br-001 ",
  branchName: " Central Branch ",
  bankId,
  regionId: null,
  districtId: null,
  address: "  10 Main Road ",
  city: " Example City ",
};

class FakeQuery {
  constructor(value) {
    this.value = value;
  }

  select() {
    return this;
  }

  session() {
    return this;
  }

  populate() {
    return this;
  }

  sort() {
    return this;
  }

  skip() {
    return this;
  }

  limit() {
    return this;
  }

  lean() {
    return Promise.resolve(this.value);
  }

  then(resolve, reject) {
    return Promise.resolve(this.value).then(resolve, reject);
  }
}

function installGeographyFenceMocks() {
  const originalStartSession = mongoose.startSession;
  const originalBankUpdateOne = Bank.updateOne;
  const originalRegionUpdateOne = Region.updateOne;
  const originalDistrictUpdateOne = District.updateOne;
  mongoose.startSession = async () => ({
    withTransaction: async (operation) => operation(),
    endSession: async () => {},
  });
  Bank.updateOne = async () => ({ matchedCount: 1 });
  Region.updateOne = async () => ({ matchedCount: 1 });
  District.updateOne = async () => ({ matchedCount: 1 });
  return () => {
    mongoose.startSession = originalStartSession;
    Bank.updateOne = originalBankUpdateOne;
    Region.updateOne = originalRegionUpdateOne;
    District.updateOne = originalDistrictUpdateOne;
  };
}

async function assertCreateRejectsGeography({
  bank = { _id: bankId, isActive: true },
  region = {
    _id: regionId,
    bankId,
    isActive: true,
    geographyStatus: "MAPPED",
  },
  district = {
    _id: districtId,
    bankId,
    regionId,
    isActive: true,
    geographyStatus: "MAPPED",
  },
  message,
}) {
  const restoreFenceMocks = installGeographyFenceMocks();
  const originals = [
    [Bank, "findById"],
    [Region, "findById"],
    [District, "findById"],
    [Branch, "findOne"],
    [Branch, "create"],
  ].map(([model, method]) => [model, method, model[method]]);
  Bank.findById = () => new FakeQuery(bank);
  Region.findById = () => new FakeQuery(region);
  District.findById = () => new FakeQuery(district);
  Branch.findOne = () => new FakeQuery(null);
  Branch.create = async () => assert.fail("Invalid Branch geography must not save");

  try {
    await assert.rejects(
      createBranch({ ...validBranch, regionId, districtId }, actorId),
      { statusCode: 400, message },
    );
  } finally {
    for (const [model, method, original] of originals) {
      model[method] = original;
    }
    restoreFenceMocks();
  }
}

test("Branch code validation normalizes input and requires the core record fields", () => {
  const parsed = createBranchSchema.parse(validBranch);
  assert.equal(parsed.branchCode, "BR-001");
  assert.equal(parsed.branchName, "Central Branch");
  assert.equal(parsed.address, "10 Main Road");
  assert.equal(createBranchSchema.safeParse({ branchCode: "BR-001" }).success, false);

  const partialGeography = createBranchSchema.safeParse({
    ...validBranch,
    regionId,
  });
  assert.equal(partialGeography.success, false);
});

test("Branch validation rejects invalid GeoJSON and incomplete geography updates", () => {
  assert.equal(
    createBranchSchema.safeParse({
      ...validBranch,
      location: { type: "Point", coordinates: [181, 10] },
    }).success,
    false,
  );
  assert.equal(
    updateBranchSchema.safeParse({ bankId }).success,
    false,
  );
  assert.equal(
    updateBranchSchema.safeParse({
      bankId,
      regionId: null,
      districtId: null,
    }).success,
    true,
  );
});

test("Branch code index is unique without a soft-delete partial filter", () => {
  const codeIndex = Branch.schema
    .indexes()
    .find(([, options]) => options.name === "uniq_branch_code");
  assert.ok(codeIndex);
  assert.deepEqual(codeIndex[0], { branchCode: 1 });
  assert.equal(codeIndex[1].unique, true);
  assert.equal(codeIndex[1].partialFilterExpression, undefined);
});

test("Branch API is authenticated and restricted to admin roles", () => {
  const middleware = branchRouter.stack.filter((layer) => !layer.route);
  assert.equal(middleware[0].handle, verifyAccessToken);
  assert.throws(
    () =>
      middleware[1].handle(
        { user: { userType: "employee" } },
        {},
        () => {},
      ),
    { statusCode: 403 },
  );
  for (const role of ["admin", "superAdmin"]) {
    let nextError;
    middleware[1].handle(
      { user: { userType: role } },
      {},
      (error) => {
        nextError = error;
      },
    );
    assert.equal(nextError, undefined);
  }

  const routes = branchRouter.stack
    .filter((layer) => layer.route)
    .map((layer) => `${Object.keys(layer.route.methods)[0]} ${layer.route.path}`);
  assert.deepEqual(routes, [
    "post /",
    "get /",
    "get /:id",
    "patch /:id/status",
    "patch /:id",
    "delete /:id",
  ]);
});

test("Branch list query accepts filters and rejects invalid identifiers", () => {
  const parsed = listBranchesQuerySchema.parse({
    search: "Central",
    bankId,
    isActive: "false",
    page: "2",
    limit: "25",
  });
  assert.deepEqual(parsed, {
    search: "Central",
    bankId,
    isActive: false,
    page: 2,
    limit: 25,
  });
  assert.equal(
    listBranchesQuerySchema.safeParse({ regionId: "invalid" }).success,
    false,
  );
});

test("Branch list service applies escaped search, filters, sorting, and pagination", async () => {
  const originalFind = Branch.find;
  const originalCountDocuments = Branch.countDocuments;
  let capturedQuery;
  const operations = [];
  Branch.find = (query) => {
    capturedQuery = query;
    return {
      populate() {
        return this;
      },
      sort(value) {
        operations.push(["sort", value]);
        return this;
      },
      skip(value) {
        operations.push(["skip", value]);
        return this;
      },
      limit(value) {
        operations.push(["limit", value]);
        return this;
      },
      lean: async () => [],
    };
  };
  Branch.countDocuments = async () => 21;

  try {
    const result = await listBranches({
      search: "Central (1)",
      bankId,
      regionId,
      districtId,
      isActive: false,
      page: 2,
      limit: 10,
    });
    assert.deepEqual(capturedQuery, {
      isDeleted: false,
      bankId,
      regionId,
      districtId,
      isActive: false,
      $or: [
        { branchCode: { $regex: "Central \\(1\\)", $options: "i" } },
        { branchName: { $regex: "Central \\(1\\)", $options: "i" } },
      ],
    });
    assert.deepEqual(operations, [
      ["sort", { branchCode: 1, _id: 1 }],
      ["skip", 10],
      ["limit", 10],
    ]);
    assert.equal(result.pagination.total, 21);
    assert.equal(result.pagination.totalPages, 3);
  } finally {
    Branch.find = originalFind;
    Branch.countDocuments = originalCountDocuments;
  }
});

test("Branch creation normalizes the code and rejects a code reserved by a deleted record", async () => {
  const restoreFenceMocks = installGeographyFenceMocks();
  const originalFindOne = Branch.findOne;
  const originalFindById = Bank.findById;
  const originalCreate = Branch.create;
  let duplicate = null;
  let created;
  Bank.findById = () => new FakeQuery({ _id: bankId, isActive: true });
  Branch.findOne = (filter) => {
    if (filter.branchCode) return new FakeQuery(duplicate);
    return new FakeQuery(created);
  };
  Branch.create = async ([data]) => {
    created = { _id: branchId, ...data };
    return [created];
  };

  try {
    const branch = await createBranch(validBranch, actorId);
    assert.equal(branch.branchCode, "BR-001");
    assert.equal(branch.createdBy, actorId);

    duplicate = { _id: "64b000000000000000000006", isDeleted: true };
    await assert.rejects(
      createBranch({ ...validBranch, branchCode: "br-001" }, actorId),
      { statusCode: 409, message: "Branch code already exists" },
    );
  } finally {
    Branch.findOne = originalFindOne;
    Branch.create = originalCreate;
    Bank.findById = originalFindById;
    restoreFenceMocks();
  }
});

test("Branch creation rejects a Region that belongs to another Bank", async () => {
  const restoreFenceMocks = installGeographyFenceMocks();
  const originalBranchFindOne = Branch.findOne;
  const originalBankFindById = Bank.findById;
  const originalRegionFindById = Region.findById;
  const originalDistrictFindById = District.findById;
  const originalCreate = Branch.create;
  Bank.findById = () => new FakeQuery({ _id: bankId, isActive: true });
  Region.findById = () =>
    new FakeQuery({
      _id: regionId,
      bankId: "64b000000000000000000006",
      isActive: true,
      geographyStatus: "MAPPED",
    });
  District.findById = () =>
    new FakeQuery({
      _id: districtId,
      bankId,
      regionId,
      isActive: true,
      geographyStatus: "MAPPED",
    });
  Branch.findOne = () => new FakeQuery(null);
  Branch.create = async () => assert.fail("Invalid Branch geography must not save");

  try {
    await assert.rejects(
      createBranch(
        { ...validBranch, regionId, districtId },
        actorId,
      ),
      { statusCode: 400, message: "Selected Region does not belong to the selected Bank" },
    );
  } finally {
    Branch.findOne = originalBranchFindOne;
    Bank.findById = originalBankFindById;
    Region.findById = originalRegionFindById;
    District.findById = originalDistrictFindById;
    Branch.create = originalCreate;
    restoreFenceMocks();
  }
});

test("Branch creation rejects a District that belongs to another Bank", async () => {
  await assertCreateRejectsGeography({
    district: {
      _id: districtId,
      bankId: "64b000000000000000000006",
      regionId,
      isActive: true,
      geographyStatus: "MAPPED",
    },
    message: "Selected District does not belong to the selected Bank",
  });
});

test("Branch creation rejects inactive Bank, Region, and District references", async () => {
  await assertCreateRejectsGeography({
    bank: { _id: bankId, isActive: false },
    message: "Cannot use an inactive Bank for an active Branch",
  });
  await assertCreateRejectsGeography({
    region: {
      _id: regionId,
      bankId,
      isActive: false,
      geographyStatus: "MAPPED",
    },
    message: "Cannot use inactive geography for an active Branch",
  });
  await assertCreateRejectsGeography({
    district: {
      _id: districtId,
      bankId,
      regionId,
      isActive: false,
      geographyStatus: "MAPPED",
    },
    message: "Cannot use inactive geography for an active Branch",
  });
});

test("Branch update excludes its own ID from the code uniqueness query", async () => {
  const restoreFenceMocks = installGeographyFenceMocks();
  const originalFindOne = Branch.findOne;
  const originalBankFindById = Bank.findById;
  const branch = {
    _id: branchId,
    branchCode: "OLD-001",
    branchName: "Existing Branch",
    bankId,
    regionId: null,
    districtId: null,
    isActive: true,
    save: async () => {},
  };
  let duplicateQuery;
  Bank.findById = () => new FakeQuery({ _id: bankId, isActive: true });
  Branch.findOne = (filter) => {
    if (filter.branchCode) {
      duplicateQuery = filter;
      return new FakeQuery(null);
    }
    return new FakeQuery(branch);
  };

  try {
    const updated = await updateBranch(
      branchId,
      { branchCode: " new-001 " },
      actorId,
    );
    assert.equal(updated.branchCode, "NEW-001");
    assert.deepEqual(duplicateQuery._id, { $ne: branchId });
  } finally {
    Branch.findOne = originalFindOne;
    Bank.findById = originalBankFindById;
    restoreFenceMocks();
  }
});

test("Branch status changes deactivate and soft delete without removing the record", async () => {
  const restoreFenceMocks = installGeographyFenceMocks();
  const originalFindOne = Branch.findOne;
  const originalBankFindById = Bank.findById;
  const branch = {
    _id: branchId,
    bankId,
    regionId: null,
    districtId: null,
    isActive: true,
    isDeleted: false,
    save: async () => {},
  };
  Bank.findById = () => new FakeQuery({ _id: bankId, isActive: true });
  Branch.findOne = () => new FakeQuery(branch);

  try {
    await updateBranchStatus(branchId, false, actorId);
    assert.equal(branch.isActive, false);

    const deleted = await softDeleteBranch(branchId, actorId);
    assert.equal(deleted.isDeleted, true);
    assert.equal(deleted.isActive, false);
    assert.equal(deleted.updatedBy, actorId);
  } finally {
    Branch.findOne = originalFindOne;
    Bank.findById = originalBankFindById;
    restoreFenceMocks();
  }
});

test("normal Branch reads and writes reject soft-deleted records", async () => {
  const originalFindOne = Branch.findOne;
  const filters = [];
  Branch.findOne = (filter) => {
    filters.push(filter);
    return new FakeQuery(null);
  };

  try {
    await assert.rejects(getBranchById(branchId), {
      statusCode: 404,
      message: "Branch not found",
    });
    await assert.rejects(
      updateBranch(branchId, { branchName: "Changed" }, actorId),
      { statusCode: 404, message: "Branch not found" },
    );
    await assert.rejects(updateBranchStatus(branchId, true, actorId), {
      statusCode: 404,
      message: "Branch not found",
    });
    await assert.rejects(softDeleteBranch(branchId, actorId), {
      statusCode: 404,
      message: "Branch not found",
    });

    assert.equal(filters.length, 4);
    assert.ok(
      filters.every(
        (filter) =>
          filter._id === branchId && filter.isDeleted === false,
      ),
    );
  } finally {
    Branch.findOne = originalFindOne;
  }
});

test("Branch model rejects invalid longitude and latitude values", async () => {
  const branch = new Branch({
    branchCode: "BR-COORD",
    branchName: "Coordinate Branch",
    bankId: new mongoose.Types.ObjectId(bankId),
    geographyStatus: "UNMAPPED",
    address: "10 Main Road",
    city: "Example City",
    locationConfigured: true,
    location: { type: "Point", coordinates: [181, 95] },
    createdBy: new mongoose.Types.ObjectId(actorId),
  });
  await assert.rejects(branch.validate(), (error) => {
    assert.ok(error.errors["location.coordinates"]);
    return true;
  });
});
