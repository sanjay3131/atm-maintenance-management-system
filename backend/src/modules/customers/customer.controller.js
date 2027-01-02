import { read } from "../customerPublications/customerReads.js";
import mongoose from "mongoose";
import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import ApiError from "../../utils/ApiError.js";
import User from "../users/user.model.js";
import Customer from "./customer.model.js";
import ATM from "../atms/atm.model.js";
import CleaningRecord from "../cleaningRecords/cleaningRecord.model.js";
import RecurringMaintenancePlan from "../jobs/recurringMaintenancePlan.model.js";
import Bank from "../banks/bank.model.js";
import Region from "../region/region.model.js";
import District from "../districts/district.models.js";
import { sanitizeUser } from "../../utils/sanitizeUser.js";
import { hashPassword } from "../auth/auth.utils.js";
import {
  getActiveCustomerForUser, sameCustomerId,
} from "./customerAccess.js";
import {
  buildATMGeographicQuery,
  escapeRegex,
  parsePagination,
} from "../../utils/geographicQuery.js";
import {
  addATMsToCustomerInTransaction,
  softDeleteCustomerIfUnassigned,
  withCustomerAssignmentTransaction,
} from "./customerAssignment.service.js";
import { generateCustomerCode } from "./customerCode.service.js";
import { mapCustomerCodeError } from "./customerCode.errors.js";

const customerATMFields =
  "atmId clientAtmId locationName bankId districtId regionId address installationType status";

const populateCustomerATMs = (query) =>
  query.populate({
    path: "atmIds",
    select: customerATMFields,
    populate: [
      { path: "bankId", select: "bankName" },
      { path: "districtId", select: "districtName" },
      { path: "regionId", select: "name" },
    ],
  });

const validateCustomerId = (id) => {
  if (!/^[0-9a-fA-F]{24}$/.test(id)) {
    throw new ApiError(400, "Invalid customer ID");
  }
};

const getReferenceId = (value) =>
  value == null ? null : String(value._id ?? value);

const sameReferenceId = (left, right) =>
  (getReferenceId(left) ?? "").toLowerCase() ===
  (getReferenceId(right) ?? "").toLowerCase();

const hasOwn = (value, key) =>
  Object.prototype.hasOwnProperty.call(value, key);

const getReferenceIds = (references) =>
  Array.isArray(references)
    ? references.map((reference) => {
        const id = getReferenceId(reference);
        return id?.toLowerCase() ?? id;
      })
    : [];

const getCustomerGeographyIds = (customer, pluralField, scalarField) =>
  Array.isArray(customer[pluralField])
    ? getReferenceIds(customer[pluralField])
    : getReferenceId(customer[scalarField])
      ? [getReferenceId(customer[scalarField])]
      : [];

const populateCustomerGeography = (query) =>
  query
    .populate("bankId", "bankName bankCode isActive")
    .populate("regionIds", "name bankId isActive geographyStatus")
    .populate(
      "serviceDistrictIds",
      "districtName bankId regionId isActive geographyStatus",
    )
    .populate("regionId", "name bankId isActive geographyStatus")
    .populate(
      "districtId",
      "districtName bankId regionId isActive geographyStatus",
    );

const withLegacyCustomerGeography = (customer) => ({
  ...customer,
  bankName:
    (typeof customer.bankId === "object" && customer.bankId?.bankName) ||
    customer.bankName,
  regionIds: Array.isArray(customer.regionIds)
    ? customer.regionIds
    : customer.regionId
      ? [customer.regionId]
      : [],
  serviceDistrictIds: Array.isArray(customer.serviceDistrictIds)
    ? customer.serviceDistrictIds
    : customer.districtId
      ? [customer.districtId]
      : [],
});

