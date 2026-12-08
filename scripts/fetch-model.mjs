// Downloads the offline speech model used by the Subtitles widget (about 40 MB).
// The app can also download it on demand; this just pre-installs it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const FILE = 'vosk-model-small-en-us-0.15.tar.gz';
const URL_ = 'https://ccoreilly.github.io/vosk-browser/models/' + FILE;
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'resources', 'models');
const target = path.join(dir, FILE);

if (fs.existsSync(target)) {
  console.log('Speech model already installed:', target);
} else {
  fs.mkdirSync(dir, { recursive: true });
  console.log('Downloading speech model…');
  const res = await fetch(URL_);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(target + '.part'));
  fs.renameSync(target + '.part', target);
  console.log('Installed:', target);
}
