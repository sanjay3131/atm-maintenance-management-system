import { internalPhotoView } from "../../config/internalEvidence.js";
import { aged, protectedVersion } from "./evidenceStorage.js";
import { createHash } from "node:crypto";
import { z } from "zod";
import ApiError from "../../utils/ApiError.js";
import Job from "../jobs/jobs.model.js";
import AMC from "../amc/amc.model.js";
import JobPhoto from "../jobPhotos/jobPhotos.model.js";
import AuditPhoto from "../amcPhotos/amcPhoto.model.js";
import ATM from "../atms/atm.model.js";
import Customer from "../customers/customer.model.js";
import User from "../users/user.model.js";
import Cost from "../jobCostReports/jobCostReport.model.js";
import Cleaning from "../cleaningRecords/cleaningRecord.model.js";
import { Publication, Revision } from "./publication.model.js";
import { withCustomerAssignmentTransaction as transaction } from "../customers/customerAssignment.service.js";
import { persistNotificationsInTransaction } from "../notification/notification.service.js";
import { emitToUser } from "../../realtime/socket.js";

export const sourceFields =
  "customerId atmId isDeleted targetType branchId createdAt updatedAt status completedAt jobId jobNumber amcId title workType acSubType visitDate month year checklistCompleted gpsValidated checklist photos beforePhotos afterPhotos recurringMaintenance";
export const models = { service: Job, audit: AMC };
const same = (a, b) => Boolean(a && b && String(a) === String(b));
const index = (rows, key = "_id") =>
  new Map(rows.map((r) => [String(r[key]), r]));
const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const key = (kind, id) => kind + ":" + id;
const conflict = () =>
  new ApiError(409, "Review has changed. Refresh and review again.");
export const missing = () => new ApiError(404, "Record not found");
export const idSchema = z.string().regex(/^[a-f0-9]{24}$/);
const amount = z.string().regex(/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/);
const bill = z
  .object({
    invoice: z.string().trim().min(1).max(80),
    gstPercent: amount.refine((n) => Number(n) <= 100),
    gstAmount: amount,
    total: amount,
  })
  .strict()
  .refine((b) => Number(b.gstAmount) <= Number(b.total));