const populateCustomerGeographyRecords = async (records) => {
  if (!records.length) return records;

  const getIds = (values) => [
    ...new Set(
      values
        .filter(Boolean)
        .map((value) => String(value._id ?? value).toLowerCase()),
    ),
  ];
  const regionIds = getIds(
    records.flatMap((customer) =>
      Array.isArray(customer.regionIds)
        ? customer.regionIds
        : customer.regionId
          ? [customer.regionId]
          : [],
    ),
  );
  const serviceDistrictIds = getIds(
    records.flatMap((customer) =>
      Array.isArray(customer.serviceDistrictIds)
        ? customer.serviceDistrictIds
        : customer.districtId
          ? [customer.districtId]
          : [],
    ),
  );

  const [regions, districts] = await Promise.all([
    regionIds.length
      ? Region.find({ _id: { $in: regionIds } })
          .select("name bankId isActive geographyStatus")
          .lean()
      : [],
    serviceDistrictIds.length
      ? District.find({ _id: { $in: serviceDistrictIds } })
          .select("districtName bankId regionId isActive geographyStatus")
          .lean()
      : [],
  ]);
  const regionsById = new Map(
    regions.map((region) => [String(region._id), region]),
  );
  const districtsById = new Map(
    districts.map((district) => [String(district._id), district]),
  );

  return records.map((customer) => {
    const customerRegionIds = Array.isArray(customer.regionIds)
      ? getReferenceIds(customer.regionIds)
      : getReferenceId(customer.regionId)
        ? [getReferenceId(customer.regionId)]
        : [];
    const customerServiceDistrictIds = Array.isArray(
      customer.serviceDistrictIds,
    )
      ? getReferenceIds(customer.serviceDistrictIds)
      : getReferenceId(customer.districtId)
        ? [getReferenceId(customer.districtId)]
        : [];

    return {
      ...customer,
      regionIds: customerRegionIds
        .map((id) => regionsById.get(id))
        .filter(Boolean),
      serviceDistrictIds: customerServiceDistrictIds
        .map((id) => districtsById.get(id))
        .filter(Boolean),
    };
  });
};

const validateCustomerGeographyUpdate = async (customer, body) => {
  if (
    (hasOwn(body, "regionIds") && !Array.isArray(body.regionIds)) ||
    (hasOwn(body, "serviceDistrictIds") &&
      !Array.isArray(body.serviceDistrictIds))
  ) {
    throw new ApiError(400, "Geography assignments must be arrays");
  }

  let bankId = hasOwn(body, "bankId")
    ? getReferenceId(body.bankId)
    : getReferenceId(customer.bankId);
  bankId = bankId?.toLowerCase() ?? bankId;
  let legacyBank;
  if (!hasOwn(body, "bankId") && !bankId && customer.bankName) {
    legacyBank = await Bank.findOne({
      $or: [{ bankCode: customer.bankName }, { bankName: customer.bankName }],
    });
    bankId = getReferenceId(legacyBank?._id);
  }

  const bankChanged =
    hasOwn(body, "bankId") &&
    (!sameReferenceId(bankId, customer.bankId) ||
      (!bankId && Boolean(customer.bankName)));
  const regionIds = hasOwn(body, "regionIds")
    ? getReferenceIds(body.regionIds)
    : hasOwn(body, "regionId")
      ? getReferenceId(body.regionId)
        ? [getReferenceId(body.regionId)]
        : []
      : bankChanged
        ? []
        : getCustomerGeographyIds(customer, "regionIds", "regionId");
  const serviceDistrictIds = hasOwn(body, "serviceDistrictIds")
    ? getReferenceIds(body.serviceDistrictIds)
    : hasOwn(body, "districtId")
      ? getReferenceId(body.districtId)
        ? [getReferenceId(body.districtId)]
        : []
      : bankChanged
        ? []
        : getCustomerGeographyIds(
            customer,
            "serviceDistrictIds",
            "districtId",
          );

  for (const [field, values] of [
    ["bankId", bankId ? [bankId] : []],
    ["regionIds", regionIds],
    ["serviceDistrictIds", serviceDistrictIds],
  ]) {
    if (values.some((value) => !value || !/^[0-9a-fA-F]{24}$/.test(value))) {
      throw new ApiError(400, `Invalid ${field}`);
    }
    if (
      new Set(values.map((value) => value.toLowerCase())).size !== values.length
    ) {
      throw new ApiError(400, `Duplicate ${field} are not allowed`);
    }
  }

  if (regionIds.length && !bankId) {
    throw new ApiError(400, "Assign a bank before a region");
  }
  if (serviceDistrictIds.length && !regionIds.length) {
    throw new ApiError(400, "Assign at least one region before a district");
  }

  const [bank, regions, districts] = await Promise.all([
    bankId ? legacyBank ?? Bank.findById(bankId) : null,
    regionIds.length ? Region.find({ _id: { $in: regionIds } }) : [],
    serviceDistrictIds.length
      ? District.find({ _id: { $in: serviceDistrictIds } })
      : [],
  ]);

  if (bankId && !bank) throw new ApiError(404, "Bank not found");
  if (bank?.isActive === false) {
    throw new ApiError(400, "Cannot assign an inactive bank");
  }
  const regionsById = new Map(
    regions.map((region) => [String(region._id), region]),
  );
  const districtsById = new Map(
    districts.map((district) => [String(district._id), district]),
  );
  if (regionsById.size !== regionIds.length) {
    throw new ApiError(404, "One or more regions were not found");
  }
  if (districtsById.size !== serviceDistrictIds.length) {
    throw new ApiError(404, "One or more service districts were not found");
  }

  for (const regionId of regionIds) {
    const region = regionsById.get(regionId);
    if (
      region.isActive === false ||
      region.geographyStatus !== "MAPPED" ||
      !sameReferenceId(region.bankId, bank?._id)
    ) {
      throw new ApiError(
        400,
        "Every region must be active, mapped, and belong to the selected bank",
      );
    }
  }

  const selectedRegionIds = new Set(regionIds.map((id) => id.toLowerCase()));
  for (const districtId of serviceDistrictIds) {
    const district = districtsById.get(districtId);
    if (
      district.isActive === false ||
      district.geographyStatus !== "MAPPED" ||
      !sameReferenceId(district.bankId, bank?._id) ||
      !selectedRegionIds.has(
        (getReferenceId(district.regionId) ?? "").toLowerCase(),
      )
    ) {
      throw new ApiError(
        400,
        "Every service district must be active, mapped, and belong to the selected bank and one of its regions",
      );
    }
  }

  const updates = {
    bankId: bank?._id ?? null,
    bankName: bank?.bankName ?? "",
    regionIds: regionIds.map((id) => regionsById.get(id)._id),
    serviceDistrictIds: serviceDistrictIds.map(
      (id) => districtsById.get(id)._id,
    ),
  };
  if (hasOwn(body, "regionId") || bankChanged) {
    updates.regionId = hasOwn(body, "regionId")
      ? regionsById.get(regionIds[0])?._id ?? null
      : null;
  }
  if (hasOwn(body, "districtId") || bankChanged) {
    updates.districtId = hasOwn(body, "districtId")
      ? districtsById.get(serviceDistrictIds[0])?._id ?? null
      : null;
  }
  return updates;
};

