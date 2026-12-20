// Small helpers the build's files (and address search) all use
import { latinName } from '../../public/js/core/text.js';

// Coordinates to 5 decimals: about a metre
/** @param {number} n */
export const round5 = n => Math.round(n * 1e5) / 1e5;

// A route OASA names with a "[…]": a variant of its line's main routes
/** @param {{ name: { el: string } }} route */
export const variant = route => /\[/.test(route.name.el);

// A stop's English name where it isn't its Greek one in Latin letters, else ''
/** @param {{ el: string, en: string }} stop */
export const ownEnglish = stop => stop.en && stop.en !== latinName(stop.el) ? stop.en : '';

// Each weekday's kind of day for measured rides, from Sunday (0)
export const KINDS = ['su', 'wd', 'wd', 'wd', 'wd', 'wd', 'sa'];
