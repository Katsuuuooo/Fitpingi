# Fitpingi Design System — „Schweizer Monochrom-Studio“ (Option 1)

> **Status:** Schritt B (Fundament, verbindlich für Schritt C).  
> **Quelle & Referenzen:** `VoltAgent/awesome-design-md` (`design-md/v0/DESIGN.md` als visuelles Fundament + `design-md/cal/DESIGN.md` Segment-Switches + `design-md/threads/DESIGN.md` kartenlose Ernährungslisten) sowie `plan-final.md` §Setup 2–4 & §0.  
> **Sprache:** UI durchgehend auf **Deutsch** (mit englischen Übungs-Aliasen im SQLite-FTS5-Suchindex).

---

## 1. Design-Philosophie & Native Übersetzung

- **Monochrome Präzision:** Reine achromatische Graustufen in **Light** und symmetrisch abgeleitetem **Dark Mode** + **maximal eine** dynamische Akzentfarbe aus dem Nutzer-State (`hueAngle`, Standard **`215°` Kobaltblau**).
- **Tiefe ohne Schatten (Anti-Slop):** Statt Drop-Shadows (`shadowOpacity: 0`, `elevation: 0`) entstehen Hierarchie und Abgrenzung ausschließlich über:
  1. Tonale Flächenstufen (`canvas` → `card` → `inset`)
  2. `StyleSheet.hairlineWidth` (`hairline`) für passive Karten-/Listen-Trenner
  3. `1` (`1dp/1pt`) `hairlineStrong` / `inputBorder` / `accentBorder` für interaktive Kontrollen, aktive Tabs, Fokusrahmen (`1.5`) und `accentFill`-Buttons
- **Karten-Disziplin:** Workout-Sätze liegen in kompakten Karten (`card`), während chronologische Ernährungseinträge und Suchlisten (`Threads`-Muster) **ohne** Einzelkarten direkt über `StyleSheet.hairlineWidth`-Linien getrennt werden.

---

## 2. Neutrale & Semantische Farb-Tokens (WCAG AA verifiziert)

### 2.1 Neutrale Flächen & Typografie (`Light` vs. symmetrisches `Dark`)

| Token | Light Hex | Dark Hex | Verwendung | Verifizierter Min-Kontrast (WCAG 2.1) |
|---|---|---|---|---|
| `canvas` | `#FAFAFA` | `#0A0A0A` | Screen-Hintergrund, Top-Header, Tab-Bar | Basisfläche |
| `card` | `#FFFFFF` | `#141414` | Karten (Übungs-Card, Summary, Bottom Sheet) | Basisfläche |
| `inset` | `#F2F2F2` | `#1E1E1E` | Eingabefelder (`kg`/`Wdh`), Segment-Track, Timer-Well | Basisfläche |
| `hairline` | `#EBEBEB` | `#262626` | Karten-Ränder, Listen-Divider (`StyleSheet.hairlineWidth`) | Struktureller Trenner |
| `hairlineStrong` | `#E4E4E7` | `#333333` | Sekundär-Buttons, aktive Segment-Pille, Header-Linie (`1`) | Struktureller Rahmen |
| `inputBorder` | `#8A8A8A` | `#737373` | `<TextInput>`- & Checkbox-Rahmen (`1`), Fokus: `1.5` `accentBorder` | Light `3.08–3.45:1` / Dark `3.52–4.18:1` (`>= 3.0` UI) |
| `ink` | `#171717` | `#EDEDED` | Primäre Überschriften, Übungstitel, Fließtext, aktive Werte | Light `16.01–17.93:1` / Dark `14.24–16.91:1` |
| `inkBlack` | `#000000` | `#FFFFFF` | Hero-Zahlen (Pausen-Timer `MM:SS`, PR-1RM-Headline) | Light `18.76–21.00:1` / Dark `16.67–19.80:1` |
| `inkSecondary` | `#4D4D4D` | `#A1A1A1` | Sekundäre Labels, Einheiten, inaktive Segmente | Light `7.55–8.45:1` / Dark `6.45–7.66:1` |
| `inkMuted` | `#666666` | `#8A8A8A` | Zeitstempel, Vorwerte (`60×8`), Platzhalter, Mikro-Captions | Light `5.13–5.74:1` / Dark `4.83–5.73:1` (`>= 4.5:1`) |
| `primaryBtn` | `#171717` | `#EDEDED` | Monochrome CTA-Fläche (sekundäre Bestätigungen) | Light `16.01–17.93:1` / Dark `14.24–16.91:1` |
| `onPrimaryBtn` | `#FFFFFF` | `#0A0A0A` | Text/Icon auf `primaryBtn` | `17.93:1` (L) / `16.91:1` (D) |
| `scrim` | `rgba(0,0,0,0.48)` | `rgba(0,0,0,0.68)` | Bottom-Sheet-Backdrop | Nur Overlay |

