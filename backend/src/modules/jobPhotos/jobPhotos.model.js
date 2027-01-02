import mongoose from "mongoose";

const jobPhotoSchema = new mongoose.Schema(
  {
    jobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Job",
      required: true,
      index: true,
    },
    targetType: {
      type: String,
      enum: ["ATM", "BRANCH"],
      default: "ATM",
      required: true,
    },
    uploadIntentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "JobPhotoUploadIntent",
      immutable: true,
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
    photoType: {
      type: String,
      enum: ["before", "after", "other"],
      required: true,
    },
    // Cloudinary fields
    storageProvider: { type: String, enum: ["cloudinary"] },
    deliveryType: { type: String, enum: ["authenticated"] },
    resourceType: { type: String, enum: ["image"] },
    assetId: String,
    assetVersion: Number,
    format: String,
    publicId: {
      type: String,
      required: true,
      unique: true,
    },
    url: {
      type: String,
      required: function () {
        return this.isExpired !== true;
      },
    },
    thumbnailUrl: {
      type: String,
    },
    originalName: {
      type: String,
    },
    size: {
      type: Number, // in bytes
    },
    mimeType: {
      type: String,
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    uploadedAt: {
      type: Date,
      default: Date.now,
      index: true, // Index for FIFO cleanup queries
    },
    // Auto-delete flag (set by cron when photo expires)
    retentionExpired: Boolean,
    isExpired: {
      type: Boolean,
      default: false,
    },
    expiredAt: {
      type: Date,
    },
    // GPS data from device (optional)
    gpsData: {
      latitude: Number,
      longitude: Number,
      accuracy: Number,
    },
  },
  {
    timestamps: true,
  },
);

jobPhotoSchema.pre("validate", function validateTargetReferences() {
  const hasATM = Boolean(this.atmId);
  const hasBranch = Boolean(this.branchId);
  if (hasATM === hasBranch) {
    this.invalidate(
      "targetType",
      "Exactly one ATM or Branch target is required",
    );
  } else if (
    (this.targetType === "ATM" && !hasATM) ||
    (this.targetType === "BRANCH" && !hasBranch)
  ) {
    this.invalidate("targetType", "JobPhoto target does not match targetType");
  }
});

// Compound indexes
jobPhotoSchema.index({ jobId: 1, photoType: 1 });
jobPhotoSchema.index({ atmId: 1, uploadedAt: 1 });
jobPhotoSchema.index(
  { uploadIntentId: 1 },
  {
    unique: true,
    name: "job_photo_upload_intent_unique",
    partialFilterExpression: {
      uploadIntentId: { $exists: true },
    },
  },
);

const JobPhoto = mongoose.model("JobPhoto", jobPhotoSchema);

export default JobPhoto;
