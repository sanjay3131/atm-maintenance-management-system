// create eployee

import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import User from "../users/user.model.js";
import Employee from "./employee.model.js";
import { generateEmployeeCode } from "./employee.utils.js";
import ApiError from "../../utils/ApiError.js";
import ATM from "../atms/atm.model.js";
import {
  buildATMGeographicQuery,
  escapeRegex,
  parsePagination,
} from "../../utils/geographicQuery.js";
import {
  addEmployeeATMAssignments,
  replaceEmployeeATMAssignments,
  replaceEmployeeATMAssignmentsInTransaction,
  withEmployeeAssignmentTransaction,
} from "./employeeAssignment.service.js";
import { guardEmployeeEligibilityChange } from "../amc/amcResponsibility.service.js";
import { resolveSupervisorId } from "./employeeSupervisor.service.js";
import { throwEmployeeUserIdConflict } from "./employeeUserIdIndex.js";
import VehicleDailyMileage from "../vehicles/vehicleDailyMileage.model.js";
import VehicleUsageSession from "../vehicles/vehicleUsageSession.model.js";
import cloudinary from "../../config/cloudinary.js";

const EMPLOYEE_PROFILE_PHOTO_FOLDER = "atm-management/employee-profiles";

const uploadEmployeeProfilePhoto = (buffer) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: EMPLOYEE_PROFILE_PHOTO_FOLDER, resource_type: "image" },
      (error, result) => {
        if (error) {
          reject(error);
          return;
        }
        if (!result?.secure_url || !result.public_id) {
          reject(new Error("Cloudinary did not return a profile photo asset"));
          return;
        }
        resolve({ url: result.secure_url, publicId: result.public_id });
      },
    );
    stream.end(buffer);
  });

const removeEmployeeProfileAsset = async (publicId) => {
  if (!publicId?.startsWith(`${EMPLOYEE_PROFILE_PHOTO_FOLDER}/`)) return false;
  const result = await cloudinary.uploader.destroy(publicId, {
    resource_type: "image",
  });
  return result.result === "ok" || result.result === "not found";
};

export const setEmployeeProfilePhoto = asyncHandler(async (req, res) => {
  const user = await User.findOne({
    _id: req.params.userId,
    userType: "employee",
  });
  if (!user || !(await Employee.exists({ userId: user._id }))) {
    throw new ApiError(404, "Employee not found");
  }
  if (!req.file) throw new ApiError(400, "A profile photo is required");

  const nextAvatar = await uploadEmployeeProfilePhoto(req.file.buffer);
  const previousPublicId = user.avatar?.publicId;
  try {
    user.avatar = nextAvatar;
    await user.save();
  } catch (error) {
    await cloudinary.uploader.destroy(nextAvatar.publicId, {
      resource_type: "image",
    });
    throw error;
  }

  let cleanupPending = false;
  if (previousPublicId && previousPublicId !== nextAvatar.publicId) {
    try {
      cleanupPending = !(await removeEmployeeProfileAsset(previousPublicId));
    } catch (error) {
      cleanupPending = true;
      console.error(
        "[Employee profile photo] Previous photo cleanup failed:",
        error,
      );
    }
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      { avatar: nextAvatar, cleanupPending },
      "Employee profile photo updated",
    ),
  );
});

export const removeEmployeeProfilePhoto = asyncHandler(async (req, res) => {
  const user = await User.findOne({
    _id: req.params.userId,
    userType: "employee",
  });
  if (!user || !(await Employee.exists({ userId: user._id }))) {
    throw new ApiError(404, "Employee not found");
  }

  const previousPublicId = user.avatar?.publicId;
  user.avatar = undefined;
  await user.save();

  let cleanupPending = false;
  if (previousPublicId) {
    try {
      cleanupPending = !(await removeEmployeeProfileAsset(previousPublicId));
    } catch (error) {
      cleanupPending = true;
      console.error("[Employee profile photo] Photo cleanup failed:", error);
    }
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      { avatar: null, cleanupPending },
      "Employee profile photo removed",
    ),
  );
});

