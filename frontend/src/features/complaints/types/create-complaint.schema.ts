import { z } from "zod";

const objectIdPattern = /^[0-9a-fA-F]{24}$/;

export const createComplaintSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, "Title must be at least 3 characters")
    .max(200, "Title must not exceed 200 characters"),
  natureOfWork: z
    .string()
    .trim()
    .min(5, "Nature of Work must be at least 5 characters")
    .max(2000, "Nature of Work must not exceed 2000 characters"),
  targetType: z.enum(["ATM", "BRANCH"]),
  atmId: z
    .string()
    .optional()
    .refine((value) => !value || objectIdPattern.test(value), {
      message: "Select a valid ATM",
    }),
  branchId: z
    .string()
    .optional()
    .refine((value) => !value || objectIdPattern.test(value), {
      message: "Select a valid Branch",
    }),
  customerId: z
    .string()
    .optional()
    .refine((value) => !value || objectIdPattern.test(value), {
      message: "Select a valid customer",
    }),
  complaintRaisingPersonPhone: z.string().trim().max(50).optional(),
  whoToBill: z.string().trim().max(200).optional(),
  followUpContactNumber: z.string().trim().max(50).optional(),
  address: z.string().trim().max(1000).optional(),
  reportedBy: z
    .string()
    .trim()
    .min(1, "Reported by is required")
    .max(100, "Reported by must not exceed 100 characters"),
  reportedVia: z.enum(["phone", "email", "whatsapp", "in_person", "other"]),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
}).superRefine((complaint, context) => {
  if (complaint.targetType === "ATM") {
    if (!complaint.atmId) {
      context.addIssue({
        code: "custom",
        path: ["atmId"],
        message: "Select a valid ATM",
      });
    }
    if (complaint.branchId) {
      context.addIssue({
        code: "custom",
        path: ["branchId"],
        message: "Branch ID is only available for Branch complaints",
      });
    }
  } else {
    if (!complaint.branchId) {
      context.addIssue({
        code: "custom",
        path: ["branchId"],
        message: "Select a valid Branch",
      });
    }
    if (complaint.atmId) {
      context.addIssue({
        code: "custom",
        path: ["atmId"],
        message: "ATM ID is only available for ATM complaints",
      });
    }
    if (complaint.customerId) {
      context.addIssue({
        code: "custom",
        path: ["customerId"],
        message: "Customer is only available for ATM complaints",
      });
    }
  }
});

export type CreateComplaintFormValues = z.infer<typeof createComplaintSchema>;
