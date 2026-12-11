/** Asks Google Play Integrity or Apple App Attest whether the request came from the genuine app on a real phone. */
export interface IntegrityVerifier {
  verify(token: string, nonce: string): Promise<"OK" | "UNSUPPORTED" | "FAILED">;
}

// ponytail: nothing is verified until the Google and Apple accounts exist (see the phase 3 plan, task 4); fails closed
export const unconfiguredVerifier: IntegrityVerifier = { verify: async () => "FAILED" };
