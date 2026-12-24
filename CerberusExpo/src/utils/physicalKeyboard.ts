export interface KeyboardCapture {
  releaseAll: () => void;
  stop: () => void;
}

/** Native apps get no events from a hardware keyboard, so only the web forwards one. */
export function capturePhysicalKeyboard(
  _send: (vk: number, action: 'down' | 'up') => void
): KeyboardCapture {
  return { releaseAll: () => {}, stop: () => {} };
}
