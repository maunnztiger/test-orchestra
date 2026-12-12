import { randomUUID } from "node:crypto";

import { Execution } from "../models/execution.model";

import { EngineProcessRunner, type ProcessRunner } from "../process/engine-process.runner";

const FEATURES = new Map<string, string>([
  ["login", "scenarios/login.md"],
  ["filters", "scenarios/filters.md"],
  ["order", "scenarios/order.md"]
]);

export class ExecutionService {
  private readonly executions = new Map<string, Execution>();
  private readonly queue: string[] = [];
  private running = false;

  constructor(private readonly processRunner: ProcessRunner = new EngineProcessRunner()) {}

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

      const result = await this.processRunner.run(scenarioPath);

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
}
