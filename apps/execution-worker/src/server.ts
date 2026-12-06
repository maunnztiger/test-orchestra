import express from "express";
import { executionsRouter } from "./routes/executions.routes";

const app = express();

const PORT = Number(process.env.WORKER_PORT ?? 3001);
const HOST = process.env.WORKER_HOST ?? "127.0.0.1";

app.use(express.json({ limit: "16kb" }));

app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "testorchestra-execution-worker"
  });
});

app.use("/executions", executionsRouter);

app.listen(PORT, HOST, () => {
  console.log(`🚀 TestOrchestra Execution Worker running on ${HOST}:${PORT}`);
});
