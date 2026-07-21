export type LogEntry = {
  event: string;
  tool: string;
  latency_ms: number;
  attempt: number;
  http_status?: number;
  error_code?: string;
  request_id?: string;
  mutation_id?: string;
};

export interface Logger {
  log(entry: LogEntry): void;
}

export const stderrLogger: Logger = {
  log(entry): void {
    process.stderr.write(`${JSON.stringify(entry)}\n`);
  },
};

export const silentLogger: Logger = {
  log(): void {},
};
