import test from "node:test";
import assert from "node:assert/strict";
import {
  formatNotificationTimestamp,
  formatUnreadCount,
  getVehicleServiceNotificationHref,
  getNotificationPanelState,
  isOutsideNotificationPanel,
  notificationButtonLabel,
  shouldCloseNotificationPanel,
  toggleNotificationPanel,
} from "../src/features/notifications/notification-ui.utils.ts";
import {
  formatPasswordResetNotificationMessage,
  getPasswordResetNotificationDetails,
} from "../src/features/notifications/password-reset-notification.utils.ts";

test("unread count display hides zero at the UI boundary and caps large values", () => {
  assert.equal(formatUnreadCount(0), "0");
  assert.equal(formatUnreadCount(1), "1");
  assert.equal(formatUnreadCount(99), "99");
  assert.equal(formatUnreadCount(100), "99+");
  assert.equal(formatUnreadCount(-10), "0");
  assert.equal(formatUnreadCount(Number.NaN), "0");
});

test("notification button has an accessible unread label", () => {
  assert.equal(notificationButtonLabel(0), "Notifications");
  assert.equal(notificationButtonLabel(3), "Notifications, 3 unread");
});

test("vehicle service notification links use safe IDs and role-specific destinations", () => {
  const notification = {
    type: "system",
    data: { serviceType: "OIL_CHANGE", vehicleId: "64b000000000000000000101" },
  };
  assert.equal(
    getVehicleServiceNotificationHref(notification, "admin"),
    "/admin/vehicles/64b000000000000000000101",
  );
  assert.equal(
    getVehicleServiceNotificationHref(notification, "employee"),
    "/employee/mileage",
  );
  assert.equal(getVehicleServiceNotificationHref(notification, "customer"), null);
  assert.equal(
    getVehicleServiceNotificationHref({ ...notification, data: { ...notification.data, vehicleId: "../../settings" } }, "admin"),
    null,
  );
  assert.equal(
    getVehicleServiceNotificationHref({ type: "system", data: { vehicleId: "64b000000000000000000101" } }, "admin"),
    null,
  );
});

test("password reset notifications validate role, IDs, and the role-specific in-app route", () => {
  const notification = {
    type: "password_reset_request",
    message: "Asha Kumar has requested a password reset. Account role: Employee. Status: pending approval. Employee code: EMP-17.",
    data: {
      requestId: "64b000000000000000000101",
      targetUserId: "64b000000000000000000102",
      targetRole: "employee",
      employeeId: "64b000000000000000000103",
      employeeCode: "EMP-17",
      requestedAt: "2026-10-27T12:00:00.000Z",
      route: "/admin/employees/64b000000000000000000103",
    },
  };
  const details = getPasswordResetNotificationDetails(
    notification,
    "superAdmin",
  );
  assert.equal(details.href, "/admin/employees/64b000000000000000000103");
  assert.equal(details.accountName, "Asha Kumar");
  assert.equal(details.employeeCode, "EMP-17");
  assert.match(
    formatPasswordResetNotificationMessage(details, "ta"),
    /கணக்கு வகை: பணியாளர்/,
  );
  assert.equal(
    getPasswordResetNotificationDetails(notification, "admin").href,
    null,
  );
  assert.equal(
    getPasswordResetNotificationDetails(
      {
        ...notification,
        data: { ...notification.data, route: "https://evil.example/" },
      },
      "superAdmin",
    ),
    null,
  );
  assert.equal(
    getPasswordResetNotificationDetails(
      {
        ...notification,
        data: { ...notification.data, targetRole: "superAdmin" },
      },
      "superAdmin",
    ),
    null,
  );
});

test("notification panel distinguishes loading, error, empty, and populated states", () => {
  const base = { notifications: [], loading: false, error: null };
  assert.equal(
    getNotificationPanelState({ ...base, loading: true }),
    "loading",
  );
  assert.equal(
    getNotificationPanelState({ ...base, error: "load failed" }),
    "error",
  );
  assert.equal(getNotificationPanelState(base), "empty");
  assert.equal(
    getNotificationPanelState({
      ...base,
      notifications: [{ id: "n1" }],
    }),
    "notifications",
  );
});

test("notification timestamps format valid dates and handle malformed values", () => {
  assert.match(formatNotificationTimestamp("2026-10-27T12:00:00Z", "en-US"), /2026/);
  assert.equal(
    formatNotificationTimestamp("not-a-date", "en-US"),
    "Date unavailable",
  );
});

test("notification panel toggle and Escape behavior support keyboard use", () => {
  assert.equal(toggleNotificationPanel(false), true);
  assert.equal(toggleNotificationPanel(true), false);
  assert.equal(shouldCloseNotificationPanel("Escape"), true);
  assert.equal(shouldCloseNotificationPanel("Enter"), false);
});

test("outside pointer events close the panel while inside clicks do not", () => {
  const inside = {};
  const outside = {};
  const panel = { contains: (target) => target === inside };
  assert.equal(isOutsideNotificationPanel(inside, panel), false);
  assert.equal(isOutsideNotificationPanel(outside, panel), true);
  assert.equal(isOutsideNotificationPanel(null, panel), false);
  assert.equal(isOutsideNotificationPanel(outside, null), false);
});
