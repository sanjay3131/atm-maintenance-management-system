import mongoose from "mongoose";
import { JOB_STATUS } from "../../utils/jobStatus.js";
import {
  AC_SUB_TYPES,
  JOB_WORK_TYPES,
  LEGACY_JOB_WORK_TYPES,
} from "./jobWorkTypes.js";

const geoJsonPointSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["Point"],
      required: true,
      immutable: true,
    },
    coordinates: {
      type: [Number],
      required: true,
      immutable: true,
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

const branchTargetSnapshotSchema = new mongoose.Schema(
  {
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Branch",
      required: true,
      immutable: true,
    },
    branchCode: {
      type: String,
      required: true,
      trim: true,
      maxlength: 50,
      immutable: true,
    },
    branchName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
      immutable: true,
    },
    address: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
      immutable: true,
    },
    city: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
      immutable: true,
    },
    bankId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Bank",
      required: true,
      immutable: true,
    },
    bankName: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
    },
    regionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Region",
      immutable: true,
    },
    regionName: {
      type: String,
      trim: true,
      immutable: true,
    },
    districtId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "District",
      immutable: true,
    },
    districtName: {
      type: String,
      trim: true,
      immutable: true,
    },
    locationConfigured: {
      type: Boolean,
      required: true,
      immutable: true,
    },
    location: {
      type: geoJsonPointSchema,
      default: undefined,
      immutable: true,
    },
    locationCapturedAt: {
      type: Date,
      immutable: true,
    },
    locationAccuracy: {
      type: Number,
      min: 0,
      immutable: true,
    },
    capturedAt: {
      type: Date,
      required: true,
      immutable: true,
    },
  },
  { _id: false, strict: true },
);

branchTargetSnapshotSchema.pre("validate", function validateBranchGeography() {
  const hasRegion = Boolean(this.regionId);
  const hasDistrict = Boolean(this.districtId);
  if (hasRegion !== hasDistrict) {
    this.invalidate(
      hasRegion ? "districtId" : "regionId",
      "Region and District references must both be present or both be absent",
    );
  }
  if (this.locationConfigured && !this.location?.coordinates) {
    this.invalidate(
      "location",
      "A configured Branch location requires GeoJSON coordinates",
    );
  }
});

const recurringMaintenanceSchema = new mongoose.Schema(
  {
    source: {
      type: String,
      enum: ["RECURRING"],
      required: true,
    },
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RecurringMaintenancePlan",
      required: true,
    },
    maintenanceType: {
      type: String,
      enum: ["DAILY_CLEANING", "WEEKLY_MOPPING"],
      required: true,
    },
    occurrenceKey: {
      type: String,
      required: true,
    },
    scheduledDate: {
      type: Date,
      required: true,
    },
    dueAt: {
      type: Date,
      required: true,
    },
  },
  { _id: false },
);

const additionalWorkerSchema = new mongoose.Schema(
  {
    workerType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isInteger,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 300,
    },
  },
  { timestamps: true },
);

const jobSchema = new mongoose.Schema(
  {
    jobId: {
      type: String,
      unique: true,
      required: true,
    },
    jobNumber: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },

    // Relationships
    targetType: {
      type: String,
      enum: ["ATM", "BRANCH"],
      required: function () {
        return this.isNew;
      },
      immutable: true,
      index: true,
    },
    atmId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ATM",
      immutable: true,
      index: true,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Branch",
      immutable: true,
      index: true,
    },
    branchSnapshot: {
      type: branchTargetSnapshotSchema,
      default: undefined,
      immutable: true,
    },
    geographySnapshot: {
      bankId: { type: mongoose.Schema.Types.ObjectId, ref: "Bank" },
      bankName: { type: String, trim: true },
      regionId: { type: mongoose.Schema.Types.ObjectId, ref: "Region" },
      regionName: { type: String, trim: true },
      districtId: { type: mongoose.Schema.Types.ObjectId, ref: "District" },
      districtName: { type: String, trim: true },
      capturedAt: { type: Date },
    },
    complaintId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Complaint",
      index: true,
    },
    assignedEmployeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      index: true,
    },
    materialUsageRevision: {
      type: Number,
      default: 0,
      select: false,
    },
    materialUsageRefreshEpoch: {
      type: Number,
      default: 0,
      select: false,
    },
    // Future finalization treats a missing value as logical revision 0 and
    // must use a fenced conditional write that handles both missing and
    // explicitly stored revisions. No schema default avoids implicit legacy
    // backfill when an existing Job is hydrated and saved.
    photoFinalizationRevision: {
      type: Number,
      min: 0,
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      index: true,
    },

    // Status
    status: {
      type: String,
      enum: Object.values(JOB_STATUS),
      default: JOB_STATUS.PENDING,
      index: true,
    },

    // Work Details
    workType: {
      type: String,
      enum: [...JOB_WORK_TYPES, ...LEGACY_JOB_WORK_TYPES],
      default: "repair",
    },
    acSubType: {
      type: String,
      enum: AC_SUB_TYPES,
      required: function () {
        return this.workType === "ac";
      },
      validate: {
        validator: function (value) {
          return !value || this.workType === "ac";
        },
        message: "AC sub-type can only be set for AC work",
      },
    },
    priority: {
      type: String,
      enum: ["low", "medium", "high", "critical"],
      default: "medium",
    },
    recurringMaintenance: {
      type: recurringMaintenanceSchema,
      default: undefined,
    },
    additionalWorkers: {
      type: [additionalWorkerSchema],
      default: [],
      validate: {
        validator: (entries) => entries.length <= 20,
        message: "A Job can have no more than 20 additional worker entries",
      },
    },

    // Timestamps
    createdAt: {
      type: Date,
      default: Date.now,
    },
    assignedAt: {
      type: Date,
    },
    acceptedAt: {
      type: Date,
    },
    startedAt: {
      type: Date,
    },
    completedAt: {
      type: Date,
    },
    completionMethod: {
      type: String,
      enum: ["EMPLOYEE_EVIDENCE", "ADMIN_WITHOUT_PHOTOS"],
    },
    completionNotes: {
      type: String,
      trim: true,
      maxlength: 2000,
    },
    completionRecordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    verifiedAt: {
      type: Date,
    },
    approvedAt: {
      type: Date,
    },
    closedAt: {
      type: Date,
    },
    rejectedAt: {
      type: Date,
    },
    cancelledAt: {
      type: Date,
    },
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    cancellationReason: {
      type: String,
      trim: true,
    },

    // GPS at completion
    employeeGpsAtCompletion: {
      latitude: Number,
      longitude: Number,
      accuracy: Number,
      timestamp: Date,
    },
    gpsDistance: {
      type: Number, // Distance in meters
    },
    gpsValidated: {
      type: Boolean,
      default: false,
    },

    // Remarks
    employeeRemarks: {
      type: String,
      trim: true,
    },
    adminRemarks: {
      type: String,
      trim: true,
    },
    rejectionReason: {
      type: String,
      trim: true,
    },

    // Photos
    beforePhotos: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "JobPhoto",
      },
    ],
    afterPhotos: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "JobPhoto",
      },
    ],

    // Reassignment
    isReassigned: {
      type: Boolean,
      default: false,
    },
    previousJobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Job",
    },
    reassignmentReason: {
      type: String,
      trim: true,
    },
    reassignmentHistory: [
      {
        fromEmployee: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },
        toEmployee: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },
        reason: String,
        reassignedAt: {
          type: Date,
          default: Date.now,
        },
        reassignedBy: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },
      },
    ],

    // Audit
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    deletedAt: {
      type: Date,
    },
    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  },
);

