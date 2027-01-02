import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireAccess } from "../middleware/guard.middleware.js";
import { asyncHandler } from "../utils/async-handler.js";
import {
  getTenantWebsiteSyncStatus,
  publishTenantWebsiteReport,
} from "../controllers/website-sync.controller.js";

const router = Router();

router.use(
  authenticate,
  requireAccess({
    allowedRoles: ["HQ_ADMIN"],
  })
);

router.get("/status", asyncHandler(getTenantWebsiteSyncStatus));
router.post("/publish", asyncHandler(publishTenantWebsiteReport));

export default router;