> **Kontrast-Begründung:** In Dark Mode erreicht `#737373` auf `#1E1E1E` nur `3.52:1` (und auf `#0A0A0A` `4.18:1`) und verfehlt damit WCAG AA für Text (`>= 4.5:1`). Daher nutzt Dark `inkMuted` **`#8A8A8A`** (`>= 4.83:1`), während `#737373` als Dark `inputBorder` (`>= 3.52:1 >= 3.0:1`) dient. Ebenso ersetzt Light `inputBorder` **`#8A8A8A`** (`>= 3.08:1`) das zu helle Web-Grau `#C9C9C9` (`1.66:1`).

### 2.2 Semantische Status-Tokens (niemals nur über Farbe)

Jede Statusfarbe **muss** mit einem eindeutigen Vektor-Icon (`lucide-react-native`, `1.5–2px` Strich) **und** deutschem Textlabel gepaart werden, sodass Status auch dann eindeutig bleiben, wenn der Nutzer `hueAngle` auf Grün (`152°`), Bernstein (`35°`) oder Koralle (`12°`) stellt.

| Status | Light `fg` / `border` | Light `subtleBg` | Dark `fg` / `border` | Dark `subtleBg` | Min-Kontrast `fg` (`canvas`/`card`/`inset`/`subtleBg`) | Pflicht-Paarung (Icon + deutscher Text) |
|---|---|---|---|---|---|---|
| `success` | `#0D7A48` | `#E6F7EE` | `#34D399` | `#102C20` | Light `4.82–5.39:1` / Dark `7.79–10.30:1` | `CheckCircle2` + *„Abgeschlossen“*, `ShieldCheck` + *„Verifiziert“*, `TrendingUp` + *„+2,5 kg“* |
| `warning` | `#9A5B00` | `#FDF3E2` | `#FBBF24` | `#2E220D` | Light `4.85–5.43:1` / Dark `9.31–11.86:1` | `Sparkles`/`AlertTriangle` + *„KI-Schätzung“*, `CalendarClock` + *„Auto-Verschoben“*, `AlertTriangle` + *„Ungesynct“* |
| `error` | `#C42B2B` | `#FDECEC` | `#F87171` | `#331616` | Light `4.93–5.63:1` / Dark `5.99–7.16:1` | `AlertCircle` + *„Protein + Fett übersteigt Kalorienziel“*, `XCircle` + *„Verpasst“*, `Trash2` + *„Endgültig löschen“* |

> **Verbindliche Dark-Mode-Regel (`subtleBg`):** Im Dark Mode dürfen `inkMuted` (`#8A8A8A`, z. B. `4.34:1` auf `success.subtleBg` und bis `3.19:1` auf `accentSubtleBg`) und `inkSecondary` (`#A1A1A1`, bis `4.27:1` auf `accentSubtleBg` bei `54°–86°`) **niemals** direkt auf `subtleBg`-Flächen (`accentSubtleBg`, `success.subtleBg`, `warning.subtleBg`, `error.subtleBg`) gerendert werden. Auf `subtleBg` im Dark Mode sind ausschließlich `ink` (`#EDEDED`, `>= 9.42:1`), `inkBlack` (`#FFFFFF`), `accentText` (`>= 4.70:1`) oder das jeweilige `semantic.fg` zulässig.

---

## 3. Deterministische `hueAngle`-Akzent-Engine & MMKV-Vertrag

### 3.1 Persistenz in MMKV v4 (`fitpingi.app-prefs`)
- **MMKV-Instanz:** `fitpingi.app-prefs` (gerätebezogen, überdauert Logout und Tracking-Reset; wird nur bei `delete_user_account()` auf Standardwerte zurückgesetzt).
- **Keys:**
  - `hueAngle`: Ganzzahl `0–359`, Standard **`215`** (Kobaltblau). Fehlende, `NaN`- oder Out-of-Range-Werte normalisieren per `((Math.round(h) % 360) + 360) % 360` bzw. Fallback `215`.
  - `themePreference`: `'system' | 'light' | 'dark'`, Standard `'system'`.
- **Hard Rule:** Komponenten dürfen niemals hartcodierte Akzent-Hex-Werte enthalten; alle Akzentfarben stammen ausschließlich aus `useTheme().tokens.accent`.

