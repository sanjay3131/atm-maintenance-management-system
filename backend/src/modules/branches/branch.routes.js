import { Router } from "express";
import { verifyAccessToken } from "../../middlewares/auth.middleware.js";
import { authorizeRoles } from "../../middlewares/role.middleware.js";
import { validateRequest } from "../../middlewares/validate.middleware.js";
import {
  createBranch,
  deleteBranch,
  getBranchById,
  listBranches,
  updateBranch,
  updateBranchStatus,
} from "./branch.controller.js";
import {
  branchIdParamsSchema,
  createBranchSchema,
  listBranchesQuerySchema,
  updateBranchSchema,
  updateBranchStatusSchema,
} from "./branch.validation.js";

const router = Router();

router.use(verifyAccessToken, authorizeRoles("admin", "superAdmin"));

router.post("/", validateRequest(createBranchSchema), createBranch);
router.get("/", validateRequest(listBranchesQuerySchema, "query"), listBranches);
router.get(
  "/:id",
  validateRequest(branchIdParamsSchema, "params"),
  getBranchById,
);
router.patch(
  "/:id/status",
  validateRequest(branchIdParamsSchema, "params"),
  validateRequest(updateBranchStatusSchema),
  updateBranchStatus,
);
router.patch(
  "/:id",
  validateRequest(branchIdParamsSchema, "params"),
  validateRequest(updateBranchSchema),
  updateBranch,
);
router.delete(
  "/:id",
  validateRequest(branchIdParamsSchema, "params"),
  deleteBranch,
);

export default router;
