export function notify(title: string, message: string): void {
  window.alert(`${title}\n\n${message}`);
}

export function confirm(title: string, message: string, _confirmLabel: string): Promise<boolean> {
  return Promise.resolve(window.confirm(`${title}\n\n${message}`));
}
