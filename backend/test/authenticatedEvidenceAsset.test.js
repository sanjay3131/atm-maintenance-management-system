import test from "node:test";
import assert from "node:assert/strict";
import cloudinary from "../src/config/cloudinary.js";
import {
  auditEvidenceId,
  evidenceUploadOptions,
  validateEvidenceAsset,
  authenticatedEvidence,
  evidenceDeliveryUrl,
  evidenceDeliveryType,
} from "../src/config/evidenceAsset.js";
import { internalPhotoView } from "../src/config/internalEvidence.js";

cloudinary.config({ cloud_name: "fixture", api_secret: "fixture-only" });
const publicId = "jobs/fixture/before/one";
const response = {
  public_id: publicId,
  asset_id: "provider-asset",
  resource_type: "image",
  type: "authenticated",
  version: 123,
  format: "jpg",
  secure_url: `https://res.cloudinary.com/fixture/image/authenticated/v123/${publicId}.jpg`,
};
test("new evidence uses authenticated storage and refuses overwrites", () => {
  const options = evidenceUploadOptions(publicId, "jpg");
  assert.equal(options.type, "authenticated");
  assert.equal(options.overwrite, false);
  assert.equal(options.resource_type, "image");
  assert.notEqual(auditEvidenceId("one"), auditEvidenceId("one"));
});
test("only the authenticated provider response creates trusted metadata", () => {
  const trusted = validateEvidenceAsset(response, publicId);
  assert.equal(trusted.assetVersion, 123);
  assert.ok(authenticatedEvidence(trusted));
  assert.equal(evidenceDeliveryType(trusted), "authenticated");
  for (const change of [
    { type: "upload" },
    { version: null },
    { asset_id: null },
    { secure_url: response.secure_url.replace("authenticated", "upload") },
    { public_id: "other" },
  ])
    assert.throws(() =>
      validateEvidenceAsset({ ...response, ...change }, publicId),
    );
});
test("legacy assets retain internal URLs but cannot impersonate authenticated assets", () => {
  const legacy = {
    _id: "one",
    url: "https://res.cloudinary.com/fixture/image/upload/v2/one.jpg",
  };
  assert.equal(evidenceDeliveryType(legacy), "upload");
  assert.equal(internalPhotoView(legacy, "service").url, legacy.url);
  assert.ok(
    !authenticatedEvidence({ ...legacy, deliveryType: "authenticated" }),
  );
  const protectedPhoto = internalPhotoView(
    { ...validateEvidenceAsset(response, publicId), _id: "one" },
    "service",
  );
  assert.equal(protectedPhoto.url, "/internal-evidence/service/one/preview");
  assert.equal(protectedPhoto.publicId, undefined);
  assert.equal(protectedPhoto.assetId, undefined);
});
test("backend creates signed thumbnail and report URLs", () => {
  const trusted = validateEvidenceAsset(response, publicId);
  assert.match(
    evidenceDeliveryUrl(trusted, "thumbnail"),
    /image\/authenticated\/s--/,
  );
  assert.match(
    evidenceDeliveryUrl(trusted, "report"),
    /image\/authenticated\/s--/,
  );
  assert.throws(() => evidenceDeliveryUrl(trusted, "arbitrary"));
});
