import express from "express";

import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

import { createExecutionsRouter } from "../../apps/execution-worker/src/routes/executions.routes";

import { ExecutionService } from "../../apps/execution-worker/src/services/execution.service";

import type { ProcessRunner } from "../../apps/execution-worker/src/process/engine-process.runner";

import { ProcessCleanupError } from "../../apps/execution-worker/src/process/process-cleanup.error";

import type { EngineExecutionResult } from "../../apps/execution-worker/src/utils/execution-result.parser";

describe("Execution Worker - HTTP Integration", () => {
  let server: Server;
  let baseUrl: string;

  let run: ReturnType<typeof vi.fn<ProcessRunner["run"]>>;

  function createDeferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;

    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });

    return { promise, resolve, reject };
  }

  async function postExecution(body: unknown): Promise<Response> {
    return fetch(`${baseUrl}/executions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000)
    });
  }

  async function getExecution(id: string): Promise<Response> {
    return fetch(`${baseUrl}/executions/${encodeURIComponent(id)}`, {
      signal: AbortSignal.timeout(3000)
    });
  }

  beforeEach(async () => {
    run = vi.fn<ProcessRunner["run"]>();

    run.mockResolvedValue({
      status: "completed",
      result: "passed",
      runId: "300"
    });

    const service = new ExecutionService({ run });

    const app = express();

    app.use(express.json({ limit: "16kb" }));
    app.use("/executions", createExecutionsRouter(service));
    await new Promise<void>((resolve, reject) => {
      server = app.listen(0, "127.0.0.1", error => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });

    const address = server.address() as AddressInfo;

    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    if (!server) return;

    await new Promise<void>((resolve, reject) => {
      server.close(error => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });

      server.closeAllConnections();
    });
  });

  it("should accept a valid execution request with HTTP 202", async () => {
    const response = await postExecution({
      feature: "login"
    });

    expect(response.status).toBe(202);

    const execution = await response.json();

    expect(execution).toMatchObject({
      id: expect.any(String),
      feature: "login",
      status: "running",
      createdAt: expect.any(String)
    });

    expect(run).toHaveBeenCalledExactlyOnceWith("scenarios/login.md");
  });

  it("should reject a missing feature with HTTP 400", async () => {
    const response = await postExecution({});

    expect(response.status).toBe(400);

    expect(await response.json()).toEqual({
      error: "Feature is required"
    });

    expect(run).not.toHaveBeenCalled();
  });

  it("should reject an unknown feature with HTTP 400", async () => {
    const response = await postExecution({
      feature: "unknown"
    });

    expect(response.status).toBe(400);

    expect(await response.json()).toEqual({
      error: "Unknown feature"
    });

    expect(run).not.toHaveBeenCalled();
  });

  it("should return an existing execution with HTTP 200", async () => {
    const created = await postExecution({
      feature: "login"
    });

    expect(created.status).toBe(202);

    const execution = await created.json();

    const response = await getExecution(execution.id);

    expect(response.status).toBe(200);

    expect(await response.json()).toMatchObject({
      id: execution.id,
      feature: "login",
      status: "completed",
      result: "passed",
      runId: "300"
    });
  });

  it("should return HTTP 404 for an unknown execution", async () => {
    const response = await getExecution("unknown-id");

    expect(response.status).toBe(404);

    expect(await response.json()).toEqual({
      error: "Execution not found"
    });
  });

  it("should expose a failed process cleanup through the execution status", async () => {
    run.mockRejectedValueOnce(new ProcessCleanupError("Engine process group cleanup failed"));

    const created = await postExecution({
      feature: "login"
    });

    expect(created.status).toBe(202);

    const execution = await created.json();

    const response = await getExecution(execution.id);

    expect(response.status).toBe(200);

    expect(await response.json()).toMatchObject({
      id: execution.id,
      feature: "login",
      status: "error",
      error: "Engine process group cleanup failed",
      finishedAt: expect.any(String)
    });
  });

  it("should reject new executions with HTTP 503 after failed process cleanup", async () => {
    run.mockRejectedValueOnce(new ProcessCleanupError("Engine process group cleanup failed"));

    const first = await postExecution({
      feature: "login"
    });

    expect(first.status).toBe(202);

    await first.json();

    const response = await postExecution({
      feature: "filters"
    });

    expect(response.status).toBe(503);

    expect(await response.json()).toEqual({
      error: "Execution queue is blocked due to failed process cleanup"
    });

    expect(run).toHaveBeenCalledTimes(1);
  });

  it("should cancel queued executions after failed process cleanup", async () => {
    const deferred = createDeferred<EngineExecutionResult>();

    run.mockReturnValueOnce(deferred.promise);

    const firstResponse = await postExecution({
      feature: "login"
    });

    expect(firstResponse.status).toBe(202);

    const first = await firstResponse.json();

    const secondResponse = await postExecution({
      feature: "filters"
    });

    expect(secondResponse.status).toBe(202);

    const second = await secondResponse.json();

    expect(second.status).toBe("queued");

    deferred.reject(new ProcessCleanupError("Engine process group cleanup failed"));

    const firstStatus = await getExecution(first.id);

    expect(firstStatus.status).toBe(200);

    expect(await firstStatus.json()).toMatchObject({
      status: "error",
      error: "Engine process group cleanup failed"
    });

    const secondStatus = await getExecution(second.id);

    expect(secondStatus.status).toBe(200);

    const cancelled = await secondStatus.json();

    expect(cancelled).toMatchObject({
      status: "error",
      error: "Execution cancelled due to failed process cleanup",
      finishedAt: expect.any(String)
    });

    expect(cancelled.startedAt).toBeUndefined();

    const thirdResponse = await postExecution({
      feature: "order"
    });

    expect(thirdResponse.status).toBe(503);

    expect(await thirdResponse.json()).toEqual({
      error: "Execution queue is blocked due to failed process cleanup"
    });

    expect(run).toHaveBeenCalledTimes(1);
  });
});
