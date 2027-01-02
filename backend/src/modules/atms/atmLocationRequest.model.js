import mongoose from "mongoose";

const officialLocationSnapshotSchema = new mongoose.Schema(
  {
    locationConfigured: {
      type: Boolean,
      required: true,
    },
    coordinates: {
      type: [Number],
      default: null,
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
    locationWorkflowRevision: {
      type: Number,
      min: 0,
      default: null,
    },
  },
  { _id: false },
);

const atmLocationRequestSchema = new mongoose.Schema(
  {
    targetType: {
      type: String,
      enum: ["ATM", "BRANCH"],
      default: "ATM",
      required: true,
    },
    atmId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ATM",
      required: function () {
        return this.targetType !== "BRANCH";
      },
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Branch",
      required: function () {
        return this.targetType === "BRANCH";
      },
    },
    locationTaskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ATMLocationTask",
      default: null,
    },
    jobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Job",
      default: null,
    },
    requestType: {
      type: String,
      enum: ["INITIAL_CONFIGURATION", "LOCATION_CHANGE"],
      required: true,
    },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    requesterRole: {
      type: String,
      enum: ["employee", "admin", "superAdmin"],
      required: true,
    },
    requesterEmployeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },
    amcId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "AMC",
      default: null,
    },
    proposedLatitude: {
      type: Number,
      required: true,
      min: -90,
      max: 90,
    },
    proposedLongitude: {
      type: Number,
      required: true,
      min: -180,
      max: 180,
    },
    accuracy: {
      type: Number,
      default: null,
      min: 0,
      max: 50,
    },
    capturedAt: {
      type: Date,
      default: null,
    },
    inputSource: {
      type: String,
      enum: ["GPS", "MANUAL"],
      required: true,
    },
    submittedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    officialLocationSnapshot: {
      type: officialLocationSnapshotSchema,
      required: true,
    },
    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      default: "PENDING",
      required: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: null,
    },
  },
  {
    timestamps: true,
    // Location workflow indexes use reviewed migration/setup steps.
    autoIndex: false,
  },
);

atmLocationRequestSchema.pre("validate", function () {
  const hasATM = Boolean(this.atmId);
  const hasBranch = Boolean(this.branchId);
  if (hasATM === hasBranch) {
    this.invalidate("targetType", "Exactly one location target is required");
  } else if (
    (this.targetType === "ATM" && !hasATM) ||
    (this.targetType === "BRANCH" && !hasBranch)
  ) {
    this.invalidate("targetType", "Location target does not match targetType");
  }
  if (this.locationTaskId && (this.jobId || this.amcId)) {
    this.invalidate(
      "locationTaskId",
      "Task requests cannot also be linked to a Job or AMC",
    );
  }
  if (this.jobId && (this.locationTaskId || this.amcId || hasATM)) {
    this.invalidate("jobId", "Job requests must be Branch-only and cannot link an AMC or task");
  }
  if (this.jobId && this.targetType !== "BRANCH") {
    this.invalidate("jobId", "Job location requests must target a Branch");
  }
});

atmLocationRequestSchema.index(
  { atmId: 1 },
  {
    name: "atmId_pending_unique_v2",
    unique: true,
    partialFilterExpression: {
      status: "PENDING",
      atmId: { $type: "objectId" },
    },
  },
);
atmLocationRequestSchema.index(
  { branchId: 1 },
  {
    name: "branchId_pending_unique",
    unique: true,
    partialFilterExpression: {
      status: "PENDING",
      targetType: "BRANCH",
      branchId: { $type: "objectId" },
    },
  },
);
atmLocationRequestSchema.index({ status: 1, submittedAt: -1 });

const ATMLocationRequest = mongoose.model(
  "ATMLocationRequest",
  atmLocationRequestSchema,
);

export default ATMLocationRequest;
