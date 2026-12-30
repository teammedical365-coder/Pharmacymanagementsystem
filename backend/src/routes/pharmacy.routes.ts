import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireAccess } from "../middleware/guard.middleware.js";
import { asyncHandler } from "../utils/async-handler.js";
import {
  bulkImportPurchaseInvoice,
  consumeInventoryStock,
  createInventoryItem,
  createVendor,
  createVendorReturn,
  createWalkInBill,
  deleteInventoryItem,
  deletePurchaseInvoice,
  deleteVendor,
  exportWeeklyBillingCsv,
  exportWeeklyInventoryCsv,
  getPharmacyCollections,
  getPharmacyDashboardSummary,
  getPurchaseInvoiceDetail,
  getPurchaseInvoiceFile,
  getPurchaseInvoiceSignedPdf,
  handleInvoiceUploadMiddleware,
  listConsumptionLogs,
  listInventory,
  listPharmacyBills,
  listPurchaseInvoices,
  listVendorReturns,
  listVendors,
  updateBillingSettings,
  updateInventoryItem,
  updateVendor,
  uploadPurchaseInvoicePdf,
} from "../controllers/pharmacy.controller.js";

const router = Router();

router.use(
  authenticate,
  requireAccess({
    allowedRoles: [
      "SUPER_ADMIN",
      "HQ_ADMIN",
      "BRANCH_MANAGER",
      "PHARMACIST",
      "CASHIER",
    ],
    requireActiveBranch: true,
  })
);

// Dashboard & Walk-in Billing
router.get("/dashboard-summary", asyncHandler(getPharmacyDashboardSummary));
router.put("/billing-settings", asyncHandler(updateBillingSettings));
router.get("/bills", asyncHandler(listPharmacyBills));
router.post("/bills", asyncHandler(createWalkInBill));

// Inventory CRUD & Consumption
router.get("/inventory", asyncHandler(listInventory));
router.post("/inventory", asyncHandler(createInventoryItem));
router.put("/inventory/:id", asyncHandler(updateInventoryItem));
router.delete("/inventory/:id", asyncHandler(deleteInventoryItem));
router.post("/inventory/consume", asyncHandler(consumeInventoryStock));
router.get("/inventory/consumption-logs", asyncHandler(listConsumptionLogs));

// Vendors CRUD
router.get("/vendors", asyncHandler(listVendors));
router.post("/vendors", asyncHandler(createVendor));
router.put("/vendors/:id", asyncHandler(updateVendor));
router.delete("/vendors/:id", asyncHandler(deleteVendor));

// Smart Purchase Invoice PDF Import & History
router.post(
  "/purchase-invoice/upload",
  handleInvoiceUploadMiddleware,
  asyncHandler(uploadPurchaseInvoicePdf)
);
router.get("/purchase-invoice/:id/file", asyncHandler(getPurchaseInvoiceFile));
router.post(
  "/purchase-invoice/:id/bulk-import",
  asyncHandler(bulkImportPurchaseInvoice)
);
router.get("/purchase-invoices", asyncHandler(listPurchaseInvoices));
router.get(
  "/purchase-invoices/:invoiceId/pdf",
  asyncHandler(getPurchaseInvoiceSignedPdf)
);
router.get("/purchase-invoices/:id", asyncHandler(getPurchaseInvoiceDetail));
router.delete("/purchase-invoices/:id", asyncHandler(deletePurchaseInvoice));

// Vendor Returns (RTV)
router.get("/vendor-returns", asyncHandler(listVendorReturns));
router.post("/vendor-returns", asyncHandler(createVendorReturn));

// Collections Analytics
router.get("/collections", asyncHandler(getPharmacyCollections));

// Weekly CSV Exports
router.get("/exports/weekly-inventory", asyncHandler(exportWeeklyInventoryCsv));
router.get("/exports/weekly-billing", asyncHandler(exportWeeklyBillingCsv));

export default router;
