import test from "node:test";
import assert from "node:assert/strict";

process.env.JWT_ACCESS_SECRET = "test-only-access-secret";
process.env.JWT_REFRESH_SECRET = "test-only-refresh-secret";
for (const name of [
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_SECURE",
  "SMTP_USER",
  "SMTP_PASS",
  "SMTP_FROM_NAME",
  "SMTP_FROM_EMAIL",
]) {
  delete process.env[name];
}

const [{ default: authRoutes }, { default: User }, { hashPassword }] =
  await Promise.all([
    import("../src/modules/auth/auth.routes.js"),
    import("../src/modules/users/user.model.js"),
    import("../src/modules/auth/auth.utils.js"),
  ]);

test("existing login remains functional when SMTP is unavailable", async () => {
  const password = "test-password-123";
  const user = {
    _id: "64b000000000000000000001",
    email: "user@example.test",
    firstName: "Test",
    lastName: "User",
    userType: "employee",
    status: "active",
    password: await hashPassword(password),
    async save() {},
    toObject() {
      return { ...this };
    },
  };
  const loginRoute = authRoutes.stack.find(
    (layer) => layer.route?.path === "/login",
  )?.route;
  assert.ok(loginRoute);
  const loginHandler = loginRoute.stack.at(-1).handle;
  const originalFindOne = User.findOne;
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  User.findOne = async () => user;
  User.findOneAndUpdate = async () => user;

  try {
    const response = await new Promise((resolve, reject) => {
      const res = {
        cookie() {
          return this;
        },
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(body) {
          resolve({ status: this.statusCode, body });
          return this;
        },
      };
      loginHandler(
        { body: { email: user.email, password } },
        res,
        reject,
      );
    });

    assert.equal(response.status, 200);
    assert.equal(typeof response.body.data.accessToken, "string");
  } finally {
    User.findOne = originalFindOne;
    User.findOneAndUpdate = originalFindOneAndUpdate;
  }
});
