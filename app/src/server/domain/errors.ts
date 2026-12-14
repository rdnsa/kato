export type Rule =
  | "invalid_transition"
  | "assignment_not_current"
  | "assignment_closed"
  | "deadline_passed"
  | "deadline_not_reached";

export type Failure =
  | { kind: "not_found"; resource: string }
  | { kind: "gone"; message: string }
  | { kind: "validation"; field: string; message: string }
  | { kind: "rule"; rule: Rule }
  | { kind: "conflict" }
  | { kind: "unauthorized" }
  | { kind: "rate_limited"; retryAfterSecs: number }
  | { kind: "unavailable"; service: string; detail: string };

/** Every expected failure a use case can report; the HTTP layer maps each kind to one status. */
export class AppError extends Error {
  constructor(readonly failure: Failure) {
    super("detail" in failure ? `${failure.kind}: ${failure.detail}` : failure.kind === "rule" ? failure.rule : failure.kind);
  }
}

export const notFound = (resource: string) => new AppError({ kind: "not_found", resource });
export const invalid = (field: string, message: string) => new AppError({ kind: "validation", field, message });
export const ruleError = (rule: Rule) => new AppError({ kind: "rule", rule });
export const unavailable = (service: string, detail: string) => new AppError({ kind: "unavailable", service, detail });
export const isFailure = (e: unknown, kind: Failure["kind"]): e is AppError =>
  e instanceof AppError && e.failure.kind === kind;
