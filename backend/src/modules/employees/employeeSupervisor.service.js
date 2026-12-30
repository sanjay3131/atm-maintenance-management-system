import ApiError from "../../utils/ApiError.js";
import User from "../users/user.model.js";

export const resolveSupervisorId = async (supervisorId, { session } = {}) => {
  if (supervisorId == null) return null;

  let query = User.findOne({
    _id: supervisorId,
    userType: "supervisor",
    status: "active",
  }).select("_id");
  if (session) query = query.session(session);
  const supervisor = await query;
  if (!supervisor) {
    throw new ApiError(400, "Supervisor must be an active supervisor user");
  }

  return supervisor._id;
};
