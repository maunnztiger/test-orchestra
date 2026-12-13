import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import path from "node:path";

import { loadExecutionConfig, type ExecutionConfig } from "../config/execution.config";

import { LinuxProcessTerminator, type ProcessTerminator } from "./process-terminator";

import { ProcessCleanupError } from "./process-cleanup.error";
import type { ProcessCleanupVerifier } from "./process-cleanup.verifier";

import {
  parseExecutionResult,
  validateExecutionResult,
  type EngineExecutionResult
} from "../utils/execution-result.parser";

const PROJECT_ROOT = path.resolve(__dirname, "../../../..");

const CLEANUP_POLL_MS = 100;
const CLEANUP_TIMEOUT_MS = 5_000;

export interface ProcessRunner {
  run(scenarioPath: string): Promise<EngineExecutionResult>;
}

export class EngineProcessRunner implements ProcessRunner {
  constructor(
    private readonly config: ExecutionConfig = loadExecutionConfig(),
    private readonly terminator: ProcessTerminator = new LinuxProcessTerminator(),
    private readonly cleanupVerifier?: ProcessCleanupVerifier
  ) {}

  run(scenarioPath: string): Promise<EngineExecutionResult> {
    try {
      this.cleanupVerifier?.verify();
    } catch (error) {
      return Promise.reject(
        error instanceof ProcessCleanupError
          ? error
          : new ProcessCleanupError("Pre-execution process cleanup could not be verified", error)
      );
    }

    return new Promise((resolve, reject) => {
      const child = spawn(
        "npm",
        ["run", "testorchestra", "--", "run", scenarioPath, "--report", "db"],
        {
          cwd: PROJECT_ROOT,
          shell: false,
          detached: true,
          env: {
            ...process.env,
            CI: "true"
          },
          stdio: ["ignore", "pipe", "inherit"]
        }
      );

      let executionResult: EngineExecutionResult | undefined;
      let parsingError: Error | undefined;

      let settled = false;
      let timedOut = false;
      let childClosed = false;
      let forceKillRequired = false;

      let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
      let killTimer: ReturnType<typeof setTimeout> | undefined;
      let cleanupTimer: ReturnType<typeof setTimeout> | undefined;

      const stdout = createInterface({
        input: child.stdout,
        crlfDelay: Infinity
      });

      const clearTimers = (): void => {
        clearTimeout(timeoutTimer);
        clearTimeout(killTimer);
        clearTimeout(cleanupTimer);
      };

      const fail = (error: Error): void => {
        if (settled) return;

        settled = true;

        clearTimers();
        stdout.close();

        reject(error);
      };

      const succeed = (result: EngineExecutionResult): void => {
        if (settled) return;

        settled = true;

        clearTimers();
        stdout.close();

        resolve(result);
      };

      const timeoutError = (): Error =>
        new Error(`Execution timed out after ${this.config.timeoutMs} ms`);

      const cleanupFailed = (cause: unknown): void => {
        fail(new ProcessCleanupError("Engine process group cleanup failed", cause));
      };

      const finishTimeout = (): void => {
        if (forceKillRequired) {
          fail(
            new ProcessCleanupError(
              "Execution required SIGKILL; complete process cleanup cannot be guaranteed",
              timeoutError()
            )
          );

          return;
        }

        fail(
          new ProcessCleanupError(
            "Execution timed out; complete process cleanup cannot be guaranteed",
            timeoutError()
          )
        );
      };

      const verifyCleanup = (deadline: number): void => {
        if (settled) return;

        try {
          const pid = child.pid;

          if (pid === undefined) {
            throw new Error("Engine process PID unavailable");
          }

          if (childClosed && !this.terminator.isAlive(pid)) {
            finishTimeout();

            return;
          }

          if (Date.now() >= deadline) {
            throw new Error("Engine process group did not terminate");
          }

          cleanupTimer = setTimeout(() => verifyCleanup(deadline), CLEANUP_POLL_MS);
        } catch (error) {
          cleanupFailed(error);
        }
      };
      const verifyPostExecutionCleanup = (deadline: number, onVerified: () => void): void => {
        if (settled) return;

        try {
          this.cleanupVerifier?.verify();
        } catch (error) {
          if (Date.now() >= deadline) {
            fail(
              new ProcessCleanupError("Post-execution process cleanup could not be verified", error)
            );

            return;
          }

          cleanupTimer = setTimeout(
            () => verifyPostExecutionCleanup(deadline, onVerified),
            CLEANUP_POLL_MS
          );

          return;
        }

        onVerified();
      };
      const handleTimeout = (): void => {
        if (settled) return;

        timedOut = true;

        try {
          const pid = child.pid;

          if (pid === undefined) {
            throw new Error("Engine process PID unavailable");
          }

          this.terminator.terminate(pid, "SIGTERM");

          killTimer = setTimeout(() => {
            if (settled) return;

            try {
              if (this.terminator.isAlive(pid)) {
                forceKillRequired = true;

                this.terminator.terminate(pid, "SIGKILL");
              }

              verifyCleanup(Date.now() + CLEANUP_TIMEOUT_MS);
            } catch (error) {
              cleanupFailed(error);
            }
          }, this.config.killGraceMs);
        } catch (error) {
          cleanupFailed(error);
        }
      };

      stdout.on("line", line => {
        console.log(line);

        if (parsingError || settled || timedOut) return;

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
        if (timedOut || child.pid !== undefined) {
          cleanupFailed(error);

          return;
        }

        fail(error);
      });

      child.once("close", (code, signal) => {
        childClosed = true;

        stdout.close();

        if (settled) return;

        if (timedOut) {
          try {
            const pid = child.pid;

            if (pid !== undefined && !this.terminator.isAlive(pid)) {
              finishTimeout();
            }
          } catch (error) {
            cleanupFailed(error);
          }

          return;
        }

        // The engine has terminated.
        // Stop the execution timeout before verifying cleanup.
        clearTimeout(timeoutTimer);

        const completeExecution = (): void => {
          if (code === null) {
            fail(new Error(`Engine terminated by signal ${signal}`));

            return;
          }

          if (parsingError) {
            fail(parsingError);

            return;
          }

          try {
            const result = validateExecutionResult(code, executionResult);

            succeed(result);
          } catch (error) {
            fail(error instanceof Error ? error : new Error("Unknown execution error"));
          }
        };

        verifyPostExecutionCleanup(Date.now() + CLEANUP_TIMEOUT_MS, completeExecution);
      });

      timeoutTimer = setTimeout(handleTimeout, this.config.timeoutMs);
    });
  }
}
