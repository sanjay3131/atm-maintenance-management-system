import { z } from "zod";

const requiredText = (label: string, maximum: number) =>
  z.string().trim().min(1, `${label} is required`).max(maximum);

const coordinate = (label: string, min: number, max: number) =>
  z
    .string()
    .trim()
    .refine(
      (value) => value === "" || Number.isFinite(Number(value)),
      `${label} must be a number`,
    )
    .refine(
      (value) =>
        value === "" || (Number(value) >= min && Number(value) <= max),
      `${label} must be between ${min} and ${max}`,
    );

export const branchFormSchema = z
  .object({
    branchCode: requiredText("Branch code", 50),
    branchName: requiredText("Branch name", 150),
    bankId: z.string().min(1, "Bank is required"),
    regionId: z.string(),
    districtId: z.string(),
    address: requiredText("Address", 500),
    city: requiredText("City", 100),
    longitude: coordinate("Longitude", -180, 180),
    latitude: coordinate("Latitude", -90, 90),
  })
  .superRefine((values, context) => {
    const regionMapped = values.regionId !== "unmapped";
    const districtMapped = values.districtId !== "unmapped";
    if (regionMapped !== districtMapped) {
      context.addIssue({
        code: "custom",
        path: [regionMapped ? "districtId" : "regionId"],
        message: "Select both a Region and District, or leave both unmapped",
      });
    }
    if (Boolean(values.longitude) !== Boolean(values.latitude)) {
      context.addIssue({
        code: "custom",
        path: [values.longitude ? "latitude" : "longitude"],
        message: "Enter both longitude and latitude",
      });
    }
  });

export type BranchFormValues = z.infer<typeof branchFormSchema>;
