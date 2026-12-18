import express from 'express';

// Where browsers report what the Content-Security-Policy blocked (or would
// block, in report-only mode): POST /api/csp-report. Both formats browsers
// send are read: the older { "csp-report": { … } } and the Reporting API's
// [{ type: "csp-violation", body: { … } }]. Reports are kept in memory as a
// summary for /admin/diagnostics: each kind (directive and what it blocked)
// with a count, the last page it happened on (without its query string,
// which can hold people's stations) and when. Bounded: at most MAX_KINDS
// kinds and MAX_PER_MINUTE reports a minute, so nobody can fill memory or
// flood the log. Anyone can post one, so a report must name a directive
// CSP has, and once every place is taken, a kind not reported for a day
// makes room for a new one: made-up reports can't keep real ones out for good.
const MAX_KINDS = 50;
const MAX_PER_MINUTE = 120;
const MAX_BODY = '16kb';
const STALE_MS = 86_400_000;

// Every directive a report can name (CSP level 3), whether or not the policy
// sets it: a font is reported as font-src, though default-src covers it
const DIRECTIVES = new Set([
    'default-src', 'child-src', 'connect-src', 'fenced-frame-src', 'font-src', 'frame-src', 'img-src', 'manifest-src',
    'media-src', 'object-src', 'prefetch-src', 'script-src', 'script-src-elem', 'script-src-attr', 'style-src',
    'style-src-elem', 'style-src-attr', 'worker-src', 'base-uri', 'sandbox', 'form-action', 'frame-ancestors',
    'navigate-to', 'require-trusted-types-for', 'trusted-types', 'upgrade-insecure-requests', 'webrtc',
]);

/** @param {unknown} url */
const withoutQuery = url => {
    if (!url || typeof url !== 'string') return '';
    try {
        const u = new URL(url);
        return u.protocol.startsWith('http') ? `${u.origin}${u.pathname}` : u.protocol.replace(/:$/, '');
    } catch {
        // "inline", "eval", "data" and the like
        return url.slice(0, 100);
    }
};

// One report, from either format → { directive, blocked, page, source } or null
// (what a browser posted: anything)
/** @param {unknown} report */
function normalise(report) {
    const posted = /** @type {Record<string, unknown> | null | undefined} */ (report);
    const legacy = posted?.['csp-report'];
    const found = legacy ?? (posted?.type === 'csp-violation' ? posted.body : null);
    if (!found || typeof found !== 'object') return null;
    const body = /** @type {Record<string, unknown>} */ (found);
    const directive = String(body['effective-directive'] ?? body.effectiveDirective ?? body['violated-directive'] ?? body.violatedDirective ?? '').split(' ')[0];
    if (!DIRECTIVES.has(directive)) return null;
    return {
        directive,
        blocked: withoutQuery(body['blocked-uri'] ?? body.blockedURL ?? '') || 'inline',
        page: withoutQuery(body['document-uri'] ?? body.documentURL ?? ''),
        source: withoutQuery(body['source-file'] ?? body.sourceFile ?? ''),
    };
}

/**
 * A kind of report: the directive and what it blocked, how many times, and
 * the last one's page, script and time (ISO)
 * @typedef {{ directive: string, blocked: string, count: number, page: string, source: string, last: string }} CspKind
 */

export function createCspReports({ now = Date.now } = {}) {
    /** @type {Map<string, CspKind>} */
    const kinds = new Map();
    let minute = { start: 0, count: 0 };
    let dropped = 0;

    // Whether a place is free, or freed: the kind reported longest ago goes
    // once a day has passed without it
    const room = () => {
        if (kinds.size < MAX_KINDS) return true;
        const [key, oldest] = [...kinds].reduce((a, b) => b[1].last < a[1].last ? b : a);
        if (now() - Date.parse(oldest.last) < STALE_MS) return false;
        kinds.delete(key);
        return true;
    };

    const router = express.Router();
    router.post('/', express.json({ type: ['application/csp-report', 'application/reports+json', 'application/json'], limit: MAX_BODY }), (req, res) => {
        const reports = Array.isArray(req.body) ? req.body : [req.body];
        for (const report of reports) {
            const r = normalise(report);
            if (!r) continue;
            if (now() - minute.start >= 60_000) minute = { start: now(), count: 0 };
            const key = `${r.directive} ${r.blocked}`;
            if (++minute.count > MAX_PER_MINUTE || (!kinds.has(key) && !room())) { dropped++; continue; }
            const kind = kinds.get(key) ?? { directive: r.directive, blocked: r.blocked, count: 0 };
            kinds.set(key, { ...kind, count: kind.count + 1, page: r.page, source: r.source, last: new Date(now()).toISOString() });
        }
        res.status(204).end();
    });
    // A body that isn't JSON, or too big: still "thanks", nothing kept
    router.use(/** @type {import('express').ErrorRequestHandler} */ ((err, _req, res, _next) => res.status(204).end()));

    // → { kinds: [{ directive, blocked, count, page, source, last }] (most frequent first), dropped }
    const status = () => ({ kinds: [...kinds.values()].sort((a, b) => b.count - a.count), dropped });
    return { router, status };
}
