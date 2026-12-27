# Cerberus Expo style guide

The design is the one in `iOSScriptingApp/`, the native SwiftUI client. When the two
differ, that app is right. Screens are written once and look the same on iOS, Android
and web; only the pieces in `src/ui/` differ by platform.

## Platform pieces (`src/ui/`)

| Piece | iOS | Android and web |
| --- | --- | --- |
| `Surface` | System material and Liquid Glass | Translucent fill with a hairline edge; web also blurs |
| `Icon` | SF Symbols | Material Community Icons, mapped by SF Symbol name |
| `Segmented` | SwiftUI `Picker` | Drawn segmented control |
| `Form` | SwiftUI `Form` | Grouped rows of the same shape |
| `headerButtons` | Toolbar items | Buttons in the header |
| `usePasswordPrompt` | System alert | Modal with a hidden field |
| `dialogs` | Alert | Android: alert. Web: the browser's dialogs |

Liquid Glass is only for controls floating above the content. Cards use
`<Surface>` (material).

A new icon goes by its SF Symbol name, with a stand-in added to `src/ui/Icon.tsx`.

## Building a screen

Use `src/ui/kit.tsx`:

- `Screen`: scrolling body, pull to refresh, optional floating footer.
- `Card`, `Header` (section title, written in capitals).
- `T`: text in the system's styles (`title2`, `headline`, `body`, `footnote`, `caption`, `caption2`, ...).
- `Btn` (`bordered`, `prominent`, `plain`, `glass`, `glassProminent`), `BigButton`, `Tile`.
- `Field`, `Empty`, `Row`.

Buttons give their own haptic; pass `feel="medium"` or `feel="warning"` for a stronger one.

## Tokens (`src/theme.ts`)

- `Colors`: canvas `bg` `#171d25`; text `textBright`, `text`, `textSecondary`, `textMuted`;
  `steamBlue`, `steamGreenBright`, `orange`, `red`.
- `Accent` `#0a84ff`: untinted buttons.
- `Radii`: cards 18, tiles and big buttons 14, keys 12.
- `Type`: the system text sizes.

## Navigation

The app is dark only. Home has no title. On iOS the header is clear so content scrolls
under it (except Remote Input, which does not scroll). Settings and the PC screen are
black with grouped rows.