const resolveLegacyBankNameUpdate = async (customer, bankName) => {
  const normalizedName = typeof bankName === "string" ? bankName.trim() : "";
  const hasGeographyReferences = Boolean(
    customer.bankId ||
      customer.regionId ||
      customer.districtId ||
      customer.regionIds?.length ||
      customer.serviceDistrictIds?.length,
  );
  if (normalizedName === (customer.bankName ?? "")) {
    return { bankName: normalizedName };
  }
  if (!normalizedName) {
    return hasGeographyReferences
      ? {
          bankName: "",
          bankId: null,
          regionId: null,
          districtId: null,
          regionIds: [],
          serviceDistrictIds: [],
        }
      : { bankName: "" };
  }

  const bank = await Bank.findOne({
    $or: [
      { bankCode: normalizedName },
      { bankName: normalizedName },
    ],
  });
  if (!bank || bank.isActive === false) {
    return hasGeographyReferences
      ? {
          bankName: normalizedName,
          bankId: null,
          regionId: null,
          districtId: null,
          regionIds: [],
          serviceDistrictIds: [],
        }
      : { bankName: normalizedName };
  }

  const bankChanged = !sameReferenceId(bank._id, customer.bankId);
  return {
    bankName: bank.bankName,
    bankId: bank._id,
    ...(bankChanged
      ? {
          regionId: null,
          districtId: null,
          regionIds: [],
          serviceDistrictIds: [],
        }
      : {}),
  };
};

const customerPortalATMFields =
  "atmId clientAtmId locationName address city installationType status bankId districtId regionId";

const populateCustomerPortalATM = (query) =>
  query
    .populate("bankId", "bankName")
    .populate("districtId", "districtName")
    .populate("regionId", "name");

const toCustomerPortalATM = (atm) => ({
  _id: atm._id,
  atmId: atm.atmId,
  clientAtmId: atm.clientAtmId ?? null,
  locationName: atm.locationName,
  address: atm.address,
  city: atm.city ?? null,
  installationType: atm.installationType,
  status: atm.status,
  bank: atm.bankId?.bankName ?? null,
  district: atm.districtId?.districtName ?? null,
  region: atm.regionId?.name ?? null,
});

// Keep shared profile endpoints on the same allowlist as portal inventory.
const customerProfile = (record, atms) => ({
  _id: record._id,
  customerCode: record.customerCode,
  customerName: record.customerName,
  customerEmail: record.customerEmail,
  customerPhone: record.customerPhone,
  bankName: record.bankName,
  ...(atms ? {atmIds:atms.map(toCustomerPortalATM),linkedATMCount:atms.length} : {}),
});

