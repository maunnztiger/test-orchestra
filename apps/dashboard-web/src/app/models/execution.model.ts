export type ExecutionStatus = 'queued' | 'running' | 'completed' | 'error';

export type TestResult = 'passed' | 'failed';

export interface ExecutionRequest {
  feature: string;
}

export interface Execution {
  id: string;
  feature: string;
  status: ExecutionStatus;
  result?: TestResult;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  runId?: string;
  error?: string;
}
