import { HealthResponse } from '../api/models';
import { Colors, Radii } from '../theme';
import { switchWarning } from './switchChoices';

/**
 * The web form of confirmSwitch.ts. The browser's own confirm box has only two answers, so this
 * builds a dialog. Names are set as text, never as markup.
 */
export function confirmSwitch(health: HealthResponse, profileId: string): Promise<string | null> {
  const warning = switchWarning(health, profileId);
  if (!warning) return Promise.resolve(profileId);
  const { title, message, keep } = warning;

  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    Object.assign(dialog.style, {
      background: Colors.surface,
      color: Colors.text,
      border: `1px solid ${Colors.borderStrong}`,
      borderRadius: `${Radii.md}px`,
      padding: '20px',
      maxWidth: '360px',
      fontFamily: 'system-ui, sans-serif',
    });

    const add = (tag: string, text: string, style: Partial<CSSStyleDeclaration>) => {
      const element = document.createElement(tag);
      element.textContent = text;
      Object.assign(element.style, style);
      dialog.appendChild(element);
      return element;
    };
    add('div', title, { color: Colors.textBright, fontSize: '17px', fontWeight: '700' });
    add('p', message, { fontSize: '14px', lineHeight: '1.4' });

    let answer: string | null = null;
    const choice = (label: string, value: string | null, background: string) => {
      const button = add('button', label, {
        display: 'block',
        width: '100%',
        marginTop: '8px',
        padding: '10px',
        border: '0',
        borderRadius: `${Radii.sm}px`,
        background,
        color: Colors.textBright,
        fontSize: '14px',
        fontWeight: '600',
        cursor: 'pointer',
      });
      button.onclick = () => {
        answer = value;
        dialog.close();
      };
    };
    if (keep) choice(`Use ${keep.name}`, keep.id, Colors.steamGreenDark);
    choice('Close and Switch', profileId, Colors.red);
    choice('Cancel', null, Colors.surfaceHover);

    // Also reached by Escape.
    dialog.onclose = () => {
      dialog.remove();
      resolve(answer);
    };
    document.body.appendChild(dialog);
    dialog.showModal();
  });
}