const getCustomerPortalPagination = (query) => {
  const page = Number(query.page ?? 1);
  const limit = Number(query.limit ?? 20);
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw new ApiError(400, "Invalid pagination");
  }
  return { page, limit, skip: (page - 1) * limit };
};

// ============================================
// ADMIN APIs: Customer Management
// ============================================

/**
 * Create Customer (Admin/SuperAdmin only)
 * Creates a User account + Customer profile
 */
export const createCustomer = asyncHandler(async (req, res) => {
  const isAdmin =
    req.user.userType === "admin" || req.user.userType === "superAdmin";

  if (!isAdmin) {
    throw new ApiError(403, "You do not have permission to create customers");
  }

  const {
    firstName,
    lastName,
    email,
    password,
    phoneNumber,
    customerName,
    customerPhone,
    bankName,
    districtIds,
  } = req.body;

  // 1. Check if user already exists
  const existingUser = await User.findOne({
    $or: [{ email: email.toLowerCase() }, { phoneNumber }],
  });

  if (existingUser) {
    throw new ApiError(409, "User already exists with this email or phone");
  }

  // 2. Generate a backend-controlled code before creating the User.
  const hashedPassword = await hashPassword(password);
  let customerCode;
  try {
    customerCode = await generateCustomerCode();
  } catch (error) {
    throw mapCustomerCodeError(error);
  }

  const user = await User.create({
    firstName: firstName || customerName,
    lastName: lastName || "",
    email: email.toLowerCase(),
    password: hashedPassword,
    phoneNumber: customerPhone || phoneNumber,
    userType: "customer",
    status: "active",
  });

  let customer;
  try {
    customer = await Customer.create({
      userId: user._id,
      customerCode,
      customerName: customerName || firstName,
      customerEmail: email.toLowerCase(),
      customerPhone: customerPhone || phoneNumber,
      bankName: bankName || "",
      atmIds: [],
      districtIds: districtIds || [],
      createdBy: req.user._id,
    });
  } catch (customerError) {
    try {
      await User.findByIdAndDelete(user._id);
    } catch (cleanupError) {
      throw new AggregateError(
        [customerError, cleanupError],
        "Customer creation failed and the new User could not be cleaned up",
        { cause: customerError },
      );
    }

    throw mapCustomerCodeError(customerError);
  }

  return res.status(201).json(
    new ApiResponse(
      201,
      {
        user: sanitizeUser(user),
        customer: withLegacyCustomerGeography(
          typeof customer.toObject === "function"
            ? customer.toObject()
            : customer,
        ),
      },
      "Customer created successfully",
    ),
  );
});

/**
 * Get All Customers (Admin/SuperAdmin)
 */