### 3.2 Reiner TypeScript-Algorithmus (`src/theme/hueEngine.ts`)

Für `h` (`0–359`) und aktives Theme (`'light' | 'dark'`):
1. `accentSubtleBg`: Light `hslToHex(h, 0.65, 0.94)` · Dark `hslToHex(h, 0.52, 0.16)`
2. `accentFill`: Light `hslToHex(h, 0.84, 0.45)` · Dark `hslToHex(h, 0.84, 0.48)`
3. `onAccentText`: `contrast(accentFill, '#FFFFFF') >= contrast(accentFill, '#000000') ? '#FFFFFF' : '#000000'`
4. `accentText` (24-Schritt-Binärsuche auf HSL-Lightness `L` **mit 8-Bit-`hslToHex`-Quantisierung im Prädikat**):
   - **Pflicht-Quantisierung:** In jedem Suchschritt (inklusive initialem `baseL`-Test) wird der Kandidat zuerst per `const hex = hslToHex(h, S, mid)` auf 8-Bit-sRGB gerundet und erst danach der WCAG-Kontrast berechnet (niemals auf ungerundetem Float-RGB prüfen, da sonst `191/720` Farbtöne nach Hex-Rundung auf bis zu `4.67:1 < 4.70:1` abfallen).
   - Light: Start `baseL = 0.44, S = 0.84`. Falls `minContrast(hslToHex(h, S, baseL), ['#FAFAFA', '#FFFFFF', '#F2F2F2', accentSubtleBg]) < 4.70`, binäre Suche abwärts in `[0.04, 0.44]` nach maximalem `L` mit quantisiertem Kontrast `>= 4.70:1`.
   - Dark: Start `baseL = 0.64, S = 0.86`. Falls `minContrast(hslToHex(h, S, baseL), ['#0A0A0A', '#141414', '#1E1E1E', accentSubtleBg]) < 4.70`, binäre Suche aufwärts in `[0.64, 0.96]` nach minimalem `L` mit quantisiertem Kontrast `>= 4.70:1`.
5. `accentBorder` (24-Schritt-Binärsuche auf `L` **mit 8-Bit-`hslToHex`-Quantisierung im Prädikat**):
   - Light: Start `baseL = 0.46, S = 0.78`, abwärts clampen in `[0.04, 0.46]` auf quantisiertes Minimum `>= 4.60:1` gegen `['#FAFAFA', '#FFFFFF', '#F2F2F2']`.
   - Dark: Start `baseL = 0.56, S = 0.78`, aufwärts clampen in `[0.56, 0.96]` auf quantisiertes Minimum `>= 4.60:1` gegen `['#0A0A0A', '#141414', '#1E1E1E']`.
6. **Pflicht-Kantenkontrast:** Jedes gefüllte `accentFill`-Element (Buttons, abgehakte `✓`-Felder, Fortschrittsbalken-Füllung) trägt `borderWidth: 1, borderColor: accentBorder`, damit auch helle Farbtöne (z. B. `55°` oder `152°`) auf weißer Karte `>= 4.60:1` Außenkontrast behalten.

**Mathematische 360°-Garantie (alle 720 Zustände `0..359° × Light/Dark` geprüft):**
- `onAccentText` auf `accentFill`: min. **`4.58:1`**
- `accentText` auf `canvas` / `card` / `inset` / `accentSubtleBg`: min. **`4.70:1`**
- `accentBorder` auf `canvas` / `card` / `inset`: min. **`4.60:1`**
- `ink` auf `accentSubtleBg`: min. **`9.42:1`** *(Dark Mode: auf `accentSubtleBg` ausschließlich `ink`, `inkBlack` oder `accentText` verwenden, niemals `inkMuted`/`inkSecondary`)*

### 3.3 Kuratierte Anti-Slop-Presets & Reset (`hueAngle`)

*(Violett-/Indigo-Bereich `245°–285°` bewusst aus Presets ausgeschlossen.)* Settings zeigt 6 Presets (`>= 44×44pt` Swatches mit aktivem `✓` + Name + `accentBorder`), einen optionalen `0–359°`-Feinregler mit Live-Kontrastanzeige und den Button **„Auf Kobaltblau (215°) zurücksetzen“** (`>= 44pt`).