export const createEmployee = asyncHandler(async (req, res) => {
  const isAdmin =
    req.user.userType === "admin" || req.user.userType === "superAdmin";

  if (!isAdmin) {
    return res
      .status(403)
      .json(
        new ApiResponse(
          403,
          "You do not have permission to access this resource",
        ),
      );
  }

  const { userId } = req.params;

  const user = await User.findById(userId);

  if (!user) {
    return res
      .status(404)
      .json(new ApiResponse(404, "User not found", "User not found"));
  }

  const existingEmployee = await Employee.findOne({ userId: user._id });

  if (existingEmployee) {
    return res
      .status(400)
      .json(
        new ApiResponse(
          400,
          "Employee already exists for this user",
          "Employee already exists for this user",
        ),
      );
  }
  if (user.userType !== "employee") {
    return res
      .status(400)
      .json(
        new ApiResponse(
          400,
          "User is not an employee",
          "User is not an employee",
        ),
      );
  }
  if (user.status !== "active") {
    throw new ApiError(400, "Employee is inactive");
  }
  const {
    designation,
    department,
    joiningDate,
    effectiveExitDate,
    employmentType,
    districtIds,
    regionIds,
    assignedAtmIds,
    supervisorId,
    salary,
    personalDetails,
    insuranceDetails,
  } = req.body;
  const resolvedSupervisorId = await resolveSupervisorId(supervisorId);
  const uniqueAssignedAtmIds = [...new Set((assignedAtmIds || []).map(String))];

  const employeeCode = await generateEmployeeCode();
  const employeeData = {
    userId: user._id,
    employeeCode,
    designation,
    department,
    joiningDate,
    effectiveExitDate,
    employmentType,
    districtIds,
    regionIds,
    assignedAtmIds: [],
    supervisorId: resolvedSupervisorId,
    salary,
    personalDetails,
    insuranceDetails,
    createdBy: req.user._id,
  };
  let newEmployee;
  try {
    newEmployee = uniqueAssignedAtmIds.length
      ? await withEmployeeAssignmentTransaction(async (session) => {
          const [createdEmployee] = await Employee.create([employeeData], {
            session,
          });
          return replaceEmployeeATMAssignmentsInTransaction({
            employeeId: createdEmployee._id,
            assignedAtmIds: uniqueAssignedAtmIds,
            updatedBy: req.user._id,
            session,
          });
        })
      : await Employee.create(employeeData);
  } catch (error) {
    throwEmployeeUserIdConflict(error);
  }

  return res
    .status(201)
    .json(new ApiResponse(201, newEmployee, "Employee created successfully"));
});

// update employee by id (admin and superAdmin)

export const updateEmployee = asyncHandler(async (req, res) => {
  if (!["admin", "superAdmin"].includes(req.user?.userType)) {
    throw new ApiError(403, "Access denied");
  }

  const { employeeId } = req.params;
  const updatePayload = { ...req.body };
  if (Object.hasOwn(updatePayload, "effectiveExitDate")) {
    updatePayload.updatedBy = req.user._id;
  }
  if (Object.hasOwn(updatePayload, "supervisorId")) {
    const currentEmployee = await Employee.findById(employeeId);
    if (!currentEmployee) {
      return res
        .status(404)
        .json(new ApiResponse(404, "Employee not found", null));
    }

    const currentSupervisorId = currentEmployee.supervisorId?.toString() ?? null;
    if (updatePayload.supervisorId === null) {
      if (currentSupervisorId === null) delete updatePayload.supervisorId;
    } else {
      const requestedSupervisorId = updatePayload.supervisorId.toString();
      if (requestedSupervisorId === currentSupervisorId) {
        delete updatePayload.supervisorId;
      } else {
        const employeeUser = await User.findOne({
          _id: currentEmployee.userId,
          userType: "employee",
          status: "active",
        }).select("_id");
        const effectiveEmployeeStatus =
          updatePayload.status ?? currentEmployee.status;
        if (effectiveEmployeeStatus !== "active" || !employeeUser) {
          throw new ApiError(
            400,
            "Only active employees with active employee accounts can be assigned to a supervisor",
          );
        }
        updatePayload.supervisorId = await resolveSupervisorId(
          requestedSupervisorId,
        );
      }
    }
  }
  const hasATMUpdate = Object.prototype.hasOwnProperty.call(
    updatePayload,
    "assignedAtmIds",
  );
  let employee;
  if (hasATMUpdate) {
    const assignedAtmIds = [...new Set(updatePayload.assignedAtmIds || [])];
    delete updatePayload.assignedAtmIds;
    employee = await replaceEmployeeATMAssignments({
      employeeId,
      assignedAtmIds,
      updatedBy: req.user._id,
      employeeUpdates: updatePayload,
    });
  } else {
    if (updatePayload.status && updatePayload.status !== "active") {
      employee = await withEmployeeAssignmentTransaction(async (session) => {
        const currentEmployee = await Employee.findById(employeeId).session(
          session,
        );
        if (!currentEmployee) return null;
        const activeDailyMileage = await VehicleDailyMileage.exists({
          status: { $in: ["OPEN", "ROLLOVER_PENDING"] },
          activeEmployeeId: currentEmployee._id,
        }).session(session);
        const activeLegacyMileage = await VehicleUsageSession.exists({
          employeeId: currentEmployee._id,
          status: "IN_PROGRESS",
        }).session(session);
        if (activeDailyMileage || activeLegacyMileage) {
          throw new ApiError(
            409,
            "Employee must resolve all active mileage sessions before leaving active status",
          );
        }
        await guardEmployeeEligibilityChange({
          employeeId: currentEmployee._id,
          session,
          updatedBy: req.user._id,
        });
        Object.assign(currentEmployee, updatePayload);
        await currentEmployee.save({ session });
        return currentEmployee;
      });
    } else {
      employee = await Employee.findById(employeeId);
    }
  }

  if (!employee) {
    return res
      .status(404)
      .json(new ApiResponse(404, "Employee not found", null));
  }

  if (
    !hasATMUpdate &&
    !(updatePayload.status && updatePayload.status !== "active")
  ) {
    Object.assign(employee, updatePayload);
    await employee.save();
  }

  employee = await Employee.findById(employee._id)
    .select("+personalDetails +insuranceDetails")
    .populate("userId", "firstName lastName email userType avatar");
  return res
    .status(200)
    .json(new ApiResponse(200, employee, "Employee updated successfully"));
});

