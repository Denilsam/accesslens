import "server-only";

import { getScan } from "../persistence";
import {
  inspectStoredScanPage as inspectWithWorker,
  type BrowserPageMetadata,
  type BrowserWorkerClientOptions,
} from "./client-core";

export { BrowserWorkerError, type BrowserPageMetadata } from "./client-core";

export async function inspectStoredScanPage(
  scanId: string,
  pageUrl: string,
  options: Omit<BrowserWorkerClientOptions, "getScanById"> = {},
): Promise<BrowserPageMetadata> {
  return inspectWithWorker(scanId, pageUrl, { ...options, getScanById: getScan });
}
