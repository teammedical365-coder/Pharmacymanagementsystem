import { Router } from "express";
import { asyncHandler } from "../utils/async-handler.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireAccess } from "../middleware/guard.middleware.js";
import {
  createSubOutlet,
  createTenant,
  createTenantUser,
  deleteTenant,
  getOverview,
  getSuperAdminMe,
  getTenantDetail,
  listTenants,
  startImpersonation,
  updateBranchDetails,
  updateBranchStatus,
  updateTenantBranding,
  updateTenantModules,
  updateTenantStatus,
  updateTenantSubscription,
  updateTenantUser,
} from "../controllers/super-admin.controller.js";
import {
  downloadSuperAdminWebsiteSyncFile,
  getSuperAdminWebsiteSyncConfig,
  getSuperAdminWebsiteSyncLogs,
  previewSuperAdminWebsiteSync,
  publishSuperAdminWebsiteSync,
  retryFailedSuperAdminWebsiteSyncRun,
  rotateSuperAdminWebsiteSyncSecret,
  testSuperAdminWebsiteSync,
  updateSuperAdminWebsiteSyncConfig,
} from "../controllers/website-sync.controller.js";

const router = Router();

router.use(authenticate, requireAccess({ allowedRoles: ["SUPER_ADMIN"] }));

router.get("/me", asyncHandler(getSuperAdminMe));
router.get("/overview", asyncHandler(getOverview));

router.get("/tenants", asyncHandler(listTenants));
router.post("/tenants", asyncHandler(createTenant));
router.get("/tenants/:tenantId", asyncHandler(getTenantDetail));
router.delete("/tenants/:tenantId", asyncHandler(deleteTenant));

router.patch(
  "/tenants/:tenantId/subscription",
  asyncHandler(updateTenantSubscription)
);
router.patch("/tenants/:tenantId/modules", asyncHandler(updateTenantModules));
router.patch("/tenants/:tenantId/status", asyncHandler(updateTenantStatus));
router.patch("/tenants/:tenantId/branding", asyncHandler(updateTenantBranding));

router.post("/tenants/:tenantId/branches", asyncHandler(createSubOutlet));
router.put(
  "/tenants/:tenantId/branches/:branchId",
  asyncHandler(updateBranchDetails)
);
router.patch(
  "/tenants/:tenantId/branches/:branchId/status",
  asyncHandler(updateBranchStatus)
);

router.post("/tenants/:tenantId/users", asyncHandler(createTenantUser));
router.patch("/tenants/:tenantId/users/:userId", asyncHandler(updateTenantUser));

router.post("/impersonate", asyncHandler(startImpersonation));

router.get(
  "/tenants/:tenantId/website-sync/config",
  asyncHandler(getSuperAdminWebsiteSyncConfig)
);
router.put(
  "/tenants/:tenantId/website-sync/config",
  asyncHandler(updateSuperAdminWebsiteSyncConfig)
);
router.post(
  "/tenants/:tenantId/website-sync/rotate-secret",
  asyncHandler(rotateSuperAdminWebsiteSyncSecret)
);
router.post(
  "/tenants/:tenantId/website-sync/test",
  asyncHandler(testSuperAdminWebsiteSync)
);
router.get(
  "/tenants/:tenantId/website-sync/preview",
  asyncHandler(previewSuperAdminWebsiteSync)
);
router.post(
  "/tenants/:tenantId/website-sync/publish",
  asyncHandler(publishSuperAdminWebsiteSync)
);
router.post(
  "/tenants/:tenantId/website-sync/runs/:runId/retry-failed",
  asyncHandler(retryFailedSuperAdminWebsiteSyncRun)
);
router.get(
  "/tenants/:tenantId/website-sync/download",
  asyncHandler(downloadSuperAdminWebsiteSyncFile)
);
router.get(
  "/tenants/:tenantId/website-sync/logs",
  asyncHandler(getSuperAdminWebsiteSyncLogs)
);

export default router;