// view employee by id (admin and superAdmin)

export const viewEmployeeById = asyncHandler(async (req, res) => {
  const { employeeId } = req.params;

  const employee = await Employee.findById(employeeId)
    .select("+personalDetails +insuranceDetails")
    .populate(
    "userId",
    "firstName lastName email userType avatar",
  );

  if (!employee) {
    return res
      .status(404)
      .json(new ApiResponse(404, "Employee not found", null));
  }

  const districtIds = (employee.districtIds ?? []).map(String);
  const regionIds = (employee.regionIds ?? []).map(String);
  const assignedAtmIds = (employee.assignedAtmIds ?? []).map(String);
  const supervisorId = employee.supervisorId
    ? String(employee.supervisorId._id ?? employee.supervisorId)
    : null;
  await employee.populate([
    { path: "districtIds", select: "districtName" },
    { path: "regionIds", select: "name" },
    { path: "assignedAtmIds", select: "atmId clientAtmId" },
    { path: "supervisorId", select: "firstName lastName email userType" },
  ]);
  const employeeDetails = employee.toObject();
  const supervisor =
    employee.supervisorId && typeof employee.supervisorId === "object"
      ? employee.supervisorId
      : null;

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        {
          ...employeeDetails,
          supervisorId,
          supervisor,
          districtIds,
          regionIds,
          assignedAtmIds,
          districts: (employee.districtIds ?? []).map((district) =>
            district?.districtName
              ? { districtName: district.districtName }
              : null,
          ),
          regions: (employee.regionIds ?? []).map((region) =>
            region?.name ? { name: region.name } : null,
          ),
          assignedAtms: (employee.assignedAtmIds ?? []).map((atm) =>
            atm?.atmId
              ? { atmId: atm.atmId, clientAtmId: atm.clientAtmId ?? null }
              : null,
          ),
        },
        "Employee retrieved successfully",
      ),
    );
});

export const getEmployeeAssignedATMs = asyncHandler(async (req, res) => {
  const { employeeId } = req.params;
  const { page, limit } = req.validatedQuery;
  const employee = await Employee.findById(employeeId).select("_id");
  if (!employee) throw new ApiError(404, "Employee not found");

  const filter = {
    assignedEmployeeId: employee._id,
    isDeleted: false,
  };
  const [total, atms] = await Promise.all([
    ATM.countDocuments(filter),
    ATM.find(filter)
      .select(
        "atmId clientAtmId locationName city address bankId districtId regionId status locationConfigured assignedEmployeeId",
      )
      .sort({ atmId: 1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("bankId", "bankName")
      .populate("districtId", "districtName")
      .populate("regionId", "name"),
  ]);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        atms,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
      "Assigned ATMs retrieved successfully",
    ),
  );
});

