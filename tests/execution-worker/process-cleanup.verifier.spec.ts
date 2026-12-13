import { describe, it, expect, vi, beforeEach } from "vitest";

import { LinuxProcessCleanupVerifier } from "../../apps/execution-worker/src/process/process-cleanup.verifier";

import {
  type ProcessReader,
  type ProcessInfo
} from "../../apps/execution-worker/src/process/linux-process.reader";

import { ProcessCleanupError } from "../../apps/execution-worker/src/process/process-cleanup.error";

describe("LinuxProcessCleanupVerifier", () => {
  let readProcesses: ReturnType<typeof vi.fn<ProcessReader["readProcesses"]>>;

  let verifier: LinuxProcessCleanupVerifier;

  const workerPid = 7;

  function createIdleProcesses(): ProcessInfo[] {
    return [
      {
        pid: 1,
        parentPid: 0,
        state: "S"
      },
      {
        pid: workerPid,
        parentPid: 1,
        state: "S"
      }
    ];
  }

  beforeEach(() => {
    readProcesses = vi.fn<ProcessReader["readProcesses"]>();

    readProcesses.mockReturnValue(createIdleProcesses());

    verifier = new LinuxProcessCleanupVerifier({ readProcesses }, workerPid);
  });

  it("should accept a clean worker process environment", () => {
    expect(() => verifier.verify()).not.toThrow();

    expect(readProcesses).toHaveBeenCalledTimes(1);
  });

  it("should reject remaining worker child processes", () => {
    readProcesses.mockReturnValue([
      ...createIdleProcesses(),
      {
        pid: 42,
        parentPid: workerPid,
        state: "S"
      }
    ]);

    expect(() => verifier.verify()).toThrow(ProcessCleanupError);
  });

  it("should reject orphaned processes adopted by init", () => {
    readProcesses.mockReturnValue([
      ...createIdleProcesses(),
      {
        pid: 58,
        parentPid: 1,
        state: "S"
      }
    ]);

    expect(() => verifier.verify()).toThrow(ProcessCleanupError);
  });

  it("should reject external processes", () => {
    readProcesses.mockReturnValue([
      ...createIdleProcesses(),
      {
        pid: 27,
        parentPid: 0,
        state: "R"
      }
    ]);

    expect(() => verifier.verify()).toThrow(ProcessCleanupError);
  });

  it("should reject remaining zombie processes", () => {
    readProcesses.mockReturnValue([
      ...createIdleProcesses(),
      {
        pid: 58,
        parentPid: 1,
        state: "Z"
      }
    ]);

    expect(() => verifier.verify()).toThrow(ProcessCleanupError);
  });

  it("should reject a missing init process", () => {
    readProcesses.mockReturnValue([
      {
        pid: workerPid,
        parentPid: 1,
        state: "S"
      }
    ]);

    expect(() => verifier.verify()).toThrow(ProcessCleanupError);
  });

  it("should reject a missing worker process", () => {
    readProcesses.mockReturnValue([
      {
        pid: 1,
        parentPid: 0,
        state: "S"
      }
    ]);

    expect(() => verifier.verify()).toThrow(ProcessCleanupError);
  });

  it("should reject an unexpected worker parent PID", () => {
    readProcesses.mockReturnValue([
      {
        pid: 1,
        parentPid: 0,
        state: "S"
      },
      {
        pid: workerPid,
        parentPid: 42,
        state: "S"
      }
    ]);

    expect(() => verifier.verify()).toThrow(ProcessCleanupError);
  });

  it("should reject an unexpected init parent PID", () => {
    readProcesses.mockReturnValue([
      {
        pid: 1,
        parentPid: 42,
        state: "S"
      },
      {
        pid: workerPid,
        parentPid: 1,
        state: "S"
      }
    ]);

    expect(() => verifier.verify()).toThrow(ProcessCleanupError);
  });

  it("should reject a worker running as PID 1", () => {
    const invalidVerifier = new LinuxProcessCleanupVerifier({ readProcesses }, 1);

    expect(() => invalidVerifier.verify()).toThrow(ProcessCleanupError);
  });

  it("should reject a zombie init process", () => {
    readProcesses.mockReturnValue([
      {
        pid: 1,
        parentPid: 0,
        state: "Z"
      },
      {
        pid: workerPid,
        parentPid: 1,
        state: "S"
      }
    ]);

    expect(() => verifier.verify()).toThrow(ProcessCleanupError);
  });

  it("should reject a zombie worker process", () => {
    readProcesses.mockReturnValue([
      {
        pid: 1,
        parentPid: 0,
        state: "S"
      },
      {
        pid: workerPid,
        parentPid: 1,
        state: "Z"
      }
    ]);

    expect(() => verifier.verify()).toThrow(ProcessCleanupError);
  });

  it("should reject an empty process snapshot", () => {
    readProcesses.mockReturnValue([]);

    expect(() => verifier.verify()).toThrow(ProcessCleanupError);
  });

  it("should preserve the original process reader error", () => {
    const readerError = new Error("Permission denied");

    readProcesses.mockImplementation(() => {
      throw readerError;
    });

    expect(() => verifier.verify()).toThrow(
      expect.objectContaining({
        name: "ProcessCleanupError",
        message: "Process cleanup could not be verified",
        cause: readerError
      })
    );
  });

  it("should include remaining process details in the error cause", () => {
    readProcesses.mockReturnValue([
      ...createIdleProcesses(),
      {
        pid: 58,
        parentPid: 1,
        state: "S"
      },
      {
        pid: 59,
        parentPid: 58,
        state: "R"
      }
    ]);

    expect(() => verifier.verify()).toThrow(
      expect.objectContaining({
        name: "ProcessCleanupError",
        message: "Process cleanup could not be verified",
        cause: expect.objectContaining({
          message:
            "Unexpected remaining processes: " +
            "PID=58, PPID=1, state=S; " +
            "PID=59, PPID=58, state=R"
        })
      })
    );
  });
});