export const getAllCustomers = asyncHandler(async (req, res) => {
  const isAdmin =
    req.user.userType === "admin" || req.user.userType === "superAdmin";

  if (!isAdmin) {
    throw new ApiError(403, "Access denied");
  }

  const {
    districtId,
    regionId,
    bankId,
    bankName,
    status,
    search,
    page,
    limit,
  } = req.query;
  const hasGeographicScope = Boolean(districtId || regionId);
  const isScoped =
    districtId !== undefined ||
    regionId !== undefined ||
    bankId !== undefined ||
    bankName !== undefined ||
    status !== undefined ||
    search !== undefined ||
    page !== undefined ||
    limit !== undefined;

  if (isScoped) {
    let atmQuery = { isDeleted: false };
    let customerBankNames;

    if (bankName !== undefined) {
      if (typeof bankName !== "string" || !bankName.trim()) {
        throw new ApiError(400, "Invalid bankName");
      }
      const selectedBank = await Bank.findOne({
        $or: [
          { bankCode: bankName.trim() },
          { bankName: bankName.trim() },
        ],
      }).select("bankCode bankName");
      customerBankNames = selectedBank
        ? [...new Set([selectedBank.bankCode, selectedBank.bankName])]
        : [bankName.trim()];
    } else if (bankId !== undefined && !hasGeographicScope) {
      if (!/^[0-9a-fA-F]{24}$/.test(bankId)) {
        throw new ApiError(400, "Invalid bankId");
      }
      const selectedBank = await Bank.findById(bankId).select(
        "bankCode bankName",
      );
      customerBankNames = selectedBank
        ? [...new Set([selectedBank.bankCode, selectedBank.bankName])]
        : [];
    }

    if (hasGeographicScope) {
      atmQuery = buildATMGeographicQuery({ districtId, regionId, bankId });
    }
    const pagination = parsePagination(page, limit);
    if (
      status !== undefined &&
      !["active", "inactive", "true", "false"].includes(status)
    ) {
      throw new ApiError(400, "Invalid status");
    }
    if (search !== undefined && typeof search !== "string") {
      throw new ApiError(400, "Invalid search");
    }

    const normalizedStatus =
      status === "active" || status === "true"
        ? true
        : status === "inactive" || status === "false"
          ? false
          : undefined;
    const normalizedSearch = search?.trim();
    const customerFilter = {
      ...(customerBankNames
        ? { bankName: { $in: customerBankNames } }
        : {}),
      ...(normalizedStatus === undefined
        ? {}
        : { isActive: normalizedStatus }),
      ...(normalizedSearch
        ? {
            $or: [
              {
                customerName: {
                  $regex: escapeRegex(normalizedSearch),
                  $options: "i",
                },
              },
              {
                customerEmail: {
                  $regex: escapeRegex(normalizedSearch),
                  $options: "i",
                },
              },
              {
                customerPhone: {
                  $regex: escapeRegex(normalizedSearch),
                  $options: "i",
                },
              },
            ],
          }
        : {}),
    };

    const [result] = await Customer.aggregate([
      {
        $match: {
          isDeleted: hasGeographicScope ? { $ne: true } : false,
          ...(customerBankNames
            ? { bankName: { $in: customerBankNames } }
            : {}),
        },
      },
      {
        $lookup: {
          from: ATM.collection.name,
          let: { customerId: "$_id" },
          pipeline: [
            {
              $match: {
                ...atmQuery,
                $expr: { $eq: ["$customer", "$$customerId"] },
              },
            },
            { $project: { _id: 1 } },
          ],
          as: "linkedATMs",
        },
      },
      {
        $addFields: {
          linkedATMCount: { $size: "$linkedATMs" },
        },
      },
      ...(hasGeographicScope
        ? [{ $match: { linkedATMCount: { $gt: 0 } } }]
        : []),
      {
        $facet: {
          total: [{ $count: "count" }],
          statusCounts: [{ $group: { _id: "$isActive", count: { $sum: 1 } } }],
          matchingCustomers: [
            { $match: customerFilter },
            { $sort: { createdAt: -1, _id: 1 } },
            { $skip: pagination.skip },
            { $limit: pagination.limit },
            {
              $lookup: {
                from: User.collection.name,
                localField: "userId",
                foreignField: "_id",
                pipeline: [
                  {
                    $project: {
                      firstName: 1,
                      lastName: 1,
                      email: 1,
                      phoneNumber: 1,
                      status: 1,
                      userType: 1,
                    },
                  },
                ],
                as: "user",
              },
            },
            {
              $lookup: {
                from: Bank.collection.name,
                localField: "bankId",
                foreignField: "_id",
                pipeline: [
                  {
                    $project: {
                      bankName: 1,
                      bankCode: 1,
                      isActive: 1,
                    },
                  },
                ],
                as: "bankById",
              },
            },
            {
              $lookup: {
                from: Bank.collection.name,
                let: { customerBankName: "$bankName" },
                pipeline: [
                  {
                    $match: {
                      $expr: {
                        $or: [
                          { $eq: ["$bankCode", "$$customerBankName"] },
                          { $eq: ["$bankName", "$$customerBankName"] },
                        ],
                      },
                    },
                  },
                  { $project: { bankName: 1, bankCode: 1, isActive: 1 } },
                ],
                as: "bank",
              },
            },
            {
              $project: {
                _id: 1,
                userId: { $arrayElemAt: ["$user", 0] },
                customerName: 1,
                customerEmail: 1,
                customerPhone: 1,
                bankId: {
                  $ifNull: [
                    { $arrayElemAt: ["$bankById", 0] },
                    { $arrayElemAt: ["$bank", 0] },
                  ],
                },
                regionId: 1,
                districtId: 1,
                regionIds: 1,
                serviceDistrictIds: 1,
                bankName: {
                  $ifNull: [
                    { $arrayElemAt: ["$bankById.bankName", 0] },
                    { $arrayElemAt: ["$bank.bankName", 0] },
                    "$bankName",
                  ],
                },
                isActive: 1,
                isDeleted: 1,
                createdAt: 1,
                updatedAt: 1,
                linkedATMCount: 1,
              },
            },
          ],
          matchingTotal: [{ $match: customerFilter }, { $count: "count" }],
        },
      },
    ]);

    const statusCounts = Object.fromEntries(
      (result?.statusCounts ?? []).map(({ _id, count }) => [
        _id ? "active" : "inactive",
        count,
      ]),
    );
    const matchingTotal = result?.matchingTotal?.[0]?.count ?? 0;
    const customers = await populateCustomerGeographyRecords(
      result?.matchingCustomers ?? [],
    );
    return res.status(200).json(
      new ApiResponse(
        200,
        {
          customers,
          pagination: {
            page: pagination.page,
            limit: pagination.limit,
            total: matchingTotal,
            totalPages: Math.ceil(matchingTotal / pagination.limit),
          },
          summary: {
            total: result?.total?.[0]?.count ?? 0,
            active: statusCounts.active ?? 0,
            inactive: statusCounts.inactive ?? 0,
          },
        },
        "Customers fetched successfully",
      ),
    );
  }

  const customers = await populateCustomerATMs(
    populateCustomerGeography(
      Customer.find({ isDeleted: false }).populate(
        "userId",
        "firstName lastName email phoneNumber status userType",
      ),
    ),
  )
    .populate("districtIds", "districtName")
    .sort({ createdAt: -1 });

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        customers.map((customer) =>
          withLegacyCustomerGeography(customer.toObject()),
        ),
        "Customers fetched successfully",
      ),
    );
});

