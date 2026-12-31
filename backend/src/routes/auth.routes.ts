import { Router } from "express";
import { asyncHandler } from "../utils/async-handler.js";
import { authenticate } from "../middleware/auth.middleware.js";
import {
  exitImpersonation,
  login,
  loginSuperAdmin,
  logout,
  me,
} from "../controllers/auth.controller.js";

const router = Router();

router.post("/login", asyncHandler(login));
router.post("/super-admin/login", asyncHandler(loginSuperAdmin));
router.post("/logout", asyncHandler(logout));
router.post(
  "/exit-impersonation",
  authenticate,
  asyncHandler(exitImpersonation)
);
router.get("/me", authenticate, asyncHandler(me));

export default router;
