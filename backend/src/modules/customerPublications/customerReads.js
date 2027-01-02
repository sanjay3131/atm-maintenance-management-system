import { z } from "zod";
import PDFDocument from "pdfkit";
import ApiResponse from "../../utils/ApiResponse.js";
import { getActiveCustomerForUser } from "../customers/customerAccess.js";
import { published, missing, parse } from "./publication.service.js";

export async function access(req, res, kind, id) {
  res.set?.("Cache-Control", "private, no-store");
  const customer = await getActiveCustomerForUser(req.user);
  return (await published(customer._id, kind, id)).map((r) => r.data);
}
export function pageOf(rows, query, kind) {
  parse(
    z.enum(["APPROVED", "CLOSED", "VERIFIED", "COMPLETED"]).optional(),
    query.status,
  );
  const { page, limit, search, atmId, workType, branchId, targetType } = parse(
    z.object({
      page: z.coerce.number().int().positive().default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      search: z.string().trim().max(150).default(""),
      atmId: z.string().optional(),
      workType: z.string().optional(),
      branchId: z.string().optional(),
      targetType: z.string().optional(),
    }),
    query,
  );
  const filtered = rows.filter(
    (r) =>
      !branchId &&
      targetType !== "BRANCH" &&
      (!atmId || String(r.atmId._id) === atmId) &&
      (!workType || r.workType === workType) &&
      [
        r.title,
        r.amcId,
        r.jobNumber,
        r.jobId,
        r.atmId.locationName,
        r.atmId.clientAtmId,
        r.atmId.atmId,
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  return {
    [kind === "audit" ? "amcs" : "jobs"]: filtered.slice(
      (page - 1) * limit,
      page * limit,
    ),
    pagination: {
      page,
      limit,
      total: filtered.length,
      totalPages: Math.ceil(filtered.length / limit),
    },
  };
}
export async function read(req, res, kind, view = "detail") {
  const id = req.params?.jobId ?? req.params?.amcId ?? req.params?.id;
  if (view !== "list" && !id) throw missing();
  const rows = await access(req, res, kind, view === "list" ? undefined : id);
  const first = rows[0];
  if (view !== "list" && !first) throw missing();
  let data = first;
  if (view === "list")
    data = pageOf(rows, req.validatedQuery ?? req.query, kind);
  if (view === "history")
    data = [
      {
        _id: first._id,
        action: "Service Completed",
        performedAt: first.completedAt,
      },
    ];
  // Existing Cloudinary upload assets are not authenticated delivery assets. Fail closed.
  if (view === "photos") data = { photos: [] };
  if (view === "grouped") data = { beforePhotos: [], afterPhotos: [] };
  if (view === "pdf") {
    const pdf = new PDFDocument({ margin: 50 });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'attachment; filename="audit.pdf"');
    pdf.pipe(res);
    pdf.fontSize(18).text("Audit Completed").moveDown().fontSize(11);
    pdf
      .text(first.amcId)
      .text(
        [
          first.atmId.clientAtmId || first.atmId.atmId,
          first.atmId.locationName,
        ].join(" · "),
      )
      .text(
        new Date(first.completedAt).toLocaleDateString("en-IN", {
          timeZone: "Asia/Kolkata",
        }),
      )
      .text(first.description)
      .moveDown();
    for (const item of first.checklist)
      pdf.text(item.item + " - " + item.response);
    pdf.end();
    return;
  }
  return res.status(200).json(new ApiResponse(200, data, "Records retrieved"));
}
