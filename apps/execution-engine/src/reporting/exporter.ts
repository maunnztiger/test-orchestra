import { TestRun } from "./domain";

export interface ExportResult {
  runId: string;
}

export interface ReportExporter {
  export(run: TestRun): Promise<ExportResult | void>;
}
