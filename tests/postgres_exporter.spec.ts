import { describe, it, expect, vi, beforeEach } from "vitest";
import { PostgresExporter } from "../apps/execution-engine/src/reporting/postgresExporter";
import type { TestRun } from "../apps/execution-engine/src/reporting/domain";

function createMockClient() {
  return {
    connect: vi.fn().mockResolvedValue(undefined),
    query: vi.fn().mockResolvedValue({ rows: [{ id: 1 }] }),
    end: vi.fn().mockResolvedValue(undefined)
  };
}

const fakeRun: TestRun = {
  startedAt: new Date(),
  finishedAt: null,
  durationMs: 123,
  features: [
    {
      name: "Login Feature",
      uri: "test.feature",
      status: "passed",
      durationMs: 100,
      scenarios: [
        {
          name: "Login success",
          status: "passed",
          durationMs: 50,
          tags: [],
          steps: [
            {
              keyword: "WENN",
              text: "step 1",
              status: "passed",
              durationMs: 10,
              error: null
            }
          ]
        }
      ],
      tags: []
    }
  ]
};

describe("PostgresExporter", () => {
  let client: ReturnType<typeof createMockClient>;
  let exporter: PostgresExporter;

  beforeEach(() => {
    client = createMockClient();
    exporter = new PostgresExporter(client as any);
  });

  it("should wrap export in transaction", async () => {
    await exporter.export(fakeRun);

    const calls = client.query.mock.calls.map(c => c[0]);

    expect(client.connect).toHaveBeenCalledTimes(1);
    expect(calls[0]).toBe("BEGIN");
    expect(calls).toContain("COMMIT");
    expect(calls).not.toContain("ROLLBACK");
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  it("should insert run before features and steps", async () => {
    await exporter.export(fakeRun);

    const calls = client.query.mock.calls.map(c => c[0]);

    const runInsertIndex = calls.findIndex(sql => sql.includes("INSERT INTO test_runs"));

    const featureInsertIndex = calls.findIndex(sql => sql.includes("INSERT INTO features"));

    const stepInsertIndex = calls.findIndex(sql => sql.includes("INSERT INTO steps"));

    expect(runInsertIndex).toBeGreaterThan(-1);
    expect(featureInsertIndex).toBeGreaterThan(-1);
    expect(stepInsertIndex).toBeGreaterThan(-1);

    expect(runInsertIndex).toBeLessThan(featureInsertIndex);
    expect(featureInsertIndex).toBeLessThan(stepInsertIndex);
  });

  it("should return the persisted run ID as a string", async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes("INSERT INTO test_runs")) {
        return { rows: [{ id: 150 }] };
      }

      return { rows: [{ id: 1 }] };
    });

    const result = await exporter.export(fakeRun);

    expect(result).toEqual({
      runId: "150"
    });
  });

  it("should preserve BIGINT run ID precision", async () => {
    const runId = "9007199254740993";

    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes("INSERT INTO test_runs")) {
        return { rows: [{ id: runId }] };
      }

      return { rows: [{ id: 1 }] };
    });

    const result = await exporter.export(fakeRun);

    expect(result.runId).toBe(runId);
  });

  it("should wait for a successful commit before returning the result", async () => {
    let resolveCommit!: () => void;

    const pendingCommit = new Promise<void>(resolve => {
      resolveCommit = resolve;
    });

    client.query.mockImplementation(async (sql: string) => {
      if (sql === "COMMIT") {
        await pendingCommit;
      }

      return { rows: [{ id: 1 }] };
    });

    const onCompleted = vi.fn();

    const exportPromise = exporter.export(fakeRun).then(result => {
      onCompleted(result);
      return result;
    });

    try {
      await vi.waitFor(() => {
        expect(client.query).toHaveBeenCalledWith("COMMIT");
      });

      expect(onCompleted).not.toHaveBeenCalled();
      expect(client.end).not.toHaveBeenCalled();
    } finally {
      resolveCommit();
      await exportPromise;
    }

    expect(onCompleted).toHaveBeenCalledWith({
      runId: "1"
    });

    expect(client.end).toHaveBeenCalledTimes(1);
  });

  it("should rollback when an insert fails", async () => {
    const error = new Error("Insert failed");

    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes("INSERT INTO features")) {
        throw error;
      }

      return { rows: [{ id: 1 }] };
    });

    await expect(exporter.export(fakeRun)).rejects.toThrow("Insert failed");

    const calls = client.query.mock.calls.map(c => c[0]);

    expect(calls).toContain("ROLLBACK");
    expect(calls).not.toContain("COMMIT");
    expect(client.end).toHaveBeenCalledTimes(1);
  });

  it("should rollback when commit fails", async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql === "COMMIT") {
        throw new Error("Commit failed");
      }

      return { rows: [{ id: 1 }] };
    });

    await expect(exporter.export(fakeRun)).rejects.toThrow("Commit failed");

    const calls = client.query.mock.calls.map(c => c[0]);

    expect(calls).toContain("COMMIT");
    expect(calls).toContain("ROLLBACK");

    expect(calls.indexOf("COMMIT")).toBeLessThan(calls.indexOf("ROLLBACK"));

    expect(client.end).toHaveBeenCalledTimes(1);
  });

  it("should reject when the database connection fails", async () => {
    client.connect.mockRejectedValue(new Error("Connection failed"));

    await expect(exporter.export(fakeRun)).rejects.toThrow("Connection failed");

    expect(client.query).not.toHaveBeenCalled();
  });
});
