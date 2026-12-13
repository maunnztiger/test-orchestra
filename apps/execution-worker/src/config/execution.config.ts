export interface ExecutionConfig {
  timeoutMs: number;
  killGraceMs: number;
}

function readPositiveInteger(name: string, fallback: number): number {
  const rawValue = process.env[name];

  if (rawValue === undefined) {
    return fallback;
  }

  const value = Number(rawValue);

  if (!/^[1-9]\d*$/.test(rawValue) || !Number.isSafeInteger(value) || value > 2_147_483_647) {
    throw new Error(`${name} must be a positive integer between 1 and 2147483647`);
  }

  return value;
}

export function loadExecutionConfig(): ExecutionConfig {
  return {
    timeoutMs: readPositiveInteger("EXECUTION_TIMEOUT_MS", 300_000),
    killGraceMs: readPositiveInteger("EXECUTION_KILL_GRACE_MS", 5_000)
  };
}