jobSchema.pre("validate", function validateTargetReferences() {
  const targetType = this.targetType ?? (this.atmId ? "ATM" : undefined);

  if (!this.isNew && this.isModified("branchSnapshot")) {
    this.invalidate(
      "branchSnapshot",
      "A Job target snapshot cannot be changed after creation",
    );
  }

  if (targetType === "ATM") {
    if (!this.atmId) {
      this.invalidate("atmId", "ATM Jobs require an ATM reference");
    }
    if (this.branchId) {
      this.invalidate("branchId", "ATM Jobs cannot reference a Branch");
    }
    if (this.branchSnapshot) {
      this.invalidate(
        "branchSnapshot",
        "ATM Jobs cannot include a Branch target snapshot",
      );
    }
    return;
  }

  if (targetType === "BRANCH") {
    if (this.atmId) {
      this.invalidate("atmId", "Branch Jobs cannot reference an ATM");
    }
    if (!this.branchId) {
      this.invalidate("branchId", "Branch Jobs require a Branch reference");
    }
    if (!this.branchSnapshot) {
      this.invalidate(
        "branchSnapshot",
        "Branch Jobs require a Branch target snapshot",
      );
    } else if (
      this.branchId &&
      String(this.branchSnapshot.branchId) !== String(this.branchId)
    ) {
      this.invalidate(
        "branchSnapshot.branchId",
        "Branch snapshot ID must match the Job Branch reference",
      );
    }
    return;
  }

  if (this.branchId || this.branchSnapshot) {
    this.invalidate(
      "targetType",
      "A Branch reference requires targetType BRANCH",
    );
  }
  if (!this.atmId) {
    this.invalidate("atmId", "Jobs require exactly one target reference");
  }
});

jobSchema.methods.getTargetType = function getTargetType() {
  return this.targetType ?? (this.atmId ? "ATM" : undefined);
};

// Indexes
jobSchema.index({ status: 1, createdAt: -1 });
jobSchema.index({ assignedEmployeeId: 1, status: 1 });
jobSchema.index({ atmId: 1, createdAt: -1 });
jobSchema.index({ branchId: 1, createdAt: -1 });
jobSchema.index({ customerId: 1, status: 1 });
jobSchema.index({ isDeleted: 1 });
jobSchema.index(
  { "recurringMaintenance.occurrenceKey": 1 },
  { unique: true, sparse: true, name: "unique_recurring_job_occurrence" },
);
jobSchema.index(
  { "recurringMaintenance.dueAt": 1, status: 1, isDeleted: 1 },
  {
    name: "recurring_job_due_status",
    partialFilterExpression: { "recurringMaintenance.source": "RECURRING" },
  },
);
jobSchema.index(
  {
    "recurringMaintenance.planId": 1,
    "recurringMaintenance.scheduledDate": -1,
  },
  {
    name: "recurring_job_plan_scheduled",
    partialFilterExpression: {
      "recurringMaintenance.source": "RECURRING",
      isDeleted: false,
    },
  },
);

const Job = mongoose.model("Job", jobSchema);

export default Job;
