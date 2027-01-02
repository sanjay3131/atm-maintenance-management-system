import { internalPhotoView } from "../../config/internalEvidence.js";
import {
  auditEvidenceId,
  evidenceUploadOptions,
  validateEvidenceAsset,
  evidenceDeliveryUrl,
  evidenceDeliveryType,
} from "../../config/evidenceAsset.js";
import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import ApiError from "../../utils/ApiError.js";
import mongoose from "mongoose";
import cloudinary from "../../config/cloudinary.js";
import AMCPhoto from "./amcPhoto.model.js";
import AMC from "../amc/amc.model.js";
import { read as readPublication } from "../customerPublications/customerReads.js";
import { AMC_CONFIG, AMC_STATUS } from "../amc/amc.config.js";

const rollbackUploadedBatch = async ({ assets, photoIds, amcId }) => {
  const cleanupErrors = [];
  let photoRecordsRemoved = photoIds.length === 0;

  if (photoIds.length > 0) {
    try {
      const result = await AMCPhoto.deleteMany({ _id: { $in: photoIds } });
      photoRecordsRemoved = result.deletedCount === photoIds.length;
      if (!photoRecordsRemoved) {
        cleanupErrors.push(
          `photo records: expected to remove ${photoIds.length}, removed ${result.deletedCount}`,
        );
      }
    } catch (error) {
      cleanupErrors.push(`photo records: ${error.message}`);
    }
  }

  if (photoRecordsRemoved) {
    for (const asset of assets) {
      const publicId = asset.public_id;
      try {
        const result = await cloudinary.uploader.destroy(publicId, {
          resource_type: "image",
          type: asset.type,
        });
        if (!["ok", "not found"].includes(result?.result)) {
          cleanupErrors.push(
            `Cloudinary object ${publicId}: unexpected delete response`,
          );
        }
      } catch (error) {
        cleanupErrors.push(`Cloudinary object ${publicId}: ${error.message}`);
      }
    }
  }

  if (cleanupErrors.length > 0) {
    console.error(
      `[AMC photo upload rollback] AMC ${amcId}; cleanup failures: ${cleanupErrors.join("; ")}`,
    );
  }
  return cleanupErrors;
};

