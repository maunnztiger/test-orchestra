import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import path from "node:path";

import {
  parseExecutionResult,
  validateExecutionResult,
  type EngineExecutionResult
} from "../utils/execution-result.parser";

const PROJECT_ROOT = path.resolve(__dirname, "../../../..");

export interface ProcessRunner {
  run(scenarioPath: string): Promise<EngineExecutionResult>;
}

export class EngineProcessRunner implements ProcessRunner {
  run(scenarioPath: string): Promise<EngineExecutionResult> {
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

      stdout.on("error", error => {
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
