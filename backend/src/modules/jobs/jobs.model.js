import mongoose from "mongoose";
import { JOB_STATUS } from "../../utils/jobStatus.js";
import {
  AC_SUB_TYPES,
  JOB_WORK_TYPES,
  LEGACY_JOB_WORK_TYPES,
} from "./jobWorkTypes.js";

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
    atmId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ATM",
      required: true,
      index: true,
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

// Indexes
jobSchema.index({ status: 1, createdAt: -1 });
jobSchema.index({ assignedEmployeeId: 1, status: 1 });
jobSchema.index({ atmId: 1, createdAt: -1 });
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
