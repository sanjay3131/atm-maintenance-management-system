import { z } from "zod";

const natureOfWorkSchema = z
  .string()
  .trim()
  .min(5, "Nature of Work must be at least 5 characters")
  .max(2000, "Nature of Work must not exceed 2000 characters");

const optionalContactField = (max, label) =>
  z
    .string()
    .trim()
    .max(max, `${label} must not exceed ${max} characters`)
    .optional();

export const createComplaintSchema = z
  .object({
    title: z
      .string()
      .min(3, "Title must be at least 3 characters")
      .max(200, "Title must not exceed 200 characters"),
    natureOfWork: natureOfWorkSchema.optional(),
    description: natureOfWorkSchema.optional(),
    targetType: z.enum(["ATM", "BRANCH"]).optional(),
    atmId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid ATM ID").optional(),
    branchId: z
      .string()
      .regex(/^[0-9a-fA-F]{24}$/, "Invalid Branch ID")
      .optional(),
    branchSnapshot: z.never().optional(),
    customerId: z
      .string()
      .regex(/^[0-9a-fA-F]{24}$/, "Invalid customer ID")
      .optional()
      .nullable(),
    reportedBy: z
      .string()
      .min(1, "Reported by is required")
      .max(100, "Reported by must not exceed 100 characters"),
    complaintRaisingPersonPhone: optionalContactField(
      50,
      "Complaint raising person phone",
    ),
    whoToBill: optionalContactField(200, "Who to Bill"),
    followUpContactNumber: optionalContactField(50, "Follow-up contact number"),
    address: optionalContactField(1000, "Address"),
    reportedVia: z
      .enum(["phone", "email", "whatsapp", "in_person", "other"])
      .default("phone"),
    priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
  })
  .superRefine((complaint, context) => {
    if (!complaint.natureOfWork && !complaint.description) {
      context.addIssue({
        code: "custom",
        path: ["natureOfWork"],
        message: "Nature of Work is required",
      });
    }

    if (
      complaint.natureOfWork !== undefined &&
      complaint.description !== undefined &&
      complaint.natureOfWork !== complaint.description
    ) {
      context.addIssue({
        code: "custom",
        path: ["description"],
        message: "Nature of Work and Description must match",
      });
    }

    const targetType =
      complaint.targetType ?? (complaint.atmId ? "ATM" : undefined);
    if (targetType === "ATM") {
      if (!complaint.atmId) {
        context.addIssue({
          code: "custom",
          path: ["atmId"],
          message: "ATM ID is required for an ATM complaint",
        });
      }
      if (complaint.branchId) {
        context.addIssue({
          code: "custom",
          path: ["branchId"],
          message: "ATM complaints cannot include a Branch ID",
        });
      }
    } else if (targetType === "BRANCH") {
      if (!complaint.branchId) {
        context.addIssue({
          code: "custom",
          path: ["branchId"],
          message: "Branch ID is required for a Branch complaint",
        });
      }
      if (complaint.atmId) {
        context.addIssue({
          code: "custom",
          path: ["atmId"],
          message: "Branch complaints cannot include an ATM ID",
        });
      }
    } else {
      context.addIssue({
        code: "custom",
        path: ["targetType"],
        message: "Select an ATM or Branch target",
      });
    }
  });

export const updateComplaintSchema = z
  .object({
    title: z
      .string()
      .min(3, "Title must be at least 3 characters")
      .max(200, "Title must not exceed 200 characters")
      .optional(),
    description: natureOfWorkSchema.optional(),
    natureOfWork: natureOfWorkSchema.optional(),
    status: z
      .enum([
        "OPEN",
        "ASSIGNED",
        "IN_PROGRESS",
        "RESOLVED",
        "CLOSED",
        "CANCELLED",
      ])
      .optional(),
    reportedBy: z.string().min(1, "Reported by is required").max(100).optional(),
    complaintRaisingPersonPhone: optionalContactField(
      50,
      "Complaint raising person phone",
    ),
    whoToBill: optionalContactField(200, "Who to Bill"),
    followUpContactNumber: optionalContactField(50, "Follow-up contact number"),
    address: optionalContactField(1000, "Address"),
    reportedVia: z
      .enum(["phone", "email", "whatsapp", "in_person", "other"])
      .optional(),
    priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
    resolutionNotes: z.string().max(2000).optional(),
    closureReason: z.string().max(1000).optional(),
  })
  .superRefine((complaint, context) => {
    if (
      complaint.natureOfWork !== undefined &&
      complaint.description !== undefined &&
      complaint.natureOfWork !== complaint.description
    ) {
      context.addIssue({
        code: "custom",
        path: ["description"],
        message: "Nature of Work and Description must match",
      });
    }
  });

export const linkJobSchema = z.object({
  jobId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid Job ID"),
});
