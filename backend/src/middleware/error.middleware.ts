import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";

export class HttpError extends Error {
  statusCode: number;
  details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({
    ok: false,
    error: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
) {
  if (err instanceof HttpError) {
    res.status(err.statusCode).json({
      ok: false,
      error: err.message,
      ...(err.details ?? {}),
    });
    return;
  }

  if (err instanceof ZodError) {
    const firstIssue = err.issues[0]?.message ?? "Validation error.";
    res.status(400).json({
      ok: false,
      error: firstIssue,
    });
    return;
  }

  if (err instanceof Error && err.message.startsWith("Security violation:")) {
    res.status(403).json({
      ok: false,
      error: err.message,
    });
    return;
  }

  console.error("[backend] Unhandled error:", err);
  res.status(500).json({
    ok: false,
    error: "Internal server error.",
  });
}