| Preset (DE) | `hueAngle` | Mode | `accentFill` | `onAccentText` (CR) | `accentText` (Min CR) | `accentBorder` (Min CR) | `accentSubtleBg` (`ink` CR) |
|---|---|---|---|---|---|---|---|
| **Kobaltblau (Standard)** | **`215°`** | Light | `#1263D3` | `#FFFFFF` (`5.60:1`) | `#1260CE` (`5.01:1`) | `#1A66D1` (`4.85:1`) | `#E6EEFA` (`15.35:1`) |
| **Kobaltblau (Standard)** | **`215°`** | Dark | `#1469E1` | `#FFFFFF` (`5.08:1`) | `#5496F2` (`5.15:1`) | `#4186E8` (`4.60:1`) | `#14253E` (`13.15:1`) |
| **Smaragdgrün** | `152°` | Light | `#12D379` | `#000000` (`10.62:1`) | `#0B7C47` (`4.70:1`) | `#107D4A` (`4.63:1`) | `#E6FAF0` (`16.47:1`) |
| **Smaragdgrün** | `152°` | Dark | `#14E181` | `#000000` (`12.12:1`) | `#54F2A8` (`8.36:1`) | `#37E695` (`10.25:1`) | `#143E2A` (`10.24:1`) |
| **Tiefcyan / Petrol** | `185°` | Light | `#12C3D3` | `#000000` (`9.77:1`) | `#0B7781` (`4.73:1`) | `#107882` (`4.65:1`) | `#E6F8FA` (`16.37:1`) |
| **Tiefcyan / Petrol** | `185°` | Dark | `#14D0E1` | `#000000` (`11.14:1`) | `#54E5F2` (`8.14:1`) | `#37D8E6` (`9.63:1`) | `#143A3E` (`10.52:1`) |
| **Bernstein / Gold** | `35°` | Light | `#D38312` | `#000000` (`7.03:1`) | `#995E0D` (`4.74:1`) | `#996113` (`4.60:1`) | `#FAF1E6` (`16.04:1`) |
| **Bernstein / Gold** | `35°` | Dark | `#E18C14` | `#000000` (`7.96:1`) | `#F2B054` (`7.06:1`) | `#E69D37` (`7.34:1`) | `#3E2C14` (`11.39:1`) |
| **Signal-Koralle** | `12°` | Light | `#D33912` | `#FFFFFF` (`4.81:1`) | `#C33411` (`4.71:1`) | `#C73B19` (`4.61:1`) | `#FAEAE6` (`15.35:1`) |
| **Signal-Koralle** | `12°` | Dark | `#E13D14` | `#000000` (`4.88:1`) | `#F27454` (`5.36:1`) | `#E65A37` (`4.67:1`) | `#3E1C14` (`12.99:1`) |
| **Karmin / Rubin** | `338°` | Light | `#D31259` | `#FFFFFF` (`5.25:1`) | `#CA1255` (`4.72:1`) | `#D11A5D` (`4.67:1`) | `#FAE6ED` (`15.03:1`) |
| **Karmin / Rubin** | `338°` | Dark | `#E1145F` | `#FFFFFF` (`4.70:1`) | `#F2548E` (`4.84:1`) | `#E94B85` (`4.61:1`) | `#3E1423` (`13.50:1`) |

---

## 4. Typografie (`Geist` + `Geist Mono` mit `tabular-nums`)

### 4.1 Cross-Platform-Regeln (iOS & Android)
- **Pakete:** `@expo-google-fonts/geist` (`400Regular`, `500Medium`, `600SemiBold`, `700Bold`) und `@expo-google-fonts/geist-mono` (`400Regular`, `500Medium`, `600SemiBold`).
- **Keine Weight-Kollision auf Android:** Statische Fonts über `useFonts` mit expliziten Face-Keys (`Geist_400Regular`, `Geist_500Medium`, `Geist_600SemiBold`, `Geist_700Bold`, `GeistMono_400Regular`, `GeistMono_500Medium`, `GeistMono_600SemiBold`) registrieren und in `StyleSheet` **kein** zusätzliches `fontWeight` setzen (oder nativ `expo-font` `android.fonts` XML-Definition + `ios.fonts` nutzen; `getLoadedFonts()` im Dev-Build prüfen).
- **Pflichtregel für alle Zahlenwerte:** Gewichte, Wiederholungen, Satzindizes, Timer `MM:SS`, Daten, Kalorien, Makros, Grammaturen und Deltas verwenden ausnahmslos `GeistMono_*` + `fontVariant: ['tabular-nums']` + `includeFontPadding: false` + `textAlignVertical: 'center'` (sowohl in `<Text>` als auch in `<TextInput>`).
- **Gewichts-Obergrenze:** Überschriften maximal `600SemiBold` (`v0`-Gewicht `450` wird auf `500Medium` abgebildet; `700Bold` bleibt auf Mikro-Badges beschränkt).

### 4.2 Typografie-Skala

