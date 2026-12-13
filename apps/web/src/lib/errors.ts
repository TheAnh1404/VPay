import { ApiFailure } from "@/services/stellar.service";

/**
 * Returns true when the error is an HTTP 404 ApiFailure.
 */
export function isNotFoundError(e: unknown): boolean {
  return e instanceof ApiFailure && e.status === 404;
}

/**
 * Returns true when the error is an HTTP 401 ApiFailure (expired or missing fresh auth).
 */
export function isFreshAuthError(e: unknown): boolean {
  return e instanceof ApiFailure && e.status === 401;
}

/**
 * Extracts a safe user-facing message from an unknown thrown value.
 */
export function errorMessage(e: unknown, fallback: string): string {
  if (e instanceof Error && e.message.trim()) {
    return e.message;
  }
  if (typeof e === "string" && e.trim()) {
    return e;
  }
  return fallback;
}