/**
 * Get Customer by ID
 */
export const getCustomerById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  validateCustomerId(id);

  const authenticatedCustomer =
    req.user.userType === "customer"
      ? await getActiveCustomerForUser(req.user)
      : null;
  const customer = await populateCustomerGeography(
    Customer.findById(id).populate(
      "userId",
      "firstName lastName email phoneNumber status",
    ),
  ).populate("districtIds", "districtName");

  if (!customer || customer.isDeleted) {
    throw new ApiError(404, "Customer not found");
  }

  if (
    authenticatedCustomer &&
    !sameCustomerId(customer._id, authenticatedCustomer._id)
  ) {
    throw new ApiError(404, "Customer not found");
  }

  const [assignedATMs, bank] = await Promise.all([
    ATM.find({ customer: customer._id, isDeleted: false })
      .select(customerATMFields)
      .populate("bankId", "bankName")
      .populate("districtId", "districtName")
      .populate("regionId", "name"),
    customer.bankName
      ? Bank.findOne({
          $or: [
            { bankCode: customer.bankName },
            { bankName: customer.bankName },
          ],
        }).select("bankName bankCode isActive")
      : null,
  ]);
  const customerData =
    typeof customer.toObject === "function" ? customer.toObject() : customer;
  const districts = new Map();
  assignedATMs.forEach((atm) => {
    const district = atm.districtId;
    if (district && typeof district === "object" && district._id) {
      districts.set(String(district._id), district);
    }
  });
  const customerResponse = withLegacyCustomerGeography({
    ...customerData,
    bankId: customerData.bankId ?? bank ?? null,
    bankName:
      bank?.bankName ??
      (typeof customerData.bankId === "object"
        ? customerData.bankId?.bankName
        : null) ??
      customer.bankName,
    atmIds: assignedATMs,
    linkedATMCount: assignedATMs.length,
    atmDistrictIds: [...districts.values()],
  });

  return res
    .status(200)
    .json(
      new ApiResponse(200, authenticatedCustomer ? customerProfile(customerResponse,assignedATMs) : customerResponse, "Customer fetched successfully"),
    );
});

/**
 * Update Customer (Admin or self)
 */
