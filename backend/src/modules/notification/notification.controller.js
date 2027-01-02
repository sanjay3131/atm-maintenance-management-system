import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import ApiError from "../../utils/ApiError.js";
import Notification from "./notification.model.js";
import { getActiveCustomerForUser } from "../customers/customerAccess.js";
import { published } from "../customerPublications/publication.service.js";

async function scope(req, res) {
  const base = { userId: req.user._id };
  if (req.user.userType !== "customer") return base;
  res.set?.("Cache-Control", "private, no-store");
  const customer = await getActiveCustomerForUser(req.user);
  const rows = await Promise.all(
    ["service", "audit"].map((kind) => published(customer._id, kind)),
  );
  return {
    ...base,
    "data.publicationKey": { $in: rows.flat().map((row) => row.key) },
  };
}

function present(req, n) {
  if (req.user.userType !== "customer") return n;
  const { _id, title, message, createdAt, readAt, isRead } = n;
  const { amcId, jobId, billAvailable } = n.data;
  return {
    _id,
    title,
    message,
    createdAt,
    readAt,
    isRead,
    type: "system",
    data: { amcId, jobId, billAvailable },
  };
}

// Every query below is scoped to req.user._id (set by verifyAccessToken).
// A notification owned by someone else is indistinguishable from a missing one.

export const getMyNotifications = asyncHandler(async (req, res) => {
  const { page, limit, unreadOnly } = req.validatedQuery;

  const authorized = await scope(req, res);
  const query = { ...authorized };
  if (unreadOnly) query.isRead = false;

  const skip = (page - 1) * limit;

  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(query)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit),
    Notification.countDocuments(query),
    Notification.countDocuments({ ...authorized, isRead: false }),
  ]);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        notifications: notifications.map((n) => present(req, n)),
        total,
        unreadCount,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
      "Notifications fetched",
    ),
  );
});

export const getUnreadCount = asyncHandler(async (req, res) => {
  const unreadCount = await Notification.countDocuments({
    ...(await scope(req, res)),
    isRead: false,
  });

  return res
    .status(200)
    .json(new ApiResponse(200, { unreadCount }, "Unread count fetched"));
});

export const markAsRead = asyncHandler(async (req, res) => {
  const { id } = req.validatedParams;
  const authorized = await scope(req, res);

  // Atomic transition; an already-read notification keeps its original readAt.
  let notification = await Notification.findOneAndUpdate(
    { _id: id, ...authorized, isRead: false },
    { $set: { isRead: true, readAt: new Date() } },
    { new: true },
  );

  if (!notification) {
    notification = await Notification.findOne({
      _id: id,
      ...authorized,
    });
  }
  if (!notification) throw new ApiError(404, "Notification not found");

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        present(req, notification),
        "Notification marked as read",
      ),
    );
});

export const markAllAsRead = asyncHandler(async (req, res) => {
  const authorized = await scope(req, res);
  await Notification.updateMany(
    { ...authorized, isRead: false },
    { isRead: true, readAt: new Date() },
  );

  return res
    .status(200)
    .json(new ApiResponse(200, null, "All notifications marked as read"));
});

export const deleteNotification = asyncHandler(async (req, res) => {
  const { id } = req.validatedParams;
  const authorized = await scope(req, res);

  const notification = await Notification.findOneAndDelete({
    _id: id,
    ...authorized,
  });
  if (!notification) throw new ApiError(404, "Notification not found");

  return res
    .status(200)
    .json(new ApiResponse(200, null, "Notification deleted"));
});
