/** Hands the result of the camera screen back to the screen that asked for it. */
export type Captured = { kind: "photo"; uri: string } | { kind: "code"; value: string };

let waiting: ((result: Captured | null) => void) | null = null;

export function waitForCapture(): Promise<Captured | null> {
  return new Promise((resolve) => {
    waiting = resolve;
  });
}

export function finishCapture(result: Captured | null): void {
  waiting?.(result);
  waiting = null;
}
