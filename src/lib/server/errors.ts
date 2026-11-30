import { NextResponse } from "next/server";
import { metric } from "@vercel/functions";
import { ZodError } from "zod";

export type ErrorCode =
  | "ERR_VALIDATION"
  | "ERR_UNAUTHORIZED"
  | "ERR_FORBIDDEN"
  | "ERR_NOT_FOUND"
  | "ERR_INSUFFICIENT_SPOTS"
  | "ERR_CONFLICT"
  | "ERR_GONE"
  | "ERR_RATE_LIMITED"
  | "ERR_TURNSTILE_FAILED"
  | "ERR_PAYMENT_SIGNATURE"
  | "ERR_SERVICE_UNCONFIGURED"
  | "ERR_UPSTREAM_ERROR"
  | "ERR_INTERNAL";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly meta?: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    message: string,
    status = 400,
    options?: { retryable?: boolean; meta?: Record<string, unknown> }
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryable = options?.retryable ?? false;
    this.meta = options?.meta;
  }
}

/**
 * Translates PostgreSQL custom WFxxx exceptions into typed AppErrors
 * so atomic RPC rejections surface cleanly to UI without leaking SQL.
 */
export function mapPostgresError(err: { message?: string; code?: string }): AppError {
  const msg = err.message ?? "Database error";
  const match = /^WF(\d{3}):(.+)$/.exec(msg);
  if (match) {
    const status = Number(match[1]);
    const clean = match[2].trim();
    const codeMap: Record<number, ErrorCode> = {
      400: "ERR_VALIDATION",
      401: "ERR_UNAUTHORIZED",
      403: "ERR_FORBIDDEN",
      404: "ERR_NOT_FOUND",
      409: "ERR_INSUFFICIENT_SPOTS",
      410: "ERR_GONE",
    };
    return new AppError(codeMap[status] ?? "ERR_CONFLICT", clean, status);
  }
  if (err.code === "23505") {
    return new AppError("ERR_CONFLICT", "Duplicate submission detected.", 409);
  }
  return new AppError("ERR_INTERNAL", "Unexpected database error. Please retry.", 500, { retryable: true });
}

export function withApiHandler(
  routeName: string,
  handler: (req: Request, ctx: { requestId: string; params?: Record<string, string> }) => Promise<Response>
) {
  return async (req: Request, context?: { params?: Record<string, string> }): Promise<Response> => {
    const requestId = req.headers.get("x-request-id") ?? `req_${crypto.randomUUID().slice(0, 12)}`;
    const start = performance.now();

    try {
      const response = await handler(req, { requestId, params: context?.params });
      const durationMs = Math.round(performance.now() - start);
      metric("api.request", 1, { route: routeName, outcome: response.ok ? "ok" : "client_error" });
      metric("api.duration_ms", durationMs, { route: routeName });

      const headers = new Headers(response.headers);
      headers.set("x-request-id", requestId);
      return new Response(response.body, { status: response.status, headers });
    } catch (err) {
      const durationMs = Math.round(performance.now() - start);
      let appErr: AppError;

      if (err instanceof AppError) {
        appErr = err;
      } else if (err instanceof ZodError) {
        const first = err.issues[0];
        appErr = new AppError("ERR_VALIDATION", first?.message ?? "Invalid input fields.", 400, {
          meta: { fieldErrors: err.flatten().fieldErrors },
        });
      } else {
        appErr = new AppError(
          "ERR_INTERNAL",
          "Something went wrong on the pitch server. Please try again.",
          500,
          { retryable: true }
        );
      }

      const outcome = appErr.status >= 500 ? "server_error" : "rejected";
      metric("api.request", 1, { route: routeName, outcome });
      metric("api.duration_ms", durationMs, { route: routeName });

      console.error(
        JSON.stringify({
          level: appErr.status >= 500 ? "error" : "warn",
          requestId,
          route: routeName,
          code: appErr.code,
          status: appErr.status,
          durationMs,
          detail: appErr.status >= 500 && err instanceof Error ? err.message : appErr.message,
        })
      );

      return NextResponse.json(
        {
          ok: false,
          requestId,
          error: {
            code: appErr.code,
            message: appErr.message,
            retryable: appErr.retryable,
            ...(appErr.meta ? { meta: appErr.meta } : {}),
          },
        },
        {
          status: appErr.status,
          headers: { "x-request-id": requestId },
        }
      );
    }
  };
}
