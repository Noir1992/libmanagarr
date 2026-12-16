// Replace the archived test key before starting a restored Seerr instance.
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const path = '/state/seerr/settings.json';
const settings = JSON.parse(await readFile(path));
settings.main.apiKey = randomBytes(52).toString('base64');
await writeFile(path, JSON.stringify(settings, null, 2));
