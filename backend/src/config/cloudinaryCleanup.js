import { evidenceDeliveryType } from "./evidenceAsset.js";
import cloudinary from "../config/cloudinary.js";
import JobPhoto from "../modules/jobPhotos/jobPhotos.model.js";
import AMCPhoto from "../modules/amcPhotos/amcPhoto.model.js";

const PHOTO_TTL_DAYS = 30; // Photos live for 30 days then deleted

/**
 * FIFO Cleanup: Delete photos older than 30 days from Cloudinary + DB
 * Runs daily via cron job
 */
export const cleanupOldPhotos = async () => {
  try {
    const cutoffDate = new Date(
      Date.now() - PHOTO_TTL_DAYS * 24 * 60 * 60 * 1000,
    );

    // Find all photos older than 30 days that haven't been expired yet
    const oldPhotos = await JobPhoto.find({
      uploadedAt: { $lt: cutoffDate },
      isExpired: false,
    });

    if (oldPhotos.length === 0) {
      console.log(
        `[Cloudinary Cleanup] No photos older than ${PHOTO_TTL_DAYS} days.`,
      );
      return { deleted: 0 };
    }

    let deletedCount = 0;
    let failedCount = 0;

    for (const photo of oldPhotos) {
      try {
        // Delete from Cloudinary using public_id
        const result = await cloudinary.uploader.destroy(photo.publicId, {
          type: evidenceDeliveryType(photo),
          resource_type: "image",
        });

        if (result.result === "ok" || result.result === "not found") {
          // Mark as expired in DB (don't hard delete — keep audit trail)
          photo.retentionExpired = true;
          photo.isExpired = true;
          photo.expiredAt = new Date();
          photo.url = null; // Remove URL so it can't be accessed
          photo.thumbnailUrl = null;
          await photo.save();

          deletedCount++;
        } else {
          console.error(
            `[Cloudinary] Failed to delete ${photo.publicId}:`,
            result,
          );
          failedCount++;
        }
      } catch (err) {
        console.error(
          `[Cloudinary] Error deleting photo ${photo._id}:`,
          err.message,
        );
        failedCount++;
      }
    }

    console.log(
      `[Cloudinary Cleanup] Deleted: ${deletedCount}, Failed: ${failedCount}, Total: ${oldPhotos.length}`,
    );

    return { deleted: deletedCount, failed: failedCount };
  } catch (error) {
    console.error("[Cloudinary Cleanup] Error:", error);
    return { deleted: 0, error: error.message };
  }
};

/**
 * Delete all photos for a specific job immediately
 * Used when job is deleted or reassigned
 */
export const deleteJobPhotos = async (jobId) => {
  try {
    const photos = await JobPhoto.find({ jobId, isExpired: false });
    let deleted = 0;
    let failed = 0;
    for (const photo of photos) {
      try {
        const result = await cloudinary.uploader.destroy(photo.publicId, {
          type: evidenceDeliveryType(photo),
          resource_type: "image",
        });
        if (!["ok", "not found"].includes(result?.result)) {
          failed++;
          continue;
        }
        photo.isExpired = true;
        photo.expiredAt = new Date();
        photo.url = null;
        photo.thumbnailUrl = null;
        await photo.save();
        deleted++;
      } catch (error) {
        failed++;
        console.error(
          `[Cloudinary] Failed to delete job photo ${photo._id}:`,
          error,
        );
      }
    }
    return { deleted, failed, total: photos.length };
  } catch (error) {
    console.error("[Cloudinary] Job photo cleanup failed:", error);
    return { deleted: 0, error: error.message };
  }
};

/**
 * Delete a single photo immediately
 */
export const deleteSinglePhoto = async (publicId, type = "upload") => {
  try {
    const result = await cloudinary.uploader.destroy(publicId, {
      type,
      resource_type: "image",
    });
    return result.result === "ok" || result.result === "not found";
  } catch (error) {
    console.error(`[Cloudinary] Error deleting ${publicId}:`, error);
    return false;
  }
};

