import { Router } from "express";
import { ExecutionService } from "../services/execution.service";

export const executionsRouter = Router();

const executionService = new ExecutionService();

executionsRouter.post("/", (req, res) => {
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

  const execution = executionService.createExecution(feature);

  res.status(202).json(execution);
});

executionsRouter.get("/:id", (req, res) => {
  const execution = executionService.getExecution(req.params.id);

  if (!execution) {
    res.status(404).json({
      error: "Execution not found"
    });
    return;
  }

  res.json(execution);
});
