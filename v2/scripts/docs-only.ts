/**
 * Whether these files (paths from the top of the repository) are all docs that only `scripts/test/repo.test.ts` reads:
 * the README, and the text and pictures in docs/. Other markdown is not: the API reports, the licenses of the sounds and
 * the fixtures' derivations are read by tests of their own.
 */
export const docsOnly = (files: readonly string[]): boolean => files.length > 0 && files.every((f) => /^(README\.md|docs\/.+\.(md|png|jpe?g|gif|svg))$/.test(f));
