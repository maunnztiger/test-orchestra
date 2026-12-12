import { Client } from "pg";
import { ReportExporter, ExportResult } from "./exporter";
import { TestRun } from "./domain";
import { TestRunService } from "../db/services/testRunService";

export class PostgresExporter implements ReportExporter {
  private readonly service: TestRunService;

  constructor(private client: Client) {
    this.service = new TestRunService(client);
  }

  async export(run: TestRun): Promise<ExportResult> {
    await this.client.connect();

    try {
      await this.client.query("BEGIN");

      const runId = await this.service.save(run);

      await this.client.query("COMMIT");

      console.log("📄 Report written to `testorchestra_results`-database");

      return {
        runId: String(runId)
      };
    } catch (err) {
      await this.client.query("ROLLBACK");
      console.error("EXPORT ERROR:", err);
      throw err;
    } finally {
      await this.client.end();
    }
  }
}
