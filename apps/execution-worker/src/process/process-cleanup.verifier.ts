import { LinuxProcessReader, type ProcessReader } from "./linux-process.reader";

import { ProcessCleanupError } from "./process-cleanup.error";

export interface ProcessCleanupVerifier {
  verify(): void;
}

export class LinuxProcessCleanupVerifier implements ProcessCleanupVerifier {
  constructor(
    private readonly reader: ProcessReader = new LinuxProcessReader(),
    private readonly workerPid: number = process.pid
  ) {}

  verify(): void {
    try {
      const processes = this.reader.readProcesses();

      const initProcess = processes.find(process => process.pid === 1);

      const workerProcess = processes.find(process => process.pid === this.workerPid);

      if (
        this.workerPid <= 1 ||
        !initProcess ||
        initProcess.parentPid !== 0 ||
        !workerProcess ||
        workerProcess.parentPid !== 1 ||
        initProcess.state === "Z" ||
        workerProcess.state === "Z"
      ) {
        throw new Error("Unexpected worker process environment");
      }

      const remainingProcesses = processes.filter(
        process => process.pid !== 1 && process.pid !== this.workerPid
      );

      if (remainingProcesses.length > 0) {
        const details = remainingProcesses
          .map(
            process =>
              `PID=${process.pid}, ` + `PPID=${process.parentPid}, ` + `state=${process.state}`
          )
          .join("; ");

        throw new Error(`Unexpected remaining processes: ${details}`);
      }
    } catch (error) {
      throw new ProcessCleanupError("Process cleanup could not be verified", error);
    }
  }
}
