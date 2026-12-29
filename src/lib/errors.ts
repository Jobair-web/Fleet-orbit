import { NextResponse } from "next/server";
import { ZodError } from "zod";

/** Consistent API error shape: { error: { code, message, details? } } */
export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const unauthorized = (msg = "You must be signed in.") =>
  new ApiError(401, "UNAUTHORIZED", msg);
export const forbidden = (msg = "You do not have permission to do this.") =>
  new ApiError(403, "FORBIDDEN", msg);
export const notFound = (what = "Record") =>
  new ApiError(404, "NOT_FOUND", `${what} not found.`);
export const conflict = (msg: string) => new ApiError(409, "CONFLICT", msg);
export const unprocessable = (msg: string, details?: unknown) =>
  new ApiError(422, "UNPROCESSABLE", msg, details);

export function errorResponse(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json(
      { error: { code: err.code, message: err.message, details: err.details ?? null } },
      { status: err.status },
    );
  }
  if (err instanceof ZodError) {
    const first = err.issues[0];
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION",
          message: first ? `${first.path.join(".")}: ${first.message}` : "Invalid input.",
          details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
      },
      { status: 400 },
    );
  }
  console.error("[fleet-orbit] unhandled error", err);
  return NextResponse.json(
    { error: { code: "INTERNAL", message: "Something went wrong. Please try again." } },
    { status: 500 },
  );
}

/** Wrap a route handler so every error leaves in the consistent shape. */
export function handle<T extends unknown[]>(
  fn: (...args: T) => Promise<NextResponse>,
): (...args: T) => Promise<NextResponse> {
  return async (...args: T) => {
    try {
      return await fn(...args);
    } catch (err) {
      return errorResponse(err);
    }
  };
}
