// Puts the packages of Pyodide's list that the Python tests load next to Pyodide, checked against its lock file:
// `npm run python:packages`. A test never reaches the network (tests/setup.ts), so this runs once before them, in CI
// (.github/workflows/ci.yml) and on a new checkout. The server fetches the same files by itself when a script asks.
import { fetchPackages, missingPackageFiles } from '../server/src/services/python/packages';

const NEEDED_BY_THE_TESTS = ['pillow', 'lxml', 'charset-normalizer', 'typing-extensions', 'matplotlib', 'pandas'];

let missing = await missingPackageFiles(NEEDED_BY_THE_TESTS);
for (let tries = 0; missing.length && tries < 3; tries += 1) {
  await fetchPackages(NEEDED_BY_THE_TESTS);
  missing = await missingPackageFiles(NEEDED_BY_THE_TESTS);
}
if (missing.length) {
  console.error(`These Python packages could not be fetched, so the Python tests will fail: ${missing.join(', ')}`);
  process.exit(1);
}
console.log('The Python packages for the tests are here.');
