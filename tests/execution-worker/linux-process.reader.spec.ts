import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";

import { tmpdir } from "node:os";
import path from "node:path";

import { describe, it, expect, beforeEach, afterEach } from "vitest";

import { LinuxProcessReader } from "../../apps/execution-worker/src/process/linux-process.reader";

describe("LinuxProcessReader", () => {
  let procPath: string;
  let reader: LinuxProcessReader;

  function createProcess(pid: number, parentPid: number, state = "S"): void {
    const processPath = path.join(procPath, String(pid));

    mkdirSync(processPath, { recursive: true });

    writeFileSync(
      path.join(processPath, "status"),
      ["Name:\ttest-process", `State:\t${state}`, `Pid:\t${pid}`, `PPid:\t${parentPid}`].join(
        "\n"
      ) + "\n"
    );
  }

  beforeEach(() => {
    procPath = mkdtempSync(path.join(tmpdir(), "testorchestra-proc-"));

    reader = new LinuxProcessReader(procPath);
  });

  afterEach(() => {
    rmSync(procPath, {
      recursive: true,
      force: true
    });
  });

  it("should read process information", () => {
    createProcess(1, 0);
    createProcess(7, 1);

    expect(reader.readProcesses()).toEqual([
      {
        pid: 1,
        parentPid: 0,
        state: "S"
      },
      {
        pid: 7,
        parentPid: 1,
        state: "S"
      }
    ]);
  });

  it("should return processes sorted by PID", () => {
    createProcess(100, 1);
    createProcess(20, 1);
    createProcess(3, 1);

    expect(reader.readProcesses().map(process => process.pid)).toEqual([3, 20, 100]);
  });

  it("should ignore non-numeric proc entries", () => {
    mkdirSync(path.join(procPath, "sys"));

    writeFileSync(path.join(procPath, "cpuinfo"), "CPU information");

    createProcess(7, 1);

    expect(reader.readProcesses()).toEqual([
      {
        pid: 7,
        parentPid: 1,
        state: "S"
      }
    ]);
  });

  it("should read different process states", () => {
    createProcess(1, 0, "S");
    createProcess(7, 1, "R");
    createProcess(58, 1, "Z");

    expect(reader.readProcesses()).toEqual([
      {
        pid: 1,
        parentPid: 0,
        state: "S"
      },
      {
        pid: 7,
        parentPid: 1,
        state: "R"
      },
      {
        pid: 58,
        parentPid: 1,
        state: "Z"
      }
    ]);
  });

  it("should ignore processes that disappear during inspection", () => {
    mkdirSync(path.join(procPath, "58"));

    createProcess(7, 1);

    expect(reader.readProcesses()).toEqual([
      {
        pid: 7,
        parentPid: 1,
        state: "S"
      }
    ]);
  });

  it("should throw when process information is malformed", () => {
    const processPath = path.join(procPath, "58");

    mkdirSync(processPath);

    writeFileSync(path.join(processPath, "status"), "Invalid process information");

    expect(() => reader.readProcesses()).toThrow("Unable to read process information for PID 58");
  });

  it("should throw when the proc directory cannot be read", () => {
    const missingReader = new LinuxProcessReader(path.join(procPath, "missing"));

    expect(() => missingReader.readProcesses()).toThrow();
  });

  it("should return an empty array when no processes exist", () => {
    expect(reader.readProcesses()).toEqual([]);
  });
});
