# Bundled fonts

Osmium ships these fonts inside the app, so they work offline and look the same on every computer. All of them are licensed under the [SIL Open Font License 1.1](https://openfontlicense.org). The OFL allows bundling them with software, including open-source software under AGPL-3.0. They are loaded from the [Fontsource](https://fontsource.org) packages, except DSEG, which comes from the `dseg` package.

| Font | Used for |
| --- | --- |
| Inter | Default UI and note font |
| IBM Plex Sans, Nunito, Lexend, Atkinson Hyperlegible, OpenDyslexic | Sans-serif / readability |
| Literata, Lora, Merriweather, Source Serif 4, Crimson Pro, EB Garamond, Cormorant Garamond, Playfair Display | Serif |
| JetBrains Mono, Fira Code, IBM Plex Mono, Share Tech Mono | Monospace (Share Tech Mono is also used for E-ink note text and the terminal) |
| Caveat | Handwriting |
| Cinzel, IM Fell English, Uncial Antiqua | Display |
| DSEG14 Classic (by keshikan) | E-ink segment-display font |

## Choosing a font

- **For one note:** click the font button (`T`) in the note toolbar. The choice is saved in the note's front matter as `font: <Font name>`, so it travels with the file.
- **For all notes:** Settings → General → *Default note font*.

You can also type the name of a font installed on your computer into the `font` property, for example `font: Segoe UI`. Only plain font names are accepted (letters, numbers, spaces and hyphens).

## Adding a font

1. `npm i -D @fontsource/<name>`, checking that its license is OFL-1.1 or another permissive font license.
2. Add an entry to `FONT_CATALOG` in `src/shared/fonts.ts`.
3. Add its CSS imports to `src/renderer/fonts/loadFonts.ts`. Import only the `latin` / `latin-ext` subsets, so installers stay small.
4. Add it to the table above.
