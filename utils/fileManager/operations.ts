export const nameKey = (name: string) => name.normalize('NFC').toLowerCase();
export function validateName(name: string): void {
  if (!name.trim() || name === '.' || name === '..' || /[\\/:*?"<>|\x00-\x1f\x7f]/.test(name) || /[. ]$/.test(name) || encodeURIComponent(name).replace(/%[0-9A-F]{2}/g, 'x').length > 255) throw new Error('Invalid filename');
}
export function assertVacant(names: readonly string[], targets: readonly string[]): void {
  const used = new Set(names.map(nameKey));
  for (const target of targets) {
    validateName(target);
    const key = nameKey(target);
    if (used.has(key)) throw new Error('Name collision: ' + target);
    used.add(key);
  }
}
