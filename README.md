<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="logo-light.png">
    <img src="logo.png" alt="TDU2-NX2" width="480">
  </picture>
</p>

# TDU2-NX2: web builder

The web builder of [TDU2-NX2](https://github.com/vFxMz/TDU2-NX2).

Hosted on: https://vfxmz.github.io/TDU2-NX2-Web-Builder/

Makes `switch/TDU2-NX2/game` for the Switch 2 port from your own Test Drive Unlimited 2 (Xbox 360): a disc image,
an extracted disc or a Games on Demand copy, plus title update 2. Everything happens in the browser; nothing is
uploaded and **no game data is in this folder**. The program (`.nro`, Build 0.3.4 or later,
which carries the Switch button prompts) is not made here.

Needs Chrome or Edge on a computer (the page writes straight to the folder you choose).

Run it on your PC with `python -m http.server 8000 --bind 127.0.0.1` in this folder, then open
<http://localhost:8000>. To publish it, any static host works, GitHub Pages included.

| File | What it is |
|---|---|
| `index.html`, `style.css`, `app.js`, `i18n.js` | The page, in English and Italian |
| `background.jpg` | Page background: the project's own drawing (racing stripes) |
| `xbox.js` | Readers for disc images (XDVDFS), Games on Demand and update packages (STFS) |
| `game.js` | Recognises the version and writes the folder |

## Credits

- [TDU2-NX2](https://github.com/vFxMz/TDU2-NX2) is based on [xador19's TDU2 port](https://github.com/xador19/TDU2-ios-port)
  (BSD 3-Clause) and the [ShiftGlue SDK](https://github.com/arcanite24/shiftglue-sdk); the title update reader in
  `xbox.js` follows xador19's `stfs_extract.py`.
- The idea of a web builder comes from our Emerald NX2 builder, inspired by the
  [Emerald 3DS builder](https://github.com/ZallaxDev/emerald-3ds) by Zallax and the
  [nfsmw-nx installer](https://stevensnd.github.io/nfsmw-nx-installer/) by StevensND.

Test Drive Unlimited 2, its names, logos, images and all related trademarks belong to their respective owners.
Unofficial fan project, not affiliated with Atari, Nacon, Eden Games, Nintendo or Microsoft. Use it only with a game
you own. Provided as is. BSD 3-Clause, see [LICENSE](LICENSE).
