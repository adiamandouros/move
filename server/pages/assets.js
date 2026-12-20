import { createHash } from 'crypto';
import express from 'express';
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join, relative, sep } from 'path';
import { fileURLToPath } from 'url';
import { iconSprite } from './icons.js';

// The files the pages link to: stylesheets, scripts, icons (icons.js) and the
// third-party files, with the version that keeps browsers from mixing
// files from two deploys.

const ROOT       = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TOOLS_DIR  = join(ROOT, 'tools');
const PUBLIC_DIR = join(ROOT, 'public');

const require = createRequire(import.meta.url);
/** @param {string} name */
const packageDir = name => dirname(require.resolve(`${name}/package.json`));

// Third-party files served from node_modules, so nothing loads from a CDN,
// by the URL each folder is served at
/** @type {Record<string, string>} */
export const VENDOR = {
    '/vendor/bootstrap': join(packageDir('bootstrap'), 'dist'),
    '/vendor/roboto': join(packageDir('@fontsource-variable/roboto'), 'files'),
};

// Roboto, every weight in one file per alphabet: the @font-face rules at the
// top of style.css name the same files. Every page preloads both
// (layout.js), so text rarely shows in the fallback font.
export const FONTS = {
    latin: '/vendor/roboto/roboto-latin-wght-normal.woff2',
    greek: '/vendor/roboto/roboto-greek-wght-normal.woff2',
};

// Files every page needs, cached by the service worker on install. Not the
// PNG icons and the share image in public/icon: the browser and the home
// screen keep those themselves.
const SHELL_FILES = [
    '/vendor/bootstrap/css/bootstrap.min.css',
    '/vendor/bootstrap/js/bootstrap.min.js',
    '/icons.svg',
    FONTS.latin,
    FONTS.greek,
];
const SHELL_DIRS = ['css', join('js', 'core')];

// ── Asset versions ──────────────────────────────────────────────────────────

// Stylesheets and scripts are linked as <url>?v=<hash of that file>, so a
// deploy gives new URLs to the files it changed, and only to them: the others
// stay in browsers' caches. The live server's LiteSpeed serves public/ with a
// 7-day cache, so without this browsers kept old stylesheets and scripts after
// a deploy (and so did the service worker, which fills its cache through the
// browser's), mixing them with new pages. Scripts import each other by plain
// URL; every page's import map points each one at its version (importMap).
// Kept by the file on disk (or '/icons.svg'), never by the URL as asked:
// /tools/trip///main.js and /tools/trip/%6Dain.js are the same file, and a
// map keyed by what anyone can type would grow without end.
/** @type {Map<string, string>} */
const versions = new Map();
/** @param {string} file */
function versionOfFile(file) {
    let version = versions.get(file);
    if (version === undefined) {
        const hash = createHash('sha256').update(file === '/icons.svg' ? iconSprite() : readFileSync(file));
        versions.set(file, version = hash.digest('hex').slice(0, 10));
    }
    return version;
}
/** @param {string} url */
export const versionOf = url => versionOfFile(url === '/icons.svg' ? url : fileAt(url));

// The file on disk an asset URL is served from
/** @param {string} url */
function fileAt(url) {
    const tool = url.match(/^\/tools\/([^/]+)\/(.+)$/);
    if (tool) return join(clientDir(tool[1]), tool[2]);
    const vendor = Object.keys(VENDOR).find(prefix => url.startsWith(`${prefix}/`));
    if (vendor) return join(VENDOR[vendor], url.slice(vendor.length));
    return join(PUBLIC_DIR, url);
}

// (and the icon sprite, whose links name an icon after the #)
const VERSIONED = /^(\/(css|js|tools|vendor)\/.+\.(css|js)|\/icons\.svg)(#.*)?$/;
/** @param {string} url */
export const versioned = url => url.replace(VERSIONED, (_, file, _dir, _ext, hash = '') => `${file}?v=${versionOf(file)}${hash}`);

// How long browsers keep `file` (on disk, or '/icons.svg'): for good when its ?v= is
// the file's version now, so it's never asked for again. A ?v= that isn't (a
// page from before a deploy asking for a file that has changed since) gets
// today's file, which mustn't be kept under the old address, so it's checked
// every time; so is a file asked for without one. Fonts are linked without a
// version and kept for 30 days: their names don't change with the package's
// version, but an old copy of a font is harmless.
const KEPT_FOR_GOOD = 'public, max-age=31536000, immutable';
const FONT_CACHE = 'public, max-age=2592000';
/** @param {string} file @param {string} [v] */
export function cacheControl(file, v) {
    if (v) return v === versionOfFile(file) ? KEPT_FOR_GOOD : 'no-cache';
    return file.endsWith('.woff2') ? FONT_CACHE : 'no-cache';
}

// Files served as they are (the tools' scripts, Bootstrap, Roboto, public/),
// kept as cacheControl says, by the file send found (the request's path is
// still percent-encoded, so it can't name the file). LiteSpeed serves public/
// itself on the live server, with its own 7 days.
/** @param {string} dir @param {object} [options] */
export const staticFiles = (dir, options = {}) => express.static(dir, {
    ...options,
    setHeaders: (res, file) => {
        const { v } = res.req.query;
        res.set('Cache-Control', cacheControl(file, typeof v === 'string' ? v : undefined));
    },
});

// Every page script, mapped to its versioned URL, so that their imports
// (import … from '/js/core/i18n.js', './map.js') load the same version
/** @param {string[]} tools their ids */
export function importMap(tools) {
    const modules = [...listFiles(join(PUBLIC_DIR, 'js', 'core')).map(f => urlPath('', PUBLIC_DIR, f)), ...tools.flatMap(toolUrls)].filter(url => url.endsWith('.js'));
    return { imports: Object.fromEntries(modules.map(url => [url, versioned(url)])) };
}

// ── Files ───────────────────────────────────────────────────────────────────

/** @param {string} dir @returns {string[]} */
export function listFiles(dir) {
    if (!existsSync(dir)) return [];
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? listFiles(path) : [path];
    });
}

/** @param {string} base @param {string} dir @param {string} file */
export const urlPath = (base, dir, file) => `${base}/${relative(dir, file).split(sep).join('/')}`;

// A tool's browser files (tools/<id>/client/), served at /tools/<id>/
/** @param {string} id */
export const clientDir = id => join(TOOLS_DIR, id, 'client');
/** @param {string} id */
export const toolUrls = id => listFiles(clientDir(id)).map(f => urlPath(`/tools/${id}`, clientDir(id), f));

// URLs of the files every page needs (stylesheets, core scripts, icons)
export function shellUrls() {
    return [
        ...SHELL_FILES,
        ...SHELL_DIRS.flatMap(d => listFiles(join(PUBLIC_DIR, d)).map(f => urlPath('', PUBLIC_DIR, f))),
    ].map(versioned);
}

// Contents of those files, for computing cache versions
export function shellFiles() {
    return SHELL_DIRS.flatMap(d => listFiles(join(PUBLIC_DIR, d)));
}
