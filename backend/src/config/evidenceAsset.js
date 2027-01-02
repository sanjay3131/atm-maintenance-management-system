import { randomUUID } from "node:crypto";
import cloudinary from "./cloudinary.js";

const publicIdPattern = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;
const formats = new Set(["jpg", "jpeg", "png", "webp"]);

export function evidenceUploadOptions(publicId, format) {
  if (!publicIdPattern.test(publicId))
    throw Error("Invalid evidence identifier");
  return {
    public_id: publicId,
    resource_type: "image",
    type: "authenticated",
    overwrite: false,
    unique_filename: false,
    ...(format ? { format } : {}),
  };
}

export function auditEvidenceId(amcId) {
  return `amc_${amcId}/${randomUUID()}`;
}

export function validateEvidenceAsset(asset, expectedPublicId) {
  if (
    asset?.resource_type !== "image" ||
    asset?.type !== "authenticated" ||
    asset?.public_id !== expectedPublicId ||
    !asset.asset_id ||
    !Number.isSafeInteger(Number(asset.version)) ||
    Number(asset.version) < 1 ||
    !formats.has(asset.format) ||
    !publicIdPattern.test(expectedPublicId)
  )
    throw Error("Authenticated evidence metadata is invalid");
  const cloud = cloudinary.config().cloud_name;
  const expected = `https://res.cloudinary.com/${cloud}/image/authenticated/v${asset.version}/${expectedPublicId}.${asset.format}`;
  if (asset.secure_url !== expected)
    throw Error("Authenticated evidence address is invalid");
  return {
    storageProvider: "cloudinary",
    deliveryType: "authenticated",
    resourceType: "image",
    assetId: asset.asset_id,
    publicId: asset.public_id,
    assetVersion: Number(asset.version),
    format: asset.format,
    url: asset.secure_url,
  };
}

export function authenticatedEvidence(photo) {
  if (
    photo?.deliveryType !== "authenticated" ||
    photo.storageProvider !== "cloudinary" ||
    photo.resourceType !== "image" ||
    !photo.assetId ||
    !photo.assetVersion ||
    !formats.has(photo.format)
  )
    return false;
  try {
    validateEvidenceAsset(
      {
        resource_type: photo.resourceType,
        type: photo.deliveryType,
        public_id: photo.publicId,
        asset_id: photo.assetId,
        version: photo.assetVersion,
        format: photo.format,
        secure_url: photo.url,
      },
      photo.publicId,
    );
    return true;
  } catch {
    return false;
  }
}

export function evidenceDeliveryUrl(photo, variant = "original") {
  if (!authenticatedEvidence(photo))
    throw Error("Authenticated evidence unavailable");
  if (!["original", "thumbnail", "preview", "report"].includes(variant))
    throw Error("Unsupported evidence variant");
  const options = {
    secure: true,
    resource_type: "image",
    type: "authenticated",
    version: photo.assetVersion,
    sign_url: true,
    ...(variant === "original" ? { format: photo.format } : {}),
    ...(variant === "thumbnail"
      ? {
          transformation: [
            {
              width: 320,
              height: 320,
              crop: "limit",
              quality: 78,
              flags: "strip_profile",
            },
          ],
          format: "jpg",
        }
      : {}),
    ...(variant === "preview"
      ? {
          transformation: [
            {
              width: 1440,
              height: 1440,
              crop: "limit",
              quality: 78,
              flags: "strip_profile",
            },
          ],
          format: "jpg",
        }
      : {}),
    ...(variant === "report"
      ? {
          transformation: [
            {
              width: 1800,
              height: 1800,
              crop: "limit",
              quality: 85,
              flags: "strip_profile",
            },
          ],
          format: "jpg",
        }
      : {}),
  };
  const url = cloudinary.url(photo.publicId, options);
  if (new URL(url).origin !== "https://res.cloudinary.com")
    throw Error("Invalid storage address");
  return url;
}

export function evidenceDeliveryType(photo) {
  if (authenticatedEvidence(photo)) return "authenticated";
  if (photo?.deliveryType || photo?.storageProvider)
    throw Error("Ambiguous evidence storage metadata");
  return "upload";
}
