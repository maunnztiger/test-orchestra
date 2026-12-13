import { EventEmitter, once } from "node:events";
import { PassThrough } from "node:stream";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { spawn } from "node:child_process";
import type { ProcessCleanupVerifier } from "../../apps/execution-worker/src/process/process-cleanup.verifier";
import { EngineProcessRunner } from "../../apps/execution-worker/src/process/engine-process.runner";
import type { ProcessTerminator } from "../../apps/execution-worker/src/process/process-terminator";

import { ProcessCleanupError } from "../../apps/execution-worker/src/process/process-cleanup.error";

vi.mock("node:child_process", () => ({
  spawn: vi.fn()
}));

const spawnMock = vi.mocked(spawn);

class MockChildProcess extends EventEmitter {
  readonly stdout = new PassThrough();

  pid: number | undefined = undefined;

  async finish(code: number | null, signal: NodeJS.Signals | null = null): Promise<void> {
    const ended = once(this.stdout, "end");

    this.stdout.end();

    await ended;

    this.emit("close", code, signal);
  }
}

function createResultLine(runId: string, result: "passed" | "failed" = "passed"): string {
  return `TESTORCHESTRA_RESULT=${JSON.stringify({
    status: "completed",
    result,
    runId
  })}`;
}
describe("EngineProcessRunner - Pre-Execution Verification", () => {
  let runner: EngineProcessRunner;
  let child: MockChildProcess;

  let verify: ReturnType<typeof vi.fn<ProcessCleanupVerifier["verify"]>>;

  beforeEach(() => {
    vi.resetAllMocks();

    child = new MockChildProcess();

    spawnMock.mockReturnValue(child as unknown as ReturnType<typeof spawn>);

    verify = vi.fn<ProcessCleanupVerifier["verify"]>();

    runner = new EngineProcessRunner(
      {
        timeoutMs: 1000,
        killGraceMs: 500
      },
      {
        terminate: vi.fn<ProcessTerminator["terminate"]>(),
        isAlive: vi.fn<ProcessTerminator["isAlive"]>()
      },
      {
        verify
      }
    );

    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    child.stdout.destroy();

    vi.restoreAllMocks();
  });

  it("should spawn the engine after successful pre-execution verification", async () => {
    const execution = runner.run("scenarios/login.md");

    expect(verify).toHaveBeenCalledTimes(1);

    expect(spawnMock).toHaveBeenCalledTimes(1);

    expect(verify.mock.invocationCallOrder[0]).toBeLessThan(spawnMock.mock.invocationCallOrder[0]);

    child.stdout.write(`${createResultLine("202")}\n`);

    await child.finish(0);

    await expect(execution).resolves.toEqual({
      status: "completed",
      result: "passed",
      runId: "202"
    });
  });

  it("should not spawn the engine when pre-execution verification fails", async () => {
    verify.mockImplementation(() => {
      throw new ProcessCleanupError("Unexpected remaining processes");
    });

    await expect(runner.run("scenarios/login.md")).rejects.toBeInstanceOf(ProcessCleanupError);

    expect(verify).toHaveBeenCalledTimes(1);

    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("should preserve the original ProcessCleanupError", async () => {
    const cleanupError = new ProcessCleanupError(
      "Unexpected remaining processes",
      new Error("PID=58, PPID=1, state=S")
    );

    verify.mockImplementation(() => {
      throw cleanupError;
    });

    await expect(runner.run("scenarios/login.md")).rejects.toBe(cleanupError);

    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("should wrap unexpected verifier errors in ProcessCleanupError", async () => {
    const verifierError = new Error("Permission denied");

    verify.mockImplementation(() => {
      throw verifierError;
    });

    const error = await runner.run("scenarios/login.md").catch((error: unknown) => error);

    expect(error).toBeInstanceOf(ProcessCleanupError);

    expect(error).toMatchObject({
      name: "ProcessCleanupError",
      message: "Pre-execution process cleanup could not be verified",
      cause: verifierError
    });

    expect(spawnMock).not.toHaveBeenCalled();
  });
});
describe("EngineProcessRunner", () => {
  let runner: EngineProcessRunner;
  let child: MockChildProcess;

  beforeEach(() => {
    vi.resetAllMocks();

    child = new MockChildProcess();

    spawnMock.mockReturnValue(child as unknown as ReturnType<typeof spawn>);

    runner = new EngineProcessRunner();

    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    child.stdout.destroy();

    vi.restoreAllMocks();
  });

  it("should spawn the engine with the correct arguments", async () => {
    const execution = runner.run("scenarios/login.md");

    expect(spawnMock).toHaveBeenCalledExactlyOnceWith(
      "npm",
      ["run", "testorchestra", "--", "run", "scenarios/login.md", "--report", "db"],
      {
        cwd: path.resolve(process.cwd()),
        shell: false,
        detached: true,
        env: {
          ...process.env,
          CI: "true"
        },
        stdio: ["ignore", "pipe", "inherit"]
      }
    );

    child.stdout.write(`${createResultLine("160")}\n`);

    await child.finish(0);

    await expect(execution).resolves.toMatchObject({
      runId: "160"
    });
  });

  it("should resolve a successful execution", async () => {
    const execution = runner.run("scenarios/login.md");

    child.stdout.write(`${createResultLine("161")}\n`);

    await child.finish(0);

    await expect(execution).resolves.toEqual({
      status: "completed",
      result: "passed",
      runId: "161"
    });
  });

  it("should resolve a failed test execution", async () => {
    const execution = runner.run("scenarios/filters.md");

    child.stdout.write(`${createResultLine("162", "failed")}\n`);

    await child.finish(1);

    await expect(execution).resolves.toEqual({
      status: "completed",
      result: "failed",
      runId: "162"
    });
  });

  it("should ignore regular console output", async () => {
    const execution = runner.run("scenarios/login.md");

    child.stdout.write("Starting execution\n");
    child.stdout.write("BrowserContext created\n");
    child.stdout.write(`${createResultLine("163")}\n`);
    child.stdout.write("Execution finished\n");

    await child.finish(0);

    await expect(execution).resolves.toEqual({
      status: "completed",
      result: "passed",
      runId: "163"
    });

    expect(console.log).toHaveBeenCalledWith("Starting execution");

    expect(console.log).toHaveBeenCalledWith("Execution finished");
  });

  it("should handle fragmented stdout output", async () => {
    const execution = runner.run("scenarios/login.md");

    const line = createResultLine("9007199254740993");

    child.stdout.write(line.slice(0, 10));
    child.stdout.write(line.slice(10, 30));
    child.stdout.write(line.slice(30));
    child.stdout.write("\n");

    await child.finish(0);

    await expect(execution).resolves.toEqual({
      status: "completed",
      result: "passed",
      runId: "9007199254740993"
    });
  });

  it("should handle CRLF line endings", async () => {
    const execution = runner.run("scenarios/login.md");

    child.stdout.write("Starting execution\r\n");
    child.stdout.write(`${createResultLine("165")}\r\n`);

    await child.finish(0);

    await expect(execution).resolves.toMatchObject({
      status: "completed",
      runId: "165"
    });
  });

  it("should handle a final line without a newline", async () => {
    const execution = runner.run("scenarios/login.md");

    child.stdout.write(createResultLine("166"));

    await child.finish(0);

    await expect(execution).resolves.toMatchObject({
      status: "completed",
      runId: "166"
    });
  });

  it("should reject duplicate execution results", async () => {
    const execution = runner.run("scenarios/login.md");

    const assertion = expect(execution).rejects.toThrow(
      "Engine returned multiple execution results"
    );

    child.stdout.write(`${createResultLine("167")}\n`);
    child.stdout.write(`${createResultLine("168")}\n`);

    await child.finish(0);

    await assertion;
  });

  it("should reject invalid execution result JSON", async () => {
    const execution = runner.run("scenarios/login.md");

    const assertion = expect(execution).rejects.toThrow("Invalid execution result JSON");

    child.stdout.write("TESTORCHESTRA_RESULT={invalid}\n");

    await child.finish(0);

    await assertion;
  });

  it("should reject a missing execution result", async () => {
    const execution = runner.run("scenarios/login.md");

    const assertion = expect(execution).rejects.toThrow(
      "Engine did not return an execution result"
    );

    child.stdout.write("Execution finished\n");

    await child.finish(0);

    await assertion;
  });

  it("should reject a technical exit code", async () => {
    const execution = runner.run("scenarios/login.md");

    const assertion = expect(execution).rejects.toThrow("Engine exited with code 2");

    await child.finish(2);

    await assertion;
  });

  it("should reject an inconsistent exit code", async () => {
    const execution = runner.run("scenarios/login.md");

    const assertion = expect(execution).rejects.toThrow(
      "Execution result does not match engine exit code"
    );

    child.stdout.write(`${createResultLine("169")}\n`);

    await child.finish(1);

    await assertion;
  });

  it("should reject when the engine is terminated by a signal", async () => {
    const execution = runner.run("scenarios/login.md");

    const assertion = expect(execution).rejects.toThrow("Engine terminated by signal SIGTERM");

    await child.finish(null, "SIGTERM");

    await assertion;
  });

  it("should reject a spawn error", async () => {
    const execution = runner.run("scenarios/login.md");

    const assertion = expect(execution).rejects.toThrow("spawn npm ENOENT");

    child.emit("error", new Error("spawn npm ENOENT"));

    await assertion;
  });

  it("should reject a stdout stream error", async () => {
    const execution = runner.run("scenarios/login.md");

    const assertion = expect(execution).rejects.toThrow("stdout stream failed");

    child.stdout.emit("error", new Error("stdout stream failed"));

    await child.finish(0);

    await assertion;
  });
});
describe("EngineProcessRunner - Post-Execution Verification", () => {
  let runner: EngineProcessRunner;
  let child: MockChildProcess;

  let verify: ReturnType<typeof vi.fn<ProcessCleanupVerifier["verify"]>>;

  let terminate: ReturnType<typeof vi.fn<ProcessTerminator["terminate"]>>;

  let isAlive: ReturnType<typeof vi.fn<ProcessTerminator["isAlive"]>>;

  beforeEach(() => {
    vi.resetAllMocks();

    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "Date"]
    });

    child = new MockChildProcess();
    child.pid = 12345;

    spawnMock.mockReturnValue(child as unknown as ReturnType<typeof spawn>);

    verify = vi.fn<ProcessCleanupVerifier["verify"]>();
    terminate = vi.fn<ProcessTerminator["terminate"]>();
    isAlive = vi.fn<ProcessTerminator["isAlive"]>();

    runner = new EngineProcessRunner(
      {
        timeoutMs: 1000,
        killGraceMs: 500
      },
      {
        terminate,
        isAlive
      },
      {
        verify
      }
    );

    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    child.stdout.destroy();

    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("should verify cleanup after successful execution", async () => {
    const execution = runner.run("scenarios/login.md");

    expect(verify).toHaveBeenCalledTimes(1);

    child.stdout.write(`${createResultLine("203")}\n`);

    await child.finish(0);

    await expect(execution).resolves.toEqual({
      status: "completed",
      result: "passed",
      runId: "203"
    });

    expect(verify).toHaveBeenCalledTimes(2);
    expect(terminate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("should verify cleanup after a failed test execution", async () => {
    const execution = runner.run("scenarios/filters.md");

    child.stdout.write(`${createResultLine("204", "failed")}\n`);

    await child.finish(1);

    await expect(execution).resolves.toEqual({
      status: "completed",
      result: "failed",
      runId: "204"
    });

    expect(verify).toHaveBeenCalledTimes(2);
    expect(terminate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("should wait until remaining processes have terminated", async () => {
    verify
      .mockImplementationOnce(() => {})
      .mockImplementationOnce(() => {
        throw new ProcessCleanupError("Unexpected remaining processes");
      })
      .mockImplementationOnce(() => {
        throw new ProcessCleanupError("Unexpected remaining processes");
      });

    const execution = runner.run("scenarios/login.md");

    const onSettled = vi.fn();

    const outcome = execution.then(
      result => {
        onSettled();
        return { result, error: undefined };
      },
      error => {
        onSettled();
        return { result: undefined, error };
      }
    );

    child.stdout.write(`${createResultLine("205")}\n`);

    await child.finish(0);

    expect(verify).toHaveBeenCalledTimes(2);
    expect(onSettled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(100);

    expect(verify).toHaveBeenCalledTimes(3);
    expect(onSettled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(100);

    expect(verify).toHaveBeenCalledTimes(4);

    expect(await outcome).toEqual({
      result: {
        status: "completed",
        result: "passed",
        runId: "205"
      },
      error: undefined
    });

    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(terminate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("should reject when cleanup cannot be verified within the deadline", async () => {
    const cleanupError = new ProcessCleanupError("Unexpected remaining processes");

    verify
      .mockImplementationOnce(() => {})
      .mockImplementation(() => {
        throw cleanupError;
      });

    const execution = runner.run("scenarios/login.md");

    const onSettled = vi.fn();

    const outcome = execution.then(
      result => {
        onSettled();
        return { result, error: undefined };
      },
      error => {
        onSettled();
        return { result: undefined, error };
      }
    );

    child.stdout.write(`${createResultLine("206")}\n`);

    await child.finish(0);

    await vi.advanceTimersByTimeAsync(4999);

    expect(onSettled).not.toHaveBeenCalled();
    expect(terminate).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    const { error } = await outcome;

    expect(error).toBeInstanceOf(ProcessCleanupError);

    expect(error).toMatchObject({
      name: "ProcessCleanupError",
      message: "Post-execution process cleanup could not be verified",
      cause: cleanupError
    });

    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(terminate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("should verify cleanup after a technical execution failure", async () => {
    const execution = runner.run("scenarios/login.md");

    const outcome = execution.catch((error: unknown) => error);

    await child.finish(2);

    expect(await outcome).toMatchObject({
      message: "Engine exited with code 2"
    });

    expect(verify).toHaveBeenCalledTimes(2);
    expect(terminate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("should verify cleanup after signal termination", async () => {
    const execution = runner.run("scenarios/login.md");

    const outcome = execution.catch((error: unknown) => error);

    await child.finish(null, "SIGTERM");

    expect(await outcome).toMatchObject({
      message: "Engine terminated by signal SIGTERM"
    });

    expect(verify).toHaveBeenCalledTimes(2);
    expect(terminate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("should verify cleanup after an execution result parsing error", async () => {
    const execution = runner.run("scenarios/login.md");

    const outcome = execution.catch((error: unknown) => error);

    child.stdout.write("TESTORCHESTRA_RESULT={invalid}\n");

    await child.finish(0);

    expect(await outcome).toMatchObject({
      message: "Invalid execution result JSON"
    });

    expect(verify).toHaveBeenCalledTimes(2);
    expect(terminate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("should prioritize cleanup failure over a technical execution failure", async () => {
    const cleanupError = new ProcessCleanupError("Unexpected remaining processes");

    verify
      .mockImplementationOnce(() => {})
      .mockImplementation(() => {
        throw cleanupError;
      });

    const execution = runner.run("scenarios/login.md");

    const outcome = execution.catch((error: unknown) => error);

    await child.finish(2);

    await vi.advanceTimersByTimeAsync(5000);

    const error = await outcome;

    expect(error).toBeInstanceOf(ProcessCleanupError);

    expect(error).toMatchObject({
      message: "Post-execution process cleanup could not be verified",
      cause: cleanupError
    });

    expect(terminate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("should prioritize cleanup failure over an execution result parsing error", async () => {
    const cleanupError = new ProcessCleanupError("Unexpected remaining processes");

    verify
      .mockImplementationOnce(() => {})
      .mockImplementation(() => {
        throw cleanupError;
      });

    const execution = runner.run("scenarios/login.md");

    const outcome = execution.catch((error: unknown) => error);

    child.stdout.write("TESTORCHESTRA_RESULT={invalid}\n");

    await child.finish(0);

    await vi.advanceTimersByTimeAsync(5000);

    const error = await outcome;

    expect(error).toBeInstanceOf(ProcessCleanupError);

    expect(error).toMatchObject({
      message: "Post-execution process cleanup could not be verified",
      cause: cleanupError
    });

    expect(terminate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("should preserve fail-closed timeout handling when cleanup verification is enabled", async () => {
    isAlive.mockReturnValue(true);

    const execution = runner.run("scenarios/login.md");

    const outcome = execution.catch((error: unknown) => error);

    expect(verify).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);

    expect(terminate).toHaveBeenCalledExactlyOnceWith(12345, "SIGTERM");

    isAlive.mockReturnValue(false);

    await child.finish(null, "SIGTERM");

    const error = await outcome;

    expect(error).toBeInstanceOf(ProcessCleanupError);

    expect(error).toMatchObject({
      message: "Execution timed out; complete process cleanup cannot be guaranteed",
      cause: expect.objectContaining({
        message: "Execution timed out after 1000 ms"
      })
    });

    expect(verify).toHaveBeenCalledTimes(1);
    expect(terminate).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
describe("EngineProcessRunner - Timeout Handling", () => {
  let runner: EngineProcessRunner;
  let child: MockChildProcess;

  let terminate: ReturnType<typeof vi.fn<ProcessTerminator["terminate"]>>;

  let isAlive: ReturnType<typeof vi.fn<ProcessTerminator["isAlive"]>>;

  beforeEach(() => {
    vi.resetAllMocks();

    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "Date"]
    });

    child = new MockChildProcess();
    child.pid = 12345;

    spawnMock.mockReturnValue(child as unknown as ReturnType<typeof spawn>);

    terminate = vi.fn<ProcessTerminator["terminate"]>();

    isAlive = vi.fn<ProcessTerminator["isAlive"]>();
    isAlive.mockReturnValue(true);

    runner = new EngineProcessRunner(
      {
        timeoutMs: 1000,
        killGraceMs: 500
      },
      {
        terminate,
        isAlive
      }
    );

    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    child.stdout.destroy();

    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("should not terminate the process before the timeout", async () => {
    const execution = runner.run("scenarios/login.md");

    await vi.advanceTimersByTimeAsync(999);

    expect(terminate).not.toHaveBeenCalled();

    child.stdout.write(createResultLine("200") + "\n");

    await child.finish(0);

    await expect(execution).resolves.toMatchObject({
      status: "completed",
      result: "passed",
      runId: "200"
    });

    expect(terminate).not.toHaveBeenCalled();
  });
  it("should reject with ProcessCleanupError after successful SIGTERM cleanup", async () => {
    const execution = runner.run("scenarios/login.md");

    // Handle the rejection before advancing the timers.
    const outcome = execution.then(
      result => ({ result, error: undefined }),
      error => ({ result: undefined, error })
    );

    await vi.advanceTimersByTimeAsync(1000);

    expect(terminate).toHaveBeenCalledExactlyOnceWith(12345, "SIGTERM");

    isAlive.mockReturnValue(false);

    await child.finish(null, "SIGTERM");

    const { error } = await outcome;

    expect(error).toBeInstanceOf(ProcessCleanupError);

    expect(error).toMatchObject({
      name: "ProcessCleanupError",
      message: "Execution timed out; complete process cleanup cannot be guaranteed",
      cause: expect.objectContaining({
        message: "Execution timed out after 1000 ms"
      })
    });

    expect(terminate).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("should reject with ProcessCleanupError after successful SIGKILL cleanup", async () => {
    const execution = runner.run("scenarios/login.md");

    // Handle the rejection before advancing the timers.
    const outcome = execution.then(
      result => ({ result, error: undefined }),
      error => ({ result: undefined, error })
    );

    await vi.advanceTimersByTimeAsync(1000);

    expect(terminate).toHaveBeenNthCalledWith(1, 12345, "SIGTERM");

    await vi.advanceTimersByTimeAsync(499);

    expect(terminate).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);

    expect(terminate).toHaveBeenNthCalledWith(2, 12345, "SIGKILL");

    isAlive.mockReturnValue(false);

    await child.finish(null, "SIGKILL");

    const { error } = await outcome;

    expect(error).toBeInstanceOf(ProcessCleanupError);

    expect(error).toMatchObject({
      name: "ProcessCleanupError",
      message: "Execution required SIGKILL; complete process cleanup cannot be guaranteed",
      cause: expect.objectContaining({
        message: "Execution timed out after 1000 ms"
      })
    });

    expect(terminate).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("should reject with ProcessCleanupError after delayed SIGKILL cleanup", async () => {
    const execution = runner.run("scenarios/login.md");

    const assertion = expect(execution).rejects.toMatchObject({
      name: "ProcessCleanupError",
      message: "Execution required SIGKILL; complete process cleanup cannot be guaranteed",
      cause: expect.objectContaining({
        message: "Execution timed out after 1000 ms"
      })
    });

    const typeAssertion = expect(execution).rejects.toBeInstanceOf(ProcessCleanupError);

    await vi.advanceTimersByTimeAsync(1000);

    expect(terminate).toHaveBeenNthCalledWith(1, 12345, "SIGTERM");

    await vi.advanceTimersByTimeAsync(500);

    expect(terminate).toHaveBeenNthCalledWith(2, 12345, "SIGKILL");

    await child.finish(null, "SIGKILL");

    // The main process has exited, but the process group still exists.
    await vi.advanceTimersByTimeAsync(300);

    expect(vi.getTimerCount()).toBeGreaterThan(0);

    // The remaining processes have now terminated.
    isAlive.mockReturnValue(false);

    await vi.advanceTimersByTimeAsync(100);

    await assertion;
    await typeAssertion;

    expect(terminate).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("should reject with ProcessCleanupError when termination fails", async () => {
    terminate.mockImplementation(() => {
      throw new Error("Permission denied");
    });

    const execution = runner.run("scenarios/login.md");

    const assertion = expect(execution).rejects.toBeInstanceOf(ProcessCleanupError);

    await vi.advanceTimersByTimeAsync(1000);

    await assertion;
  });

  it("should reject with ProcessCleanupError when the process group survives", async () => {
    const execution = runner.run("scenarios/login.md");

    const assertion = expect(execution).rejects.toBeInstanceOf(ProcessCleanupError);

    await vi.advanceTimersByTimeAsync(1000);

    await vi.advanceTimersByTimeAsync(500);

    expect(terminate).toHaveBeenNthCalledWith(2, 12345, "SIGKILL");

    await child.finish(null, "SIGKILL");

    await vi.advanceTimersByTimeAsync(5000);

    await assertion;
  });

  it("should clear the timeout after successful execution", async () => {
    const execution = runner.run("scenarios/login.md");

    child.stdout.write(createResultLine("201") + "\n");

    await child.finish(0);

    await expect(execution).resolves.toMatchObject({
      status: "completed",
      result: "passed",
      runId: "201"
    });

    await vi.advanceTimersByTimeAsync(10000);

    expect(terminate).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
