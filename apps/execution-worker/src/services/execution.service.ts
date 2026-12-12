import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import path from "node:path";

import { Execution } from "../models/execution.model";

import {
  parseExecutionResult,
  validateExecutionResult,
  type EngineExecutionResult
} from "../utils/execution-result.parser";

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

      const result = await this.runProcess(scenarioPath);

      execution.status = "completed";
      execution.result = result.result;
      execution.runId = result.runId;
    } catch (error) {
      execution.status = "error";
      execution.error = error instanceof Error ? error.message : "Unknown execution error";
    } finally {
      execution.finishedAt = new Date().toISOString();
    }
  }

  private runProcess(scenarioPath: string): Promise<EngineExecutionResult> {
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
          stdio: ["ignore", "pipe", "inherit"]
        }
      );

      let executionResult: EngineExecutionResult | undefined;
      let parsingError: Error | undefined;

      const stdout = createInterface({
        input: child.stdout,
        crlfDelay: Infinity
      });

      stdout.on("line", line => {
        console.log(line);

        if (parsingError) return;

        try {
          const result = parseExecutionResult(line);

          if (!result) return;

          if (executionResult) {
            throw new Error("Engine returned multiple execution results");
          }

          executionResult = result;
        } catch (error) {
          parsingError =
            error instanceof Error ? error : new Error("Unknown execution result parsing error");
        }
      });

      child.stdout.on("error", error => {
        parsingError ??= error;
      });

      child.once("error", error => {
        stdout.close();
        reject(error);
      });

      child.once("close", (code, signal) => {
        stdout.close();

        if (code === null) {
          reject(new Error(`Engine terminated by signal ${signal}`));
          return;
        }

        if (parsingError) {
          reject(parsingError);
          return;
        }

        try {
          const result = validateExecutionResult(code, executionResult);

          resolve(result);
        } catch (error) {
          reject(error);
        }
      });
    });
  }
}
