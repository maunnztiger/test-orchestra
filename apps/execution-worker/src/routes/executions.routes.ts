import { Router } from "express";

import { ExecutionService } from "../services/execution.service";

export function createExecutionsRouter(
  executionService: ExecutionService = new ExecutionService()
): Router {
  const router = Router();

  router.post("/", (req, res) => {
    const feature = req.body?.feature;

    if (typeof feature !== "string" || !feature.trim()) {
      res.status(400).json({
        error: "Feature is required"
      });

      return;
    }

    if (!executionService.supportsFeature(feature)) {
      res.status(400).json({
        error: "Unknown feature"
      });

      return;
    }

    if (executionService.isBlocked()) {
      res.status(503).json({
        error: "Execution queue is blocked due to failed process cleanup"
      });

      return;
    }

    const execution = executionService.createExecution(feature);

    res.status(202).json(execution);
  });

  router.get("/:id", (req, res) => {
    const execution = executionService.getExecution(req.params.id);

    if (!execution) {
      res.status(404).json({
        error: "Execution not found"
      });

      return;
    }

    res.json(execution);
  });

  return router;
}
