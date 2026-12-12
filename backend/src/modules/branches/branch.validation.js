import { z } from "zod";

const objectIdSchema = z
  .string()
  .trim()
  .regex(/^[a-fA-F0-9]{24}$/, "Invalid MongoDB ObjectId");

const branchCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(1, "Branch code is required")
  .max(50, "Branch code cannot exceed 50 characters");

const branchNameSchema = z
  .string()
  .trim()
  .min(1, "Branch name is required")
  .max(150);

const geoJsonPointSchema = z
  .object({
    type: z.literal("Point"),
    coordinates: z
      .array(z.number().finite())
      .length(
        2,
        "Coordinates must be an array of two numbers [longitude, latitude]",
      )
      .superRefine(([longitude, latitude], context) => {
        if (longitude < -180 || longitude > 180) {
          context.addIssue({
            code: "custom",
            path: [0],
            message: "Longitude must be between -180 and 180",
          });
        }
        if (latitude < -90 || latitude > 90) {
          context.addIssue({
            code: "custom",
            path: [1],
            message: "Latitude must be between -90 and 90",
          });
        }
      }),
  })
  .strict();

const validateGeographyPair = (values, context, requireAllWhenChanged = false) => {
  const hasRegion = Boolean(values.regionId);
  const hasDistrict = Boolean(values.districtId);
  if (hasRegion !== hasDistrict) {
    context.addIssue({
      code: "custom",
      path: [hasRegion ? "districtId" : "regionId"],
      message: "Region and District must both be selected or both be unmapped",
    });
  }

  if (
    requireAllWhenChanged &&
    ["bankId", "regionId", "districtId"].some((key) =>
      Object.hasOwn(values, key),
    ) &&
    !["bankId", "regionId", "districtId"].every((key) =>
      Object.hasOwn(values, key),
    )
  ) {
    context.addIssue({
      code: "custom",
      path: ["bankId"],
      message:
        "Bank, Region, and District must be submitted together when changing geography",
    });
  }
};

export const branchIdParamsSchema = z.object({
  id: objectIdSchema,
});

export const listBranchesQuerySchema = z
  .object({
    search: z.string().trim().max(200).optional(),
    bankId: objectIdSchema.optional(),
    regionId: objectIdSchema.optional(),
    districtId: objectIdSchema.optional(),
    isActive: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()
  .superRefine(({ page, limit }, context) => {
    if (!Number.isSafeInteger((page - 1) * limit)) {
      context.addIssue({
        code: "custom",
        path: ["page"],
        message: "Page offset is outside the supported range",
      });
    }
  });

export const createBranchSchema = z
  .object({
    branchCode: branchCodeSchema,
    branchName: branchNameSchema,
    bankId: objectIdSchema,
    regionId: objectIdSchema.nullable(),
    districtId: objectIdSchema.nullable(),
    address: z.string().trim().min(1, "Address is required").max(500),
    city: z.string().trim().min(1, "City is required").max(100),
    location: geoJsonPointSchema.optional(),
  })
  .strict()
  .superRefine((values, context) => validateGeographyPair(values, context));

export const updateBranchSchema = z
  .object({
    branchCode: branchCodeSchema.optional(),
    branchName: branchNameSchema.optional(),
    bankId: objectIdSchema.optional(),
    regionId: objectIdSchema.nullable().optional(),
    districtId: objectIdSchema.nullable().optional(),
    address: z.string().trim().min(1, "Address is required").max(500).optional(),
    city: z.string().trim().min(1, "City is required").max(100).optional(),
    location: geoJsonPointSchema.nullable().optional(),
  })
  .strict()
  .superRefine((values, context) => {
    if (Object.keys(values).length === 0) {
      context.addIssue({
        code: "custom",
        message: "At least one field must be provided",
      });
    }
    validateGeographyPair(values, context, true);
  });

export const updateBranchStatusSchema = z
  .object({ isActive: z.boolean() })
  .strict();
