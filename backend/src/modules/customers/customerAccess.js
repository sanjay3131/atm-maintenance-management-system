import ApiError from "../../utils/ApiError.js";
import Customer from "./customer.model.js";
export const getActiveCustomerForUser = async (user) => {
  if (user?.userType !== "customer" || user.status !== "active") {
    throw new ApiError(404, "Customer profile not found");
  }

  const customer = await Customer.findOne({
    userId: user._id,
    isActive: true,
    isDeleted: false,
  });

  if (!customer) {
    throw new ApiError(404, "Customer profile not found");
  }

  return customer;
};

export const sameCustomerId = (value, customerId) =>
  String(value?._id ?? value ?? "") === String(customerId);