export const updateCustomer = asyncHandler(async (req, res) => {
  const { id } = req.params;
  validateCustomerId(id);
  const isAdmin =
    req.user.userType === "admin" || req.user.userType === "superAdmin";
  const authenticatedCustomer =
    req.user.userType === "customer"
      ? await getActiveCustomerForUser(req.user)
      : null;

  const customer = await Customer.findById(id);

  if (!customer || customer.isDeleted) {
    throw new ApiError(404, "Customer not found");
  }

  // Only admin or the customer themselves can update
  const isSelf =
    authenticatedCustomer &&
    sameCustomerId(customer._id, authenticatedCustomer._id);

  if (authenticatedCustomer && !isSelf) {
    throw new ApiError(404, "Customer not found");
  }
  if (!isAdmin && !isSelf) {
    throw new ApiError(
      403,
      "You do not have permission to update this customer",
    );
  }

  if (Object.prototype.hasOwnProperty.call(req.body, "atmIds")) {
    throw new ApiError(
      400,
      "ATM assignments can only be changed through ATM management",
    );
  }

  const allowedUpdates = isAdmin
    ? [
        "customerName",
        "customerPhone",
        "bankName",
        "bankId",
        "regionId",
        "districtId",
        "districtIds",
        "isActive",
      ]
    : ["customerName", "customerPhone"]; // Customers can only update basic info

  const updates = {};
  allowedUpdates.forEach((field) => {
    if (req.body[field] !== undefined) {
      updates[field] = req.body[field];
    }
  });

  const geographyFields = [
    "bankId",
    "regionId",
    "districtId",
    "regionIds",
    "serviceDistrictIds",
  ];
  const hasGeographyUpdate = geographyFields.some((field) =>
    hasOwn(req.body, field),
  );
  if (isAdmin && hasGeographyUpdate) {
    Object.assign(
      updates,
      await validateCustomerGeographyUpdate(customer, req.body),
    );
  } else if (isAdmin && req.body.bankName !== undefined) {
    Object.assign(
      updates,
      await resolveLegacyBankNameUpdate(customer, req.body.bankName),
    );
  }

  updates.updatedBy = req.user._id;

  const updatedCustomer = await populateCustomerATMs(
    populateCustomerGeography(
      Customer.findByIdAndUpdate(id, updates, {
        new: true,
        runValidators: true,
      })
        .populate("userId", "firstName lastName email phoneNumber status")
        .populate("districtIds", "districtName"),
    ),
  );
  const updatedCustomerData =
    typeof updatedCustomer.toObject === "function"
      ? updatedCustomer.toObject()
      : updatedCustomer;

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        authenticatedCustomer ? customerProfile(updatedCustomerData) : withLegacyCustomerGeography(updatedCustomerData),
        "Customer updated successfully",
      ),
    );
});

export const addCustomerATMs = asyncHandler(async (req, res) => {
  validateCustomerId(req.params.id);
  await withCustomerAssignmentTransaction((session) =>
    addATMsToCustomerInTransaction({
      customerId: req.params.id,
      atmIds: req.body.atmIds,
      updatedBy: req.user._id,
      session,
    }),
  );

  return res.status(200).json(
    new ApiResponse(
      200,
      { customerId: req.params.id, addedATMIds: req.body.atmIds },
      "ATMs assigned to customer successfully",
    ),
  );
});

/**
 * Delete Customer (Soft Delete) - Admin only
 */
export const deleteCustomer = asyncHandler(async (req, res) => {
  const isAdmin =
    req.user.userType === "admin" || req.user.userType === "superAdmin";

  if (!isAdmin) {
    throw new ApiError(403, "Access denied");
  }

  const { id } = req.params;
  validateCustomerId(id);

  await softDeleteCustomerIfUnassigned({
    customerId: id,
    updatedBy: req.user._id,
  });

  return res
    .status(200)
    .json(new ApiResponse(200, null, "Customer deleted successfully"));
});

// ============================================
// CUSTOMER PORTAL APIs
// ============================================

export const getCustomerPortalProfile = asyncHandler(async (req, res) => {
  const customer = await getActiveCustomerForUser(req.user);
  const atmFilter = {
    customer: customer._id,
    isDeleted: false,
  };
  const totalATMs = await ATM.countDocuments(atmFilter);
  let cleaningRecords = [];
  let cleaningSummaryAvailable = true;
  try {
    const ownedATMs = await ATM.find(atmFilter).select("_id").lean();
    const ownedATMIds = ownedATMs.map((atm) => atm._id);
    if (ownedATMIds.length) {
      cleaningRecords = await CleaningRecord.find({
        atmId: { $in: ownedATMIds },
        validityStatus: "VALID",
      })
        .populate({
          path: "recurringPlanId",
          select: "maintenanceType",
        })
        .sort({ cleaningDate: -1, submittedAt: -1 })
        .limit(500)
        .lean();
    }
  } catch {
    cleaningRecords = [];
    cleaningSummaryAvailable = false;
  }
  const today = new Date().toISOString().slice(0, 10);
  const monthPrefix = today.slice(0, 7);
  const cleaningThisMonth = cleaningRecords.filter((record) =>
    record.cleaningDate?.startsWith(monthPrefix),
  ).length;
  const lastCleaning = cleaningRecords.find(
    (record) => record.recurringPlanId?.maintenanceType === "DAILY_CLEANING",
  );
  const lastMopping = cleaningRecords.find(
    (record) => record.recurringPlanId?.maintenanceType === "WEEKLY_MOPPING",
  );

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        profile: {
          _id: customer._id,
          customerName: customer.customerName,
          customerEmail: customer.customerEmail,
          customerPhone: customer.customerPhone,
          bankName: customer.bankName ?? "",
        },
        totalATMs,
        cleaningSummary: cleaningSummaryAvailable
          ? {
              recordsThisMonth: cleaningThisMonth,
              lastCleaningDate: lastCleaning?.cleaningDate ?? null,
              lastMoppingDate: lastMopping?.cleaningDate ?? null,
            }
          : null,
      },
      "Customer portal profile fetched",
    ),
  );
});

