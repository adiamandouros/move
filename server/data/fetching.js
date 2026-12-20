import { messageOf } from '../errors.js';

// What the nightly fetches share (oasa-network.js, oasa-schedules.js,
// railway.js, stasy.js, airport-check.js): their pause, and how a failed
// request is tried again (agreed 2026-10-20 and 2026-11-08)

export const RETRY_WAITS_MS = [10_000, 30_000, 60_000];

/** @param {number} ms @returns {Promise<void>} */
export const realSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * `once()`, tried again after each of RETRY_WAITS_MS, except one we got
 * wrong (HTTP 4xx); each failure logged as `label`, the last thrown as `what`
 * @template T
 * @param {() => Promise<T>} once
 * @param {{ what: string, label: string, log: (message: string) => void, sleep: (ms: number) => Promise<void> }} options
 * @returns {Promise<T>}
 */
export async function retrying(once, { what, label, log, sleep }) {
    for (let tries = 1; ; tries++) {
        try {
            return await once();
        } catch (err) {
            const wait = RETRY_WAITS_MS[tries - 1];
            const final = wait === undefined || /^HTTP 4\d\d\b/.test(messageOf(err));
            log(`[data] ${label} failed: ${messageOf(err)}${final ? '' : ` — trying again in ${wait / 1000} s`}`);
            if (final) throw new Error(`${what}: ${messageOf(err)}${tries > 1 ? ` (${tries} tries)` : ''}`, { cause: err });
            await sleep(wait);
        }
    }
}
