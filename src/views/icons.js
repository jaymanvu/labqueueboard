import { svg } from 'lit-html';

const icon = (paths) => svg`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
export const upIcon = icon(svg`<path d="m6 15 6-6 6 6"></path>`);
export const downIcon = icon(svg`<path d="m6 9 6 6 6-6"></path>`);
export const plusIcon = icon(svg`<path d="M12 5v14M5 12h14"></path>`);
export const checkIcon = icon(svg`<path d="M20 6 9 17l-5-5"></path>`);
export const openIcon = icon(svg`<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>`);
export const editIcon = icon(svg`<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path>`);
export const gripIcon = icon(svg`<circle cx="9" cy="6" r=".6"></circle><circle cx="15" cy="6" r=".6"></circle><circle cx="9" cy="12" r=".6"></circle><circle cx="15" cy="12" r=".6"></circle><circle cx="9" cy="18" r=".6"></circle><circle cx="15" cy="18" r=".6"></circle>`);
export const closeIcon = icon(svg`<path d="M6 6l12 12M18 6 6 18"></path>`);
export const searchIcon = icon(svg`<circle cx="11" cy="11" r="7"></circle><path d="m20 20-4.2-4.2"></path>`);
export const clipIcon = icon(svg`<path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"></path>`);
export const folderIcon = icon(svg`<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"></path>`);

// The redesign's line icons (16 px by default, 1.8 stroke), the same shapes as the approved mockups.
const P = {
  search: svg`<circle cx="11" cy="11" r="6.5"></circle><path d="m20 20-4.2-4.2"></path>`,
  plus: svg`<path d="M12 5v14M5 12h14"></path>`,
  chev: svg`<path d="m6 9 6 6 6-6"></path>`,
  right: svg`<path d="m9 6 6 6-6 6"></path>`,
  kebab: svg`<circle cx="5" cy="12" r="1.3" fill="currentColor"></circle><circle cx="12" cy="12" r="1.3" fill="currentColor"></circle><circle cx="19" cy="12" r="1.3" fill="currentColor"></circle>`,
  grip: svg`<circle cx="9" cy="6" r="1.2" fill="currentColor"></circle><circle cx="15" cy="6" r="1.2" fill="currentColor"></circle><circle cx="9" cy="12" r="1.2" fill="currentColor"></circle><circle cx="15" cy="12" r="1.2" fill="currentColor"></circle><circle cx="9" cy="18" r="1.2" fill="currentColor"></circle><circle cx="15" cy="18" r="1.2" fill="currentColor"></circle>`,
  x: svg`<path d="M6 6l12 12M18 6 6 18"></path>`,
  check: svg`<path d="m5 12.5 4.5 4.5L19 7.5"></path>`,
  file: svg`<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"></path><path d="M14 3v5h5"></path>`,
  folder: svg`<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"></path>`,
  tv: svg`<rect x="3" y="5" width="18" height="12" rx="2"></rect><path d="M8 20h8"></path>`,
  users: svg`<circle cx="9" cy="9" r="3.2"></circle><path d="M3.5 19a5.5 5.5 0 0 1 11 0"></path><path d="M16 6.5a3 3 0 0 1 0 5.8M17.5 19a5 5 0 0 0-2.5-4.3"></path>`,
  pc: svg`<rect x="3" y="4" width="18" height="12" rx="2"></rect><path d="M9 20h6M12 16v4"></path>`,
  lock: svg`<rect x="5" y="11" width="14" height="9" rx="2"></rect><path d="M8 11V8a4 4 0 0 1 8 0v3"></path>`,
  cloud: svg`<path d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.5 1.5A3.3 3.3 0 0 0 7 18z"></path><path d="m9.5 13.5 2 2 3.5-3.5"></path>`,
  cloudBad: svg`<path d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.5 1.5A3.3 3.3 0 0 0 7 18z"></path><path d="M12 10.5v3M12 15.5v.1"></path>`,
  book: svg`<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"></path><path d="M5 17a3 3 0 0 1 3-3h11"></path>`,
  gear: svg`<path d="M19.32 9.95 L19.48 10.66 L22.10 10.56 L22.10 13.44 L19.48 13.34 L18.62 15.73 L18.24 16.35 L20.16 18.12 L18.12 20.16 L16.35 18.24 L14.05 19.32 L13.34 19.48 L13.44 22.10 L10.56 22.10 L10.66 19.48 L8.27 18.62 L7.65 18.24 L5.88 20.16 L3.84 18.12 L5.76 16.35 L4.68 14.05 L4.52 13.34 L1.90 13.44 L1.90 10.56 L4.52 10.66 L5.38 8.27 L5.76 7.65 L3.84 5.88 L5.88 3.84 L7.65 5.76 L9.95 4.68 L10.66 4.52 L10.56 1.90 L13.44 1.90 L13.34 4.52 L15.73 5.38 L16.35 5.76 L18.12 3.84 L20.16 5.88 L18.24 7.65 Z"></path><circle cx="12" cy="12" r="3"></circle>`,
  cog: svg`<circle cx="12" cy="12" r="3"></circle><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"></path>`,
  flag: svg`<path d="M5 21V4M5 4h11l-2 4 2 4H5"></path>`,
  arrow: svg`<path d="M12 19V5M6 11l6-6 6 6"></path>`,
  down: svg`<path d="M12 5v14M6 13l6 6 6-6"></path>`,
  top: svg`<path d="M6 4h12M12 20V8M6 14l6-6 6 6"></path>`,
  move: svg`<path d="M4 12h16M14 6l6 6-6 6"></path>`,
  trash: svg`<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"></path>`,
  pause: svg`<path d="M9 5v14M15 5v14"></path>`,
  play: svg`<path d="M7 5l12 7-12 7z"></path>`,
  user: svg`<circle cx="12" cy="8" r="3.5"></circle><path d="M5 20a7 7 0 0 1 14 0"></path>`,
  switchUser: svg`<circle cx="10" cy="8" r="3.5"></circle><path d="M3 20a7 7 0 0 1 11-5.7M16 14l3 3-3 3M19 17h-6"></path>`,
  cal: svg`<rect x="4" y="5" width="16" height="15" rx="2"></rect><path d="M4 10h16M9 3v4M15 3v4"></path>`,
  open: svg`<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"></path>`,
  wrench: svg`<path d="M14.5 6.5a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3l7.5-7.5a4 4 0 0 1-2-2z"></path>`,
  filter: svg`<path d="M4 5h16l-6 8v6l-4-2v-4z"></path>`,
  edit: svg`<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"></path>`,
  undo: svg`<path d="M9 14 4 9l5-5"></path><path d="M4 9h10a6 6 0 0 1 0 12h-3"></path>`,
  comment: svg`<path d="M5 5h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-4 3v-3H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"></path>`,
  sliders: svg`<path d="M4 7h10M18 7h2M4 17h4M12 17h8"></path><circle cx="16" cy="7" r="2"></circle><circle cx="10" cy="17" r="2"></circle>`,
  download: svg`<path d="M12 4v11M7 10l5 5 5-5M5 20h14"></path>`,
  link: svg`<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"></path>`,
  pin: svg`<path d="M9 4h6l-1 6 3.5 3.5h-11L10 10zM12 13.5V20"></path>`,
  sun: svg`<circle cx="12" cy="12" r="4"></circle><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"></path>`,
  wait: svg`<circle cx="12" cy="12" r="8"></circle><path d="M12 8v4l3 2"></path>`,
};
/** One of the redesign's icons, e.g. ico('kebab'), ico('check', 18). */
export const ico = (name, size = 16) => svg`<svg class="ico" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name]}</svg>`;
