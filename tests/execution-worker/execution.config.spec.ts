import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadExecutionConfig } from "../../apps/execution-worker/src/config/execution.config";

describe("ExecutionConfig", () => {
  beforeEach(() => {
    vi.stubEnv("EXECUTION_TIMEOUT_MS", undefined);
    vi.stubEnv("EXECUTION_KILL_GRACE_MS", undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("should return default configuration", () => {
    expect(loadExecutionConfig()).toEqual({
      timeoutMs: 300_000,
      killGraceMs: 5_000
    });
  });

  it("should read custom configuration from environment", () => {
    vi.stubEnv("EXECUTION_TIMEOUT_MS", "600000");
    vi.stubEnv("EXECUTION_KILL_GRACE_MS", "10000");

    expect(loadExecutionConfig()).toEqual({
      timeoutMs: 600_000,
      killGraceMs: 10_000
    });
  });

  it("should override only the execution timeout", () => {
    vi.stubEnv("EXECUTION_TIMEOUT_MS", "120000");

    expect(loadExecutionConfig()).toEqual({
      timeoutMs: 120_000,
      killGraceMs: 5_000
    });
  });

  it("should override only the kill grace period", () => {
    vi.stubEnv("EXECUTION_KILL_GRACE_MS", "2000");

    expect(loadExecutionConfig()).toEqual({
      timeoutMs: 300_000,
      killGraceMs: 2_000
    });
  });

  it("should accept the minimum supported timer value", () => {
    vi.stubEnv("EXECUTION_TIMEOUT_MS", "1");
    vi.stubEnv("EXECUTION_KILL_GRACE_MS", "1");

    expect(loadExecutionConfig()).toEqual({
      timeoutMs: 1,
      killGraceMs: 1
    });
  });

  it("should accept the maximum supported timer value", () => {
    vi.stubEnv("EXECUTION_TIMEOUT_MS", "2147483647");
    vi.stubEnv("EXECUTION_KILL_GRACE_MS", "2147483647");

    expect(loadExecutionConfig()).toEqual({
      timeoutMs: 2_147_483_647,
      killGraceMs: 2_147_483_647
    });
  });

  const invalidValues = [
    "",
    "0",
    "-1",
    "1.5",
    "abc",
    "NaN",
    "Infinity",
    " 5000",
    "5000 ",
    "05000",
    "1e3",
    "0x10",
    "2147483648",
    "9007199254740993"
  ];

  it.each(invalidValues)("should reject invalid execution timeout: %j", value => {
    vi.stubEnv("EXECUTION_TIMEOUT_MS", value);

    expect(() => loadExecutionConfig()).toThrow(
      "EXECUTION_TIMEOUT_MS must be a positive integer between 1 and 2147483647"
    );
  });

  it.each(invalidValues)("should reject invalid kill grace period: %j", value => {
    vi.stubEnv("EXECUTION_KILL_GRACE_MS", value);

    expect(() => loadExecutionConfig()).toThrow(
      "EXECUTION_KILL_GRACE_MS must be a positive integer between 1 and 2147483647"
    );
  });
});