export const uploadAMCPhotos = asyncHandler(async (req, res) => {
  const { amcId } = req.params;

  if (!req.files || req.files.length === 0) {
    throw new ApiError(400, "No photos provided");
  }

  const amc = await AMC.findById(amcId);
  if (!amc || amc.isDeleted) throw new ApiError(404, "AMC not found");

  // Authorization: only assigned employee
  if (amc.employeeId.toString() !== req.user._id.toString()) {
    throw new ApiError(403, "You can only upload photos for your assigned AMC");
  }

  if (amc.status === AMC_STATUS.COMPLETED) {
    throw new ApiError(400, "Cannot upload photos for completed AMC");
  }

  if (
    !amc.visitDate ||
    ![AMC_STATUS.IN_PROGRESS, AMC_STATUS.OVERDUE].includes(amc.status)
  ) {
    throw new ApiError(400, "AMC visit has not been started");
  }

  // Check limit
  const remaining = AMC_CONFIG.REQUIRED_PHOTOS - amc.photoCount;
  if (remaining <= 0) {
    throw new ApiError(
      400,
      `Maximum ${AMC_CONFIG.REQUIRED_PHOTOS} photos already uploaded`,
    );
  }

  if (req.files.length > remaining) {
    throw new ApiError(
      400,
      `Can upload max ${remaining} more photo(s). You tried ${req.files.length}.`,
    );
  }

  const gpsData = req.body.gpsData ? JSON.parse(req.body.gpsData) : undefined;
  const uploadedAssets = [];
  const savedPhotos = [];
  let attached = false;
  let persistenceOutcomeUnknown = false;
  try {
    for (const file of req.files) {
      const publicId = auditEvidenceId(amcId);
      const uploadResult = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            ...evidenceUploadOptions(publicId),
            transformation: [{ quality: "auto", fetch_format: "auto" }],
            tags: [`amc_${amcId}`, `atm_${amc.atmId}`],
          },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          },
        );
        stream.end(file.buffer);
      });
      if (
        uploadResult?.public_id === publicId &&
        ["authenticated", "upload"].includes(uploadResult?.type)
      ) {
        uploadedAssets.push({ uploadResult, file });
      }
      validateEvidenceAsset(uploadResult, publicId);
    }

    for (const { uploadResult, file } of uploadedAssets) {
      const trusted = validateEvidenceAsset(
        uploadResult,
        uploadResult.public_id,
      );
      const uploadedAt = new Date(uploadResult.created_at);
      if (Number.isNaN(uploadedAt.getTime())) {
        throw new Error("Authenticated evidence upload time is invalid");
      }
      const thumbnailUrl = evidenceDeliveryUrl(trusted, "thumbnail");
      let photo;
      try {
        photo = await AMCPhoto.create({
          amcId,
          atmId: amc.atmId,
          uploadedBy: req.user._id,
          publicId: trusted.publicId,
          storageProvider: trusted.storageProvider,
          deliveryType: trusted.deliveryType,
          resourceType: trusted.resourceType,
          assetId: trusted.assetId,
          assetVersion: trusted.assetVersion,
          format: trusted.format,
          uploadedAt,
          url: trusted.url,
          thumbnailUrl,
          originalName: file.originalname,
          size: uploadResult.bytes || file.size,
          mimeType: file.mimetype,
          gpsData,
        });
      } catch (error) {
        persistenceOutcomeUnknown = true;
        throw error;
      }
      savedPhotos.push(photo);
    }

    let updatedAMC;
    try {
      updatedAMC = await AMC.findOneAndUpdate(
        {
          _id: amc._id,
          employeeId: req.user._id,
          isDeleted: false,
          status: { $ne: AMC_STATUS.COMPLETED },
          photoCount: {
            $lte: AMC_CONFIG.REQUIRED_PHOTOS - savedPhotos.length,
          },
        },
        {
          $push: { photos: { $each: savedPhotos.map((photo) => photo._id) } },
          $inc: { photoCount: savedPhotos.length },
        },
        { new: true, runValidators: true },
      );
    } catch (error) {
      persistenceOutcomeUnknown = true;
      throw error;
    }
    if (!updatedAMC) {
      throw new ApiError(
        409,
        "The AMC photo limit or visit status changed during upload. No photos were attached.",
      );
    }
    attached = true;
  } catch (error) {
    if (!attached) {
      if (persistenceOutcomeUnknown) {
        console.error(
          `[AMC photo upload] AMC ${amcId}; database write outcome is unknown; uploaded assets were retained for reconciliation (${error.name || "Error"})`,
        );
        throw new ApiError(
          503,
          "Some photo data may have been saved. It was retained to avoid broken references. Refresh the AMC details or contact support before retrying.",
        );
      }

      const cleanupErrors = await rollbackUploadedBatch({
        assets: uploadedAssets
          .map(({ uploadResult }) => uploadResult)
          .filter(Boolean),
        photoIds: savedPhotos.map((photo) => photo._id),
        amcId,
      });
      if (cleanupErrors.length > 0) {
        throw new ApiError(
          502,
          `${error.message}. Some temporary photo data could not be removed; contact support.`,
        );
      }
    }
    throw error;
  }

  return res.status(201).json(
    new ApiResponse(
      201,
      {
        photos: savedPhotos.map((p) => ({
          _id: p._id,
          url: internalPhotoView(p, "audit").url,
          thumbnailUrl: internalPhotoView(p, "audit").thumbnailUrl,
          uploadedAt: p.uploadedAt,
        })),
        uploaded: savedPhotos.length,
        total: amc.photoCount + savedPhotos.length,
        remaining:
          AMC_CONFIG.REQUIRED_PHOTOS - amc.photoCount - savedPhotos.length,
      },
      `${savedPhotos.length} photo(s) uploaded. ${AMC_CONFIG.REQUIRED_PHOTOS - amc.photoCount - savedPhotos.length} remaining.`,
    ),
  );
});

