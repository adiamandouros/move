import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'child_process';
import { lookup } from 'dns/promises';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { promisify } from 'util';
import { describe, fromCurl, fromResponse, isJson, keep, whereFrom } from '../scripts/answers.js';

// An answer that should have been JSON and wasn't, as the scheduled
// workflows log it (scripts/answers.js): the station edits' export and the
// health check (its own part: health.test.js)

const SCRIPT = new URL('../scripts/answers.js', import.meta.url).pathname;
const STAND_IN = '<!DOCTYPE html>\n<html><head>\n<title>\n  One moment,\n  please...</title></head><body>Checking</body></html>\n';
// curl's -D file for a redirect, then the stand-in page
const CURL_HEADERS = [
    'HTTP/2 301', 'location: https://wayhop.gr/admin/api/export/positions.json', '',
    'HTTP/2 200', 'server: LiteSpeed', 'content-type: text/html; charset=UTF-8', 'x-thing: a: b', '', '',
].join('\r\n');

test('what came instead of JSON, in one line: status, type, size, server and title', async () => {
    const answer = fromCurl(CURL_HEADERS, STAND_IN);
    assert.equal(answer.statusLine, 'HTTP/2 200', 'the last answer, not the redirect');
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.headers, [['server', 'LiteSpeed'], ['content-type', 'text/html; charset=UTF-8'], ['x-thing', 'a: b']]);
    assert.equal(describe(answer), `HTTP 200, not JSON: text/html; charset=UTF-8, ${STAND_IN.length} bytes, server LiteSpeed, titled "One moment, please..."`);

    const plain = await fromResponse(new Response('Forbidden', { status: 403, statusText: 'Forbidden' }));
    assert.equal(plain.statusLine, 'HTTP 403 Forbidden');
    assert.equal(describe(plain), 'HTTP 403, not JSON: text/plain;charset=UTF-8, 9 bytes, server not named');
    assert.equal(describe(fromCurl('', '')), 'no answer', 'curl got nothing: no headers');
    assert.ok(isJson('{"M1":{}}'));
    assert.ok(!isJson(STAND_IN));
});

test('the whole answer is kept: where it went, its status line, headers and body', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'answers-')), 'kept');
    const at = new Date('2026-12-15T20:54:24.561Z');
    const file = keep(dir, 'https://wayhop.gr/admin/api/export/positions.json', fromCurl(CURL_HEADERS, STAND_IN), { at, where: ['wayhop.gr answered from: 157.90.210.32'] });
    assert.equal(file, join(dir, '2026-12-15T20-54-24-561Z_admin_api_export_positions.json.txt'));
    assert.equal(readFileSync(file, 'utf8'), [
        'https://wayhop.gr/admin/api/export/positions.json',
        'At 2026-12-15T20:54:24.561Z',
        'wayhop.gr answered from: 157.90.210.32',
        '',
        'HTTP/2 200',
        'server: LiteSpeed',
        'content-type: text/html; charset=UTF-8',
        'x-thing: a: b',
        '',
        STAND_IN,
    ].join('\n'));
});

test('where the request went: the runner\'s own address on GitHub, and the address that answered', async () => {
    const asked = [];
    const fetch = async url => { asked.push(url); return new Response('20.1.2.3\n'); };
    assert.deepEqual(await whereFrom('https://wayhop.gr/x', { address: '157.90.210.32', onGitHub: true, fetch }), [
        'This runner\'s address: 20.1.2.3',
        'wayhop.gr answered from: 157.90.210.32',
    ]);
    assert.deepEqual(asked, ['https://api.ipify.org']);
    const down = async () => { throw new Error('offline'); };
    assert.equal((await whereFrom('https://wayhop.gr/x', { address: '1.1.1.1', onGitHub: true, fetch: down }))[0], 'This runner\'s address: unknown');
    // Not on GitHub: nobody else is asked. Without curl's address, what the name leads to now
    const localhost = (await lookup('localhost', { all: true })).map(a => a.address).join(', ');
    assert.deepEqual(await whereFrom('http://localhost:1/x', { onGitHub: false, fetch: down }), [`localhost resolves to: ${localhost}`]);
});

// The command the station edits workflow runs on each file curl fetched
async function run(status, body, address = '157.90.210.32', url = 'https://wayhop.gr/admin/api/export/positions.json') {
    const dir = mkdtempSync(join(tmpdir(), 'answers-'));
    writeFileSync(join(dir, 'body'), body);
    writeFileSync(join(dir, 'headers'), status ? `HTTP/2 ${status}\r\nserver: LiteSpeed\r\ncontent-type: text/html\r\n\r\n` : '');
    const kept = join(dir, 'kept');
    // Off GitHub, so the runner's address isn't asked of anyone
    const env = { ...process.env, GITHUB_ACTIONS: '' };
    const done = await promisify(execFile)('node', [SCRIPT, url, join(dir, 'body'), join(dir, 'headers'), kept, address], { env })
        .then(({ stdout }) => ({ code: 0, stdout }), err => ({ code: err.code, stdout: err.stdout }));
    let files = [];
    try { files = readdirSync(kept); } catch { /* none kept */ }
    return { ...done, files };
}

test('the command passes a 200 with JSON, and prints and keeps anything else', async () => {
    assert.deepEqual(await run(200, '{"M1":{}}\n'), { code: 0, stdout: '', files: [] });

    const page = await run(200, STAND_IN);
    assert.equal(page.code, 1);
    assert.match(page.stdout, /^https:\/\/wayhop\.gr\/admin\/api\/export\/positions\.json: HTTP 200, not JSON: text\/html, \d+ bytes, server LiteSpeed, titled "One moment, please\.\.\."\n/);
    assert.match(page.stdout, /\nwayhop\.gr answered from: 157\.90\.210\.32\n\nHTTP\/2 200\nserver: LiteSpeed\ncontent-type: text\/html\n\nKept whole in .*positions\.json\.txt\n$/);
    assert.equal(page.files.length, 1);

    // JSON, but not the file: the server said no
    const refused = await run(401, '{"error":"Not logged in"}');
    assert.equal(refused.code, 1);
    assert.match(refused.stdout, /positions\.json: HTTP 401\n/);
    assert.equal(refused.files.length, 1);

    // No answer: no address from curl, so what the name leads to now
    const none = await run(0, '', '', 'http://localhost:1/admin/api/export/positions.json');
    assert.equal(none.code, 1);
    assert.match(none.stdout, /positions\.json: no answer\nlocalhost resolves to: /);
});
