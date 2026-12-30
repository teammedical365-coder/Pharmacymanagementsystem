import { Router } from "express";
import { asyncHandler } from "../utils/async-handler.js";
import { authMiddleware } from "../middleware/auth.middleware.js";
import { requireAccess } from "../middleware/guard.middleware.js";
import {
  getBranchOverview,
  getHqOverview,
  getSuperAdminOverview,
} from "../controllers/dashboard.controller.js";

const router = Router();

router.use(authMiddleware);

router.get(
  "/super-admin",
  requireAccess({ allowedRoles: ["SUPER_ADMIN"] }),
  asyncHandler(getSuperAdminOverview)
);

router.get(
  "/hq",
  requireAccess({ allowedRoles: ["SUPER_ADMIN", "HQ_ADMIN"] }),
  asyncHandler(getHqOverview)
);

router.get(
  "/branch",
  requireAccess({
    allowedRoles: [
      "SUPER_ADMIN",
      "HQ_ADMIN",
      "BRANCH_MANAGER",
      "PHARMACIST",
      "CASHIER",
    ],
    requireActiveBranch: true,
  }),
  asyncHandler(getBranchOverview)
);

export default router;
