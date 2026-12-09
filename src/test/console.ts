const LEVELS = ["log", "info", "warn", "error", "debug"] as const;

/** Text of one console argument. Errors keep name, message, stack and cause: JSON.stringify turns them into {}. */
function describeArgument(value: unknown, depth = 0): string {
  if (value instanceof Error) {
    const cause = value.cause !== undefined && depth < 5 ? ` cause: ${describeArgument(value.cause, depth + 1)}` : "";
    return `${value.name}: ${value.message}\n${value.stack ?? ""}${cause}`;
  }
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * Runs the steps with console output captured (and restored afterwards, even when they throw),
 * returning everything that was logged as one string, so a test can assert a secret never appears.
 */
export async function captureConsole(steps: () => Promise<void>): Promise<string> {
  const saved = LEVELS.map((level) => [level, console[level]] as const);
  const logged: string[] = [];
  for (const level of LEVELS) {
    console[level] = (...args: unknown[]) => { logged.push(args.map((arg) => describeArgument(arg)).join(" ")); };
  }
  try {
    await steps();
  } finally {
    for (const [level, original] of saved) console[level] = original;
  }
  return logged.join("\n");
}
