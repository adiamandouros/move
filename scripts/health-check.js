// The scheduled health check (.github/workflows/health.yml): asks the live
// site what a visitor would, then reads its health page (server/health.js).
// A problem is checked again RECHECK_MS later before it counts, so a blip
// doesn't raise an alarm. Prints a report (Markdown) and exits 1 on problems.
// The report ends with a mark of which problems there are, so the workflow
// can tell when they change (problemsMark).
//
//   node scripts/health-check.js [https://wayhop.gr] [<keep dir>]
//
// An answer that should be JSON and isn't is reported as what it was, and
// kept whole in <keep dir> with where it came from (scripts/answers.js).
//
// Each run asks for one stop's live arrivals, so OASA gets at most one
// request (none if the stop is cached), two when a problem is rechecked.

import { createHash } from 'crypto';
import { appendFileSync } from 'fs';
import { resolve } from 'path';
import { fileURLToPath } from 'url';
// Runs on GitHub without npm install: only the app's dependency-free files (config.test.js)
import { TEST_STOP } from '../server/oasa/client.js';
import { messageOf } from '../server/errors.js';
import { describe, fromResponse, isJson, keep, whereFrom } from './answers.js';
const RECHECK_MS = 2 * 60_000;
const TIMEOUT_MS = 30_000;

/**
 * What failed, the health page's answer (null if it gave none), the answers
 * that weren't JSON, and lines saying where they're kept (the command's)
 * @typedef {{ problems: string[], health: { problems?: string[] } | null, strays?: { url: string, at: Date, answer: import('./answers.js').Answer }[], kept?: string[] }} Checked
 */

/**
 * An answer, or a request that failed before one came (status 0)
 * @typedef {Pick<Response, 'status' | 'statusText' | 'headers' | 'text'>} Answer
 */

/**
 * @param {string} site
 * @param {(url: string, init: RequestInit) => Promise<Answer>} fetch
 * @returns {Promise<Checked>}
 */
export async function runChecks(site, fetch = globalThis.fetch) {
    /** @type {string[]} */
    const problems = [];
    /** @type {NonNullable<Checked['strays']>} */
    const strays = [];
    /** @returns {Promise<Answer>} */
    const get = async (/** @type {string} */ path) => {
        try {
            return await fetch(site + path, { headers: { 'User-Agent': 'Wayhop health check' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
        } catch (err) {
            return { status: 0, statusText: messageOf(err), headers: new Headers(), text: async () => '' };
        }
    };
    const failed = (/** @type {Answer} */ res) => `HTTP ${res.status || res.statusText}`;
    // An answer's JSON (null without), and what came instead when an answer
    // came that isn't JSON, which is kept
    /** @param {string} path @param {Answer} res @returns {Promise<{ json: unknown, notJson: string | null }>} */
    const read = async (path, res) => {
        if (!res.status) return { json: null, notJson: null };
        const answer = await fromResponse(res);
        if (isJson(answer.body)) return { json: JSON.parse(answer.body), notJson: null };
        strays.push({ url: site + path, at: new Date(), answer });
        return { json: null, notJson: describe(answer) };
    };

    for (const path of ['/', '/el']) {
        const res = await get(path);
        if (res.status !== 200) problems.push(`Page ${path}: ${failed(res)}`);
    }

    // What the bus page asks for
    const arrivalsPath = `/api/arrivals?stops=${TEST_STOP}`;
    const arrivals = await get(arrivalsPath);
    const { json, notJson } = await read(arrivalsPath, arrivals);
    if (notJson || arrivals.status !== 200) {
        problems.push(`Live arrivals: ${notJson ?? failed(arrivals)}`);
    } else {
        const answer = /** @type {{ stops?: Record<string, { unavailable?: boolean, stale?: boolean }> } | null} */ (json);
        const stop = answer?.stops?.[TEST_STOP];
        if (!stop || stop.unavailable) problems.push('Live arrivals: unavailable (OASA could not be reached)');
        else if (stop.stale) problems.push('Live arrivals: only older arrivals (OASA could not be reached just now)');
    }

    // Lets the announcements refresh if they're due, so the health page has their current state
    await get('/api/announcements');

    const res = await get('/api/health');
    const page = await read('/api/health', res);
    const health = /** @type {Checked['health']} */ (page.json);
    if (!health?.problems) problems.push(`Health page: ${page.notJson ?? failed(res)}`);
    else problems.push(...health.problems);
    return { problems, health, strays };
}

// Which problems there are, without their numbers: counts and days left
// change from run to run, the trouble doesn't. The workflow comments on the
// open issue, and fails, only when this changes. An HTML comment, so it
// doesn't show
/** @param {string[]} problems */
export function problemsMark(problems) {
    const kinds = [...new Set(problems.map(p => p.replace(/\d+/g, '#')))].toSorted();
    return `<!-- problems: ${createHash('sha256').update(kinds.join('\n')).digest('hex').slice(0, 16)} -->`;
}

/** @param {string} site @param {Checked} checked @param {Date} at */
export function report(site, { problems, health, kept = [] }, at = new Date()) {
    const lines = [
        problems.length ? `## ${site}: ${problems.length} problem${problems.length === 1 ? '' : 's'}` : `## ${site}: healthy`,
        '',
        ...problems.map(p => `- ${p}`),
        '',
        `Checked ${at.toISOString()}. Details: ${site}/admin/diagnostics`,
    ];
    if (kept.length) lines.push('', ...kept);
    if (health) lines.push('', '<details><summary>Health page</summary>', '', '```json', JSON.stringify(health, null, 2), '```', '', '</details>');
    lines.push('', problemsMark(problems));
    return lines.join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const site = (process.argv[2] ?? 'https://wayhop.gr').replace(/\/+$/, '');
    const keepDir = process.argv[3];
    let result = await runChecks(site);
    const strays = [...result.strays ?? []];
    if (result.problems.length) {
        console.error(`${result.problems.length} problem(s); checking again in ${RECHECK_MS / 60_000} minutes`);
        await new Promise(r => setTimeout(r, RECHECK_MS));
        result = await runChecks(site);
        strays.push(...result.strays ?? []);
    }
    // Both checks' answers that weren't JSON, kept, and where they came from in the report
    if (strays.length && keepDir) {
        const where = await whereFrom(site);
        for (const { url, at, answer } of strays) keep(keepDir, url, answer, { at, where });
        const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: run } = process.env;
        const n = strays.length;
        result.kept = [
            `${n} answer${n === 1 ? ' wasn\'t' : 's weren\'t'} JSON; each is kept whole ${run ? `with the run: ${server}/${repo}/actions/runs/${run}` : `in ${keepDir}`}`,
            '',
            ...where.map(line => `- ${line}`),
        ];
        console.error(where.join('\n'));
    }
    const text = report(site, result);
    console.log(text);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n');
    process.exitCode = result.problems.length ? 1 : 0;
}