export const getMyEmployeeProfile = asyncHandler(async (req, res) => {
  const employee = await Employee.findOne({ userId: req.user._id })
    .select(
      "userId employeeCode designation department joiningDate employmentType status districtIds regionIds assignedAtmIds",
    )
    .populate("userId", "firstName lastName email phoneNumber avatar")
    .populate("districtIds", "districtName pinCode state")
    .populate({
      path: "regionIds",
      select: "name code bankId",
      populate: {
        path: "bankId",
        select: "bankName bankCode",
      },
    })
    .populate({
      path: "assignedAtmIds",
      select: "atmId clientAtmId locationName status districtId regionId",
      populate: [
        {
          path: "districtId",
          select: "districtName pinCode",
        },
        {
          path: "regionId",
          select: "name code",
        },
      ],
    });

  if (!employee) {
    throw new ApiError(404, "Employee profile not found");
  }

  const districtSummary = (district) =>
    district
      ? {
          districtName: district.districtName,
          pinCode: district.pinCode,
          ...(district.state ? { state: district.state } : {}),
        }
      : null;

  const profile = {
    employeeCode: employee.employeeCode,
    designation: employee.designation,
    department: employee.department,
    joiningDate: employee.joiningDate,
    employmentType: employee.employmentType,
    status: employee.status,
    user: employee.userId
      ? {
          firstName: employee.userId.firstName,
          lastName: employee.userId.lastName,
          email: employee.userId.email,
          phoneNumber: employee.userId.phoneNumber,
          avatar: employee.userId.avatar?.url ?? null,
        }
      : null,
    districts: (employee.districtIds ?? [])
      .filter((district) => district?.districtName)
      .map(districtSummary),
    regions: (employee.regionIds ?? [])
      .filter((region) => region?.name)
      .map((region) => ({
        name: region.name,
        ...(region.code ? { code: region.code } : {}),
        bank: region.bankId
          ? {
              bankName: region.bankId.bankName,
              ...(region.bankId.bankCode
                ? { bankCode: region.bankId.bankCode }
                : {}),
            }
          : null,
      })),
    assignedAtms: (employee.assignedAtmIds ?? [])
      .filter((atm) => atm?.atmId)
      .map((atm) => ({
        atmId: atm.atmId,
        clientAtmId: atm.clientAtmId ?? null,
        locationName: atm.locationName,
        status: atm.status,
        district: districtSummary(atm.districtId),
        region: atm.regionId
          ? {
              name: atm.regionId.name,
              ...(atm.regionId.code ? { code: atm.regionId.code } : {}),
            }
          : null,
      })),
  };

  return res
    .status(200)
    .json(new ApiResponse(200, profile, "Employee profile fetched"));
});

