/** @jest-environment node */
/**
 * /humans.txt (lib/humans-txt.ts, 9 Dec 2026). The frontend's versions come
 * from its package.json; the rest is written in the module, and checked here
 * against the files that decide it (backend/package.json, the Kubernetes
 * manifests, the Dockerfiles, the workflows), so a change there fails these
 * tests until humans.txt says it too.
 */
import fs from 'node:fs';
import path from 'node:path';
import frontendPackage from '../../../package.json';
import {
  BACKEND_VERSIONS,
  buildHumansTxt,
  frontendVersion,
  HUMANS_CONTACT,
  majorOf,
  OPENSEARCH_NODES,
  SERVER_VERSIONS,
  WORKFLOWS,
} from '@/lib/humans-txt';

const REPO = path.resolve(__dirname, '../../../..');
const read = (file: string) => fs.readFileSync(path.join(REPO, file), 'utf8');

/** Every file under a folder, recursively */
function filesUnder(dir: string, ext: RegExp): string[] {
  return fs.readdirSync(path.join(REPO, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(rel, ext);
    return ext.test(entry.name) ? [rel] : [];
  });
}

/** A workflow's jobs: each job's name, or its id where it has none */
function workflowJobs(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line === 'jobs:');
  const jobs: string[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^\S/.test(lines[i])) break;
    const id = lines[i].match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (!id) continue;
    const name = lines[i + 1]?.match(/^ {4}name:\s*(.+?)\s*$/);
    jobs.push(name ? name[1].replace(/^['"]|['"]$/g, '') : id[1]);
  }
  return jobs;
}

const TEXT = buildHumansTxt('https://hireadda.in', new Date('2026-12-09T12:00:00Z'));
/** The text with its wrapping undone, for phrases that may cross a line */
const FLAT = TEXT.replace(/\s+/g, ' ');

describe('majorOf', () => {
  it.each([
    ['16.4.3', '16'],
    ['^5.9.3', '5'],
    ['>=24', '24'],
    ['^0.34.5', '0.34'],
    ['~4.1.18', '4'],
    [undefined, null],
    ['latest', null],
  ])('%s is %s', (range, major) => {
    expect(majorOf(range)).toBe(major);
  });
});

describe('what humans.txt says', () => {
  it('reads the frontend’s versions from the package.json it was built from', () => {
    for (const [label, name] of [
      ['Next.js', 'next'],
      ['React', 'react'],
      ['Tailwind CSS', 'tailwindcss'],
      ['TypeScript', 'typescript'],
    ]) {
      const version = frontendVersion(name);
      expect(version).not.toBeNull();
      expect(FLAT).toContain(`${label} ${version}`);
    }
    expect(FLAT).toContain(`Node.js ${majorOf(frontendPackage.engines.node)}`);
  });

  it('names our support address, and no personal one', () => {
    expect(HUMANS_CONTACT).toBe('support@hireadda.in');
    const emails = TEXT.match(/[\w.+-]+(?:@|\[at\])[\w-]+(?:\.[\w-]+)+/g) ?? [];
    expect([...new Set(emails)]).toEqual(['support@hireadda.in']);
  });

  it('has none of the old file’s mistakes', () => {
    expect(FLAT).not.toMatch(
      /Elasticsearch|DKIM2|3-node|three-node|Hetzner|Remote Config|rspamd|ClamAV/i,
    );
    expect(FLAT).not.toMatch(/\(\d+ queues\)|\d+ jobs:/);
    expect(FLAT).toMatch(/Front door: Envoy Gateway/);
    expect(FLAT).toContain('Gemini on Vertex AI');
    expect(FLAT).toContain('Cloud Talent Solution (our jobs are sent to it)');
    expect(FLAT).toContain(
      "post-quantum key exchange (X25519MLKEM768) at Cloudflare's edge and at our own front door",
    );
  });

  it('lists the standards we implement, the ones the old file missed among them', () => {
    const standards = FLAT.slice(FLAT.indexOf('Standards:'), FLAT.indexOf('Security:'));
    for (const name of [
      'security.txt',
      'API catalog',
      'OpenAPI',
      'Content Signals',
      'Content-Usage',
      'IndexNow',
      'RSS 2.0, Atom and JSON Feed',
      'Global Privacy Control',
      'MTA-STS',
      'DMARC',
      'Model Context Protocol',
      'TDMRep',
      'Passkey Endpoints',
      'ads.txt',
      'carbon.txt',
    ]) {
      expect([name, standards.includes(name)]).toEqual([name, true]);
    }
    // And the public pages and files for machines it forgot
    for (const page of ['/vendors', '/community', '/pricing', '/developers', '/reviews/write']) {
      expect(FLAT).toContain(page);
    }
    expect(FLAT).toContain('/.well-known/search');
    expect(FLAT).toContain('/llms.txt');
  });

  it('is dated by its build, and keeps to readable lines', () => {
    expect(TEXT).toMatch(/Last update:\s+2026-12\n/);
    for (const line of TEXT.split('\n')) expect(line.length).toBeLessThanOrEqual(100);
  });
});

describe('checked against the files that decide it', () => {
  it('names the backend’s versions as backend/package.json has them', () => {
    const pkg = JSON.parse(read('backend/package.json')) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    for (const [name, version] of Object.entries(BACKEND_VERSIONS)) {
      const range = pkg.dependencies[name] ?? pkg.devDependencies[name];
      expect([name, majorOf(range)]).toEqual([name, version]);
    }
  });

  it('names the servers’ versions as the Kubernetes manifests run them', () => {
    const images = filesUnder('infra/k8s', /\.ya?ml$/)
      .flatMap((file) => read(file).match(/image:\s*\S+/g) ?? [])
      .join('\n');
    for (const [name, { version, image }] of Object.entries(SERVER_VERSIONS)) {
      expect([name, images.includes(image)]).toEqual([name, true]);
      expect(FLAT).toContain(version);
    }
  });

  it('counts OpenSearch’s nodes as its StatefulSet does', () => {
    const set = read('infra/k8s/apps/opensearch/statefulset.yaml');
    expect(set).toMatch(new RegExp(`^ {2}replicas: ${OPENSEARCH_NODES}$`, 'm'));
    expect(FLAT).toContain(`(${OPENSEARCH_NODES} nodes)`);
  });

  it('runs on the Node.js the Dockerfiles build on', () => {
    const node = majorOf(frontendPackage.engines.node);
    for (const file of ['infra/docker/frontend.Dockerfile', 'infra/docker/backend.Dockerfile']) {
      const froms = read(file).match(/^FROM node:(\d+)/gm) ?? [];
      expect(froms.length).toBeGreaterThan(0);
      for (const from of froms) expect(from).toBe(`FROM node:${node}`);
    }
  });

  it('lists every workflow and job GitHub Actions has, and no others', () => {
    const files = fs
      .readdirSync(path.join(REPO, '.github/workflows'))
      .filter((f) => /\.ya?ml$/.test(f))
      .sort();
    expect(WORKFLOWS.map((w) => w.file).sort()).toEqual(files);
    for (const workflow of WORKFLOWS) {
      expect([workflow.file, workflowJobs(read(`.github/workflows/${workflow.file}`))]).toEqual([
        workflow.file,
        [...workflow.jobs],
      ]);
    }
  });
});
