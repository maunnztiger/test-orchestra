import { Router } from "express";

export const executionsRouter = Router();

const WORKER_URL = process.env.EXECUTION_WORKER_URL ?? "http://127.0.0.1:3001";

// Start a new execution
executionsRouter.post("/", async (req, res) => {
  const feature = req.body?.feature;

  if (typeof feature !== "string" || !feature.trim()) {
    res.status(400).json({ error: "Feature is required" });
    return;
  }

  try {
    const response = await fetch(`${WORKER_URL}/executions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ feature }),
      signal: AbortSignal.timeout(5000)
    });

    const data = await response.json();

    res.status(response.status).json(data);
  } catch (error) {
    console.error("Execution Worker request failed:", error);

    res.status(502).json({
      error: "Execution Worker unavailable"
    });
  }
});

// Retrieve execution status
executionsRouter.get("/:id", async (req, res) => {
  try {
    const id = encodeURIComponent(req.params.id);

    const response = await fetch(`${WORKER_URL}/executions/${id}`, {
      signal: AbortSignal.timeout(5000)
    });

    const data = await response.json();

    res.status(response.status).json(data);
  } catch (error) {
    console.error("Execution Worker request failed:", error);

    res.status(502).json({
      error: "Execution Worker unavailable"
    });
  }
});
