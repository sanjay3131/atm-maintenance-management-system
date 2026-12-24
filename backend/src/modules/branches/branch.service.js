import ApiError from "../../utils/ApiError.js";
import { escapeRegex } from "../../utils/geographicQuery.js";
import Bank from "../banks/bank.model.js";
import District from "../districts/district.models.js";
import { withGeographyFence } from "../districts/districtGeography.service.js";
import Region from "../region/region.model.js";
import Branch from "./branch.model.js";

const sameId = (left, right) =>
  String(left?._id ?? left ?? "") === String(right?._id ?? right ?? "");

const branchFields = (query) =>
  query
    .populate("bankId", "bankName bankCode isActive")
    .populate("regionId", "name isActive")
    .populate("districtId", "districtName pinCode state isActive");

const geographyIds = ({ bankId, regionId, districtId }) => ({
  bankIds: [bankId].filter(Boolean),
  regionIds: [regionId].filter(Boolean),
  districtIds: [districtId].filter(Boolean),
});

const assertGeographyUnchanged = (current, snapshot) => {
  if (
    !sameId(current.bankId, snapshot.bankId) ||
    !sameId(current.regionId, snapshot.regionId) ||
    !sameId(current.districtId, snapshot.districtId)
  ) {
    throw new ApiError(
      409,
      "Branch geography changed during the operation; retry the request",
    );
  }
};

const validateGeography = async (
  { bankId, regionId, districtId },
  session,
  { requireActiveParents = true } = {},
) => {
  const bankQuery = Bank.findById(bankId).select("_id isActive");
  if (session) bankQuery.session(session);
  const bank = await bankQuery;
  if (!bank) throw new ApiError(404, "Bank not found");
  if (requireActiveParents && !bank.isActive) {
    throw new ApiError(400, "Cannot use an inactive Bank for an active Branch");
  }

  if (!regionId && !districtId) {
    return { bankId, regionId: undefined, districtId: undefined, geographyStatus: "UNMAPPED" };
  }
  if (!regionId || !districtId) {
    throw new ApiError(
      400,
      "Region and District must both be selected or both be unmapped",
    );
  }

  const regionQuery = Region.findById(regionId).select(
    "_id bankId isActive geographyStatus",
  );
  const districtQuery = District.findById(districtId).select(
    "_id bankId regionId isActive geographyStatus",
  );
  if (session) {
    regionQuery.session(session);
    districtQuery.session(session);
  }
  const [region, district] = await Promise.all([regionQuery, districtQuery]);
  if (!region) throw new ApiError(404, "Region not found");
  if (!district) throw new ApiError(404, "District not found");

  if (String(region.bankId) !== String(bankId)) {
    throw new ApiError(400, "Selected Region does not belong to the selected Bank");
  }
  if (String(district.regionId) !== String(regionId)) {
    throw new ApiError(400, "Selected District does not belong to the selected Region");
  }
  if (String(district.bankId) !== String(bankId)) {
    throw new ApiError(400, "Selected District does not belong to the selected Bank");
  }
  if (
    region.geographyStatus !== "MAPPED" ||
    district.geographyStatus !== "MAPPED"
  ) {
    throw new ApiError(400, "Selected Region and District must be mapped");
  }
  if (
    requireActiveParents &&
    (!region.isActive || !district.isActive)
  ) {
    throw new ApiError(400, "Cannot use inactive geography for an active Branch");
  }

  return { bankId, regionId, districtId, geographyStatus: "MAPPED" };
};

const translateFenceError = (error) => {
  const match = String(error?.message ?? "").match(
    /^Geography fence (bank|region|district) (.+) not found$/,
  );
  if (!match) return false;
  const label = match[1][0].toUpperCase() + match[1].slice(1);
  throw new ApiError(404, `${label} not found`);
};

const isBranchCodeDuplicate = (error) =>
  error?.code === 11000 &&
  (error.keyPattern?.branchCode ||
    error.keyValue?.branchCode ||
    `${error.index ?? ""} ${error.message ?? ""}`.includes("uniq_branch_code"));

const translateBranchCodeDuplicate = (error) => {
  if (isBranchCodeDuplicate(error)) {
    throw new ApiError(409, "Branch code already exists");
  }
  throw error;
};

const withBranchGeographyFence = async (ids, operation) => {
  try {
    return await withGeographyFence(ids, operation);
  } catch (error) {
    translateFenceError(error);
    translateBranchCodeDuplicate(error);
  }
};

const setLocation = (branch, location, actorId) => {
  if (location === null) {
    branch.location = undefined;
    branch.locationConfigured = false;
    branch.locationCapturedAt = null;
    branch.locationCapturedBy = null;
    branch.locationAccuracy = null;
    branch.locationRequestWindowOpen = false;
    branch.locationRequestApproved = false;
    return;
  }
  if (location === undefined) return;
  branch.location = location;
  branch.locationConfigured = true;
  branch.locationCapturedAt = new Date();
  branch.locationCapturedBy = actorId;
  branch.locationAccuracy = null;
  branch.locationRequestWindowOpen = false;
  branch.locationRequestApproved = false;
};

const populatedBranchById = async (id, includeDeleted = false) => {
  const query = Branch.findOne({
    _id: id,
    ...(includeDeleted ? {} : { isDeleted: false }),
  });
  const branch = await branchFields(query).lean();
  if (!branch) throw new ApiError(404, "Branch not found");
  return branch;
};

