import assert from "node:assert/strict";
import test from "node:test";
import Employee from "../src/modules/employees/employee.model.js";
import employeeRoutes from "../src/modules/employees/employee.routes.js";
import {
  insuranceDetailsSchema,
  personalDetailsSchema,
} from "../src/modules/employees/employeeProfile.validation.js";
import {
  createEmployeeSchema,
  updateEmployeeSchema,
} from "../src/modules/employees/employee.validate.js";

const getRoute = (method, path) =>
  employeeRoutes.stack.find(
    (layer) => layer.route?.path === path && layer.route.methods[method],
  )?.route;

const getTomorrowBusinessDate = () => {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const tomorrow = new Date(`${today}T00:00:00.000Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  return tomorrow.toISOString().slice(0, 10);
};

test("employee profile fields are optional and explicit nulls remain valid clearing values", () => {
  assert.equal(personalDetailsSchema.parse(undefined), undefined);
  assert.equal(personalDetailsSchema.parse(null), null);
  assert.equal(insuranceDetailsSchema.parse(undefined), undefined);
  assert.equal(insuranceDetailsSchema.parse(null), null);
  assert.deepEqual(
    personalDetailsSchema.parse({
      emergencyContactNumber: null,
      familyContactNumber: "0091-5550100",
    }),
    {
      emergencyContactNumber: null,
      familyContactNumber: "0091-5550100",
    },
  );
  assert.deepEqual(
    insuranceDetailsSchema.parse({
      policyNumber: "0000123-A",
      sumInsured: null,
      premiumAmount: 1250,
    }),
    {
      policyNumber: "0000123-A",
      sumInsured: null,
      premiumAmount: 1250,
    },
  );
});

test("employee create and update contracts accept omitted or explicitly cleared optional details", () => {
  const createData = createEmployeeSchema.parse({
    designation: "Technician",
    department: "Maintenance",
    joiningDate: "2026-01-01",
    employmentType: "full-time",
    districtIds: [],
  });
  assert.equal("personalDetails" in createData, false);
  assert.equal("insuranceDetails" in createData, false);

  assert.deepEqual(updateEmployeeSchema.parse({}), {});
  assert.deepEqual(
    updateEmployeeSchema.parse({
      personalDetails: null,
      insuranceDetails: null,
    }),
    { personalDetails: null, insuranceDetails: null },
  );
});

test("personal profile validation rejects unsupported blood groups and future dates", () => {
  assert.equal(
    personalDetailsSchema.safeParse({ bloodGroup: "C+" }).success,
    false,
  );
  assert.equal(
    personalDetailsSchema.safeParse({
      dateOfBirth: getTomorrowBusinessDate(),
    }).success,
    false,
  );
  assert.equal(
    personalDetailsSchema.safeParse({
      dateOfBirth: "2000-02-29",
      bloodGroup: "O-",
    }).success,
    true,
  );
});

test("insurance validation rejects negative amounts and reversed policy dates", () => {
  assert.equal(
    insuranceDetailsSchema.safeParse({ sumInsured: -1 }).success,
    false,
  );
  assert.equal(
    insuranceDetailsSchema.safeParse({ premiumAmount: -0.01 }).success,
    false,
  );
  assert.equal(
    insuranceDetailsSchema.safeParse({
      policyFromDate: "2026-05-01",
      policyToDate: "2026-04-30",
    }).success,
    false,
  );
  assert.equal(
    insuranceDetailsSchema.safeParse({
      policyFromDate: "2026-05-01",
      policyToDate: "2026-05-01",
      policyLastDate: "2026-04-01",
    }).success,
    true,
  );
});

test("sensitive employee details are excluded by default and profile writes are admin-only", () => {
  assert.equal(Employee.schema.path("personalDetails").options.select, false);
  assert.equal(Employee.schema.path("insuranceDetails").options.select, false);

  for (const [method, path] of [
    ["put", "/profile-photo/:userId"],
    ["delete", "/profile-photo/:userId"],
    ["post", "/create/:userId"],
    ["patch", "/update/:employeeId"],
    ["get", "/:employeeId/atms"],
    ["get", "/:employeeId/work-history"],
  ]) {
    const route = getRoute(method, path);
    assert.ok(route, `${method.toUpperCase()} ${path} should be registered`);
    const authorize = route.stack[1].handle;
    for (const userType of ["admin", "superAdmin"]) {
      let continued = false;
      authorize({ user: { userType } }, {}, () => {
        continued = true;
      });
      assert.equal(continued, true);
    }
    for (const userType of ["employee", "supervisor", "customer"]) {
      assert.throws(
        () => authorize({ user: { userType } }, {}, () => {}),
        { statusCode: 403 },
      );
    }
  }
});
