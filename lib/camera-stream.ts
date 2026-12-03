/**
 * Shared browser camera stream acquisition & attachment helpers.
 *
 * Uses progressive constraint fallback plus multi-device enumeration because
 * laptop IR cameras, virtual cameras, and older drivers often fail strict
 * resolution/facing constraints with OverconstrainedError or NotReadableError.
 */

export async function acquireCameraStream(
  preferredFacing: "user" | "environment" = "user",
): Promise<MediaStream> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    const err = new Error("Camera API unavailable in this browser context.");
    err.name = "UnsupportedError";
    throw err;
  }

  const attempts: MediaStreamConstraints[] = [
    {
      video: {
        facingMode: { ideal: preferredFacing },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    },
    { video: { facingMode: preferredFacing }, audio: false },
    { video: true, audio: false },
  ];

  let lastError: unknown = null;

  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      lastError = err;
      const name = (err as { name?: string })?.name;
      if (name === "NotAllowedError" || name === "SecurityError") {
        throw err;
      }
    }
  }

  // Fallback: enumerate individual videoinput devices (helps when default device
  // is a Windows Hello IR camera, OBS virtual camera, or busy secondary device).
  if (typeof navigator.mediaDevices.enumerateDevices === "function") {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === "videoinput" && d.deviceId);
      for (const dev of videoInputs) {
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: { deviceId: { exact: dev.deviceId } },
            audio: false,
          });
        } catch (err) {
          lastError = err;
          const name = (err as { name?: string })?.name;
          if (name === "NotAllowedError" || name === "SecurityError") {
            throw err;
          }
        }
      }
    } catch (enumErr) {
      if ((enumErr as { name?: string })?.name === "NotAllowedError") {
        throw enumErr;
      }
    }
  }

  throw lastError ?? new Error("Unable to acquire camera stream.");
}

export async function attachStreamToVideo(
  video: HTMLVideoElement,
  stream: MediaStream,
): Promise<void> {
  video.muted = true;
  video.playsInline = true;
  video.setAttribute("playsinline", "true");
  video.srcObject = stream;

  if (video.readyState < 1) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        video.removeEventListener("loadedmetadata", done);
        resolve();
      };
      video.addEventListener("loadedmetadata", done, { once: true });
      setTimeout(done, 1500);
    });
  }

  try {
    await video.play();
  } catch (err) {
    // AbortError happens when srcObject updates mid-play or autoplay resolves later;
    // ignore only if the video actually has active dimensions or is playing.
    if ((err as { name?: string })?.name !== "AbortError" || video.paused) {
      throw err;
    }
  }
}

export function describeCameraError(failure: unknown, fallbackHint: string): {
  kind: "denied" | "unsupported" | "error";
  message: string;
} {
  const name = (failure as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "SecurityError") {
    return {
      kind: "denied",
      message: `Camera permission was refused. Allow camera access in your browser, or ${fallbackHint}`,
    };
  }
  if (name === "UnsupportedError") {
    return {
      kind: "unsupported",
      message: `This browser cannot open a camera here — cameras need a secure (https) connection. ${fallbackHint}`,
    };
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return {
      kind: "unsupported",
      message: `No working camera was found on this device. ${fallbackHint}`,
    };
  }
  if (name === "NotReadableError") {
    return {
      kind: "error",
      message: `Camera is in use by another app or blocked by device privacy settings. Close other camera apps or ${fallbackHint}`,
    };
  }
  return {
    kind: "error",
    message: `The camera could not be started (${name || "hardware unavailable"}). ${fallbackHint}`,
  };
}
