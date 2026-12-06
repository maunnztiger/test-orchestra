import express from "express";
import cors from "cors";
import path from "node:path";
import { runsRouter } from "./routes/runs.routes";
import { executionsRouter } from "./routes/executions.routes";

const app = express();
const PORT = Number(process.env.PORT ?? 3000);

app.use(express.json());

app.use(
  cors({
    origin: "http://localhost:4200"
  })
);

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "testorchestra-dashboard"
  });
});

app.use("/api/runs", runsRouter);
app.use("/api/executions", executionsRouter);

// Serve Angular frontend in production mode
if (process.env.NODE_ENV === "production") {
  const frontendPath = path.resolve(__dirname, "../../dashboard-web/dist/web/browser");

  app.use(express.static(frontendPath));

  app.get("/{*splat}", (req, res) => {
    if (req.path === "/api" || req.path.startsWith("/api/")) {
      res.status(404).json({ error: "API endpoint not found" });
      return;
    }

    res.sendFile(path.join(frontendPath, "index.html"));
  });
}

app.listen(PORT, () => {
  console.log(`🚀 TestOrchestra Dashboard API running on port ${PORT}`);
});
