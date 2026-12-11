import { afterEach, expect, it, vi } from "vitest";
import { tokenFromApp } from "@/lib/app-bridge";

/** A web view whose app answers the page's request with `token`, as the phone app does. */
function appAnswers(token: string | undefined) {
  const window = Object.assign(new EventTarget(), {
    shopToken: undefined as string | undefined,
    ReactNativeWebView: {
      postMessage: () =>
        queueMicrotask(() => {
          window.shopToken = token;
          window.dispatchEvent(new Event("shop-token"));
        }),
    },
  });
  vi.stubGlobal("window", window);
}
afterEach(() => void vi.unstubAllGlobals());

it("gives the page the app's token", async () => {
  appAnswers("abc");
  await expect(tokenFromApp()).resolves.toBe("abc");
});

// Rejecting, not "no token": a network failure must not sign the person out. The app opens its own login when a session ends.
it("reports a failure when the app has no token to give", async () => {
  appAnswers(undefined);
  await expect(tokenFromApp()).rejects.toThrow("Could not reach the server");
});
