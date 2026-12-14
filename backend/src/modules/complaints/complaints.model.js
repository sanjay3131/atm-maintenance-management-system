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
        message: "Coordinates must be valid [longitude, latitude] values",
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

branchTargetSnapshotSchema.pre("validate", function validateBranchSnapshot() {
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

const complaintsSchema = new mongoose.Schema(
  {
    complaintNumber: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    targetType: {
      type: String,
      enum: ["ATM", "BRANCH"],
      default: "ATM",
      required: true,
      index: true,
    },
    atmId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ATM",
      required: function () {
        return this.targetType === "ATM";
      },
      index: true,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Branch",
      required: function () {
        return this.targetType === "BRANCH";
      },
    },
    branchSnapshot: {
      type: branchTargetSnapshotSchema,
      default: undefined,
      required: function () {
        return this.targetType === "BRANCH";
      },
      immutable: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Customer",
      index: true,
    },
    reportedBy: {
      type: String,
      required: true,
      trim: true,
    },
    complaintRaisingPersonPhone: {
      type: String,
      trim: true,
    },
    whoToBill: {
      type: String,
      trim: true,
    },
    followUpContactNumber: {
      type: String,
      trim: true,
    },
    address: {
      type: String,
      trim: true,
    },
    reportedVia: {
      type: String,
      enum: ["phone", "email", "whatsapp", "in_person", "other"],
      default: "phone",
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      alias: "natureOfWork",
    },
    priority: {
      type: String,
      enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
      default: "MEDIUM",
      index: true,
    },
    status: {
      type: String,
      enum: [
        "OPEN",
        "ASSIGNED",
        "IN_PROGRESS",
        "RESOLVED",
        "CLOSED",
        "CANCELLED",
      ],
      default: "OPEN",
      index: true,
    },
    // Linked job
    jobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Job",
      index: true,
    },
    jobLinkHistory: [
      {
        jobId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Job",
          required: true,
        },
        endedAt: {
          type: Date,
          required: true,
        },
        endReason: {
          type: String,
          required: true,
          trim: true,
        },
      },
    ],
    // Resolution tracking
    resolvedAt: {
      type: Date,
    },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    resolutionNotes: {
      type: String,
      trim: true,
    },
    closedAt: {
      type: Date,
    },
    closedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    closureReason: {
      type: String,
      trim: true,
    },
    reportedAt: {
      type: Date,
      default: Date.now,
    },
    // Soft delete
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    deletedAt: {
      type: Date,
    },
    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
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
  },
  {
    timestamps: true,
    id: false,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

complaintsSchema.pre("validate", function validateTargetReferences() {
  const targetType = this.targetType ?? (this.atmId ? "ATM" : undefined);

  if (targetType === "ATM") {
    if (!this.atmId) {
      this.invalidate("atmId", "ATM complaints require an ATM reference");
    }
    if (this.branchId || this.branchSnapshot) {
      this.invalidate(
        "branchId",
        "ATM complaints cannot reference a Branch",
      );
    }
    return;
  }

  if (targetType === "BRANCH") {
    if (this.atmId) {
      this.invalidate("atmId", "Branch complaints cannot reference an ATM");
    }
    if (!this.branchId) {
      this.invalidate(
        "branchId",
        "Branch complaints require a Branch reference",
      );
    }
    if (!this.branchSnapshot) {
      this.invalidate(
        "branchSnapshot",
        "Branch complaints require a Branch snapshot",
      );
    } else if (
      this.branchId &&
      String(this.branchSnapshot.branchId) !== String(this.branchId)
    ) {
      this.invalidate(
        "branchSnapshot.branchId",
        "Branch snapshot ID must match the complaint Branch reference",
      );
    }
    return;
  }

  this.invalidate("targetType", "Complaints require exactly one target");
});

// Compound indexes for common queries
complaintsSchema.index({ status: 1, priority: 1 });
complaintsSchema.index({ atmId: 1, status: 1 });
complaintsSchema.index({ branchId: 1, status: 1 });
complaintsSchema.index({ customerId: 1, status: 1 });
complaintsSchema.index({ createdAt: -1 });
complaintsSchema.index({ isDeleted: 1, status: 1 });

const Complaint = mongoose.model("Complaint", complaintsSchema);

export default Complaint;
