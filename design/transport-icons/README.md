# Main trip type icons

The selected **A — Clean outline** family contains nine front-facing symbols:
航空、水上交通、高速鐵路、鐵路、城市軌道、巴士、住宿、觀光、其他。

Every subtype inherits its main type's icon while keeping its own name and colour. Only main types have icon pickers in Settings. Previously saved subtype icon fields are ignored; retired rail icon keys resolve to the corresponding front-facing main-type symbol.

`src/lib/transportIcons.js` is the canonical source shared by React and Leaflet. The high-speed train has a tapered front, the conventional train has split windows and exposed rails, and the metro sits inside a tunnel arch. Aircraft and boats also face the viewer.

Open `preview.html` or `main-types-front.png` for all nine symbols, actual 16/20/24 px samples, and a dark-background check. Rebuild the SVGs, manifest, and HTML with:

```sh
node design/transport-icons/generate.mjs
```

`svg/outline/` contains the nine current SVGs. Earlier PNG comparison sheets are retained as design history; `main-types-front.png` is the current set.