const reason = z.string().trim().min(3).max(300);
const version = {
  revision: z.number().int().nonnegative(),
  sourceVersion: z.string().length(64),
};
const fields = {
  ...version,
  description: z.string().trim().min(1).max(1200),
  selectedEvidence: z.array(idSchema).max(50),
};
export const commands = z.discriminatedUnion("action", [
  z
    .object({ ...fields, action: z.literal("review"), bill: bill.optional() })
    .strict(),
  z.object({ ...fields, action: z.literal("no-bill"), reason }).strict(),
  z.object({ ...version, action: z.literal("publish") }).strict(),
  z.object({ ...version, action: z.literal("revoke"), reason }).strict(),
]);
export function parse(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success)
    throw new ApiError(400, "Check the review fields, amounts and reason.");
  return result.data;
}
export function eligibility({
  kind,
  source: s,
  cleaning: c,
  owner,
  atm,
  publication: p,
}) {
  if (
    s.isDeleted !== false ||
    !s.atmId ||
    s.branchId ||
    s.targetType === "BRANCH"
  )
    return "An eligible ATM record is required.";
  if (
    !owner ||
    !same(owner._id, s.customerId) ||
    !same(atm?._id, s.atmId) ||
    !owner.userId ||
    (p && (!same(p.customerId, s.customerId) || !same(p.atmId, s.atmId)))
  )
    return "Customer ownership could not be verified.";
  if (kind === "audit") {
    if (
      s.status !== "COMPLETED" ||
      !s.completedAt ||
      !s.visitDate ||
      !s.checklistCompleted ||
      !s.gpsValidated ||
      !s.checklist?.length
    )
      return "A completed Audit with a validated checklist and visit is required.";
  } else {
    if (!["APPROVED", "CLOSED"].includes(s.status) || !s.completedAt)
      return "Internal approval is required before publication.";
    const plan = s.recurringMaintenance;
    if (
      plan &&
      (!c ||
        c.validityStatus !== "VALID" ||
        !same(c.atmId, s.atmId) ||
        !same(c.recurringJobId, s._id) ||
        !same(c.recurringPlanId, plan.planId) ||
        c.occurrenceKey !== plan.occurrenceKey)
    )
      return "A valid cleaning record for this occurrence is required.";
  }
  return null;
}
// Include only operational versions and parent-bound evidence. Current ATM ownership
// and mutable display labels must never retarget or rewrite a historical snapshot.
export function sourceVersion({
  source: s,
  cost,
  cleaning,
  photos,
  kind,
  publication,
}) {
  return hash([
    s._id,
    s.customerId,
    s.atmId,
    s.updatedAt,
    s.status,
    s.completedAt,
    s.isDeleted,
    s.title,
    s.workType,
    s.acSubType,
    s.visitDate,
    s.gpsValidated,
    s.checklistCompleted,
    s.checklist,
    s.beforePhotos,
    s.afterPhotos,
    s.photos,
    s.recurringMaintenance,
    cost?._id,
    cost?.draftRevision,
    cost?.updatedAt,
    cleaning?._id,
    cleaning?.revision,
    cleaning?.validityStatus,
    cleaning?.updatedAt,
    photos.map(
      (p) =>
        (p.isExpired &&
          p.retentionExpired &&
          aged(kind, p, p.expiredAt) &&
          publication?.review?.assetVersions?.[String(p._id)]) || [
          p._id,
          p.photoType,
          p.publicId,
          p.url,
          p.assetVersion,
          p.assetId,
          p.isExpired,
          p.updatedAt,
        ],
    ),
  ]);
}
export function describe(context) {
  const { source: s, kind, publication: p, owner, atm, photos, cost } = context;
  const problem = eligibility(context);
  const token = sourceVersion(context);
  const valid = !problem && p?.review?.sourceVersion === token;
  const state =
    p?.state === "REVOKED"
      ? "REVOKED"
      : problem || (p && !valid)
        ? "REVIEW_REQUIRED"
        : (p?.state ?? (kind === "audit" ? "UNPUBLISHED" : "BILLING_REQUIRED"));
  return {
    id: s._id,
    kind,
    reference: s.jobNumber || s.jobId || s.amcId,
    recurring: Boolean(s.recurringMaintenance),
    title: s.title || "Audit",
    customer: owner?.customerName,
    target: atm?.clientAtmId || atm?.atmId,
    location: atm?.locationName,
    completedAt: s.completedAt,
    state,
    problem,
    revision: p?.revision ?? 0,
    sourceVersion: token,
    billRevision: cost?.draftRevision,
    publishedAt: p?.publishedAt,
    publisher: p?.publisher,
    reason: p?.revocationReason,
    evidence: photos.map((p) => ({
      id: p._id,
      type: p.photoType || "Audit",
      url: internalPhotoView(p, kind).thumbnailUrl || p.url,
      unavailable: p.isExpired || aged(kind, p),
      protected: Boolean(protectedVersion(p)),
    })),
    review: p?.review,
    canRevoke: p?.state === "PUBLISHED",
  };
}
export async function contexts(kind, sources, session = null, known) {
  if (!sources.length) return [];
  const ids = sources.map((s) => s._id);
  const find = (model, filter, fields) =>
    model.find(filter, fields).session(session).lean();
  const pubs = index(
    known ?? (await find(Publication, { kind, sourceId: { $in: ids } })),
    "sourceId",
  );
  const owners = index(
    await find(
      Customer,
      {
        _id: { $in: sources.map((s) => s.customerId).filter(Boolean) },
        isActive: true,
        isDeleted: false,
      },
      "customerName userId",
    ),
  );
  const atms = index(
    await find(
      ATM,
      { _id: { $in: sources.map((s) => s.atmId).filter(Boolean) } },
      "atmId clientAtmId locationName address",
    ),
  );
  const costs = index(
    kind === "service"
      ? await find(
          Cost,
          { jobId: { $in: ids } },
          "jobId draftRevision updatedAt",
        )
      : [],
    "jobId",
  );
  const records = index(
    kind === "service"
      ? await find(
          Cleaning,
          { recurringJobId: { $in: ids } },
          "recurringJobId recurringPlanId occurrenceKey atmId cleaningDate validityStatus revision updatedAt",
        )
      : [],
    "recurringJobId",
  );
  const relation = kind === "audit" ? "amcId" : "jobId";
  const assets = await find(
    kind === "audit" ? AuditPhoto : JobPhoto,
    { [relation]: { $in: ids } },
    relation +
      " uploadedAt expiredAt retentionExpired atmId photoType publicId url isExpired updatedAt storageProvider deliveryType resourceType assetId assetVersion format",
  );
  const grouped = new Map();
  for (const a of assets) {
    const k = String(a[relation]);
    if (!grouped.has(k)) grouped.set(k, []);
    grouped.get(k).push(a);
  }
  return sources.map((source) => {
    const id = String(source._id);
    const photos = (grouped.get(id) ?? [])
      .filter(
        (a) =>
          same(a.atmId, source.atmId) &&
          (a.url ||
            (a.isExpired &&
              a.retentionExpired &&
              aged(kind, a, a.expiredAt))) &&
          (kind === "audit"
            ? source.photos
            : ["before", "after"].includes(a.photoType)
              ? source[a.photoType + "Photos"]
              : []
          )?.some((i) => same(i, a._id)),
      )
      .sort((a, b) => String(a._id).localeCompare(String(b._id)));
    return {
      kind,
      source,
      photos,
      publication: pubs.get(id),
      owner: owners.get(String(source.customerId)),
      atm: atms.get(String(source.atmId)),
      cost: costs.get(id),
      cleaning: records.get(id),
    };
  });
}
export async function load(kind, id, session = null) {
  const source = await models[kind].findById(id).session(session).lean();
  if (!source) throw missing();
  return (await contexts(kind, [source], session))[0];
}
// Allowlist at both snapshot creation and read time. Never spread operational documents.
export function customerView(kind, r) {
  const a = r.atmId,
    b = r.bill;
  const common = {
    createdAt: r.createdAt,
    _id: r._id,
    atmId: {
      _id: a._id,
      atmId: a.atmId,
      clientAtmId: a.clientAtmId,
      locationName: a.locationName,
      address: a.address,
    },
    completedAt: r.completedAt,
    status: "Completed",
    description: r.description,
  };
  if (kind === "audit")
    return {
      ...common,
      amcId: r.amcId,
      month: r.month,
      year: r.year,
      visitDate: r.visitDate,
      checklistCompleted: true,
      checklist: r.checklist.map((i) => ({
        item: i.item,
        response: i.response,
      })),
    };
  return {
    ...common,
    jobId: r.jobId,
    jobNumber: r.jobNumber,
    title: r.title,
    workType: r.workType,
    acSubType: r.acSubType,
    cleaningDate: r.cleaningDate,
    noBill: r.noBill === true,
    ...(b
      ? {
          bill: {
            invoice: b.invoice,
            gstPercent: b.gstPercent,
            gstAmount: b.gstAmount,
            total: b.total,
          },
        }
      : {}),
  };
}
export function visible(context, customerId) {
  const p = context.publication;
  if (
    !p ||
    p.state !== "PUBLISHED" ||
    !p.publishedRevision ||
    p.publishedRevision !== p.revision ||
    !p.publishedBy ||
    !p.publishedAt ||
    !same(p.customerId, customerId) ||
    p.kind !== context.kind ||
    !same(p.sourceId, context.source._id) ||
    eligibility(context) ||
    p.review?.sourceVersion !== sourceVersion(context)
  )
    return false;
  const r = p.review.snapshot;
  if (
    !r?.completedAt ||
    !r.description ||
    !same(r?._id, p.sourceId) ||
    !same(r?.atmId?._id, p.atmId) ||
    !p.review.reviewedBy ||
    !p.review.reviewedAt
  )
    return false;
  return (
    context.kind === "audit" ||
    (r.noBill === true
      ? Boolean(p.review.reason) && !r.bill
      : bill.safeParse(r.bill).success)
  );
}
export async function published(customerId, kind, id) {
  if (id !== undefined && !idSchema.safeParse(id).success) throw missing();
  const pubs = await Publication.find({
    customerId,
    kind,
    state: "PUBLISHED",
    ...(id ? { sourceId: id } : {}),
  })
    .sort({ publishedAt: -1, _id: -1 })
    .lean();
  if (!pubs.length) return [];
  const sources = await models[kind]
    .find(
      {
        _id: { $in: pubs.map((p) => p.sourceId) },
        customerId,
        isDeleted: false,
      },
      sourceFields,
    )
    .lean();
  const rows = await contexts(kind, sources, null, pubs);
  return rows
    .filter((r) => visible(r, customerId))
    .sort(
      (a, b) =>
        b.publication.publishedAt - a.publication.publishedAt ||
        String(b.source._id).localeCompare(String(a.source._id)),
    )
    .map((r) => ({
      data: customerView(kind, r.publication.review.snapshot),
      key: r.publication._id + ":" + r.publication.revision,
    }));
}
export function transition(context, command, actor, now) {
  const {
    kind,
    source: s,
    publication: p,
    atm,
    photos,
    cost,
    cleaning,
  } = context;
  const info = describe(context);
  if (!["admin", "superAdmin"].includes(actor.userType))
    throw new ApiError(403, "Administrator required");
  if (
    command.revision !== info.revision ||
    command.sourceVersion !== info.sourceVersion
  )
    throw conflict();
  const revision = info.revision + 1;
  const next = { state: "READY", revision };
  if (command.action === "revoke") {
    if (!info.canRevoke) throw conflict();
    return {
      ...next,
      state: "REVOKED",
      revokedAt: now,
      revokedBy: actor._id,
      revocationReason: command.reason,
    };
  }
  if (info.problem) throw new ApiError(409, info.problem);
  if (info.state === "PUBLISHED") throw conflict();
  if (command.action === "publish") {
    if (
      info.state !== "READY" ||
      !visible(
        {
          ...context,
          publication: {
            ...p,
            state: "PUBLISHED",
            revision,
            publishedRevision: revision,
            publishedBy: actor._id,
            publishedAt: now,
          },
        },
        s.customerId,
      )
    )
      throw conflict();
    return {
      ...next,
      state: "PUBLISHED",
      publishedRevision: revision,
      publishedAt: now,
      publishedBy: actor._id,
      publisher:
        [actor.firstName, actor.lastName].filter(Boolean).join(" ") ||
        String(actor._id),
    };
  }
  if (kind === "audit" && (command.bill || command.action === "no-bill"))
    throw new ApiError(400, "Billing is for services only");
  if (kind === "service" && command.action === "review" && !command.bill)
    throw new ApiError(400, "Review the customer bill before publishing.");
  const selected = new Set(command.selectedEvidence);
  if (
    selected.size !== command.selectedEvidence.length ||
    photos.filter(
      (a) => !a.isExpired && !aged(kind, a) && selected.has(String(a._id)),
    ).length !== selected.size
  )
    throw new ApiError(400, "Invalid evidence selection");
  const snapshot = customerView(kind, {
    ...s,
    atmId: atm,
    description: command.description,
    bill: command.bill,
    noBill: command.action === "no-bill",
    cleaningDate: cleaning?.cleaningDate,
  });
  return {
    ...next,
    review: {
      snapshot,
      sourceVersion: info.sourceVersion,
      reviewedBy: actor._id,
      reviewedAt: now,
      reason: command.reason,
      selectedEvidence: [...selected],
      assetVersions: Object.fromEntries(
        photos.map((p) => [
          String(p._id),
          p.isExpired
            ? context.publication?.review?.assetVersions?.[String(p._id)]
            : [
                p._id,
                p.photoType,
                p.publicId,
                p.url,
                p.assetVersion,
                p.assetId,
                p.isExpired,
                p.updatedAt,
              ],
        ]),
      ),
      billRevision: cost?.draftRevision,
      cleaningRevision: cleaning?.revision,
    },
  };
}
// A transaction writes a temporary lock on each reviewed document. Competing writes
// force a retry with fresh versions. No source timestamps or history are changed.
async function lock(model, doc, session) {
  if (!doc) return;
  const filter = { _id: doc._id };
  const result = await model.collection.updateOne(
    { ...filter, _customerReviewLock: { $exists: false } },
    { $set: { _customerReviewLock: true } },
    { session },
  );
  if (!result.matchedCount) throw conflict();
  await model.collection.updateOne(
    filter,
    { $unset: { _customerReviewLock: 1 } },
    { session },
  );
}
export async function change(kind, id, input, actor) {
  const command = parse(commands, input);
  let result;
  try {
    result = await transaction(async (session) => {
      const ctx = await load(kind, id, session);
      const { source, owner, publication: p } = ctx;
      const now = new Date();
      const next = transition(ctx, command, actor, now);
      const publicationId = key(kind, id);
      if (command.action !== "revoke") {
        await lock(models[kind], source, session);
        await lock(Cost, ctx.cost, session);
        await lock(Cleaning, ctx.cleaning, session);
        await lock(Customer, owner, session);
        await lock(ATM, ctx.atm, session);
        for (const a of ctx.photos)
          await lock(kind === "audit" ? AuditPhoto : JobPhoto, a, session);
      }
      if (!p)
        await Publication.create(
          [
            {
              _id: publicationId,
              kind,
              sourceId: id,
              atmId: source.atmId,
              customerId: source.customerId,
              ...next,
            },
          ],
          { session },
        );
      else if (
        !(
          await Publication.updateOne(
            { _id: p._id, revision: p.revision },
            { $set: next },
            { session, runValidators: true },
          )
        ).matchedCount
      )
        throw conflict();
      const eventId = publicationId + ":" + next.revision;
      await Revision.create(
        [
          {
            _id: eventId,
            publicationId,
            revision: next.revision,
            customerId: p?.customerId ?? source.customerId,
            atmId: p?.atmId ?? source.atmId,
            actor: actor._id,
            at: now,
            action: command.action,
            review: next.review ?? p.review,
            reason: command.reason,
          },
        ],
        { session },
      );
      const recipient =
        command.action === "revoke"
          ? await Customer.findById(p.customerId).session(session).lean()
          : owner;
      if (command.action === "publish") {
        if (
          !(await User.exists({
            _id: recipient.userId,
            status: "active",
            userType: "customer",
          }).session(session))
        )
          throw new ApiError(409, "Customer account unavailable");
        const titles =
          kind === "audit"
            ? ["Audit Completed"]
            : [
                "Service Completed",
                ...(p.review.snapshot.bill ? ["Bill Available"] : []),
              ];
        await persistNotificationsInTransaction({
          session,
          notifications: titles.map((title) => ({
            userId: recipient.userId,
            type: "system",
            title,
            message: "Open your customer portal to view this record.",
            data: {
              publicationKey: eventId,
              billAvailable: title === "Bill Available",
              [kind === "audit" ? "amcId" : "jobId"]: id,
            },
            dedupeKey: eventId + ":" + title,
          })),
        });
      }
      return {
        userId: recipient?.userId,
        send: command.action === "publish" || command.action === "revoke",
      };
    });
  } catch (error) {
    if (error.code === 11000) throw conflict();
    throw error;
  }
  // Invalidation carries no details. REST reauthorizes notification contents on delivery.
  if (result.send && result.userId)
    emitToUser(result.userId, "customer:refresh", {});
}
