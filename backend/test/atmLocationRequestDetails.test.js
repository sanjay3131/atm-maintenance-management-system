import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import ATM from "../src/modules/atms/atm.model.js";
import ATMLocationRequest from "../src/modules/atms/atmLocationRequest.model.js";
import ATMLocationTask from "../src/modules/atms/atmLocationTask.model.js";
import Bank from "../src/modules/banks/bank.model.js";
import Branch from "../src/modules/branches/branch.model.js";
import District from "../src/modules/districts/district.models.js";
import Employee from "../src/modules/employees/employee.model.js";
import Job from "../src/modules/jobs/jobs.model.js";
import Region from "../src/modules/region/region.model.js";
import User from "../src/modules/users/user.model.js";
import { getATMlocationRequest } from "../src/modules/atms/atmLocationRequest.service.js";

const makeId = () => new mongoose.Types.ObjectId();

const createPopulationFixtures = () => {
  const ids = Object.fromEntries(
    [
      "request",
      "atm",
      "branch",
      "bank",
      "region",
      "district",
      "requester",
      "reviewer",
      "employee",
      "job",
      "task",
    ].map((key) => [key, makeId()]),
  );
  const fixtures = new Map([
    [
      ATM,
      [
        new ATM({
          _id: ids.atm,
          atmId: "ATM-DETAIL",
          clientAtmId: "CLIENT-DETAIL",
          locationName: "ATM Location",
          address: "ATM Address",
          locationConfigured: true,
          bankId: ids.bank,
          regionId: ids.region,
          districtId: ids.district,
        }),
      ],
    ],
    [
      Branch,
      [
        new Branch({
          _id: ids.branch,
          branchCode: "BR-DETAIL",
          branchName: "Branch Location",
          address: "Branch Address",
          city: "Branch City",
          locationConfigured: false,
          bankId: ids.bank,
          regionId: ids.region,
          districtId: ids.district,
          geographyStatus: "MAPPED",
        }),
      ],
    ],
    [Bank, [new Bank({ _id: ids.bank, bankName: "Test Bank", bankCode: "TB" })]],
    [Region, [new Region({ _id: ids.region, name: "Test Region" })]],
    [
      District,
      [new District({ _id: ids.district, districtName: "Test District" })],
    ],
    [
      User,
      [
        new User({
          _id: ids.requester,
          firstName: "Request",
          lastName: "Owner",
          userType: "employee",
        }),
        new User({
          _id: ids.reviewer,
          firstName: "Review",
          lastName: "Admin",
          userType: "admin",
        }),
      ],
    ],
    [
      Employee,
      [new Employee({ _id: ids.employee, employeeCode: "EMP-DETAIL" })],
    ],
    [
      Job,
      [
        new Job({
          _id: ids.job,
          jobId: "JOB-DETAIL",
          title: "Branch Job",
          status: "IN_PROGRESS",
        }),
      ],
    ],
    [
      ATMLocationTask,
      [
        new ATMLocationTask({
          _id: ids.task,
          status: "PENDING_REVIEW",
          taskType: "INITIAL_COLLECTION",
        }),
      ],
    ],
  ]);
  return { ids, fixtures };
};

const withPopulationFixtures = async (request, fixtures, run) => {
  const originals = [
    [ATMLocationRequest, "findById", ATMLocationRequest.findById],
    ...[...fixtures.keys()].map((Model) => [Model, "find", Model.find]),
  ];
  ATMLocationRequest.findById = async () => request;
  for (const [Model, documents] of fixtures) {
    const originalFind = Model.find;
    Model.find = function (...args) {
      const query = originalFind.apply(this, args);
      query.exec = async () => {
        const nestedPopulate = Object.values(
          query._mongooseOptions.populate ?? {},
        );
        return nestedPopulate.length
          ? Model.populate(documents, nestedPopulate)
          : documents;
      };
      return query;
    };
  }

  try {
    return await run();
  } finally {
    for (const [Model, method, original] of originals) {
      Model[method] = original;
    }
  }
};

const assertRelatedPeopleAndTargets = (result) => {
  assert.equal(result.requestedBy.firstName, "Request");
  assert.equal(result.requestedBy.lastName, "Owner");
  assert.equal(result.requesterEmployeeId.employeeCode, "EMP-DETAIL");
  assert.equal(result.reviewedBy.firstName, "Review");
};

test("Branch request details populate Branch geography and related Job without atmId", async () => {
  const { ids, fixtures } = createPopulationFixtures();
  const request = new ATMLocationRequest({
    _id: ids.request,
    targetType: "BRANCH",
    branchId: ids.branch,
    requestedBy: ids.requester,
    requesterRole: "employee",
    requesterEmployeeId: ids.employee,
    reviewedBy: ids.reviewer,
    jobId: ids.job,
    requestType: "INITIAL_CONFIGURATION",
    proposedLatitude: 12.5,
    proposedLongitude: 77.6,
    inputSource: "GPS",
    officialLocationSnapshot: { locationConfigured: false },
  });

  await withPopulationFixtures(request, fixtures, async () => {
    const result = await getATMlocationRequest(String(ids.request));
    assert.equal(result.targetType, "BRANCH");
    assert.equal(result.atmId, undefined);
    assert.equal(result.branchId.branchCode, "BR-DETAIL");
    assert.equal(result.branchId.bankId.bankName, "Test Bank");
    assert.equal(result.branchId.bankId.bankCode, "TB");
    assert.equal(result.branchId.regionId.name, "Test Region");
    assert.equal(result.branchId.districtId.districtName, "Test District");
    assertRelatedPeopleAndTargets(result);
    assert.equal(result.jobId.jobId, "JOB-DETAIL");
    assert.equal(result.locationTaskId, null);
  });
});

test("ATM request details populate ATM geography and related Location Task without branchId", async () => {
  const { ids, fixtures } = createPopulationFixtures();
  const request = new ATMLocationRequest({
    _id: ids.request,
    targetType: "ATM",
    atmId: ids.atm,
    requestedBy: ids.requester,
    requesterRole: "employee",
    requesterEmployeeId: ids.employee,
    reviewedBy: ids.reviewer,
    locationTaskId: ids.task,
    requestType: "INITIAL_CONFIGURATION",
    proposedLatitude: 12.5,
    proposedLongitude: 77.6,
    inputSource: "GPS",
    officialLocationSnapshot: { locationConfigured: false },
  });

  await withPopulationFixtures(request, fixtures, async () => {
    const result = await getATMlocationRequest(String(ids.request));
    assert.equal(result.targetType, "ATM");
    assert.equal(result.branchId, undefined);
    assert.equal(result.atmId.atmId, "ATM-DETAIL");
    assert.equal(result.atmId.bankId.bankName, "Test Bank");
    assert.equal(result.atmId.regionId.name, "Test Region");
    assert.equal(result.atmId.districtId.districtName, "Test District");
    assertRelatedPeopleAndTargets(result);
    assert.equal(result.jobId, null);
    assert.equal(result.locationTaskId.status, "PENDING_REVIEW");
    assert.equal(result.locationTaskId.taskType, "INITIAL_COLLECTION");
  });
});
