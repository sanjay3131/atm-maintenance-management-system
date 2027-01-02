import { Router } from "express";
import { z } from "zod";
import { verifyAccessToken } from "../../middlewares/auth.middleware.js";
import { authorizeRoles } from "../../middlewares/role.middleware.js";
import ApiResponse from "../../utils/ApiResponse.js";
import { Revision, Publication } from "./publication.model.js";
import {
  models,
  sourceFields,
  contexts,
  load,
  describe,
  change,
  parse,
  idSchema,
} from "./publication.service.js";
const router = Router();
router.use(
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  },
);
const params = z.object({ kind: z.enum(["service", "audit"]), id: idSchema });
router.get("/", async (req, res) => {
  const { category, state, page, search } = parse(
    z.object({
      category: z.enum(["service", "audit", "cleaning", "all"]).default("all"),
      state: z
        .enum([
          "all",
          "waiting",
          "BILLING_REQUIRED",
          "UNPUBLISHED",
          "READY",
          "PUBLISHED",
          "REVOKED",
          "REVIEW_REQUIRED",
        ])
        .default("waiting"),
      page: z.coerce.number().int().positive().default(1),
      search: z.string().trim().max(100).default(""),
    }),
    req.query,
  );
  const records = [];
  for (const kind of ["service", "audit"]) {
    if (
      category !== "all" &&
      kind !== (category === "cleaning" ? "service" : category)
    )
      continue;
    const tracked = await Publication.distinct("sourceId", { kind });
    const sources = await models[kind]
      .find(
        {
          $or: [
            { _id: { $in: tracked } },
            {
              isDeleted: false,
              status:
                kind === "audit"
                  ? "COMPLETED"
                  : { $in: ["COMPLETED", "VERIFIED", "APPROVED", "CLOSED"] },
              targetType: { $ne: "BRANCH" },
            },
          ],
        },
        sourceFields,
      )
      .lean();
    for (const row of await contexts(kind, sources)) {
      const d = describe(row);
      if (
        (category === "cleaning" && !d.recurring) ||
        (category === "service" && d.recurring)
      )
        continue;
      if (
        state === "waiting"
          ? d.state === "PUBLISHED"
          : state !== "all" && d.state !== state
      )
        continue;
      if (
        ![d.customer, d.reference, d.target, d.title]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase())
      )
        continue;
      records.push({
        id: d.id,
        kind,
        reference: d.reference,
        customer: d.customer,
        target: d.target,
        state: d.state,
        problem: d.problem,
        completedAt: d.completedAt,
        recurring: d.recurring,
      });
    }
  }
  records.sort(
    (a, b) =>
      Number(b.completedAt) - Number(a.completedAt) ||
      String(b.id).localeCompare(String(a.id)),
  );
  res.json(
    new ApiResponse(200, {
      rows: records.slice((page - 1) * 25, page * 25),
      total: records.length,
    }),
  );
});
router.get("/:kind/:id", async (req, res) => {
  const { kind, id } = parse(params, req.params);
  res.json(new ApiResponse(200, describe(await load(kind, id))));
});
router.get("/:kind/:id/history", async (req, res) => {
  const { kind, id } = parse(params, req.params);
  res.json(
    new ApiResponse(
      200,
      await Revision.find({ publicationId: kind + ":" + id })
        .sort({ revision: -1 })
        .lean(),
    ),
  );
});
router.post("/:kind/:id", async (req, res) => {
  const { kind, id } = parse(params, req.params);
  await change(kind, id, req.body, req.user);
  res.sendStatus(204);
});
export default router;
