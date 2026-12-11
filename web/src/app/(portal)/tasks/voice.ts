const voiceFormats = ["audio/webm", "audio/mp4"];

export async function recordVoice(signal: AbortSignal, onStart: (stop: () => void) => void): Promise<Blob> {
  if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("Microphone recording is unavailable in this browser.");
  }
  const mimeType = voiceFormats.find((format) => MediaRecorder.isTypeSupported(format));
  if (!mimeType) throw new Error("This browser cannot record WebM or MP4 audio.");

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  let recorder: MediaRecorder | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  try {
    signal.throwIfAborted();
    const capture = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 96_000 });
    recorder = capture;
    const stop = () => {
      if (capture.state !== "inactive") capture.stop();
    };

    return await new Promise<Blob>((resolve, reject) => {
      const chunks: Blob[] = [];
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      capture.ondataavailable = (event) => chunks.push(event.data);
      capture.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      capture.onerror = () => reject(new Error("Voice recording failed."));
      capture.start();
      timer = setTimeout(stop, 120_000);
      onStart(stop);
    });
  } finally {
    clearTimeout(timer);
    if (cancel) signal.removeEventListener("abort", cancel);
    if (recorder && recorder.state !== "inactive") recorder.stop();
    stream.getTracks().forEach((track) => track.stop());
  }
}
