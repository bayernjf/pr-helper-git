// Appearance model shared by the early paint, the app provider, the toolbar
// button and the settings modal. Mode controls surfaces; accent only swaps the
// action/highlight family.
import { getPref } from './prefs';

export type ThemeMode = 'dark' | 'light' | 'auto';
export type Accent = 'blue' | 'rose' | 'forest' | 'amber' | 'teal' | 'crimson' | 'indigo';

export const ACCENTS: Accent[] = ['blue', 'rose', 'forest', 'amber', 'teal', 'crimson', 'indigo'];

export function getThemeMode(): ThemeMode {
  const value = getPref<ThemeMode>('theme', 'dark');
  return value === 'light' || value === 'auto' ? value : 'dark';
}

export function getAccent(): Accent {
  const value = getPref<Accent>('accent', 'blue');
  return ACCENTS.includes(value) ? value : 'blue';
}

export function resolveLight(mode: ThemeMode): boolean {
  return mode === 'light'
    || (mode === 'auto' && window.matchMedia('(prefers-color-scheme: light)').matches);
}

/** Apply mode + accent to the document root; safe before first paint. */
export function applyAppearance(mode: ThemeMode, accent: Accent): void {
  document.documentElement.dataset.theme = resolveLight(mode) ? 'light' : 'dark';
  if (accent === 'blue') delete document.documentElement.dataset.accent;
  else document.documentElement.dataset.accent = accent;
  // Desktop shell bridge (P4-3 desktop): the WKWebView host reads this to keep
  // the window titlebar chrome in the same theme as the content. No-op in a
  // plain browser (no message handler registered). "auto" unpins the native
  // window appearance so prefers-color-scheme tracks the real system again —
  // posting light/dark here would pin it and freeze auto on the last choice.
  const isLight = resolveLight(mode);
  const nativeMode = mode === 'auto' ? 'auto' : isLight ? 'light' : 'dark';
  (window as unknown as {
    webkit?: { messageHandlers?: { themeSync?: { postMessage: (value: string) => void } } };
  })?.webkit?.messageHandlers?.themeSync?.postMessage(nativeMode);
}