| Token | Font-Face | Größe (pt) | Line-Height | Letter-Spacing | Einsatzbereich |
|---|---|---|---|---|---|
| `displayHero` | `Geist_600SemiBold` | `32` | `38` | `-1.28` (`-4%`) | Post-Workout-Summary-Headline / Haupttitel |
| `headingLg` | `Geist_600SemiBold` | `24` | `30` | `-0.72` (`-3%`) | Screen-Titel (*„Heute“*, *„Training“*, *„Ernährung“*) |
| `headingMd` | `Geist_600SemiBold` | `20` | `26` | `-0.40` (`-2%`) | Karten- & Bottom-Sheet-Titel |
| `titleSm` | `Geist_600SemiBold` | `16` | `22` | `-0.32` (`-2%`) | Sektions-Header, Lebensmittelnamen, Primär-Buttons |
| `body` | `Geist_400Regular` | `16` | `24` | `0` | Standard-Fließtext, Suchfelder, Beschreibungen |
| `bodySm` | `Geist_400Regular` | `14` | `20` | `0` | Sekundärtext, Notizen, KI-Einwilligungstext |
| `label` | `Geist_500Medium` | `14` | `20` | `0` | Formular-Labels, Segment-Schalter, Tabs |
| `caption` | `Geist_400Regular` | `12` | `16` | `0` | Hinweise, Hilfetexte, Einheiten |
| `badge` | `Geist_500Medium` | `11` | `14` | `0.2` | Pill-Badges (*„PR · 1RM“*, *„KI-Schätzung“*, *„Basis“*) |
| `monoHero` | `GeistMono_600SemiBold` + `tnum` | `28` | `32` | `-0.56` | Rest-Timer-Countdown (`01:45`), Tages-kcal |
| `monoInput` | `GeistMono_500Medium` + `tnum` | `15` | `20` | `0` | `kg`- & `Wdh`-Eingabefelder in Sätzen und `L \| R`-Blöcken |
| `monoData` | `GeistMono_500Medium` + `tnum` | `14` | `20` | `0` | Makro-Werte, Volumen, 1RM, Uhrzeit (`14:25`) |
| `monoCaption` | `GeistMono_400Regular` + `tnum` | `11` | `15` | `0` | Vorwerte (`60×8`), Deltas (`+2,5`), Satzindex (`S1`) |

---

## 5. Radii, Abstände & React-Native-/Expo-Systemregeln

### 5.1 Radii & Abstände (`4pt`-Raster)
- **Radii:** `none: 0` (Ernährungszeilen) · `xs: 4` (`L`/`R`-Tag, Satztyp-Chip) · `sm: 6` (`✓`-Button, 4-Stufen-Koppler, `kg`/`Wdh`-Feld, `-15s`/`+15s`) · `md: 8` (Standard-Inputs, aktiver Segment-Tab, GIF-Rahmen, Buttons) · `lg: 12` (Karten, Rest-Timer-Banner) · `xl: 16` (Bottom-Sheet-Oberkanten) · `full: 9999` (äußere Segment-Shell, Pill-Badges).
- **Spacing:** `xxs: 4` · `xs: 8` · `sm: 12` · `md: 16` · `lg: 24` · `xl: 32`.
- **Außenabstand & Padding:** Screen-Margin `16pt`; Karten-Padding `12pt` bei dichten `L | R`-Workout-Karten, sonst `16pt`.
- **Mindest-Touch-Ziel:** **`44×44pt`** für **alle** interaktiven Elemente (visuell oder per `hitSlop`; innerhalb der `L | R`-Satzzeile physisch `>= 44×44pt`).

