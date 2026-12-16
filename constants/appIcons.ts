/**
 * Launcher icons the user can pick (Settings > Appearance > App icon). Pure data, no imports, so node tests
 * can load it. The same ids, in the same order, live in scripts/build-app-icons.py, plugins/withAppIcons.js,
 * AppIconManager.kt and assets/app-icons/previews.ts; scripts/test-app-icons.js fails when they drift.
 */
export type AppIconGroup = 'train' | 'm' | 'extra';

export interface AppIconInfo {
  id: string;
  name: string;
  group: AppIconGroup;
}

export const DEFAULT_APP_ICON = 'teal';

export const APP_ICONS: readonly AppIconInfo[] = [
  { id: 'teal', name: 'Arctic Fox', group: 'train' },
  { id: 'all-dark', name: 'Obsidian Fox', group: 'train' },
  { id: 'lime', name: 'Frost Fox', group: 'train' },
  { id: 'cyan', name: 'Glacier Fox', group: 'train' },
  { id: 'mono', name: 'Titanium Fox', group: 'train' },
  { id: 'mono-black', name: 'Mono Fox', group: 'train' },
  { id: 'mono-white', name: 'Snow Fox', group: 'train' },
  { id: 'mono-gray', name: 'Steel Fox', group: 'train' },
  { id: 'm-keycap-teal', name: 'K · Arctic', group: 'm' },
  { id: 'm-keycap-lime', name: 'K · Frost', group: 'm' },
  { id: 'm-keycap-light', name: 'K · Snow', group: 'm' },
  { id: 'm-keycap-mono', name: 'K · Titanium', group: 'm' },
  { id: 'm-keycap-cyan', name: 'K · Cyan', group: 'm' },
  { id: 'm-bare-lime', name: 'キ · Arctic', group: 'm' },
  { id: 'm-bare-teal', name: 'キ · Frost', group: 'm' },
  { id: 'm-bare-mono', name: 'キ · Mono', group: 'm' },
  { id: 'nose', name: 'Fox Face · Arctic', group: 'extra' },
  { id: 'dash', name: 'Fox Face · Frost', group: 'extra' },
  { id: 'crt', name: 'Fox Face · Titanium', group: 'extra' },
  { id: 'amber', name: 'Fox Face · Snow', group: 'extra' },
];
