import { afterEach, expect, it, vi } from "vitest";
import { recordVoice } from "../src/app/(portal)/tasks/voice";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("automatically ends a voice note at two minutes and releases the microphone", async () => {
  vi.useFakeTimers();
  const stopTrack = vi.fn();
  const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });

  class Recorder {
    static isTypeSupported = (type: string) => type === "audio/webm";
    state = "inactive";
    ondataavailable?: (event: { data: Blob }) => void;
    onstop?: () => void;
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["recorded audio"], { type: "audio/webm;codecs=opus" }) });
      this.onstop?.();
    }
  }
  vi.stubGlobal("MediaRecorder", Recorder);

  const onStart = vi.fn();
  const recording = recordVoice(new AbortController().signal, onStart);
  await vi.advanceTimersByTimeAsync(119_999);
  expect(onStart).toHaveBeenCalledOnce();
  expect(stopTrack).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(1);
  const result = await recording;
  expect(stopTrack).toHaveBeenCalledOnce();
  expect(result.type).toBe("audio/webm");
  expect(await result.text()).toBe("recorded audio");
});
