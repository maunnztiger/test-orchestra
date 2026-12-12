#!/usr/bin/env node
import { Command } from "commander";
import { runScenariosFromPath } from "runner";
import { loadStepDefinitions } from "@core/loadStepDefinitions";
import { createExporter } from "reporting/exporterFactory";
import { printRunSummary } from "reporting/runSummary";
import { Client } from "pg";
import { detectFlakyScenarios } from "analytics/flakyDetector";

async function main() {
  await loadStepDefinitions();
  const program = new Command();
  program.name("testorchestra").description("BDD-style test runner").version("0.1.0");

  program
    .command("run")
    .argument("<path>", "markdown file or directory")
    .option("--tags <tags>", "include tags (comma separated)")
    .option("--exclude <tags>", "exclude tags (comma separated)")
    .option("--report <type>", "report type (json|db)", "json")
    .action(async (inputPath, options) => {
      const includeTags = options.tags ? options.tags.split(",").map((t: string) => t.trim()) : [];
      const excludeTags = options.exclude
        ? options.exclude.split(",").map((t: string) => t.trim())
        : [];

      const run = await runScenariosFromPath(inputPath, {
        includeTags,
        excludeTags
      });
      if (!run || !run.features.some(feature => feature.scenarios.length > 0)) {
        throw new Error("No matching scenarios found");
      }

      const exporter = createExporter(options.report, {
        dbURL: process.env.DB_URL
      });

      const exportResult = await exporter.export(run);

      const hasFailed = printRunSummary(run);

      if (options.report === "db") {
        if (!exportResult?.runId) {
          throw new Error("Database exporter did not return a run ID");
        }

        const executionResult = {
          status: "completed",
          result: hasFailed ? "failed" : "passed",
          runId: exportResult.runId
        };

        console.log(`TESTORCHESTRA_RESULT=${JSON.stringify(executionResult)}`);
      }

      process.exitCode = hasFailed ? 1 : 0;
    });
  program
    .command("detect-flaky")
    .description("Detect flaky tests")
    .action(async () => {
      const client = new Client({
        connectionString: process.env.DB_URL
      });
      await client.connect();
      const flaky = await detectFlakyScenarios(client);
      console.log("\nFlaky Tests\n");
      flaky.forEach(test => {
        console.log(`${test.name} | passed: ${test.passed} | failed: ${test.failed}`);
      });
      await client.end();
    });
  await program.parseAsync(process.argv);
}
main().catch(error => {
  console.error("EXECUTION ERROR:", error);
  process.exitCode = 2;
});
