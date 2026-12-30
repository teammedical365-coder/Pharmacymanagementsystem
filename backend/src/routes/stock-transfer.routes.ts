import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireAccess } from "../middleware/guard.middleware.js";
import { asyncHandler } from "../utils/async-handler.js";
import {
  cancelStockTransfer,
  createStockTransfer,
  getStockTransferDetail,
  getStockTransferOptions,
  listStockTransfers,
  receiveStockTransfer,
  rejectStockTransfer,
} from "../controllers/stock-transfer.controller.js";

const router = Router();

router.use(
  authenticate,
  requireAccess({
    allowedRoles: [
      "SUPER_ADMIN",
      "HQ_ADMIN",
      "BRANCH_MANAGER",
      "PHARMACIST",
    ],
    requiredModule: "stock_transfer",
    requireActiveBranch: true,
  })
);

router.get("/options", asyncHandler(getStockTransferOptions));
router.get("/", asyncHandler(listStockTransfers));
router.post("/", asyncHandler(createStockTransfer));
router.get("/:transferId", asyncHandler(getStockTransferDetail));
router.post("/:transferId/receive", asyncHandler(receiveStockTransfer));
router.post("/:transferId/reject", asyncHandler(rejectStockTransfer));
router.post("/:transferId/cancel", asyncHandler(cancelStockTransfer));

export default router;
