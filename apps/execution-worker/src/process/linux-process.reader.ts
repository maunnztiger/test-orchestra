import { readdirSync, readFileSync } from "node:fs";

export interface ProcessInfo {
  pid: number;
  parentPid: number;
  state: string;
}

export interface ProcessReader {
  readProcesses(): ProcessInfo[];
}

export class LinuxProcessReader implements ProcessReader {
  constructor(private readonly procPath: string = "/proc") {}

  readProcesses(): ProcessInfo[] {
    const processes: ProcessInfo[] = [];

    const entries = readdirSync(this.procPath);

    for (const entry of entries) {
      if (!/^\d+$/.test(entry)) {
        continue;
      }

      try {
        const status = readFileSync(`${this.procPath}/${entry}/status`, "utf8");

        const pid = status.match(/^Pid:\s+(\d+)$/m);
        const parentPid = status.match(/^PPid:\s+(\d+)$/m);
        const state = status.match(/^State:\s+([A-Z])/m);

        if (!pid || !parentPid || !state) {
          throw new Error(`Unable to read process information for PID ${entry}`);
        }

        processes.push({
          pid: Number(pid[1]),
          parentPid: Number(parentPid[1]),
          state: state[1]
        });
      } catch (error) {
        if (error instanceof Error && (error as NodeJS.ErrnoException).code === "ENOENT") {
          // The process terminated during inspection.
          continue;
        }

        throw error;
      }
    }

    return processes.sort((a, b) => a.pid - b.pid);
  }
}
