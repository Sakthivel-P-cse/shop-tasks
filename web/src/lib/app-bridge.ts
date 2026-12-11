// The portal is also shown inside the phone app. There the app owns the login:
// the page asks it for the access token instead of using cookies.

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage(message: string): void };
    shopToken?: string;
  }
}

const ANSWER_MS = 10_000;

export const inApp = (): boolean => typeof window !== "undefined" && window.ReactNativeWebView !== undefined;

export const tellApp = (message: { type: "token" } | { type: "file"; name: string; text: string }): void =>
  window.ReactNativeWebView?.postMessage(JSON.stringify(message));

/**
 * A token the app has just checked, refreshed if it had expired. Fails when the app cannot give one,
 * which does not mean the session is over: when it is, the app opens its own login screen.
 */
export function tokenFromApp(): Promise<string> {
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("shop-token", done);
      if (window.shopToken) resolve(window.shopToken);
      else reject(new Error("Could not reach the server"));
    };
    const timer = setTimeout(() => {
      window.shopToken = undefined; // an old token must not pass for a new one
      done();
    }, ANSWER_MS);
    window.addEventListener("shop-token", done);
    tellApp({ type: "token" });
  });
}

/** Downloads a CSV. A web view cannot download, so the app is handed the text to save or share. */
export async function saveFile(name: string, csv: Blob): Promise<void> {
  if (inApp()) {
    // Reading as text drops the marker that tells Excel the file is UTF-8, so it is put back.
    tellApp({ type: "file", name, text: `﻿${await csv.text()}` });
    return;
  }
  const url = URL.createObjectURL(csv);
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}
