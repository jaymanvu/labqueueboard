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
