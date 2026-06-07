const SECRET_KEY_PATTERN = /^(api[-_]?key|authorization|x[-_]?api[-_]?key|bearer|token|captcha[-_]?token|secret|password)$/i;
const SECRET_VALUE_PATTERN = /\b(sk-[A-Za-z0-9_-]{6,}|sk-or-[A-Za-z0-9_-]{6,}|Bearer\s+[A-Za-z0-9._~+/=-]{6,})\b/g;
const REDACTED = "[REDACTED]";

export function redactSecret(value: string): string {
  return value.replace(SECRET_VALUE_PATTERN, REDACTED);
}

export function redactInObject<T>(value: T): T {
  return redactValue(value, new WeakSet()) as T;
}

function redactValue(value: unknown, ancestors: WeakSet<object>): unknown {
  if (typeof value === "string") {
    return redactSecret(value);
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  if (ancestors.has(value)) {
    return "[Circular]";
  }
  ancestors.add(value);

  if (Array.isArray(value)) {
    const redacted = value.map((item) => redactValue(item, ancestors));
    ancestors.delete(value);
    return redacted;
  }

  const result: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value)) {
    result[key] = SECRET_KEY_PATTERN.test(key) ? REDACTED : redactValue(nested, ancestors);
  }
  ancestors.delete(value);
  return result;
}
