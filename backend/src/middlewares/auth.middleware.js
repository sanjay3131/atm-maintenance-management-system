import jwt from "jsonwebtoken";
import User from "../modules/users/user.model.js";
import ApiError from "../utils/ApiError.js";
import asyncHandler from "../utils/asyncHandler.js";

const verifyAccessToken = asyncHandler(async (req, res, next) => {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.split(" ")[1]
    : null;

  if (!token) {
    throw new ApiError(401, "Access token is required");
  }

  let decodedToken;
  try {
    decodedToken = jwt.verify(token, process.env.JWT_ACCESS_SECRET);
  } catch (error) {
    throw new ApiError(401, "Invalid or expired access token");
  }

  const user = await User.findById(decodedToken.id).select("-password");

  if (!user) {
    throw new ApiError(401, "Unauthorized user");
  }
  if ((decodedToken.authVersion ?? 0) !== (user.authVersion ?? 0)) {
    throw new ApiError(401, "Invalid or expired access token");
  }

  if (user.status === "blocked") {
    throw new ApiError(403, "Your account has been blocked");
  }

  if (user.status === "inactive") {
    throw new ApiError(403, "Your account has been deactivated");
  }

  req.user = user;
  next();
});

export { verifyAccessToken };
