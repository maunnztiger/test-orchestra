import express from "express";

import { createExecutionsRouter } from "./routes/executions.routes";
import { ExecutionService } from "./services/execution.service";
import { EngineProcessRunner } from "./process/engine-process.runner";
import { LinuxProcessTerminator } from "./process/process-terminator";
import { LinuxProcessCleanupVerifier } from "./process/process-cleanup.verifier";
import { loadExecutionConfig } from "./config/execution.config";

const app = express();

const PORT = Number(process.env.WORKER_PORT ?? 3001);
const HOST = process.env.WORKER_HOST ?? "127.0.0.1";

const verificationMode = process.env.EXECUTION_PROCESS_VERIFICATION ?? "false";

if (verificationMode !== "true" && verificationMode !== "false") {
  throw new Error("EXECUTION_PROCESS_VERIFICATION must be true or false");
}

const verificationEnabled = verificationMode === "true";

if (verificationEnabled && process.platform !== "linux") {
  throw new Error("Process verification requires Linux");
}

const cleanupVerifier = verificationEnabled ? new LinuxProcessCleanupVerifier() : undefined;

const processRunner = new EngineProcessRunner(
  loadExecutionConfig(),
  new LinuxProcessTerminator(),
  cleanupVerifier
);

const executionService = new ExecutionService(processRunner);

app.use(express.json({ limit: "16kb" }));

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "testorchestra-execution-worker"
  });
});

app.use("/executions", createExecutionsRouter(executionService));

app.listen(PORT, HOST, () => {
  console.log(`🚀 TestOrchestra Execution Worker running on ${HOST}:${PORT}`);

  console.log(`Process cleanup verification: ${verificationEnabled ? "enabled" : "disabled"}`);
});
