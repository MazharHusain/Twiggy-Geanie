export type ErrorCode =
  | "UNAUTHORIZED"
  | "VALIDATION"
  | "NOT_FOUND"
  | "RESTAURANT_CLOSED"
  | "ALLERGEN_BLOCKED"
  | "DIET_BLOCKED"
  | "OVER_BUDGET"
  | "MIXED_RESTAURANT"
  | "CART_EMPTY"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "HIGH_VALUE_ACK_REQUIRED"
  | "OVER_BUDGET_ACK_REQUIRED"
  | "CANNOT_CANCEL"
  | "RATE_LIMITED";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, message: string, status: number) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
  }
}

export function unauthorized(message = "Authentication required"): AppError {
  return new AppError("UNAUTHORIZED", message, 401);
}

export function validationError(message: string): AppError {
  return new AppError("VALIDATION", message, 400);
}

export function notFound(message = "Not found"): AppError {
  return new AppError("NOT_FOUND", message, 404);
}
