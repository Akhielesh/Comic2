// The drawing on the "Change the structure" demo's drawn page: three panels of a synthetic harbour (a boat, a sun, a
// lighthouse), an inline picture, so the demo asks no server for anything.

export const STRUCTURE_DEMO_ART = 'gallery/structure-page-1.png';

const drawing = (): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1500">` +
      `<rect width="1000" height="1500" fill="#fdfaf3"/>` +
      `<rect x="10" y="14" width="980" height="728" fill="#2b4c7e"/><circle cx="790" cy="210" r="72" fill="#f6e7a1"/>` +
      `<path d="M10 560 Q260 500 500 560 T990 560 V742 H10Z" fill="#1d3557"/><path d="M380 520 h240 l-40 60 h-160z" fill="#e9c46a"/><path d="M496 300 v210 h-110z" fill="#fdfaf3"/>` +
      `<rect x="10" y="758" width="484" height="728" fill="#3d5a80"/><circle cx="252" cy="1060" r="120" fill="#f4a261"/><path d="M10 1240 Q250 1190 494 1240 V1486 H10Z" fill="#1d3557"/>` +
      `<rect x="506" y="758" width="484" height="728" fill="#293241"/><path d="M700 1400 l24 -400 h48 l24 400z" fill="#e0e1dd"/><rect x="716" y="940" width="64" height="60" fill="#ffd166"/><path d="M716 940 L506 860 V1000 L716 990z" fill="#ffd166" fill-opacity=".35"/><path d="M506 1380 Q750 1330 990 1380 V1486 H506Z" fill="#1d3557"/>` +
      `</svg>`
  )}`;

export const STRUCTURE_DEMO_IMAGES: Readonly<Record<string, string>> = { [STRUCTURE_DEMO_ART]: drawing() };
