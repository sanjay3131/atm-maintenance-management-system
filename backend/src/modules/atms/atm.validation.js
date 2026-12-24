import { z } from "zod";
import asyncHandler from "../../utils/asyncHandler.js";
import ApiError from "../../utils/ApiError.js";

const objectIdSchema = z
  .string()
  .trim()
  .regex(/^[a-fA-F0-9]{24}$/, "Invalid MongoDB ObjectId");

const uniqueObjectIds = (ids) => [
  ...new Map(
    ids.map((id) => [id.toLowerCase(), id.toLowerCase()]),
  ).values(),
];

export const listATMsQuerySchema = z
  .object({
    bankId: objectIdSchema.optional(),
    regionId: objectIdSchema.optional(),
    districtId: objectIdSchema.optional(),
    assignmentStatus: z.enum(["all", "assigned", "unassigned"]).optional(),
    employeeId: objectIdSchema.optional(),
    search: z.string().trim().max(200).optional(),
    status: z
      .enum(["ACTIVE", "INACTIVE", "UNDER_MAINTENANCE", "REMOVED"])
      .optional(),
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict()
  .superRefine(({ page, limit }, context) => {
    if (!Number.isSafeInteger(((page ?? 1) - 1) * (limit ?? 10))) {
      context.addIssue({
        code: "custom",
        path: ["page"],
        message: "Page offset is outside the supported range",
      });
    }
  });

export const createAtmSchema = z.object({
  clientAtmId: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, "Client ATM ID is required"),
  bankId: objectIdSchema,
  customerId: z.string().trim().min(1, "Customer ID is required"),
  districtId: objectIdSchema,
  regionId: objectIdSchema,
  locationName: z.string().trim().min(1, "Location name is required"),
  city: z.string().trim().min(1, "City is required"),
  address: z.string().trim().min(1, "Address is required"),
  installationType: z.enum(["ONSITE", "OFFSITE"], {
    errorMap: () => ({
      message: "Installation type must be either ONSITE or OFFSITE",
    }),
  }),

  location: z
    .object({
      type: z.literal("Point"),
      coordinates: z
        .array(z.number())
        .length(
          2,
          "Coordinates must be an array of two numbers [longitude, latitude]",
        ),
    })
    .optional(),
  status: z
    .enum(["ACTIVE", "INACTIVE", "UNDER_MAINTENANCE", "REMOVED"], {
      errorMap: () => ({ message: "Status must be either ACTIVE or INACTIVE" }),
    })
    .optional(),

  assignedEmployeeId: z.array(objectIdSchema).transform(uniqueObjectIds).optional(),
});
// update atm schema
export const updateAtmSchema = z.object({
  clientAtmId: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, "Client ATM ID cannot be empty")
    .optional(),
  bankId: objectIdSchema.optional(),
  customerId: z.string().trim().min(1, "Customer ID is required").optional(),
  districtId: objectIdSchema.optional(),
  regionId: objectIdSchema.optional(),
  locationName: z
    .string()
    .trim()
    .min(1, "Location name is required")
    .optional(),
  city: z.string().trim().min(1, "City cannot be empty").optional(),
  address: z.string().trim().min(1, "Address is required").optional(),
  installationType: z
    .enum(["ONSITE", "OFFSITE"], {
      errorMap: () => ({
        message: "Installation type must be either ONSITE or OFFSITE",
      }),
    })
    .optional(),
  location: z
    .object({
      type: z.literal("Point"),
      coordinates: z
        .array(z.number())
        .length(
          2,
          "Coordinates must be an array of two numbers [longitude, latitude]",
        ),
    })
    .optional(),
  status: z
    .enum(["ACTIVE", "INACTIVE", "UNDER_MAINTENANCE", "REMOVED"], {
      errorMap: () => ({ message: "Status must be either ACTIVE or INACTIVE" }),
    })
    .optional(),
  assignedEmployeeId: z.array(objectIdSchema).transform(uniqueObjectIds).optional(),
});

export const assignATMEmployeeSchema = z.object({
  employeeId: objectIdSchema.nullable(),
});

export const setATMAMCResponsibleEmployeeSchema = z.object({
  employeeId: objectIdSchema.nullable(),
});

