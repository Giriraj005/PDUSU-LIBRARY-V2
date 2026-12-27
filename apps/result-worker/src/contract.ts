export type ResultJobStatus =
  | "queued"
  | "claimed"
  | "checking"
  | "found"
  | "not_found"
  | "captcha_required"
  | "retryable_error"
  | "permanent_error";

export interface ResultWorkerJob {
  jobId: string;
  sourceId: string;
  attempt: number;
}

export interface ResultWorkerResponse {
  jobId: string;
  status: ResultJobStatus;
  resultReference?: string;
  retryAfterSeconds?: number;
}
