import type { KeyboardCapture } from './physicalKeyboard';

// KeyboardEvent.code names a key by where it is, so the PC applies its own layout to it.
const CODES: Record<string, number> = {
  Backspace: 0x08, Tab: 0x09, Enter: 0x0d, NumpadEnter: 0x0d, Pause: 0x13, CapsLock: 0x14,
  Escape: 0x1b, Space: 0x20, PageUp: 0x21, PageDown: 0x22, End: 0x23, Home: 0x24,
  ArrowLeft: 0x25, ArrowUp: 0x26, ArrowRight: 0x27, ArrowDown: 0x28,
  PrintScreen: 0x2c, Insert: 0x2d, Delete: 0x2e,
  MetaLeft: 0x5b, MetaRight: 0x5c, ContextMenu: 0x5d,
  NumpadMultiply: 0x6a, NumpadAdd: 0x6b, NumpadSubtract: 0x6d, NumpadDecimal: 0x6e, NumpadDivide: 0x6f,
  NumLock: 0x90, ScrollLock: 0x91,
  ShiftLeft: 0xa0, ShiftRight: 0xa1, ControlLeft: 0xa2, ControlRight: 0xa3, AltLeft: 0xa4, AltRight: 0xa5,
  AudioVolumeMute: 0xad, AudioVolumeDown: 0xae, AudioVolumeUp: 0xaf,
  MediaTrackNext: 0xb0, MediaTrackPrevious: 0xb1, MediaStop: 0xb2, MediaPlayPause: 0xb3,
  Semicolon: 0xba, Equal: 0xbb, Comma: 0xbc, Minus: 0xbd, Period: 0xbe, Slash: 0xbf, Backquote: 0xc0,
  BracketLeft: 0xdb, Backslash: 0xdc, BracketRight: 0xdd, Quote: 0xde, IntlBackslash: 0xe2,
};

function virtualKey(code: string): number | undefined {
  let match = /^(?:Key([A-Z])|Digit(\d))$/.exec(code);
  if (match) return (match[1] ?? match[2]).charCodeAt(0);
  match = /^Numpad(\d)$/.exec(code);
  if (match) return 0x60 + Number(match[1]);
  match = /^F([1-9]|1[0-2])$/.exec(code);
  if (match) return 0x6f + Number(match[1]);
  return CODES[code];
}

/**
 * Forwards this computer's keyboard until stop is called. The browser keeps a few
 * shortcuts for itself.
 */
export function capturePhysicalKeyboard(
  send: (vk: number, action: 'down' | 'up') => void
): KeyboardCapture {
  const held = new Set<number>();
  const releaseAll = () => {
    for (const vk of held) send(vk, 'up');
    held.clear();
  };

  const onKey = (event: KeyboardEvent) => {
    const vk = virtualKey(event.code);
    if (vk === undefined) return;
    // Keeps the page from scrolling, moving focus or pressing a focused button.
    event.preventDefault();
    event.stopPropagation();
    if (event.type === 'keydown') {
      held.add(vk);
      send(vk, 'down');
    } else if (held.delete(vk)) {
      send(vk, 'up');
      // macOS reports no release for keys let go while Command is down.
      if (vk === 0x5b || vk === 0x5c) releaseAll();
    }
  };

  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
  window.addEventListener('blur', releaseAll);
  return {
    releaseAll,
    stop: () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      window.removeEventListener('blur', releaseAll);
      releaseAll();
    },
  };
}
