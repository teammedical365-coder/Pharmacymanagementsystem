import { Router } from "express";
import { asyncHandler } from "../utils/async-handler.js";
import { getPublicTenantContext } from "../controllers/public.controller.js";

const router = Router();

router.get("/tenant-context", asyncHandler(getPublicTenantContext));

export default router;
