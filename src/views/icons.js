import { svg } from 'lit-html';

const icon = (paths) => svg`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
export const upIcon = icon(svg`<path d="m6 15 6-6 6 6"></path>`);
export const downIcon = icon(svg`<path d="m6 9 6 6 6-6"></path>`);
export const plusIcon = icon(svg`<path d="M12 5v14M5 12h14"></path>`);
export const checkIcon = icon(svg`<path d="M20 6 9 17l-5-5"></path>`);
export const closeIcon = icon(svg`<path d="M6 6l12 12M18 6 6 18"></path>`);