export const cleanupPendingAuditPhotos = async () => {
  const pending = await AMCPhoto.find({ storageDeletionPending: true });
  let deleted = 0;
  let failed = 0;
  for (const photo of pending) {
    try {
      if (!await deleteSinglePhoto(photo.publicId, evidenceDeliveryType(photo))) {
        failed++;
        continue;
      }
      await AMCPhoto.updateOne(
        { _id: photo._id, storageDeletionPending: true },
        { $set: { storageDeletionPending: false } },
      );
      deleted++;
    } catch (error) {
      failed++;
      console.error(`[Cloudinary] Audit photo cleanup failed for ${photo._id}:`, error);
    }
  }
  return { deleted, failed };
};

/**
 * Get storage stats (approximate Cloudinary usage)
 */
export const getStorageStats = async () => {
  try {
    const stats = await JobPhoto.aggregate([
      { $match: { isExpired: false } },
      {
        $group: {
          _id: {
            targetType: { $ifNull: ["$targetType", "ATM"] },
            targetId: {
              $cond: [
                { $eq: [{ $ifNull: ["$targetType", "ATM"] }, "BRANCH"] },
                "$branchId",
                "$atmId",
              ],
            },
          },
          totalPhotos: { $sum: 1 },
          totalSize: { $sum: "$size" },
          oldestPhoto: { $min: "$uploadedAt" },
          newestPhoto: { $max: "$uploadedAt" },
        },
      },
      {
        $lookup: {
          from: "atms",
          localField: "_id.targetId",
          foreignField: "_id",
          as: "atm",
        },
      },
      {
        $lookup: {
          from: "branches",
          localField: "_id.targetId",
          foreignField: "_id",
          as: "branch",
        },
      },
      {
        $addFields: {
          target: {
            $cond: [
              { $eq: ["$_id.targetType", "BRANCH"] },
              { $arrayElemAt: ["$branch", 0] },
              { $arrayElemAt: ["$atm", 0] },
            ],
          },
        },
      },
      { $unwind: "$target" },
      {
        $project: {
          targetType: "$_id.targetType",
          targetId: "$_id.targetId",
          atmId: {
            $cond: [{ $eq: ["$_id.targetType", "ATM"] }, "$_id.targetId", null],
          },
          branchId: {
            $cond: [
              { $eq: ["$_id.targetType", "BRANCH"] },
              "$_id.targetId",
              null,
            ],
          },
          targetName: {
            $cond: [
              { $eq: ["$_id.targetType", "BRANCH"] },
              "$target.branchName",
              "$target.locationName",
            ],
          },
          atmName: {
            $cond: [
              { $eq: ["$_id.targetType", "ATM"] },
              "$target.locationName",
              null,
            ],
          },
          branchName: {
            $cond: [
              { $eq: ["$_id.targetType", "BRANCH"] },
              "$target.branchName",
              null,
            ],
          },
          bank: {
            $cond: [
              { $eq: ["$_id.targetType", "BRANCH"] },
              "$target.bankId",
              "$target.bank",
            ],
          },
          totalPhotos: 1,
          totalSizeMB: {
            $round: [{ $divide: ["$totalSize", 1024 * 1024] }, 2],
          },
          oldestPhoto: 1,
          newestPhoto: 1,
          daysUntilCleanup: {
            $round: [
              {
                $divide: [
                  {
                    $subtract: [
                      { $add: ["$oldestPhoto", 30 * 24 * 60 * 60 * 1000] },
                      new Date(),
                    ],
                  },
                  24 * 60 * 60 * 1000,
                ],
              },
              0,
            ],
          },
        },
      },
    ]);

    return stats;
  } catch (error) {
    console.error("[Cloudinary] Stats error:", error);
    return [];
  }
};

export { PHOTO_TTL_DAYS };
