// Tests that take seconds each (every pair of stations planned, say) are
// skipped before a commit, so a commit's checks stay quick: the hook sets
// WAYHOP_QUICK_TESTS=1 (.githooks/pre-commit). npm test, npm run check, the
// coverage run and GitHub run them all (decision 105).
//   test('every pair…', SLOW, () => { … })
export const SLOW = { skip: process.env.WAYHOP_QUICK_TESTS === '1' && 'slow: skipped before a commit, run by npm test and on GitHub' };
