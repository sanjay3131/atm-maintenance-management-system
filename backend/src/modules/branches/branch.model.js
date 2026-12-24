import mongoose from "mongoose";

const geoJsonPointSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["Point"],
      required: true,
    },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: (coordinates) =>
          Array.isArray(coordinates) &&
          coordinates.length === 2 &&
          Number.isFinite(coordinates[0]) &&
          Number.isFinite(coordinates[1]) &&
          coordinates[0] >= -180 &&
          coordinates[0] <= 180 &&
          coordinates[1] >= -90 &&
          coordinates[1] <= 90,
        message:
          "Coordinates must be valid [longitude, latitude] values",
      },
    },
  },
  { _id: false },
);

const normalizeBranchCode = (value) =>
  typeof value === "string" ? value.trim().toUpperCase() : value;

const isValidGeoJSONLocation = (location) => {
  const coordinates = location?.coordinates;
  return (
    location?.type === "Point" &&
    Array.isArray(coordinates) &&
    coordinates.length === 2 &&
    Number.isFinite(coordinates[0]) &&
    coordinates[0] >= -180 &&
    coordinates[0] <= 180 &&
    Number.isFinite(coordinates[1]) &&
    coordinates[1] >= -90 &&
    coordinates[1] <= 90
  );
};

const branchSchema = new mongoose.Schema(
  {
    branchCode: {
      type: String,
      required: true,
      trim: true,
      set: normalizeBranchCode,
      maxlength: 50,
    },
    branchName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },
    bankId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Bank",
      required: true,
      index: true,
    },
    regionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Region",
      required: function () {
        return this.geographyStatus === "MAPPED";
      },
    },
    districtId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "District",
      required: function () {
        return this.geographyStatus === "MAPPED";
      },
    },
    geographyStatus: {
      type: String,
      enum: ["MAPPED", "UNMAPPED"],
      default: "UNMAPPED",
    },
    address: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    city: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    location: {
      type: geoJsonPointSchema,
      default: undefined,
    },
    locationConfigured: {
      type: Boolean,
      default: false,
      index: true,
    },
    locationCapturedAt: {
      type: Date,
      default: null,
    },
    locationCapturedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    locationAccuracy: {
      type: Number,
      default: null,
      min: 0,
    },
    locationWorkflowRevision: {
      type: Number,
      default: 0,
      min: 0,
    },
    locationRequestWindowOpen: {
      type: Boolean,
      default: false,
    },
    locationRequestApproved: {
      type: Boolean,
      default: false,
    },
    locationRequestReopenedAt: {
      type: Date,
      default: null,
    },
    locationRequestReopenedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    locationRequestReopenHistory: {
      type: [
        new mongoose.Schema(
          {
            openedAt: { type: Date, required: true },
            openedBy: {
              type: mongoose.Schema.Types.ObjectId,
              ref: "User",
              required: true,
            },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true },
);

branchSchema.path("locationConfigured").validate({
  validator: function (configured) {
    if (!configured) return true;
    const location =
      this instanceof mongoose.Query ? this.get("location") : this.location;
    return isValidGeoJSONLocation(location);
  },
  message: "A configured Branch location requires GeoJSON coordinates",
});

branchSchema.path("location").validate({
  validator: function (location) {
    if (this instanceof mongoose.Query) {
      const configured = this.get("locationConfigured");
      return configured === false || isValidGeoJSONLocation(location);
    }
    return !this.locationConfigured || isValidGeoJSONLocation(location);
  },
  message: "A configured Branch location requires GeoJSON coordinates",
});

branchSchema.pre(
  ["findOneAndUpdate", "updateOne", "updateMany"],
  function () {
    const update = this.getUpdate();
    const unset = update?.$unset;
    const unsetsLocation =
      unset &&
      Object.keys(unset).some(
        (path) => path === "location" || path.startsWith("location."),
      );
    if (unsetsLocation && this.get("locationConfigured") !== false) {
      const error = new mongoose.Error.ValidationError();
      error.addError(
        "location",
        new mongoose.Error.ValidatorError({
          path: "location",
          message: "A configured Branch location requires GeoJSON coordinates",
        }),
      );
      throw error;
    }
  },
);

branchSchema.index(
  { branchCode: 1 },
  { unique: true, name: "uniq_branch_code" },
);
branchSchema.index({
  bankId: 1,
  regionId: 1,
  districtId: 1,
  isActive: 1,
  isDeleted: 1,
  branchCode: 1,
});
branchSchema.index({ location: "2dsphere" });

branchSchema.statics.bumpLocationWorkflowRevision = async function (
  branchId,
  session,
) {
  const query = this.findOneAndUpdate(
    { _id: branchId, isDeleted: false },
    { $inc: { locationWorkflowRevision: 1 } },
    { new: true },
  );
  if (session) query.session(session);
  return query;
};

const Branch = mongoose.model("Branch", branchSchema);

export default Branch;
