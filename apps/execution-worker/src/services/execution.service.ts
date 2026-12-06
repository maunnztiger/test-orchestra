import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { Execution } from "../models/execution.model";

const PROJECT_ROOT = path.resolve(__dirname, "../../../..");

const FEATURES = new Map<string, string>([
  ["login", "scenarios/login.md"],
  ["filters", "scenarios/filters.md"],
  ["order", "scenarios/order.md"]
]);

export class ExecutionService {
  private readonly executions = new Map<string, Execution>();
  private readonly queue: string[] = [];
  private running = false;

  supportsFeature(feature: string): boolean {
    return FEATURES.has(feature);
  }

  createExecution(feature: string): Execution {
    if (!this.supportsFeature(feature)) {
      throw new Error("Unknown feature");
    }

    const execution: Execution = {
      id: randomUUID(),
      feature,
      status: "queued",
      createdAt: new Date().toISOString()
    };

    this.executions.set(execution.id, execution);
    this.queue.push(execution.id);

    void this.processQueue();

    return { ...execution };
  }

  getExecution(id: string): Execution | undefined {
    const execution = this.executions.get(id);
    return execution ? { ...execution } : undefined;
  }

  private async processQueue(): Promise<void> {
    if (this.running) return;

    this.running = true;

    try {
      while (this.queue.length > 0) {
        const id = this.queue.shift();

        if (!id) continue;

        const execution = this.executions.get(id);

        if (!execution) continue;

        await this.execute(execution);
      }
    } finally {
      this.running = false;
    }
  }

  private async execute(execution: Execution): Promise<void> {
    execution.status = "running";
    execution.startedAt = new Date().toISOString();

    try {
      const scenarioPath = FEATURES.get(execution.feature);

      if (!scenarioPath) {
        throw new Error("Unknown feature");
      }

      const exitCode = await this.runProcess(scenarioPath);

      if (exitCode === 0 || exitCode === 1) {
        execution.status = "completed";
        execution.result = exitCode === 0 ? "passed" : "failed";
      } else {
        execution.status = "error";
        execution.error = `Engine exited with code ${exitCode}`;
      }
    } catch (error) {
      execution.status = "error";
      execution.error = error instanceof Error ? error.message : "Unknown execution error";
    } finally {
      execution.finishedAt = new Date().toISOString();
    }
  }

  private runProcess(scenarioPath: string): Promise<number> {
    return new Promise((resolve, reject) => {
      const child = spawn(
        "npm",
        ["run", "testorchestra", "--", "run", scenarioPath, "--report", "db"],
        {
          cwd: PROJECT_ROOT,
          shell: false,
          env: {
            ...process.env,
            CI: "true"
          },
          stdio: ["ignore", "inherit", "inherit"]
        }
      );

      child.once("error", reject);

      child.once("close", (code, signal) => {
        if (code === null) {
          reject(new Error(`Engine terminated by signal ${signal}`));
          return;
        }

        resolve(code);
      });
    });
  }
}
