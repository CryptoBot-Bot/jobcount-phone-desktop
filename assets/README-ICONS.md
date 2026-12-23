# The icon

A white handset and a message bubble on JobCount's facets, the low-poly mesh its eagle and bear are made of. The phone
app carries the same drawing (`jobcount-phone-mobile` `tools/make-facets.mjs`): same mesh, same seed.

    npm run draw-icon      draws the SVGs (scripts/draw-icon.js), then everything made from them
    npm run build-icons    only the .ico and .png files (runs by itself before a build and a start)
    node scripts/build-icons.js --sheet <file.png>     one picture with every size, to look at

- `icon.svg`: 48 px and up. `icon-small.svg`: 16 to 40 px, with fewer facets, a bigger mark and no dots.
  `icon-mono.svg`: white on nothing. These are the source; the `.ico` and `.png` files are in `.gitignore`.
- `tray.png`, `tray-unread.png` (and `@2x`): the icon beside the clock; the second has a red mark while a text is unread.
- `facets.png`: the mesh behind a call and the pairing page, drawn by the phone app's `tools/make-facets.mjs`.
- `fonts/`: Barlow and Barlow Condensed (SIL Open Font License, `OFL.txt`).

Windows keeps old icons in a cache: after an update the taskbar may show the old one until the next sign-in.
