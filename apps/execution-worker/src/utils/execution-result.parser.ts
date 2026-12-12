export interface EngineExecutionResult {
  status: "completed";
  result: "passed" | "failed";
  runId: string;
}

const RESULT_PREFIX = "TESTORCHESTRA_RESULT=";

export function parseExecutionResult(line: string): EngineExecutionResult | undefined {
  if (!line.startsWith(RESULT_PREFIX)) {
    return undefined;
  }

  const payload = line.slice(RESULT_PREFIX.length);

  let parsed: unknown;

  try {
    parsed = JSON.parse(payload);
  } catch {
    throw new Error("Invalid execution result JSON");
  }

  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("Invalid execution result payload");
  }

  const result = parsed as Record<string, unknown>;

  if (
    result.status !== "completed" ||
    (result.result !== "passed" && result.result !== "failed") ||
    typeof result.runId !== "string" ||
    !/^[1-9]\d*$/.test(result.runId)
  ) {
    throw new Error("Invalid execution result contract");
  }

  return {
    status: "completed",
    result: result.result,
    runId: result.runId
  };
}

export function validateExecutionResult(
  exitCode: number,
  result: EngineExecutionResult | undefined
): EngineExecutionResult {
  if (exitCode !== 0 && exitCode !== 1) {
    throw new Error(`Engine exited with code ${exitCode}`);
  }

  if (!result) {
    throw new Error("Engine did not return an execution result");
  }

  const expectedExitCode = result.result === "passed" ? 0 : 1;

  if (exitCode !== expectedExitCode) {
    throw new Error("Execution result does not match engine exit code");
  }

  return result;
}