### 5.2 Native Expo- & React-Native-Infrastruktur
- **System UI & Theme-Sync:** `expo-system-ui` + `expo-status-bar` + `expo-navigation-bar` installieren; `"userInterfaceStyle": "automatic"` in `app.json` (auf Android Dev-Builds ohne `expo-system-ui` wirkungslos!). Bei jedem Theme-Wechsel `SystemUI.setBackgroundColorAsync(tokens.canvas)` aufrufen; `<StatusBar style={isDark ? 'light' : 'dark'} />`.
- **Safe Areas & Edge-to-Edge:** Root in `<SafeAreaProvider>` kapseln; `useSafeAreaInsets()` für Sticky-Rest-Timer, Tab-Bar, Dynamic Island/Notch und Bottom-Sheet-Insets nutzen.
- **Interaktion & Haptik:** Ausschließlich `Pressable` (`opacity: pressed ? 0.85 : 1` + dezenter `android_ripple`) statt `:hover` oder `TouchableOpacity`. `expo-haptics`: `ImpactFeedbackStyle.Light` bei `✓ L`/`✓ R`-Teilblock, `NotificationFeedbackType.Success` bei vollständigem Satz/PR, `selectionAsync()` bei Koppler/Segment-Schalter.
- **Tastatur & Bottom Sheets (`@gorhom/bottom-sheet` v5):**
  - Root mit `<GestureHandlerRootView>` + `<BottomSheetModalProvider>`.
  - Sheets nutzen `enableDynamicSizing` + `maxDynamicContentSize`, `BottomSheetBackdrop` (`pressBehavior="close"`), `BottomSheetScrollView`, `BottomSheetFooter` (`paddingBottom: insets.bottom + 12`).
  - Tastatureingaben in Sheets verwenden zwingend `BottomSheetTextInput` (`keyboardBehavior="interactive"`, `keyboardBlurBehavior="restore"`, `android_keyboardInputMode="adjustResize"`).
  - Reguläre Formular-Screens (Auth, Profil/Ziele, Eigene Übung) nutzen `KeyboardAvoidingView behavior="padding"` oder `react-native-keyboard-controller` (`KeyboardAwareScrollView` + `KeyboardToolbar`) — **niemals** `softwareKeyboardLayoutMode: "pan"` mit `behavior="padding"` kombinieren.

---

## 6. Kernkomponenten-Spezifikation

### 6.1 Unilateraler `L | R`-Split-Satzblock, „Vorwerte übernehmen“, „Stepper“ & 4-Stufen-Koppler (`360pt+` Proof)

Bei Umschalten von `Beidseitig` auf `L / R getrennt` wird jeder Satz als **ein gemeinsamer Block** in 3 Spalten dargestellt (`16pt` Screen-Margin + `12pt` Card-Padding + `1pt` Card-Border = **`302pt` innere Breite bei `360pt` Displaybreite**):

1. **Übungs-Header & Top-Strip (`minHeight: 44pt` Touch-Ziele):** Im Übungs-Header optional eine Aktion **„Alle Vorwerte übernehmen“** (`>= 44pt` Höhe, übernimmt alle verfügbaren Vorwerte in offene Sätze). Im Top-Strip je Satz links Satztyp-Chip (`S1` / `W` Aufwärmen / `D` Drop / `F` Versagen) + Lastmodus-Tag (`+kg` / `-kg` / `BW`); rechts Pausen-Chip (`Pause 01:30`).
2. **3-Spalten-Raster (`flex: 1` + `52pt` + `flex: 1` → `121 + 4 + 52 + 4 + 121 = 302pt` bei `360pt`):**
   - **Linke Spalte (`L`-Teilblock, `flex: 1`, `4pt` Padding, `1pt` Border → `121pt` außen / `111pt` innen bei `360pt`):**
     - *Reihe 1 (`44pt` hoch) — 1-Tap „Vorwert übernehmen“ + `✓ L`:*
       - **Vorwert-`Pressable` (`63×44pt`, `flex: 1`):** 1-Tap auf die Vorwert-Zelle (**„Vorwert übernehmen“**, auch im bilateralen Modus als `>= 44pt`-hohe Vorwert-Zelle) füllt `kg` & `Wdh` für diese Seite direkt aus dem Vorwert (respektiert `coupling_mode`). **Pflicht-Zweizeiler** innerhalb `44pt` (`monoCaption` `11pt` / `15pt` Line-Height, `15+15 = 30pt <= 44pt`, `maxFontSizeMultiplier={1.2}`), damit dreistellige Gewichte (`102,5×12`) niemals abschneiden:
         - *Zeile 1:* `[L]`-Mikrotag + Delta (`+2,5` in `success.fg`, `numberOfLines={1}`)
         - *Zeile 2:* Vorwert (`102,5×12` in `inkMuted`, `numberOfLines={1}`)
       - `4pt` Gap | **`44×44pt` `✓ L`-Button** (`accentFill` + `accentBorder` + `Check` in `onAccentText` wenn abgehakt, sonst `card` + `inputBorder`).
     - *Reihe 2 (`44pt` hoch) — Flexible `kg` & `Wdh`-Felder:*
       - **`kg`-Feld (`flex: 1, minWidth: 44, height: 44`)** | `4pt` | **`Wdh`-Feld (`flex: 1, minWidth: 44, height: 44`)** — **niemals** fest kodierte `54`/`53`-Pixelbreiten (`54pt`/`53pt` ergeben sich rechnerisch bei `360pt`; auf `375pt` automatisch `58pt`/`57pt`).
       - `<TextInput>` verwendet `monoInput` (`15pt` `tabular-nums`, `includeFontPadding: false`), kompaktes **`paddingHorizontal <= 2pt`** und `maxFontSizeMultiplier={1.2}`, damit 5-stellige Werte (`102,5`) zuverlässig passen.
   - **Mitte (4-Stufen-Koppelbutton, `52pt` breit × `minHeight: 88pt`, `4pt` horizontaler Abstand):**
     - Ein `Pressable` schaltet zyklisch durch den kanonischen `coupling_mode`-Enum (`both` → `weight_only` → `reps_only` → `none` → `both`) mit Icon + deutschem Kurzlabel (`badge` `11pt`, `paddingHorizontal: 2pt`, `maxFontSizeMultiplier={1.2}`, `numberOfLines={1}` + `adjustsFontSizeToFit`):
       1. `both` → `Link2` + **„kg+Wdh“** (`accentSubtleBg`, `accentBorder`, `accentText`) — Default bei neuen `L | R`-Übungen
       2. `weight_only` → `Scale` + **„nur kg“** (`accentSubtleBg`, `accentBorder`, `accentText`)
       3. `reps_only` → `Repeat` + **„nur Wdh“** (`accentSubtleBg`, `accentBorder`, `accentText`)
       4. `none` → `Unlink2` + **„Aus“** (`inset`, `hairlineStrong`, `inkSecondary`)
   - **Rechte Spalte (`R`-Teilblock, `flex: 1`, `4pt` Padding, `1pt` Border):**
     - *Reihe 1 (`44pt` hoch):* Eigenes `44×44pt` **`✓ R`-Feld** + eigene `63×44pt` 2-zeilige `Pressable`-Vorwert-Zelle für `right` (`[R]` + Delta in Zeile 1, `102,5×12` in Zeile 2; 1-Tap „Vorwert übernehmen“; Abhakreihenfolge `L` ↔ `R` frei wählbar).
     - *Reihe 2 (`44pt` hoch):* **Behält zwingend die links-nach-rechts-Reihenfolge `kg | Wdh`** (`kg`-Feld links, `Wdh`-Feld rechts — **niemals** auf `Wdh | kg` gespiegelt, um Muskelgedächtnis und Eingabefluss beizubehalten!).
