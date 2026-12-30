import assert from "node:assert/strict";
import test from "node:test";
import jwt from "jsonwebtoken";

process.env.JWT_ACCESS_SECRET = "auth-version-test-access-secret";
process.env.JWT_REFRESH_SECRET = "auth-version-test-refresh-secret";

const [
  { refreshAccessToken },
  { generateAccessToken, generateRefreshToken, hashRefreshToken },
  { default: User },
  { authenticateSocket },
] = await Promise.all([
  import("../src/modules/auth/auth.controller.js"),
  import("../src/modules/auth/auth.utils.js"),
  import("../src/modules/users/user.model.js"),
  import("../src/realtime/socket.js"),
]);

const userId = "64b000000000000000000010";
const user = (authVersion = 0) => ({
  _id: userId,
  email: "worker@example.test",
  userType: "employee",
  status: "active",
  authVersion,
  refreshToken: null,
});

const withOverrides = async (overrides, operation) => {
  const originals = overrides.map(([target, key]) => [target, key, target[key]]);
  for (const [target, key, value] of overrides) target[key] = value;
  try {
    await operation();
  } finally {
    for (const [target, key, value] of originals.reverse()) {
      target[key] = value;
    }
  }
};

const callRefresh = (handler, token) =>
  new Promise((resolve, reject) => {
    const res = {
      cookie(name, value) {
        this.cookieValue = { name, value };
        return this;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ status: this.statusCode, body, cookie: this.cookieValue });
        return this;
      },
    };
    handler({ cookies: { refreshToken: token } }, res, reject);
  });

test("all newly issued JWTs carry the user's authentication version", () => {
  const versionedUser = user(4);
  assert.equal(
    jwt.verify(generateAccessToken(versionedUser), process.env.JWT_ACCESS_SECRET)
      .authVersion,
    4,
  );
  assert.equal(
    jwt.verify(generateRefreshToken(versionedUser), process.env.JWT_REFRESH_SECRET)
      .authVersion,
    4,
  );
});

test("refresh rotation is conditional on the current refresh token and auth version", async () => {
  const currentUser = user(2);
  const refreshToken = generateRefreshToken(currentUser);
  currentUser.refreshToken = await hashRefreshToken(refreshToken);
  let updateFilter;
  await withOverrides(
    [
      [User, "findById", async () => currentUser],
      [
        User,
        "findOneAndUpdate",
        async (filter) => {
          updateFilter = filter;
          return currentUser;
        },
      ],
    ],
    async () => {
      const result = await callRefresh(refreshAccessToken, refreshToken);
      assert.equal(result.status, 200);
      assert.equal(
        jwt.verify(result.body.data.accessToken, process.env.JWT_ACCESS_SECRET)
          .authVersion,
        2,
      );
      assert.equal(result.cookie.name, "refreshToken");
      assert.equal(updateFilter._id, userId);
      assert.equal(updateFilter.refreshToken, currentUser.refreshToken);
      assert.ok(updateFilter.$or.some((entry) => entry.authVersion === 2));
    },
  );
});

test("refresh is rejected after password reset version bump or a concurrent reset", async () => {
  const oldUser = user(1);
  const staleToken = generateRefreshToken(user(0));
  oldUser.refreshToken = await hashRefreshToken(staleToken);
  await withOverrides(
    [[User, "findById", async () => oldUser]],
    async () => {
      await assert.rejects(callRefresh(refreshAccessToken, staleToken), {
        statusCode: 401,
      });
    },
  );

  const currentUser = user(0);
  const currentToken = generateRefreshToken(currentUser);
  currentUser.refreshToken = await hashRefreshToken(currentToken);
  await withOverrides(
    [
      [User, "findById", async () => currentUser],
      [User, "findOneAndUpdate", async () => null],
    ],
    async () => {
      await assert.rejects(callRefresh(refreshAccessToken, currentToken), {
        statusCode: 401,
      });
    },
  );
});

test("Socket.IO handshake rejects pre-reset access tokens", async () => {
  const oldAccessToken = generateAccessToken(user(0));
  const activeUser = user(1);
  const originalFindById = User.findById;
  User.findById = () => ({
    select() {
      return Promise.resolve(activeUser);
    },
  });
  try {
    const socket = {
      handshake: { auth: { token: oldAccessToken } },
      data: {},
    };
    const error = await new Promise((resolve) =>
      authenticateSocket(socket, resolve),
    );
    assert.equal(error.data.code, "UNAUTHORIZED");
    assert.equal(socket.data.userId, undefined);
  } finally {
    User.findById = originalFindById;
  }
});
