export type TerminationSignal = "SIGTERM" | "SIGKILL";

export interface ProcessTerminator {
  terminate(pid: number, signal: TerminationSignal): void;
  isAlive(pid: number): boolean;
}

function validatePid(pid: number): void {
  if (!Number.isSafeInteger(pid) || pid <= 1) {
    throw new Error(`Invalid process group ID: ${pid}`);
  }
}

function isProcessNotFound(error: unknown): boolean {
  return error instanceof Error && (error as NodeJS.ErrnoException).code === "ESRCH";
}

export class LinuxProcessTerminator implements ProcessTerminator {
  terminate(pid: number, signal: TerminationSignal): void {
    validatePid(pid);

    try {
      process.kill(-pid, signal);
    } catch (error) {
      if (!isProcessNotFound(error)) {
        throw error;
      }
    }
  }

  isAlive(pid: number): boolean {
    validatePid(pid);

    try {
      process.kill(-pid, 0);

      return true;
    } catch (error) {
      if (isProcessNotFound(error)) {
        return false;
      }

      throw error;
    }
  }
}
