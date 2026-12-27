export const Colors = {
  // Steam Library base & chrome
  bg: '#171d25',
  bgDeep: '#13171d',
  chrome: '#171a21',
  sidebar: '#1c2128',
  surface: '#212730',
  surfaceElevated: '#272e39',
  surfaceGlass: 'rgba(31, 38, 48, 0.72)',
  surfaceHover: '#323a45',
  border: 'rgba(255, 255, 255, 0.08)',
  borderStrong: 'rgba(255, 255, 255, 0.14)',

  // Typography
  text: '#dcdedf',
  textBright: '#ffffff',
  textSecondary: '#8b929a',
  textMuted: '#626972',

  // Steam signature accents
  steamBlue: '#1a9fff',
  steamBlueBright: '#22a5ff',
  steamBlueDeep: '#1377c9',
  steamBlueBg: 'rgba(26, 159, 255, 0.14)',
  steamBlueBorder: 'rgba(26, 159, 255, 0.42)',
  steamBlueButtonBorder: 'rgba(66, 180, 255, 0.52)',

  steamGreen: '#5ba32b',
  steamGreenBright: '#6ec038',
  steamGreenDark: '#437a1e',
  steamGreenBg: 'rgba(91, 163, 43, 0.16)',
  steamGreenBorder: 'rgba(110, 192, 56, 0.45)',

  // Semantic accents
  purple: '#a78bfa',
  purpleBg: 'rgba(167, 139, 250, 0.14)',
  purpleBorder: 'rgba(167, 139, 250, 0.38)',

  orange: '#e59326',
  orangeBg: 'rgba(229, 147, 38, 0.14)',
  orangeBorder: 'rgba(229, 147, 38, 0.4)',

  red: '#d94b4b',
  redBg: 'rgba(217, 75, 75, 0.14)',
  redBorder: 'rgba(217, 75, 75, 0.38)',

  ripple: 'rgba(26, 159, 255, 0.2)',
} as const;

export const Radii = {
  xs: 7,
  sm: 9,
  md: 12,
  lg: 14,
  card: 18,
  pill: 999,
} as const;

/** Text styles at the system's default size, as SwiftUI names them. */
export const Type = {
  title2: { fontSize: 22, lineHeight: 28 },
  title3: { fontSize: 20, lineHeight: 25 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 17, lineHeight: 22 },
  subheadline: { fontSize: 15, lineHeight: 20 },
  footnote: { fontSize: 13, lineHeight: 18 },
  caption: { fontSize: 12, lineHeight: 16 },
  caption2: { fontSize: 11, lineHeight: 13 },
} as const;

/** The system's accent, which untinted controls take. */
export const Accent = '#0a84ff';
