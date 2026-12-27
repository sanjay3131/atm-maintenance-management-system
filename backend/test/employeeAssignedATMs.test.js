import assert from "node:assert/strict";
import test from "node:test";
import ATM from "../src/modules/atms/atm.model.js";
import Employee from "../src/modules/employees/employee.model.js";
import { getEmployeeAssignedATMs } from "../src/modules/employees/employee.controller.js";

const employeeId = "640000000000000000000001";
const linkedUserId = "640000000000000000000002";
const atmId = "640000000000000000000003";

const makeQuery = (value) => ({
  select() {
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
  populate() {
    return this;
  },
  then(resolve, reject) {
    return Promise.resolve(value).then(resolve, reject);
  },
});

test("assigned ATM API filters by Employee document ID, not linked User ID", async () => {
  const originalEmployeeFindById = Employee.findById;
  const originalATMCountDocuments = ATM.countDocuments;
  const originalATMFind = ATM.find;
  let employeeLookup;
  let atmFilter;

  Employee.findById = (id) => {
    employeeLookup = id;
    return makeQuery({ _id: employeeId, userId: linkedUserId });
  };
  ATM.countDocuments = async (filter) => {
    assert.deepEqual(filter, {
      assignedEmployeeId: employeeId,
      isDeleted: false,
    });
    return 21;
  };
  ATM.find = (filter) => {
    atmFilter = filter;
    return makeQuery([
      {
        _id: atmId,
        atmId: "ATM-001",
        clientAtmId: "CLIENT-001",
        locationName: "Central",
        assignedEmployeeId: [employeeId],
      },
    ]);
  };

  try {
    const result = await new Promise((resolve, reject) => {
      const response = {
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
      getEmployeeAssignedATMs(
        {
          params: { employeeId },
          validatedQuery: { page: 2, limit: 20 },
        },
        response,
        reject,
      );
    });

    assert.equal(employeeLookup, employeeId);
    assert.deepEqual(atmFilter, {
      assignedEmployeeId: employeeId,
      isDeleted: false,
    });
    assert.notEqual(atmFilter.assignedEmployeeId, linkedUserId);
    assert.equal(result.status, 200);
    assert.equal(result.body.data.pagination.total, 21);
    assert.equal(result.body.data.pagination.page, 2);
    assert.equal(result.body.data.atms[0].clientAtmId, "CLIENT-001");
  } finally {
    Employee.findById = originalEmployeeFindById;
    ATM.countDocuments = originalATMCountDocuments;
    ATM.find = originalATMFind;
  }
});