export const getEmployeeOptions = asyncHandler(async (req, res) => {
  const { search, page, limit } = req.validatedQuery;
  const activeOnly = req.validatedQuery.activeOnly === "true";
  const skip = (page - 1) * limit;
  const escapedSearch = escapeRegex(search);
  const userLookupStages = [
    {
      $lookup: {
        from: User.collection.name,
        let: { employeeUserId: "$userId" },
        pipeline: [
          {
            $match: {
              $expr: { $eq: ["$_id", "$$employeeUserId"] },
            },
          },
          {
            $project: {
              firstName: 1,
              lastName: 1,
              "avatar.url": 1,
              ...(activeOnly ? { userType: 1, status: 1 } : {}),
            },
          },
        ],
        as: "user",
      },
    },
    { $unwind: { path: "$user", preserveNullAndEmptyArrays: true } },
  ];
  const employeeProjection = {
    $project: {
      _id: 1,
      employeeCode: { $ifNull: ["$employeeCode", null] },
      firstName: { $ifNull: ["$user.firstName", null] },
      lastName: { $ifNull: ["$user.lastName", null] },
      avatarUrl: { $ifNull: ["$user.avatar.url", null] },
    },
  };
  const paginationFacet = {
    $facet: {
      employees: [
        { $skip: skip },
        { $limit: limit },
        ...userLookupStages,
        employeeProjection,
      ],
      metadata: [{ $count: "total" }],
    },
  };
  const searchMatch = search
    ? {
        $match: {
          $or: [
            { employeeCode: { $regex: escapedSearch, $options: "i" } },
            {
              $expr: {
                $regexMatch: {
                  input: {
                    $concat: [
                      { $ifNull: ["$user.firstName", ""] },
                      " ",
                      { $ifNull: ["$user.lastName", ""] },
                    ],
                  },
                  regex: escapedSearch,
                  options: "i",
                },
              },
            },
          ],
        },
      }
    : null;
  const needsUserLookupBeforePaging = activeOnly || Boolean(search);
  const pipeline = [
    ...(activeOnly ? [{ $match: { status: "active" } }] : []),
    ...(needsUserLookupBeforePaging ? userLookupStages : []),
    ...(activeOnly
      ? [{ $match: { "user.status": "active", "user.userType": "employee" } }]
      : []),
    ...(searchMatch ? [searchMatch] : []),
    { $sort: { employeeCode: 1, _id: 1 } },
    {
      $facet: {
        employees: [
          { $skip: skip },
          { $limit: limit },
          ...(!needsUserLookupBeforePaging ? userLookupStages : []),
          employeeProjection,
        ],
        metadata: [{ $count: "total" }],
      },
    },
  ];

  const [result = { employees: [], metadata: [] }] =
    await Employee.aggregate(pipeline);
  const total = result.metadata[0]?.total ?? 0;

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        employees: result.employees,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
      "Employee options retrieved successfully",
    ),
  );
});

// view all employees (admin and superAdmin)

export const viewAllEmployees = asyncHandler(async (req, res) => {
  const { districtId, regionId, bankId, status, search, page, limit } =
    req.query;
  const isScoped =
    districtId !== undefined ||
    regionId !== undefined ||
    bankId !== undefined ||
    status !== undefined ||
    search !== undefined ||
    page !== undefined ||
    limit !== undefined;

  if (isScoped) {
    const atmQuery = buildATMGeographicQuery({ districtId, regionId, bankId });
    const pagination = parsePagination(page, limit);
    if (
      status !== undefined &&
      !["active", "inactive", "on_leave", "resigned"].includes(status)
    ) {
      throw new ApiError(400, "Invalid status");
    }
    if (search !== undefined && typeof search !== "string") {
      throw new ApiError(400, "Invalid search");
    }

    const normalizedSearch = search?.trim();
    const employeeFilter = {
      ...(status ? { "employee.status": status } : {}),
      ...(normalizedSearch
        ? {
            $or: [
              {
                "employee.employeeCode": {
                  $regex: escapeRegex(normalizedSearch),
                  $options: "i",
                },
              },
              {
                "employee.designation": {
                  $regex: escapeRegex(normalizedSearch),
                  $options: "i",
                },
              },
              {
                "employee.department": {
                  $regex: escapeRegex(normalizedSearch),
                  $options: "i",
                },
              },
              {
                "user.firstName": {
                  $regex: escapeRegex(normalizedSearch),
                  $options: "i",
                },
              },
              {
                "user.lastName": {
                  $regex: escapeRegex(normalizedSearch),
                  $options: "i",
                },
              },
              {
                "user.email": {
                  $regex: escapeRegex(normalizedSearch),
                  $options: "i",
                },
              },
            ],
          }
        : {}),
    };

    const [result] = await ATM.aggregate([
      { $match: atmQuery },
      { $unwind: "$assignedEmployeeId" },
      { $match: { assignedEmployeeId: { $ne: null } } },
      {
        $group: {
          _id: "$assignedEmployeeId",
          linkedAtmIds: { $addToSet: "$_id" },
        },
      },
      {
        $lookup: {
          from: Employee.collection.name,
          localField: "_id",
          foreignField: "_id",
          as: "employee",
        },
      },
      { $unwind: "$employee" },
      {
        $lookup: {
          from: User.collection.name,
          let: { userId: "$employee.userId" },
          pipeline: [
            { $match: { $expr: { $eq: ["$_id", "$$userId"] } } },
            {
              $project: {
                firstName: 1,
                lastName: 1,
                email: 1,
                phoneNumber: 1,
                userType: 1,
                status: 1,
              },
            },
          ],
          as: "user",
        },
      },
      {
        $facet: {
          total: [{ $count: "count" }],
          statusCounts: [
            {
              $group: {
                _id: "$employee.status",
                count: { $sum: 1 },
              },
            },
          ],
          matchingEmployees: [
            { $match: employeeFilter },
            { $sort: { "employee.employeeCode": 1, _id: 1 } },
            { $skip: pagination.skip },
            { $limit: pagination.limit },
            {
              $project: {
                _id: "$employee._id",
                userId: { $arrayElemAt: ["$user", 0] },
                employeeCode: "$employee.employeeCode",
                designation: "$employee.designation",
                department: "$employee.department",
                joiningDate: "$employee.joiningDate",
                employmentType: "$employee.employmentType",
                status: "$employee.status",
                supervisorId: "$employee.supervisorId",
                salary: "$employee.salary",
                createdAt: "$employee.createdAt",
                updatedAt: "$employee.updatedAt",
                linkedATMCount: { $size: "$linkedAtmIds" },
              },
            },
          ],
          matchingTotal: [
            { $match: employeeFilter },
            { $count: "count" },
          ],
        },
      },
    ]);

    const statusCounts = Object.fromEntries(
      (result?.statusCounts ?? []).map(({ _id, count }) => [_id, count]),
    );
    const matchingTotal = result?.matchingTotal?.[0]?.count ?? 0;
    return res.status(200).json(
      new ApiResponse(
        200,
        {
          employees: result?.matchingEmployees ?? [],
          pagination: {
            page: pagination.page,
            limit: pagination.limit,
            total: matchingTotal,
            totalPages: Math.ceil(matchingTotal / pagination.limit),
          },
          summary: {
            total: result?.total?.[0]?.count ?? 0,
            statusCounts,
          },
        },
        "Employees retrieved successfully",
      ),
    );
  }

  const employees = await Employee.find()
    .select(
      "userId employeeCode designation department joiningDate effectiveExitDate employmentType status districtIds assignedAtmIds regionIds supervisorId salary createdAt updatedAt",
    )
    .populate("userId", "firstName lastName email userType status avatar");

  return res
    .status(200)
    .json(new ApiResponse(200, employees, "Employees retrieved successfully"));
});