export const getCustomerPortalATMs = asyncHandler(async (req, res) => {
  const customer = await getActiveCustomerForUser(req.user);
  const { page, limit, skip } = getCustomerPortalPagination(req.query);
  const query = { customer: customer._id, isDeleted: false };
  const search = String(req.query.search ?? "").trim();
  if (search) {
    const escaped = escapeRegex(search);
    query.$or = [
      { atmId: { $regex: escaped, $options: "i" } },
      { clientAtmId: { $regex: escaped, $options: "i" } },
      { locationName: { $regex: escaped, $options: "i" } },
      { city: { $regex: escaped, $options: "i" } },
      { address: { $regex: escaped, $options: "i" } },
    ];
  }
  const [atms, total] = await Promise.all([
    populateCustomerPortalATM(
      ATM.find(query)
        .select(customerPortalATMFields)
        .sort({ atmId: 1, _id: 1 })
        .skip(skip)
        .limit(limit),
    ),
    ATM.countDocuments(query),
  ]);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        atms: atms.map(toCustomerPortalATM),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
      "Customer ATMs fetched",
    ),
  );
});

export const getCustomerPortalATMById = asyncHandler(async (req, res) => {
  const customer = await getActiveCustomerForUser(req.user);
  const { atmId } = req.params;
  if (!/^[0-9a-fA-F]{24}$/.test(atmId)) {
    throw new ApiError(404, "ATM not found");
  }

  const atm = await populateCustomerPortalATM(
    ATM.findOne({
      _id: atmId,
      customer: customer._id,
      isDeleted: false,
    }).select(customerPortalATMFields),
  );
  if (!atm) throw new ApiError(404, "ATM not found");

  return res
    .status(200)
    .json(
      new ApiResponse(200, toCustomerPortalATM(atm), "Customer ATM fetched"),
    );
});

export const getCustomerPortalCleaning = asyncHandler(async (req, res) => {
  const customer = await getActiveCustomerForUser(req.user);
  const { page, limit, skip } = getCustomerPortalPagination(req.query);
  const atmIds = await ATM.find({
    customer: customer._id,
    isDeleted: false,
  }).distinct("_id");
  const recordFilter = {
    atmId: { $in: atmIds },
    validityStatus: "VALID",
  };
  const maintenanceType = String(req.query.type ?? "").trim();
  if (maintenanceType === "DAILY_CLEANING" || maintenanceType === "WEEKLY_MOPPING") {
    const planIds = await RecurringMaintenancePlan.find({
      atmId: { $in: atmIds },
      maintenanceType,
    }).distinct("_id");
    recordFilter.recurringPlanId = { $in: planIds };
  }
  const [records, total] = await Promise.all([
    CleaningRecord.find(recordFilter)
      .populate({
        path: "atmId",
        select: "atmId clientAtmId locationName address city districtId",
        populate: { path: "districtId", select: "districtName" },
      })
      .populate({ path: "recurringPlanId", select: "maintenanceType" })
      .sort({ cleaningDate: -1, submittedAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    CleaningRecord.countDocuments(recordFilter),
  ]);
  const data = records
    .filter((record) => {
      if (maintenanceType === "DAILY_CLEANING" || maintenanceType === "WEEKLY_MOPPING") {
        return record.recurringPlanId?.maintenanceType === maintenanceType;
      }
      return true;
    })
    .filter((record) => record.atmId)
    .map((record) => ({
      _id: record._id,
      cleaningDate: record.cleaningDate,
      completedAt: record.submittedAt,
      cleaningType: record.recurringPlanId?.maintenanceType ?? null,
      atmId: {
        _id: record.atmId._id,
        atmId: record.atmId.atmId,
        clientAtmId: record.atmId.clientAtmId ?? null,
        locationName: record.atmId.locationName,
        city: record.atmId.city ?? null,
        district: record.atmId.districtId?.districtName ?? null,
      },
    }));
  return res.status(200).json(
    new ApiResponse(
      200,
      {
        records: data,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
      "Customer cleaning records fetched",
    ),
  );
});

export const getCustomerPortalAMCs = asyncHandler((req, res) => read(req, res, "audit", "list"));
export const getCustomerJobs = asyncHandler((req, res) => read(req, res, "service", "list"));
export const getCustomerJobDetail = asyncHandler((req, res) => read(req, res, "service", "detail"));
export const getCustomerJobPhotos = asyncHandler((req, res) => read(req, res, "service", "grouped"));
