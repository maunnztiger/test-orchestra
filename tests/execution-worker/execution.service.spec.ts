import { describe, expect, it, vi } from "vitest";

import { ExecutionService } from "../../apps/execution-worker/src/services/execution.service";

import type { ProcessRunner } from "../../apps/execution-worker/src/process/engine-process.runner";

import type { EngineExecutionResult } from "../../apps/execution-worker/src/utils/execution-result.parser";

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;

  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

function createResult(
  runId: string,
  result: "passed" | "failed" = "passed"
): EngineExecutionResult {
  return {
    status: "completed",
    result,
    runId
  };
}

function createTestService() {
  const run = vi.fn<ProcessRunner["run"]>();

  const service = new ExecutionService({ run });

  return { service, run };
}

describe("ExecutionService", () => {
  it.each(["login", "filters", "order"])("should support feature %s", feature => {
    const { service } = createTestService();

    expect(service.supportsFeature(feature)).toBe(true);
  });

  it("should reject unsupported features", () => {
    const { service, run } = createTestService();

    expect(service.supportsFeature("unknown")).toBe(false);

    expect(() => service.createExecution("unknown")).toThrow("Unknown feature");

    expect(run).not.toHaveBeenCalled();
  });

  it("should return undefined for an unknown execution", () => {
    const { service } = createTestService();

    expect(service.getExecution("unknown-id")).toBeUndefined();
  });

  it("should transition an execution from running to completed", async () => {
    const { service, run } = createTestService();

    const deferred = createDeferred<EngineExecutionResult>();

    run.mockReturnValueOnce(deferred.promise);

    const execution = service.createExecution("login");

    expect(execution.status).toBe("running");
    expect(execution.createdAt).toBeDefined();
    expect(execution.startedAt).toBeDefined();
    expect(execution.finishedAt).toBeUndefined();

    expect(run).toHaveBeenCalledExactlyOnceWith("scenarios/login.md");

    deferred.resolve(createResult("160"));

    await vi.waitFor(() => {
      expect(service.getExecution(execution.id)).toMatchObject({
        status: "completed",
        result: "passed",
        runId: "160"
      });
    });

    expect(service.getExecution(execution.id)?.finishedAt).toBeDefined();
  });

  it("should preserve BIGINT run ID precision", async () => {
    const { service, run } = createTestService();

    run.mockResolvedValueOnce(createResult("9007199254740993"));

    const execution = service.createExecution("login");

    await vi.waitFor(() => {
      expect(service.getExecution(execution.id)).toMatchObject({
        status: "completed",
        runId: "9007199254740993"
      });
    });
  });

  it("should complete an execution with a failed test result", async () => {
    const { service, run } = createTestService();

    run.mockResolvedValueOnce(createResult("161", "failed"));

    const execution = service.createExecution("filters");

    await vi.waitFor(() => {
      expect(service.getExecution(execution.id)).toMatchObject({
        status: "completed",
        result: "failed",
        runId: "161"
      });
    });

    expect(service.getExecution(execution.id)?.error).toBeUndefined();
  });

  it("should transition an execution to error on technical failure", async () => {
    const { service, run } = createTestService();

    run.mockRejectedValueOnce(new Error("Engine process failed"));

    const execution = service.createExecution("login");

    await vi.waitFor(() => {
      expect(service.getExecution(execution.id)).toMatchObject({
        status: "error",
        error: "Engine process failed"
      });
    });

    const failedExecution = service.getExecution(execution.id);

    expect(failedExecution?.finishedAt).toBeDefined();
    expect(failedExecution?.runId).toBeUndefined();
    expect(failedExecution?.result).toBeUndefined();
  });

  it("should handle non-Error rejections", async () => {
    const { service, run } = createTestService();

    run.mockRejectedValueOnce("Unexpected failure");

    const execution = service.createExecution("login");

    await vi.waitFor(() => {
      expect(service.getExecution(execution.id)).toMatchObject({
        status: "error",
        error: "Unknown execution error"
      });
    });
  });

  it("should process executions sequentially in FIFO order", async () => {
    const { service, run } = createTestService();

    const first = createDeferred<EngineExecutionResult>();
    const second = createDeferred<EngineExecutionResult>();
    const third = createDeferred<EngineExecutionResult>();

    run
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise);

    const login = service.createExecution("login");
    const filters = service.createExecution("filters");
    const order = service.createExecution("order");

    expect(service.getExecution(login.id)?.status).toBe("running");
    expect(service.getExecution(filters.id)?.status).toBe("queued");
    expect(service.getExecution(order.id)?.status).toBe("queued");

    expect(run).toHaveBeenCalledTimes(1);

    first.resolve(createResult("170"));

    await vi.waitFor(() => {
      expect(service.getExecution(login.id)?.status).toBe("completed");
      expect(service.getExecution(filters.id)?.status).toBe("running");
    });

    expect(service.getExecution(order.id)?.status).toBe("queued");
    expect(run).toHaveBeenCalledTimes(2);

    second.resolve(createResult("171"));

    await vi.waitFor(() => {
      expect(service.getExecution(filters.id)?.status).toBe("completed");
      expect(service.getExecution(order.id)?.status).toBe("running");
    });

    expect(run).toHaveBeenCalledTimes(3);

    third.resolve(createResult("172"));

    await vi.waitFor(() => {
      expect(service.getExecution(order.id)?.status).toBe("completed");
    });

    expect(run.mock.calls).toEqual([
      ["scenarios/login.md"],
      ["scenarios/filters.md"],
      ["scenarios/order.md"]
    ]);
  });

  it("should continue processing the queue after a technical failure", async () => {
    const { service, run } = createTestService();

    const first = createDeferred<EngineExecutionResult>();
    const second = createDeferred<EngineExecutionResult>();

    run.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const login = service.createExecution("login");
    const filters = service.createExecution("filters");

    expect(service.getExecution(filters.id)?.status).toBe("queued");

    first.reject(new Error("Engine crashed"));

    await vi.waitFor(() => {
      expect(service.getExecution(login.id)?.status).toBe("error");
      expect(service.getExecution(filters.id)?.status).toBe("running");
    });

    second.resolve(createResult("180"));

    await vi.waitFor(() => {
      expect(service.getExecution(filters.id)).toMatchObject({
        status: "completed",
        result: "passed",
        runId: "180"
      });
    });
  });

  it("should protect internal execution state from external mutations", async () => {
    const { service, run } = createTestService();

    const deferred = createDeferred<EngineExecutionResult>();

    run.mockReturnValueOnce(deferred.promise);

    const execution = service.createExecution("login");

    execution.status = "error";

    expect(service.getExecution(execution.id)?.status).toBe("running");

    const snapshot = service.getExecution(execution.id)!;

    snapshot.status = "completed";

    expect(service.getExecution(execution.id)?.status).toBe("running");

    deferred.resolve(createResult("190"));

    await vi.waitFor(() => {
      expect(service.getExecution(execution.id)?.status).toBe("completed");
    });
  });
});