export const submitATMLocationRequestSchema = z.object({
  targetType: z.enum(["ATM", "BRANCH"]).optional(),
  atmId: objectIdSchema.optional(),
  branchId: objectIdSchema.optional(),
  jobId: objectIdSchema.optional(),
  locationTaskId: objectIdSchema.optional(),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  accuracy: z.number().finite().min(0).max(50).optional(),
  capturedAt: z.string().datetime().optional(),
  inputSource: z.enum(["GPS", "MANUAL"]),
  amcId: objectIdSchema.optional(),
}).superRefine((request, context) => {
  const targetType = request.targetType ?? (request.branchId ? "BRANCH" : "ATM");
  const hasATM = Boolean(request.atmId);
  const hasBranch = Boolean(request.branchId);
  if (hasATM === hasBranch) {
    context.addIssue({
      code: "custom",
      path: ["atmId"],
      message: "Exactly one ATM or Branch reference is required",
    });
  }
  if (
    (targetType === "ATM" && (!hasATM || hasBranch || request.jobId)) ||
    (targetType === "BRANCH" && (!hasBranch || hasATM || request.amcId))
  ) {
    context.addIssue({
      code: "custom",
      path: ["targetType"],
      message: "Target type and location request references do not match",
    });
  }
  if (request.inputSource === "GPS" && request.accuracy === undefined) {
    context.addIssue({
      code: "custom",
      path: ["accuracy"],
      message: "GPS submissions require accuracy metadata",
    });
  }
  if (request.locationTaskId && request.amcId) {
    context.addIssue({
      code: "custom",
      path: ["amcId"],
      message: "Location-task submissions cannot be linked to an AMC",
    });
  }
  if (request.jobId && (request.locationTaskId || request.amcId || targetType !== "BRANCH")) {
    context.addIssue({
      code: "custom",
      path: ["jobId"],
      message: "Job requests must be Branch-only and cannot link a task or AMC",
    });
  }
  if (request.jobId && (!request.capturedAt || request.inputSource !== "GPS")) {
    context.addIssue({
      code: "custom",
      path: ["capturedAt"],
      message: "Branch Job requests require a fresh GPS capture timestamp",
    });
  }
});

export const atmLocationRequestParamsSchema = z.object({
  requestId: objectIdSchema,
});

export const atmLocationRequestListQuerySchema = z.object({
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
  targetType: z.enum(["ATM", "BRANCH"]).optional(),
  atmId: objectIdSchema.optional(),
  branchId: objectIdSchema.optional(),
  jobId: objectIdSchema.optional(),
  bankId: objectIdSchema.optional(),
  search: z.string().trim().max(200).optional(),
  districtId: objectIdSchema.optional(),
  regionId: objectIdSchema.optional(),
  employeeId: objectIdSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const atmIdParamsSchema = z.object({
  id: objectIdSchema,
});

export const locationTaskIdParamsSchema = z.object({
  taskId: objectIdSchema,
});

export const createATMLocationTasksSchema = z.object({
  tasks: z
    .array(
      z.object({
        targetType: z.enum(["ATM", "BRANCH"]).optional(),
        atmId: objectIdSchema.optional(),
        branchId: objectIdSchema.optional(),
        employeeId: objectIdSchema,
        taskType: z.enum(["INITIAL_COLLECTION", "LOCATION_CORRECTION"]),
        correctionReason: z.string().trim().min(1).max(1000).optional(),
        assignmentReason: z.string().trim().max(1000).optional(),
      }).superRefine((task, context) => {
        const targetType = task.targetType ?? (task.branchId ? "BRANCH" : "ATM");
        const hasATM = Boolean(task.atmId);
        const hasBranch = Boolean(task.branchId);
        if (
          hasATM === hasBranch ||
          (targetType === "ATM" && (!hasATM || hasBranch)) ||
          (targetType === "BRANCH" && (!hasBranch || hasATM))
        ) {
          context.addIssue({
            code: "custom",
            path: ["targetType"],
            message: "Exactly one matching ATM or Branch reference is required",
          });
        }
      }),
    )
    .min(1)
    .max(100),
});

export const listATMLocationTasksQuerySchema = z.object({
  status: z
    .enum([
      "ASSIGNED",
      "IN_PROGRESS",
      "ON_HOLD",
      "PENDING_REVIEW",
      "REJECTED",
      "COMPLETED",
      "CANCELLED",
    ])
    .optional(),
  taskType: z.enum(["INITIAL_COLLECTION", "LOCATION_CORRECTION"]).optional(),
  targetType: z.enum(["ATM", "BRANCH"]).optional(),
  atmId: objectIdSchema.optional(),
  branchId: objectIdSchema.optional(),
  assignedEmployeeId: objectIdSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const reassignATMLocationTaskSchema = z.object({
  employeeId: objectIdSchema,
  reason: z.string().trim().min(1).max(1000).optional(),
});

export const reopenATMLocationTaskSchema = z.object({
  employeeId: objectIdSchema,
  reason: z.string().trim().min(1).max(1000),
});

export const cancelATMLocationTaskSchema = z.object({
  reason: z.string().trim().min(1).max(1000),
});

export const rejectATMLocationRequestSchema = z.object({
  reason: z.string().trim().min(1, "Rejection reason is required").max(1000),
});

export const validateRequest = (schema) => {
  return asyncHandler(async (req, res, next) => {
    const result = schema.safeParse(req.body);

    if (!result.success) {
      const errors = result.error.issues.map((issue) => ({
        path: issue.path.join(".") || "body",
        message: issue.message,
      }));

      return next(new ApiError(400, "Validation failed", errors));
    }

    req.body = result.data;
    next();
  });
};