3. **„Stepper“-Steuerung (`KeyboardToolbar` + Bilateral-/Template-Editor):**
   - Inline-`-`/`+`-Buttons passen in `302pt` `L | R`-Zeilen nicht neben `kg` und `Wdh`, ohne `>= 44×44pt` Touch-Ziele zu verletzen.
   - Stattdessen zeigt die **`KeyboardToolbar`-Accessory-Bar** (`react-native-keyboard-controller`) direkt über der numerischen Tastatur berührungsfreundliche **`Stepper`-Chips (`minHeight: 44pt`)** (sowie direkte `-`/`+`-Stepper im bilateralen Satz-/Template-Editor):
     - Bei fokussiertem `kg`-Feld: **`-2,5`**, **`-1,25`**, **`+1,25`**, **`+2,5 kg`** (clamped `>= 0`; respektiert `coupling_mode` `both` / `weight_only`) + **`Vorwert`**-Chip.
     - Bei fokussiertem `Wdh`-Feld: **`-2`**, **`-1`**, **`+1`**, **`+2 Wdh`** (clamped `>= 0`; respektiert `coupling_mode` `both` / `reps_only`) + **`Vorwert`**-Chip.
4. **Geometrie- & Accessibility-Schutz (`< 322pt`-Fallback):**
   - Das harte mathematische Minimum für nebeneinanderliegende `>= 44pt`-Eingabefelder mit Standardabständen (`16pt` Margin + `12pt` Padding) beträgt **`322pt`** (`58 + 60 + 2 × (10 + 44 + 4 + 44) = 322pt`).
   - Unterhalb von **`322pt`** Viewport-Breite (z. B. `320pt`-Displays oder stark vergrößerte Android-Anzeigegröße) reduziert das Layout automatisch Screen-Margin und Card-Padding (`16pt → 8pt`, `12pt → 8pt`; neues Minimum `298pt`) **bzw.** stapelt unterhalb der Schwelle **`L` und `R` vertikal übereinander**, sodass alle Touch-Ziele ausnahmslos `>= 44×44pt` bleiben.
- **Zählung & Volumen:** 1 `L | R`-Block zählt als **1 Satz** (*„Satz 2/3“*, abgeschlossen wenn `L` und `R` abgehakt sind); das Übungsvolumen addiert `L + R`.

