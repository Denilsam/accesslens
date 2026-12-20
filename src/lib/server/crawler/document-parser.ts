import "server-only";

import { chromium, type Browser, type Page } from "playwright";
import { MAX_LINKS_PER_PAGE, MAX_NAVIGATION_TIME_MS } from "./crawl-limits";
import type { ParsedDocument } from "./crawl-types";

export type BrowserDocumentParser = {
  parse(html: Buffer, url: URL): Promise<ParsedDocument>;
  close(): Promise<void>;
};

async function createOfflinePage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    serviceWorkers: "block",
    acceptDownloads: false,
  });
  await context.setOffline(true);
  await context.route("**/*", (route) => route.abort());
  return context.newPage();
}

export async function createBrowserDocumentParser(browser?: Browser): Promise<BrowserDocumentParser> {
  const ownsBrowser = !browser;
  const activeBrowser = browser ?? await chromium.launch({ headless: true });
  let page: Page | undefined;

  try {
    page = await createOfflinePage(activeBrowser);
  } catch (error) {
    if (ownsBrowser) await activeBrowser.close();
    throw error;
  }

  return {
    async parse(html) {
      if (!page) throw new Error("The document parser is closed.");
      await page.setContent(html.toString("utf8"), {
        waitUntil: "domcontentloaded",
        timeout: MAX_NAVIGATION_TIME_MS,
      });
      return page.evaluate((maxLinks) => ({
        title: document.title.trim().slice(0, 200) || null,
        links: Array.from(document.querySelectorAll("a[href]"))
          .slice(0, maxLinks)
          .map((anchor) => anchor.getAttribute("href"))
          .filter((href): href is string => Boolean(href)),
      }), MAX_LINKS_PER_PAGE);
    },
    async close() {
      await page?.context().close();
      page = undefined;
      if (ownsBrowser) await activeBrowser.close();
    },
  };
}