export const createBranch = async (data, actorId) => {
  const branchCode = data.branchCode.trim().toUpperCase();
  const ids = geographyIds(data);
  const created = await withBranchGeographyFence(ids, async (session) => {
    const duplicateQuery = Branch.findOne({ branchCode }).select("_id");
    const duplicate = await duplicateQuery.session(session).lean();
    if (duplicate) throw new ApiError(409, "Branch code already exists");

    const geography = await validateGeography(data, session);
    const [branch] = await Branch.create(
      [
        {
          ...data,
          branchCode,
          ...geography,
          ...(data.location
            ? {
                locationConfigured: true,
                locationCapturedAt: new Date(),
                locationCapturedBy: actorId,
              }
            : {}),
          createdBy: actorId,
        },
      ],
      { session },
    );
    return branch;
  });
  return populatedBranchById(created._id);
};

export const listBranches = async ({
  search,
  bankId,
  regionId,
  districtId,
  isActive,
  page = 1,
  limit = 20,
}) => {
  const query = { isDeleted: false };
  if (bankId) query.bankId = bankId;
  if (regionId) query.regionId = regionId;
  if (districtId) query.districtId = districtId;
  if (isActive !== undefined) query.isActive = isActive;
  if (search?.trim()) {
    const escapedSearch = escapeRegex(search.trim());
    query.$or = [
      { branchCode: { $regex: escapedSearch, $options: "i" } },
      { branchName: { $regex: escapedSearch, $options: "i" } },
    ];
  }

  const skip = (page - 1) * limit;
  const [branches, total] = await Promise.all([
    branchFields(Branch.find(query))
      .sort({ branchCode: 1, _id: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Branch.countDocuments(query),
  ]);
  return {
    branches,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const getBranchById = (id) => populatedBranchById(id);

export const updateBranch = async (id, data, actorId) => {
  const snapshot = await Branch.findOne({ _id: id, isDeleted: false });
  if (!snapshot) throw new ApiError(404, "Branch not found");
  const fenceIds = geographyIds(snapshot);
  for (const [field, idsKey] of [
    ["bankId", "bankIds"],
    ["regionId", "regionIds"],
    ["districtId", "districtIds"],
  ]) {
    const nextId = data[field];
    if (nextId) fenceIds[idsKey].push(nextId);
  }

  const updated = await withBranchGeographyFence(fenceIds, async (session) => {
    const branch = await Branch.findOne({
      _id: id,
      isDeleted: false,
    }).session(session);
    if (!branch) throw new ApiError(404, "Branch not found");
    assertGeographyUnchanged(branch, snapshot);

    const hasGeographyChange = ["bankId", "regionId", "districtId"].some(
      (field) => Object.hasOwn(data, field),
    );
    const finalGeography = hasGeographyChange
      ? {
          bankId: data.bankId,
          regionId: data.regionId || undefined,
          districtId: data.districtId || undefined,
        }
      : {
          bankId: branch.bankId,
          regionId: branch.regionId,
          districtId: branch.districtId,
        };
    const geography = await validateGeography(finalGeography, session, {
      requireActiveParents: branch.isActive,
    });

    if (data.branchCode !== undefined) {
      const branchCode = data.branchCode.trim().toUpperCase();
      const duplicateQuery = Branch.findOne({
        branchCode,
        _id: { $ne: branch._id },
      }).select("_id");
      if (await duplicateQuery.session(session).lean()) {
        throw new ApiError(409, "Branch code already exists");
      }
      branch.branchCode = branchCode;
    }
    if (data.branchName !== undefined) branch.branchName = data.branchName;
    if (data.address !== undefined) branch.address = data.address;
    if (data.city !== undefined) branch.city = data.city;
    if (hasGeographyChange) Object.assign(branch, geography);
    setLocation(branch, data.location, actorId);
    if (data.location !== undefined) {
      branch.locationWorkflowRevision =
        (branch.locationWorkflowRevision ?? 0) + 1;
    }
    branch.updatedBy = actorId;
    await branch.save({ session });
    return branch;
  });
  return populatedBranchById(updated._id);
};

export const updateBranchStatus = async (id, isActive, actorId) => {
  const snapshot = await Branch.findOne({ _id: id, isDeleted: false });
  if (!snapshot) throw new ApiError(404, "Branch not found");
  const updated = await withBranchGeographyFence(
    geographyIds(snapshot),
    async (session) => {
      const branch = await Branch.findOne({
        _id: id,
        isDeleted: false,
      }).session(session);
      if (!branch) throw new ApiError(404, "Branch not found");
      assertGeographyUnchanged(branch, snapshot);
      if (isActive) {
        const geography = await validateGeography(branch, session);
        Object.assign(branch, geography);
      }
      branch.isActive = isActive;
      branch.updatedBy = actorId;
      await branch.save({ session });
      return branch;
    },
  );
  return populatedBranchById(updated._id);
};

export const softDeleteBranch = async (id, actorId) => {
  const snapshot = await Branch.findOne({ _id: id, isDeleted: false });
  if (!snapshot) throw new ApiError(404, "Branch not found");
  const deleted = await withBranchGeographyFence(
    geographyIds(snapshot),
    async (session) => {
      const branch = await Branch.findOne({
        _id: id,
        isDeleted: false,
      }).session(session);
      if (!branch) throw new ApiError(404, "Branch not found");
      assertGeographyUnchanged(branch, snapshot);
      branch.isActive = false;
      branch.isDeleted = true;
      branch.updatedBy = actorId;
      await branch.save({ session });
      return branch;
    },
  );
  return populatedBranchById(deleted._id, true);
};
