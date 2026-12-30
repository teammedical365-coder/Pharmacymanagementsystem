import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireAccess } from "../middleware/guard.middleware.js";
import { asyncHandler } from "../utils/async-handler.js";
import {
  getOversightBills,
  getOversightCollections,
  getOversightInventory,
  getOversightPurchaseInvoices,
  getOversightSummary,
} from "../controllers/master.controller.js";

const router = Router();

router.use(
  authenticate,
  requireAccess({
    allowedRoles: ["SUPER_ADMIN", "HQ_ADMIN"],
  })
);

// Network Oversight (Read-only consolidated visibility across all outlets)
router.get("/oversight/summary", asyncHandler(getOversightSummary));
router.get("/oversight/collections", asyncHandler(getOversightCollections));
router.get("/oversight/inventory", asyncHandler(getOversightInventory));
router.get("/oversight/bills", asyncHandler(getOversightBills));
router.get(
  "/oversight/purchase-invoices",
  asyncHandler(getOversightPurchaseInvoices)
);

export default router;
