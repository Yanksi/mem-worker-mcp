export function redactText(text: string, secret: string): string {
  if (secret.length === 0) {
    return text;
  }
  return text.split(secret).join("[REDACTED]");
}

function describeUnknown(value: unknown, seen: WeakSet<object>): string {
  if (value instanceof AggregateError) {
    if (seen.has(value)) {
      return "[cyclic error]";
    }
    seen.add(value);
    const nested = [...value.errors]
      .map((error) => describeUnknown(error, seen))
      .join("; ");
    const cause =
      value.cause === undefined
        ? ""
        : `; cause: ${describeUnknown(value.cause, seen)}`;
    return `${value.name}: ${value.message}; errors: ${nested}${cause}`;
  }

  if (value instanceof Error) {
    if (seen.has(value)) {
      return "[cyclic error]";
    }
    seen.add(value);
    const cause =
      value.cause === undefined
        ? ""
        : `; cause: ${describeUnknown(value.cause, seen)}`;
    return `${value.name}: ${value.message}${cause}`;
  }

  if (value !== null && typeof value === "object") {
    if (seen.has(value)) {
      return "[cyclic value]";
    }
    seen.add(value);
    const entries = Object.entries(value)
      .map(([key, entry]) => `${key}: ${describeUnknown(entry, seen)}`)
      .join(", ");
    return `{ ${entries} }`;
  }

  return String(value);
}

export function redactError(error: unknown, secret: string): string {
  return redactText(describeUnknown(error, new WeakSet()), secret);
}
