import { createStore, del, entries, set, type UseStore } from "idb-keyval";
import { NetworkError, postForm, type Schemas } from "../../api/client";

/**
 * Reports that could not reach the server, kept in IndexedDB until the phone is
 * back online. Toilets often sit in concrete cores with poor signal, so a
 * failed send must never lose the photo the reporter just took.
 *
 * Resending is safe: `client_request_id` makes the backend return the original
 * receipt instead of creating a second ticket.
 */
export interface PendingReport {
  clientRequestId: string;
  /** Exactly one of these: the scanned sticker or a toilet picked by hand. */
  qrToken?: string;
  toiletId?: string;
  description: string;
  deviceId: string;
  photo: Blob;
  queuedAt: number;
}

let store: UseStore | undefined;
const db = () => (store ??= createStore("kato", "pending-reports"));

const DEVICE_KEY = "kato:device-id";

/** Stable per-browser id used by the backend's per-device rate limit (BR-07). */
export function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    // Private mode without storage: a per-page id still lets the report through.
    return crypto.randomUUID();
  }
}

export function sendReport(report: PendingReport): Promise<Schemas["ReportReceipt"]> {
  const form = new FormData();
  form.set("description", report.description);
  form.set("device_id", report.deviceId);
  form.set("client_request_id", report.clientRequestId);
  form.set("photo", report.photo, "laporan.jpg");
  if (report.toiletId) {
    form.set("toilet_id", report.toiletId);
    return postForm("/api/v1/reports", form);
  }
  return postForm(`/api/v1/toilets/${encodeURIComponent(report.qrToken ?? "")}/reports`, form);
}

/** Sends now, or parks the report when there is no connection. */
export async function submitReport(
  report: PendingReport,
): Promise<{ kind: "sent"; receipt: Schemas["ReportReceipt"] } | { kind: "queued" }> {
  try {
    return { kind: "sent", receipt: await sendReport(report) };
  } catch (error) {
    if (!(error instanceof NetworkError)) throw error;
    await set(report.clientRequestId, report, db());
    return { kind: "queued" };
  }
}

export async function pendingReports(): Promise<PendingReport[]> {
  const rows = await entries<string, PendingReport>(db());
  return rows.map(([, report]) => report).sort((a, b) => a.queuedAt - b.queuedAt);
}

/**
 * Retries every parked report once. Network failures stay queued for the next
 * attempt; a rejection from the server (validation, closed toilet) is final, so
 * the report is dropped and returned for the caller to explain.
 */
export async function flushPendingReports(): Promise<{
  sent: Schemas["ReportReceipt"][];
  failed: { report: PendingReport; message: string }[];
}> {
  const sent: Schemas["ReportReceipt"][] = [];
  const failed: { report: PendingReport; message: string }[] = [];
  for (const report of await pendingReports()) {
    try {
      sent.push(await sendReport(report));
      await del(report.clientRequestId, db());
    } catch (error) {
      if (error instanceof NetworkError) break;
      await del(report.clientRequestId, db());
      failed.push({ report, message: error instanceof Error ? error.message : String(error) });
    }
  }
  return { sent, failed };
}