export const getAMCPhotos = asyncHandler(async (req, res) => {
  if (req.user.userType === "customer")
    return readPublication(req, res, "audit", "photos");
  const { amcId } = req.params;

  const amc = await AMC.findById(amcId);
  if (!amc || amc.isDeleted) throw new ApiError(404, "AMC not found");

  // Authorization
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  const isSupervisor = req.user.userType === "supervisor";
  const isEmployee = amc.employeeId?.toString() === req.user._id.toString();

  if (!isAdmin && !isEmployee && !isSupervisor)
    throw new ApiError(403, "Access denied");
  if (isSupervisor) {
    const Employee = (await import("../employees/employee.model.js")).default;
    const supervised = await Employee.findOne({
      supervisorId: req.user._id,
      userId: amc.employeeId,
    });
    if (!supervised) throw new ApiError(403, "Access denied");
  }

  let photoQuery = AMCPhoto.find({ amcId, isExpired: false });
  if (isSupervisor) {
    photoQuery = photoQuery.select(
      "_id url thumbnailUrl uploadedAt publicId storageProvider deliveryType resourceType assetId assetVersion format",
    );
  } else {
    photoQuery = photoQuery.populate("uploadedBy", "firstName lastName");
  }
  photoQuery = photoQuery.sort({ uploadedAt: 1 });
  const photos = await photoQuery;

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        photos,
      },
      "AMC photos fetched",
    ),
  );
});

export const deleteAMCPhoto = asyncHandler(async (req, res) => {
  const { photoId } = req.params;

  const photo = await AMCPhoto.findById(photoId);
  if (!photo || photo.isExpired) throw new ApiError(404, "Photo not found");

  const amc = await AMC.findById(photo.amcId);
  if (!amc || amc.isDeleted) throw new ApiError(404, "AMC not found");

  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  const isUploader = photo.uploadedBy.toString() === req.user._id.toString();

  if (!isAdmin && !isUploader) {
    throw new ApiError(403, "You can only delete photos you uploaded");
  }

  if (amc.status === AMC_STATUS.COMPLETED && !isAdmin) {
    throw new ApiError(400, "AMC is completed. Photos cannot be deleted.");
  }

  const publicId = photo.publicId;
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const amcFilter = {
        _id: amc._id,
        isDeleted: false,
        photos: photo._id,
        photoCount: { $gt: 0 },
      };
      if (!isAdmin) {
        amcFilter.status = { $ne: AMC_STATUS.COMPLETED };
      }

      const updatedAMC = await AMC.findOneAndUpdate(
        amcFilter,
        {
          $pull: { photos: photo._id },
          $inc: { photoCount: -1 },
        },
        { new: true, runValidators: true, session },
      );
      if (!updatedAMC) {
        throw new ApiError(
          409,
          "AMC or photo changed before the photo could be deleted",
        );
      }

      const expiredPhoto = await AMCPhoto.findOneAndUpdate(
        { _id: photo._id, amcId: amc._id, isExpired: false },
        {
          $set: {
            isExpired: true,
            storageDeletionPending: true,
            expiredAt: new Date(),
            url: null,
            thumbnailUrl: null,
          },
        },
        { new: true, runValidators: true, session },
      );
      if (!expiredPhoto) {
        throw new ApiError(
          409,
          "AMC photo changed before the photo could be deleted",
        );
      }
    });
  } finally {
    await session.endSession();
  }

  const { deleteSinglePhoto } =
    await import("../../config/cloudinaryCleanup.js");
  const deleted = await deleteSinglePhoto(
    publicId,
    evidenceDeliveryType(photo),
  );
  if (!deleted) {
    throw new ApiError(
      502,
      "Photo was removed from the AMC, but storage cleanup failed. Contact support.",
    );
  }

  await AMCPhoto.updateOne(
    { _id: photo._id, storageDeletionPending: true },
    { $set: { storageDeletionPending: false } },
  );

  return res.status(200).json(new ApiResponse(200, null, "Photo deleted"));
});
