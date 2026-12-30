import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import User from "../src/modules/users/user.model.js";
import userRoutes from "../src/modules/users/user.routes.js";
import {
  assignRoleToUser,
  changeUserStatus,
  updateUserById,
} from "../src/modules/users/user.controller.js";
import { updateUserSchema } from "../src/modules/users/user.validate.js";
import { verifyAccessToken } from "../src/middlewares/auth.middleware.js";

const adminId = "64b000000000000000000001";
const superAdminId = "64b000000000000000000002";
const targetId = "64b000000000000000000003";

const invoke = (handler, req) =>
  new Promise((resolve, reject) => {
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
    handler(req, res, reject);
  });

const userDocument = (overrides = {}) => ({
  _id: targetId,
  firstName: "Target",
  lastName: "User",
  email: "target@example.test",
  phoneNumber: "5550100000",
  userType: "user",
  status: "active",
  password: "hashed-password",
  refreshToken: null,
  toObject() {
    return { ...this };
  },
  async save() {},
  ...overrides,
});

const query = (result) => ({
  select() {
    return this;
  },
  session: async () => result,
  then(resolve, reject) {
    return Promise.resolve(result).then(resolve, reject);
  },
});

const withOverrides = async (overrides, callback) => {
  const originals = overrides.map(([target, key]) => [target, key, target[key]]);
  for (const [target, key, value] of overrides) target[key] = value;
  try {
    await callback();
  } finally {
    for (const [target, key, value] of originals.reverse()) {
      target[key] = value;
    }
  }
};

const routeFor = (path, method) =>
  userRoutes.stack.find(
    (layer) => layer.route?.path === path && layer.route.methods[method],
  )?.route;

test("role assignment route authenticates and authorizes before its controller", () => {
  const route = routeFor("/:id/assign-role", "put");
  assert.ok(route);
  assert.equal(route.stack[0].handle, verifyAccessToken);

  const authorize = route.stack[2].handle;
  for (const userType of ["admin", "superAdmin"]) {
    assert.doesNotThrow(() =>
      authorize({ user: { userType } }, {}, () => {}),
    );
  }
  for (const userType of ["employee", "supervisor", "customer", "user"]) {
    assert.throws(
      () => authorize({ user: { userType } }, {}, () => {}),
      { statusCode: 403 },
    );
  }
});

test("access authorization uses the database role, not a client-supplied JWT role", async () => {
  const previousSecret = process.env.JWT_ACCESS_SECRET;
  process.env.JWT_ACCESS_SECRET = "test-only-access-secret";
  const authenticatedUser = userDocument({
    _id: adminId,
    userType: "admin",
  });
  const token = jwt.sign(
    { id: adminId, userType: "superAdmin", role: "superAdmin" },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: "1m" },
  );

  try {
    await withOverrides(
      [[User, "findById", () => query(authenticatedUser)]],
      async () => {
        const req = {
          headers: { authorization: `Bearer ${token}` },
        };
        await new Promise((resolve, reject) =>
          verifyAccessToken(req, {}, (error) =>
            error ? reject(error) : resolve(),
          ),
        );
        assert.equal(req.user.userType, "admin");
      },
    );
  } finally {
    if (previousSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = previousSecret;
  }
});

test("Admin cannot assign Admin or Super Admin, including to their own account", async () => {
  for (const { id, role } of [
    { id: targetId, role: "admin" },
    { id: targetId, role: "superAdmin" },
    { id: adminId, role: "employee" },
  ]) {
    await assert.rejects(
      invoke(assignRoleToUser, {
        user: { _id: adminId, userType: "admin" },
        params: { id },
        body: { role, actorRole: "superAdmin" },
      }),
      (error) => error.statusCode === 403,
    );
  }
});

test("Super Admin cannot create another Super Admin through role assignment", async () => {
  await assert.rejects(
    invoke(assignRoleToUser, {
      user: { _id: superAdminId, userType: "superAdmin" },
      params: { id: targetId },
      body: { role: "superAdmin" },
    }),
    (error) => error.statusCode === 403,
  );
});

