import mongoose from "mongoose";
const { Schema } = mongoose;
const ref = (model) => ({
  type: Schema.Types.ObjectId,
  ref: model,
  required: true,
});
const review = new Schema(
  {
    sourceVersion: { type: String, required: true },
    billRevision: Number,
    cleaningRevision: Number,
    reviewedBy: ref("User"),
    reviewedAt: { type: Date, required: true },
    reason: { type: String, maxlength: 300 },
    assetVersions: Schema.Types.Mixed,
    selectedEvidence: [Schema.Types.ObjectId],
    // This is built by the server. Only the allowlist serializer may read it to customers.
    snapshot: { type: Schema.Types.Mixed, required: true },
  },
  { _id: false, strict: "throw" },
);
const publication = new Schema(
  {
    _id: String,
    kind: {
      type: String,
      enum: ["service", "audit"],
      required: true,
      immutable: true,
    },
    sourceId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    customerId: { ...ref("Customer"), immutable: true },
    atmId: { ...ref("ATM"), immutable: true },
    state: {
      type: String,
      enum: ["READY", "PUBLISHED", "REVOKED"],
      required: true,
    },
    revision: { type: Number, required: true, min: 1 },
    review: { type: review, required: true },
    publishedRevision: Number,
    publishedAt: Date,
    publishedBy: { type: Schema.Types.ObjectId, ref: "User" },
    publisher: String,
    revokedAt: Date,
    revokedBy: { type: Schema.Types.ObjectId, ref: "User" },
    revocationReason: String,
  },
  { timestamps: true, strict: "throw" },
);
// Deterministic _id also protects first publication before secondary indexes are provisioned.
publication.index({ kind: 1, sourceId: 1 }, { unique: true });
publication.index({ customerId: 1, state: 1, kind: 1, publishedAt: -1 });
publication.index({ customerId: 1, state: 1, atmId: 1 });
publication.index({ state: 1, updatedAt: -1 });
const event = new Schema(
  {
    _id: String,
    publicationId: { type: String, required: true },
    revision: { type: Number, required: true },
    actor: ref("User"),
    at: { type: Date, required: true },
    action: {
      type: String,
      enum: ["review", "no-bill", "publish", "revoke"],
      required: true,
    },
    customerId: ref("Customer"),
    atmId: ref("ATM"),
    review,
    reason: String,
  },
  { strict: "throw", versionKey: false },
);
event.index({ publicationId: 1, revision: 1 }, { unique: true });
event.pre("save", function () {
  if (!this.isNew) throw Error("Immutable publication history");
});
event.pre(/^(update|replace|delete|findOneAnd)/, function () {
  throw Error("Immutable publication history");
});
export const Publication = mongoose.model("CustomerPublication", publication);
export const Revision = mongoose.model("CustomerPublicationRevision", event);
