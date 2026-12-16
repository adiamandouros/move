// An answer that should have been JSON and wasn't, as the scheduled workflows
// log it: the station edits' export (.github/workflows/station-edits.yml) and
// the health check (scripts/health-check.js). In December 2026 some of
// GitHub's runners got an HTML page with status 200 from every address of
// wayhop.gr, and the site's access log has none of those requests: this
// keeps what came, whole, and where it came from, to show the host.
//
//   node scripts/answers.js <url> <body file> <curl's -D headers file> <keep dir> [<address that answered>]
//
// Exits 0 when the answer is a 200 with JSON. Otherwise prints what came,
// keeps it in <keep dir> with this runner's own address, and exits 1.
// Runs on GitHub without npm install: Node's own modules only.

import { lookup } from 'dns/promises';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { fileURLToPath } from 'url';

/**
 * An answer: its status line, its status (0: none came), its headers in
 * order, and its body
 * @typedef {{ statusLine: string, status: number, headers: [string, string][], body: string }} Answer
 */

/** @param {string} text */
export function isJson(text) {
    try {
        JSON.parse(text);
        return true;
    } catch {
        return false;
    }
}

/** @param {Answer['headers']} headers @param {string} name */
const header = (headers, name) => headers.find(([n]) => n.toLowerCase() === name)?.[1];

// A page's <title>, its spaces collapsed; null without one
/** @param {string} body */
function pageTitle(body) {
    const title = /<title[^>]*>([^<]*)<\/title>/i.exec(body)?.[1].replace(/\s+/g, ' ').trim();
    return title ? title.slice(0, 120) : null;
}

// What came instead of JSON, in one line:
// 'HTTP 200, not JSON: text/html; charset=UTF-8, 5123 bytes, server LiteSpeed, titled "…"'
/** @param {Answer} answer */
export function describe({ status, headers, body }) {
    if (!status) return 'no answer';
    const title = pageTitle(body);
    return [
        `HTTP ${status}, not JSON: ${header(headers, 'content-type') ?? 'no type'}`,
        `${Buffer.byteLength(body)} bytes`,
        `server ${header(headers, 'server') ?? 'not named'}`,
        ...title ? [`titled "${title}"`] : [],
    ].join(', ');
}

// A fetch's Response, read
/** @param {Pick<Response, 'status' | 'statusText' | 'headers' | 'text'>} res @returns {Promise<Answer>} */
export async function fromResponse(res) {
    return { statusLine: `HTTP ${res.status} ${res.statusText}`.trim(), status: res.status, headers: [...res.headers], body: await res.text().catch(() => '') };
}

// curl's -D file: the last answer's (the ones before it were redirects)
/** @param {string} text @param {string} body @returns {Answer} */
export function fromCurl(text, body) {
    const [statusLine = '', ...lines] = text.replace(/\r/g, '').trim().split(/\n\n+/).at(-1)?.split('\n') ?? [];
    /** @type {Answer['headers']} */
    const headers = lines.flatMap(line => {
        const colon = line.indexOf(':');
        return colon > 0 ? [[line.slice(0, colon).trim(), line.slice(colon + 1).trim()]] : [];
    });
    return { statusLine, status: Number(statusLine.split(' ')[1]) || 0, headers, body };
}

// Where the request went: this runner's own address, as the host's logs
// would have it (asked of api.ipify.org, on GitHub only), and the address
// that answered (curl's), or else the ones the site's name leads to now
/**
 * @param {string} url
 * @param {{ address?: string | null, onGitHub?: boolean, fetch?: (url: string, init: RequestInit) => Promise<Pick<Response, 'text'>> }} [options]
 */
export async function whereFrom(url, { address = null, onGitHub = process.env.GITHUB_ACTIONS === 'true', fetch = globalThis.fetch } = {}) {
    const lines = [];
    if (onGitHub) {
        const runner = await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(10_000) }).then(res => res.text()).catch(() => 'unknown');
        lines.push(`This runner's address: ${runner.trim()}`);
    }
    const { hostname } = new URL(url);
    if (address) lines.push(`${hostname} answered from: ${address}`);
    else lines.push(`${hostname} resolves to: ${await lookup(hostname, { all: true }).then(found => found.map(a => a.address).join(', '), err => `nothing (${err.code})`)}`);
    return lines;
}

// The whole answer, kept as a text file in dir named after its time and
// address: where it went, then its status line, headers and body
/** @param {string} dir @param {string} url @param {Answer} answer @param {{ at?: Date, where?: string[] }} [options] @returns {string} the file */
export function keep(dir, url, { statusLine, headers, body }, { at = new Date(), where = [] } = {}) {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${at.toISOString().replace(/[:.]/g, '-')}${new URL(url).pathname.replace(/[^\w.-]+/g, '_')}.txt`);
    writeFileSync(file, [`${url}`, `At ${at.toISOString()}`, ...where, '', statusLine, ...headers.map(([name, value]) => `${name}: ${value}`), '', body].join('\n'));
    return file;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [url, bodyFile, headersFile, dir, address = ''] = process.argv.slice(2);
    const at = new Date();
    const read = (/** @type {string} */ file) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };
    const answer = fromCurl(read(headersFile), read(bodyFile));
    if (answer.status !== 200 || !isJson(answer.body)) {
        const where = await whereFrom(url, { address: address || null });
        console.log([
            `${url}: ${isJson(answer.body) ? `HTTP ${answer.status}` : describe(answer)}`,
            ...where,
            '',
            answer.statusLine,
            ...answer.headers.map(([name, value]) => `${name}: ${value}`),
            '',
            `Kept whole in ${keep(dir, url, answer, { at, where })}`,
        ].join('\n'));
        process.exitCode = 1;
    }
}
