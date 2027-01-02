import { Router } from "express";
import { verifyAccessToken } from "../../middlewares/auth.middleware.js";
import { authorizeRoles } from "../../middlewares/role.middleware.js";
import { getActiveCustomerForUser } from "../customers/customerAccess.js";
import { load, visible, idSchema, missing } from "./publication.service.js";
import { aged, protectedVersion, imageBytes } from "./evidenceStorage.js";
const router = Router();
router.use(
  (req, res, next) => {
    res.set({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    next();
  },
  verifyAccessToken,
  authorizeRoles("customer"),
);
async function resolve(req) {
  const { kind, id } = req.params;
  if (!["service", "audit"].includes(kind) || !idSchema.safeParse(id).success)
    throw missing();
  const customer = await getActiveCustomerForUser(req.user);
  const ctx = await load(kind, id);
  if (!visible(ctx, customer._id)) throw missing();
  return ctx;
}
function reviewed(ctx) {
  if (!ctx.publication.review.assetVersions) return [];
  return ctx.photos.filter((p) =>
    ctx.publication.review.selectedEvidence.some(
      (id) => String(id) === String(p._id),
    ),
  );
}
router.get("/:kind/:id", async (req, res) => {
  const ctx = await resolve(req);
  res.json({
    revision: ctx.publication.revision,
    photos: reviewed(ctx).map((p) => ({
      id: p._id,
      type: p.photoType || "Audit",
      available: !!protectedVersion(p) && !p.isExpired && !aged(ctx.kind, p),
    })),
  });
});
router.get("/:kind/:id/:revision/:photo/:variant", async (req, res) => {
  const current = async () => {
    if (!["thumbnail", "preview"].includes(req.params.variant)) throw missing();
    const ctx = await resolve(req);
    const p = reviewed(ctx).find((p) => String(p._id) === req.params.photo);
    if (
      String(ctx.publication.revision) !== req.params.revision ||
      !p ||
      p.isExpired ||
      aged(ctx.kind, p) ||
      !protectedVersion(p)
    )
      throw missing();
    return p;
  };
  const photo = await current();
  let bytes;
  try {
    bytes = await imageBytes(photo, req.params.variant);
  } catch {
    throw missing();
  }
  await current();
  res.type("image/jpeg").send(bytes);
});
export default router;
