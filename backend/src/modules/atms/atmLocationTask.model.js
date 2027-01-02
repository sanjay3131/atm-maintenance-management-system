import mongoose from "mongoose";

const assignmentHistorySchema = new mongoose.Schema(
  {
    previousEmployeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },
    newEmployeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
    },
    actedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    assignedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    reason: {
      type: String,
      trim: true,
      default: null,
    },
  },
  { _id: false },
);

const atmLocationTaskSchema = new mongoose.Schema(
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
    assignedEmployeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
    },
    taskType: {
      type: String,
      enum: ["INITIAL_COLLECTION", "LOCATION_CORRECTION"],
      required: true,
    },
    status: {
      type: String,
      enum: [
        "ASSIGNED",
        "IN_PROGRESS",
        "ON_HOLD",
        "PENDING_REVIEW",
        "REJECTED",
        "COMPLETED",
        "CANCELLED",
      ],
      required: true,
      default: "ASSIGNED",
    },
    active: {
      type: Boolean,
      required: true,
      default: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    correctionReason: {
      type: String,
      trim: true,
      default: null,
    },
    locationRequestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ATMLocationRequest",
      default: null,
    },
    assignmentHistory: {
      type: [assignmentHistorySchema],
      default: [],
    },
    completedAt: {
      type: Date,
      default: null,
    },
    heldAt: {
      type: Date,
      default: null,
    },
    heldBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    resumedAt: {
      type: Date,
      default: null,
    },
    resumedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    completedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    cancellationReason: {
      type: String,
      trim: true,
      default: null,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
    // Location workflow indexes use reviewed migration/setup steps.
    autoIndex: false,
  },
);

atmLocationTaskSchema.pre("validate", function () {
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
});

atmLocationTaskSchema.index(
  { atmId: 1 },
  {
    name: "atmId_active_unique_v2",
    unique: true,
    partialFilterExpression: {
      active: true,
      atmId: { $type: "objectId" },
    },
  },
);
atmLocationTaskSchema.index(
  { branchId: 1 },
  {
    name: "branchId_active_unique",
    unique: true,
    partialFilterExpression: {
      active: true,
      targetType: "BRANCH",
      branchId: { $type: "objectId" },
    },
  },
);
atmLocationTaskSchema.index({ assignedEmployeeId: 1, status: 1, createdAt: -1 });
atmLocationTaskSchema.index({ status: 1, createdAt: -1 });

const ATMLocationTask = mongoose.model(
  "ATMLocationTask",
  atmLocationTaskSchema,
);

export default ATMLocationTask;
