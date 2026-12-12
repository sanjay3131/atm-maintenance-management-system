import test from "node:test";
import assert from "node:assert/strict";
import Job from "../src/modules/jobs/jobs.model.js";
import { getAllJobs, getMyJobs } from "../src/modules/jobs/jobs.controller.js";

const employeeUserId = "64b000000000000000000051";

test("admin job history filter uses the linked User ID and paginates matching jobs", async () => {
  const originalFind = Job.find;
  const originalCountDocuments = Job.countDocuments;
  const job = {
    _id: "64b000000000000000000052",
    jobId: "JOB-052",
    title: "Inspect ATM",
    status: "COMPLETED",
    atmId: { atmId: "ATM0052" },
    assignedAt: new Date("2026-10-01T08:00:00.000Z"),
    completedAt: new Date("2026-10-01T10:00:00.000Z"),
  };
  let findFilter;
  let countFilter;
  let pageNumber;
  let pageSize;
  Job.find = (filter) => {
    findFilter = filter;
    const query = {
      populate() {
        return this;
      },
      sort() {
        return this;
      },
      skip(value) {
        pageNumber = value;
        return this;
      },
      limit(value) {
        pageSize = value;
        return Promise.resolve([job]);
      },
    };
    return {
      ...query,
      populate: query.populate,
      sort: query.sort,
      skip: query.skip,
      limit: query.limit,
    };
  };
  Job.countDocuments = async (filter) => {
    countFilter = filter;
    return 11;
  };

  try {
    const result = await new Promise((resolve, reject) => {
      const response = {
        statusCode: 200,
        status(statusCode) {
          this.statusCode = statusCode;
          return this;
        },
        json(body) {
          resolve({ statusCode: this.statusCode, body });
        },
      };
      getAllJobs(
        {
          query: { employeeId: employeeUserId, page: "2", limit: "10" },
          user: { _id: "64b000000000000000000053", userType: "admin" },
        },
        response,
        reject,
      );
    });

    assert.equal(result.statusCode, 200);
    assert.deepEqual(findFilter, {
      isDeleted: false,
      assignedEmployeeId: employeeUserId,
    });
    assert.deepEqual(countFilter, findFilter);
    assert.equal(pageNumber, 10);
    assert.equal(pageSize, 10);
    assert.equal(result.body.data.pagination.page, 2);
    assert.equal(result.body.data.pagination.totalPages, 2);
    assert.equal(result.body.data.jobs[0].jobId, "JOB-052");
    assert.equal(result.body.data.jobs[0].atmId.atmId, "ATM0052");
  } finally {
    Job.find = originalFind;
    Job.countDocuments = originalCountDocuments;
  }
});

test("employee status counts ignore the selected status but preserve target and Branch scope", async () => {
  const originalFind = Job.find;
  const originalCountDocuments = Job.countDocuments;
  const originalAggregate = Job.aggregate;
  let findFilter;
  let aggregatePipeline;
  let capturedPopulates = [];

  Job.find = (filter) => {
    findFilter = filter;
    const chain = {
      populate(path, fields) {
        capturedPopulates.push({ path, fields });
        return chain;
      },
      sort() {
        return chain;
      },
      skip() {
        return chain;
      },
      limit() {
        return Promise.resolve([
          {
            _id: "64b000000000000000000060",
            targetType: "BRANCH",
            branchId: {
              branchCode: "BR-001",
              branchName: "Central Branch",
            },
            status: "PENDING",
          },
        ]);
      },
    };
    return chain;
  };
  Job.countDocuments = async () => 1;
  Job.aggregate = async (pipeline) => {
    aggregatePipeline = pipeline;
    return [
      { _id: "PENDING", count: 2 },
      { _id: "IN_PROGRESS", count: 3 },
    ];
  };

  try {
    const result = await new Promise((resolve, reject) => {
      getMyJobs(
        {
          user: { _id: "64b000000000000000000051", userType: "employee" },
          query: {},
          validatedQuery: {
            status: "PENDING",
            targetType: "BRANCH",
            branchId: "64b000000000000000000061",
            page: "1",
            limit: "10",
          },
        },
        {
          status(statusCode) {
            this.statusCode = statusCode;
            return this;
          },
          json(body) {
            resolve({ statusCode: this.statusCode, body });
          },
        },
        reject,
      );
    });

    assert.equal(result.statusCode, 200);
    assert.equal(findFilter.status, "PENDING");
    assert.equal(findFilter.targetType, "BRANCH");
    assert.equal(findFilter.branchId, "64b000000000000000000061");
    assert.equal(findFilter.assignedEmployeeId, "64b000000000000000000051");
    assert.equal(
      aggregatePipeline[0].$match.assignedEmployeeId,
      "64b000000000000000000051",
    );
    assert.equal(
      aggregatePipeline[0].$match.isDeleted,
      false,
    );
    assert.equal(Object.hasOwn(aggregatePipeline[0].$match, "status"), false);
    assert.equal(
      aggregatePipeline[0].$match.targetType,
      "BRANCH",
    );
    assert.equal(
      aggregatePipeline[0].$match.branchId,
      "64b000000000000000000061",
    );
    assert.deepEqual(result.body.data.statusCounts, {
      PENDING: 2,
      IN_PROGRESS: 3,
    });
    assert.ok(
      capturedPopulates.some(
        ({ path }) => path === "branchId",
      ),
    );
  } finally {
    Job.find = originalFind;
    Job.countDocuments = originalCountDocuments;
    Job.aggregate = originalAggregate;
  }
});

test("main Job list populates Branch targets alongside ATM targets", async () => {
  const originalFind = Job.find;
  const originalCountDocuments = Job.countDocuments;
  let findFilter;
  let capturedPopulates = [];

  Job.find = (filter) => {
    findFilter = filter;
    const chain = {
      populate(path, fields) {
        capturedPopulates.push({ path, fields });
        return chain;
      },
      sort() {
        return chain;
      },
      skip() {
        return chain;
      },
      limit() {
        return Promise.resolve([
          {
            _id: "64b000000000000000000062",
            targetType: "BRANCH",
            branchId: {
              branchCode: "BR-002",
              branchName: "North Branch",
            },
          },
        ]);
      },
    };
    return chain;
  };
  Job.countDocuments = async () => 1;

  try {
    const result = await new Promise((resolve, reject) => {
      getAllJobs(
        {
          user: { _id: "64b000000000000000000051", userType: "admin" },
          query: {},
          validatedQuery: {
            targetType: "BRANCH",
            branchId: "64b000000000000000000063",
            page: "1",
            limit: "10",
          },
        },
        {
          status(statusCode) {
            this.statusCode = statusCode;
            return this;
          },
          json(body) {
            resolve({ statusCode: this.statusCode, body });
          },
        },
        reject,
      );
    });

    assert.equal(result.statusCode, 200);
    assert.equal(findFilter.branchId, "64b000000000000000000063");
    assert.equal(
      capturedPopulates.some(
        ({ path }) =>
          path === "atmId",
      ),
      true,
    );
    assert.equal(
      capturedPopulates.some(
        ({ path, fields }) =>
          path === "branchId" &&
          fields.includes("branchCode") &&
          fields.includes("branchName"),
      ),
      true,
    );
  } finally {
    Job.find = originalFind;
    Job.countDocuments = originalCountDocuments;
  }
});
