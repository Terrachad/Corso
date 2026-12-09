// PLAN item 16, the tram brake check: replays a network's review drives up to each tram crash (the drives are
// deterministic per seed) and reads the black box's tram fields: was the tram moving, did it brake, and was the car
// predictably entering its path (carried on at heading and speed from 1.5 s before, within 2.5 m inside 2 s)?
// If many crashes are "moving, no brake, predictable", trams need a late emergency brake (PLAN 6.2 item 16).
//   node tools/audit/tram-check.mjs [LABEL=review-g288] [BRAIN] [JOBS=2]
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';

const LABEL = process.argv[2] ?? 'review-g288', BRAIN = process.argv[3] ?? 'data-raw/champions/g288-46of48.json', JOBS = Number(process.argv[4] ?? 2);
const dir = `data-raw/drives/${LABEL}`;
const seen = [];
for (const f of readdirSync(dir).filter((f) => /^\d+\.json$/.test(f))) {
  const j = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
  for (const i of j.incidents ?? j.incs ?? []) if (i.audit?.kind === 'tram') seen.push(i);
}
const bySeed = new Map();
for (const i of seen) bySeed.set(i.seed, Math.max(bySeed.get(i.seed) ?? 0, i.t));
console.log(`${LABEL}: ${seen.length} tram crashes in ${bySeed.size} drives; replaying`);
const out = [];
const one = (seed, tMax) => new Promise((resolve) => {
  const env = { ...process.env, SEEDS: String(seed), MIN: String((tMax + 3) / 60), JSONL: '1' };
  const p = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'tools/audit/viewer.ts', BRAIN], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  let buf = '';
  p.stdout.on('data', (d) => { buf += d; });
  p.on('exit', () => {
    for (const line of buf.split('\n')) if (line.startsWith('INCIDENT ')) { const i = JSON.parse(line.slice(9)); if (i.audit?.kind === 'tram') out.push(i); }
    resolve();
  });
});
const queue = [...bySeed.entries()];
await Promise.all(Array.from({ length: JOBS }, async () => { while (queue.length) { const [s, t] = queue.shift(); await one(s, t); process.stdout.write('.'); } }));
console.log('');
// matched against the review's record (same seed and second): the replay reproduces the drive
const key = (i) => `${i.seed}@${i.t}`;
const rec = new Set(seen.map(key)), matched = out.filter((i) => rec.has(key(i)));
const T = matched.map((i) => i.audit.tram).filter(Boolean);
const moving = matched.filter((i) => i.audit.tram && i.audit.tram.v15 > 2);
const noBrake = moving.filter((i) => !i.audit.otherBraked);
const pred = noBrake.filter((i) => i.audit.tram.predictable);
const L = [`# Tram brake check (${LABEL})`, '', `Replayed ${out.length} tram crashes; ${matched.length} of the review's ${seen.length} reproduced at the same second.`, '',
  `- the tram moving (over 2 m/s) 1.5 s before: **${moving.length}**`,
  `- ... and it did not brake: **${noBrake.length}**`,
  `- ... and the car was predictably entering its path (within 2.5 m inside 2 s): **${pred.length}**`,
  `- the tram standing or crawling: ${matched.length - moving.length}`, '',
  'By where the tram came from (as the car saw it 1.5 s before): ' + ['ahead', 'side', 'behind'].map((k) => `${k} ${pred.filter((i) => i.audit.from === k).length}`).join(', '), '',
  '| seed | t | from | turning | car v 1.5 s before | tram v 1.5 s before / at crash | braked | closest predicted (m) |', '|---|---|---|---|---|---|---|---|',
  ...matched.filter((i) => i.audit.tram).map((i) => `| ${i.seed} | ${i.t} | ${i.audit.from} | ${i.audit.turning ? 'yes' : ''} | ${i.audit.v15} | ${i.audit.tram.v15} / ${i.audit.tram.v0} | ${i.audit.otherBraked ? 'yes' : ''} | ${i.audit.tram.minGap} |`)];
mkdirSync('research/driving/plan', { recursive: true });
writeFileSync(`research/driving/plan/tram-check-${LABEL}.md`, L.join('\n') + '\n');
console.log(L.slice(0, 11).join('\n'));
