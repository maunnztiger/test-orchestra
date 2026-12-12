import { EventEmitter, once } from "node:events";
import { PassThrough } from "node:stream";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { spawn } from "node:child_process";

import { EngineProcessRunner } from "../../apps/execution-worker/src/process/engine-process.runner";

vi.mock("node:child_process", () => ({
  spawn: vi.fn()
}));

const spawnMock = vi.mocked(spawn);

class MockChildProcess extends EventEmitter {
  readonly stdout = new PassThrough();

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