### 6.2 `Cal.com`-Segment-Schalter (`nav-pill-group`)
- Äußerer Track: `inset`, `1px` `hairline`, `rounded.full` (bzw. `rounded.md` in engen Karten), `padding: 4pt`.
- Jedes Segment: `minHeight: 44pt`, `flex: 1`. Aktiv = `card` + `1px` `hairlineStrong` (ohne Schatten) + `ink` (`Geist_600SemiBold`); inaktiv = transparent + `inkSecondary` (`Geist_500Medium`).
- Einsatz: `Beidseitig` ↔ `L / R getrennt`, `100 g` ↔ `Portion`, `Zyklus` ↔ `Kalender`, `System` / `Hell` / `Dunkel`.

### 6.3 Sticky Rest-Timer-Banner & Lockscreen
- Geführte Karte (`card`, `1px` `accentBorder`, `rounded.lg`, `12pt` Padding) oberhalb der Tab-Bar/Tastatur:
  - Dünne `4pt`-Fortschrittsleiste (`inset`-Track, `accentFill` + `1px` `accentBorder`).
  - Links: Label *„Satzpause“* / *„Seitenwechsel“* + `monoHero` `inkBlack` Countdown (`01:45`).
  - Rechts: `-15s`, `+15s` (`inset` + `hairlineStrong`) und `Fertig` / `Skip` (`primaryBtn` oder `accentFill` + `accentBorder`), alle `>= 44×44pt`.

### 6.4 Unboxed Ernährungsliste (`Threads`), Makro-Header & Badges
- **Tages-Header (`card`, `1px` `hairline`, `rounded.lg`, `16pt` Padding):** Verbleibende `kcal` (`monoHero`) + Makro-Balken (`Protein`, `Kohlenhydrate`, `Fett` in `monoData`). Bei `4*P + 9*F > kcal` im Ziel-Editor blockiert ein Inline-Banner (`error.subtleBg`, `1px` `error.border`, `AlertCircle` + Fehlertext) das Speichern.
- **Chronologische Einträge:** Ungeboxte Zeilen direkt auf `canvas`, getrennt über `StyleSheet.hairlineWidth` `hairline` (`minHeight: 56pt`, `16pt` horizontal): links `HH:MM` (`monoCaption` `inkMuted`, `44pt` fest), Mitte Name + Menge + Herkunfts-/Schätz-Badge, rechts `kcal` + `P · C · F`.
- **Badges (immer Icon + Text):** `PR · 1RM` (`accentSubtleBg` + `accentBorder` + `Trophy`), `KI-Schätzung` (`warning.subtleBg` + `warning.border` + `Sparkles`), `Verifiziert` (`success.subtleBg` + `success.border` + `ShieldCheck`), `Basis` / `Open Food Facts` (`inset` + `hairlineStrong` + `Database`/`Barcode`).
- **Plan-Feedback:** `auto_shift`-Banner (`warning.subtleBg` + `CalendarClock` + *„Rückgängig“*-Button `>= 44×44pt`); Rest-Day-Vorziehen-Sheet mit zwei `>= 52pt` Auswahlzeilen (*„Mit nächstem Trainingstag tauschen“* vs. *„Gesamten Zyklus um 1 Tag vorziehen“*); ExerciseDB-GIF-Stage in neutralem `card`-Rahmen (`1px` `hairline`, `rounded.md`).

---

## 7. Anti-Slop-Verbote (Verbindliche Checkliste)

1. **Keine Violett-/Indigo-Töne oder Verläufe** (`245°–285°` aus Presets ausgeschlossen; keine Gradients im UI).
2. **Keine Drop-Shadows** (`shadowOpacity: 0, elevation: 0` überall).
3. **Keine hartcodierten Akzent-Hex-Werte** in Komponenten (nur `useTheme().tokens.accent`).
4. **Keine verschachtelten Karten-Stapel** in Ernährungs-/Suchlisten (nur `hairlineWidth`-Trenner).
5. **Keine proportionalen Ziffern** (alle Zahlenwerte zwingend `GeistMono` + `tabular-nums` + `includeFontPadding: false`).
6. **Keine reinen Farb-Signale** (jeder Status braucht Icon und/oder deutsches Label; im Dark Mode niemals `inkMuted`/`inkSecondary` auf `subtleBg`).
7. **Keine Touch-Ziele unter `44×44pt`** (auch nicht innerhalb von `L | R`-Split-Sätzen — ab `322pt+` nebeneinander mit `flex: 1`, unter `322pt` per Compact-/Vertical-Stack-Fallback).