// assign atm to employee (admin and superAdmin)

export const assignAtms = asyncHandler(async (req, res) => {
  const { employeeId } = req.params;
  const { assignedAtmIds } = req.body;

  if (!Array.isArray(assignedAtmIds) || assignedAtmIds.length === 0) {
    throw new ApiError(400, "assignedAtmIds must be a non-empty array");
  }

  const uniqueAtmIds = [...new Set(assignedAtmIds.map(String))];

  const employee = await Employee.findById(employeeId);

  if (!employee) {
    throw new ApiError(404, "Employee not found");
  }
  if (employee.status !== "active") {
    throw new ApiError(400, "Employee is inactive");
  }
  const employeeUser = await User.findById(employee.userId).select(
    "userType status",
  );
  if (
    employeeUser?.userType !== "employee" ||
    employeeUser?.status !== "active"
  ) {
    throw new ApiError(400, "Employee is inactive");
  }

  const updatedEmployee = await addEmployeeATMAssignments({
    employeeId: employee._id,
    assignedAtmIds: uniqueAtmIds,
    updatedBy: req.user._id,
  });

  return res
    .status(200)
    .json(new ApiResponse(200, updatedEmployee, "ATMs assigned successfully"));
});

// assign district to employee (admin and superAdmin)

export const assignDistricts = asyncHandler(async (req, res) => {
  const { employeeId } = req.params;
  const { districtIds } = req.body;

  const employee = await Employee.findById(employeeId);

  if (!employee) {
    throw new ApiError(404, "Employee not found");
  }

  const existingDistrictIds = (employee.districtIds || []).map((id) =>
    id.toString(),
  );
  const incomingDistrictIds = (districtIds || []).map((id) => id.toString());
  const mergedDistrictIds = Array.from(
    new Set([...existingDistrictIds, ...incomingDistrictIds]),
  );

  employee.districtIds = mergedDistrictIds;

  await employee.save();

  return res
    .status(200)
    .json(new ApiResponse(200, employee, "Districts assigned successfully"));
});
