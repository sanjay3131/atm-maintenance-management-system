import { authenticatedEvidence } from "./evidenceAsset.js";

export function internalEvidencePath(kind, id, variant) {
  return `/internal-evidence/${kind}/${id}/${variant}`;
}

export function internalPhotoView(photo, kind) {
  const raw =
    typeof photo.toObject === "function" ? photo.toObject() : { ...photo };
  if (!authenticatedEvidence(raw)) return raw;
  return {
    ...raw,
    publicId: undefined,
    assetId: undefined,
    assetVersion: undefined,
    storageProvider: undefined,
    deliveryType: undefined,
    resourceType: undefined,
    format: undefined,
    url: internalEvidencePath(kind, raw._id, "preview"),
    thumbnailUrl: internalEvidencePath(kind, raw._id, "thumbnail"),
  };
}
