import { describe, it, expect } from "vitest";

import {
  parseExecutionResult,
  validateExecutionResult,
  type EngineExecutionResult
} from "../../apps/execution-worker/src/utils/execution-result.parser";

const PREFIX = "TESTORCHESTRA_RESULT=";

const passedResult: EngineExecutionResult = {
  status: "completed",
  result: "passed",
  runId: "159"
};

const failedResult: EngineExecutionResult = {
  status: "completed",
  result: "failed",
  runId: "160"
};

describe("parseExecutionResult", () => {
  it("should ignore regular console output", () => {
    expect(parseExecutionResult("CREATE EXPORTER: db")).toBeUndefined();
  });

  it("should parse a successful execution result", () => {
    const line = PREFIX + JSON.stringify(passedResult);

    expect(parseExecutionResult(line)).toEqual(passedResult);
  });

  it("should parse a failed execution result", () => {
    const line = PREFIX + JSON.stringify(failedResult);

    expect(parseExecutionResult(line)).toEqual(failedResult);
  });

  it("should preserve BIGINT run ID precision", () => {
    const result = {
      ...passedResult,
      runId: "9007199254740993"
    };

    const line = PREFIX + JSON.stringify(result);

    expect(parseExecutionResult(line)).toEqual(result);
  });

  it("should reject invalid JSON", () => {
    expect(() => parseExecutionResult(PREFIX + "{invalid-json}")).toThrow(
      "Invalid execution result JSON"
    );
  });

  it.each([null, true, 123, "invalid"])("should reject invalid payload: %j", payload => {
    expect(() => parseExecutionResult(PREFIX + JSON.stringify(payload))).toThrow(
      "Invalid execution result payload"
    );
  });

  it("should reject an invalid execution status", () => {
    const result = {
      ...passedResult,
      status: "running"
    };

    expect(() => parseExecutionResult(PREFIX + JSON.stringify(result))).toThrow(
      "Invalid execution result contract"
    );
  });

  it("should reject an invalid test result", () => {
    const result = {
      ...passedResult,
      result: "unknown"
    };

    expect(() => parseExecutionResult(PREFIX + JSON.stringify(result))).toThrow(
      "Invalid execution result contract"
    );
  });

  it.each(["", "0", "-1", "1.5", "abc", "0159", " 159", 159, null, undefined])(
    "should reject invalid run ID: %j",
    runId => {
      const result = {
        ...passedResult,
        runId
      };

      expect(() => parseExecutionResult(PREFIX + JSON.stringify(result))).toThrow(
        "Invalid execution result contract"
      );
    }
  );
});

describe("validateExecutionResult", () => {
  it("should accept exit code 0 with a passed result", () => {
    expect(validateExecutionResult(0, passedResult)).toEqual(passedResult);
  });

  it("should accept exit code 1 with a failed result", () => {
    expect(validateExecutionResult(1, failedResult)).toEqual(failedResult);
  });

  it.each([0, 1])("should reject exit code %i without an execution result", exitCode => {
    expect(() => validateExecutionResult(exitCode, undefined)).toThrow(
      "Engine did not return an execution result"
    );
  });

  it.each([2, 127, 137])("should reject technical exit code %i", exitCode => {
    expect(() => validateExecutionResult(exitCode, passedResult)).toThrow(
      `Engine exited with code ${exitCode}`
    );
  });

  it("should reject exit code 0 with a failed result", () => {
    expect(() => validateExecutionResult(0, failedResult)).toThrow(
      "Execution result does not match engine exit code"
    );
  });

  it("should reject exit code 1 with a passed result", () => {
    expect(() => validateExecutionResult(1, passedResult)).toThrow(
      "Execution result does not match engine exit code"
    );
  });
});