test("Admin cannot change the role of an existing Admin or Super Admin", async () => {
  for (const targetRole of ["admin", "superAdmin"]) {
    await withOverrides(
      [[User, "findById", async () => userDocument({ userType: targetRole })]],
      async () => {
        await assert.rejects(
          invoke(assignRoleToUser, {
            user: { _id: adminId, userType: "admin" },
            params: { id: targetId },
            body: { role: "employee" },
          }),
          (error) => error.statusCode === 403,
        );
      },
    );
  }
});

test("legacy role assignment cannot create Admin or Employee accounts", async () => {
  let userLookups = 0;
  await withOverrides(
    [
      [User, "findById", async () => {
        userLookups += 1;
        return userDocument();
      }],
    ],
    async () => {
      for (const role of ["admin", "employee"]) {
        await assert.rejects(
          invoke(assignRoleToUser, {
            user: { _id: superAdminId, userType: "superAdmin" },
            params: { id: targetId },
            body: { role },
          }),
          (error) => error.statusCode === 403,
        );
      }
    },
  );
  assert.equal(userLookups, 0);
});

test("Super Admin cannot bypass invitation verification to create an Admin", async () => {
  await assert.rejects(
    invoke(assignRoleToUser, {
        user: { _id: superAdminId, userType: "superAdmin" },
        params: { id: targetId },
        body: { role: "admin" },
    }),
    (error) => error.statusCode === 403,
  );
});

test("Admin cannot modify privileged accounts through generic user update", async () => {
  let attemptedUpdate = false;
  await withOverrides(
    [
      [User, "findOneAndUpdate", async () => {
        attemptedUpdate = true;
        return null;
      }],
      [User, "exists", async () => ({ _id: targetId })],
    ],
    async () => {
      await assert.rejects(
        invoke(updateUserById, {
          user: { _id: adminId, userType: "admin" },
          params: { id: targetId },
          body: { firstName: "Changed" },
        }),
        (error) => error.statusCode === 403,
      );
    },
  );
  assert.equal(attemptedUpdate, true);
});

test("Super Admin can still update an Admin through the existing user-management API", async () => {
  const adminUser = userDocument({ userType: "admin" });
  let filter;
  await withOverrides(
    [
      [
        User,
        "findOneAndUpdate",
        async (nextFilter) => {
          filter = nextFilter;
          return adminUser;
        },
      ],
    ],
    async () => {
      const result = await invoke(updateUserById, {
        user: { _id: superAdminId, userType: "superAdmin" },
        params: { id: targetId },
        body: { firstName: "Updated" },
      });
      assert.equal(result.status, 200);
      assert.deepEqual(filter, { _id: targetId });
    },
  );
});

test("generic user updates do not accept role changes through mass assignment", () => {
  const parsed = updateUserSchema.safeParse({
    firstName: "Changed",
    role: "superAdmin",
    userType: "superAdmin",
  });
  assert.equal(parsed.success, true);
  assert.equal(Object.hasOwn(parsed.data, "role"), false);
  assert.equal(Object.hasOwn(parsed.data, "userType"), false);
});

test("Admin cannot change the status of privileged accounts", async () => {
  await withOverrides(
    [[User, "findById", async () => userDocument({ userType: "superAdmin" })]],
    async () => {
      await assert.rejects(
        invoke(changeUserStatus, {
          user: { _id: adminId, userType: "admin" },
          params: { id: targetId },
          body: { status: "inactive" },
        }),
        (error) => error.statusCode === 403,
      );
    },
  );
});

test("Super Admin can still activate an Admin through the existing status API", async () => {
  const adminUser = userDocument({ userType: "admin", status: "inactive" });
  let saved = false;
  adminUser.save = async () => {
    saved = true;
  };
  await withOverrides(
    [[User, "findById", async () => adminUser]],
    async () => {
      const result = await invoke(changeUserStatus, {
        user: { _id: superAdminId, userType: "superAdmin" },
        params: { id: targetId },
        body: { status: "active" },
      });
      assert.equal(result.status, 200);
      assert.equal(adminUser.status, "active");
      assert.equal(saved, true);
    },
  );
});
