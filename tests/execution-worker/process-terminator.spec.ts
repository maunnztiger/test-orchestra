import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LinuxProcessTerminator } from "../../apps/execution-worker/src/process/process-terminator";

function createSystemError(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(code), { code });
}

describe("LinuxProcessTerminator", () => {
  let terminator: LinuxProcessTerminator;

  beforeEach(() => {
    terminator = new LinuxProcessTerminator();

    vi.spyOn(process, "kill").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("terminate", () => {
    it("should send SIGTERM to the process group", () => {
      terminator.terminate(12345, "SIGTERM");

      expect(process.kill).toHaveBeenCalledExactlyOnceWith(-12345, "SIGTERM");
    });

    it("should send SIGKILL to the process group", () => {
      terminator.terminate(12345, "SIGKILL");

      expect(process.kill).toHaveBeenCalledExactlyOnceWith(-12345, "SIGKILL");
    });

    it("should ignore ESRCH when the process group no longer exists", () => {
      vi.mocked(process.kill).mockImplementationOnce(() => {
        throw createSystemError("ESRCH");
      });

      expect(() => {
        terminator.terminate(12345, "SIGTERM");
      }).not.toThrow();
    });

    it("should propagate permission errors", () => {
      vi.mocked(process.kill).mockImplementationOnce(() => {
        throw createSystemError("EPERM");
      });

      expect(() => {
        terminator.terminate(12345, "SIGTERM");
      }).toThrow("EPERM");
    });

    it("should propagate unexpected errors", () => {
      vi.mocked(process.kill).mockImplementationOnce(() => {
        throw new Error("Unexpected termination error");
      });

      expect(() => {
        terminator.terminate(12345, "SIGKILL");
      }).toThrow("Unexpected termination error");
    });
  });

  describe("isAlive", () => {
    it("should return true when the process group exists", () => {
      expect(terminator.isAlive(12345)).toBe(true);

      expect(process.kill).toHaveBeenCalledExactlyOnceWith(-12345, 0);
    });

    it("should return false when the process group no longer exists", () => {
      vi.mocked(process.kill).mockImplementationOnce(() => {
        throw createSystemError("ESRCH");
      });

      expect(terminator.isAlive(12345)).toBe(false);
    });

    it("should propagate permission errors", () => {
      vi.mocked(process.kill).mockImplementationOnce(() => {
        throw createSystemError("EPERM");
      });

      expect(() => {
        terminator.isAlive(12345);
      }).toThrow("EPERM");
    });

    it("should propagate unexpected errors", () => {
      vi.mocked(process.kill).mockImplementationOnce(() => {
        throw new Error("Unexpected process check error");
      });

      expect(() => {
        terminator.isAlive(12345);
      }).toThrow("Unexpected process check error");
    });
  });

  describe("PID validation", () => {
    const invalidPids = [
      0,
      1,
      -1,
      -12345,
      1.5,
      NaN,
      Infinity,
      -Infinity,
      Number.MAX_SAFE_INTEGER + 1
    ];

    it.each(invalidPids)("should reject invalid termination PID: %s", pid => {
      expect(() => {
        terminator.terminate(pid, "SIGTERM");
      }).toThrow("Invalid process group ID");

      expect(process.kill).not.toHaveBeenCalled();
    });

    it.each(invalidPids)("should reject invalid process check PID: %s", pid => {
      expect(() => {
        terminator.isAlive(pid);
      }).toThrow("Invalid process group ID");

      expect(process.kill).not.toHaveBeenCalled();
    });

    it("should accept the minimum valid process group ID", () => {
      terminator.terminate(2, "SIGTERM");

      expect(process.kill).toHaveBeenCalledExactlyOnceWith(-2, "SIGTERM");
    });
  });
});
