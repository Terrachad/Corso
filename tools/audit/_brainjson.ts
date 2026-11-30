// @ts-nocheck
// a network saved and loaded again is the same network, to the last bit (Brain.toJSON / fromJSON)
import { readFileSync } from 'node:fs';
import { Brain } from '../../src/sim/brain';
const a = Brain.fromJSON(JSON.parse(readFileSync('public/brains/milano.json', 'utf8')).brain);
let h = 7; const rnd = () => ((h = (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296 - 0.5);
const u = new Brain(Float32Array.from(a.w, (x) => x + rnd() * 0.002));
const back = Brain.fromJSON(JSON.parse(JSON.stringify(u.toJSON())));
let diff = 0; for (let i = 0; i < u.w.length; i++) if (back.w[i] !== u.w[i]) diff++;
console.log(`weights ${u.w.length}, different after save and load: ${diff}; json ${JSON.stringify(u.toJSON()).length} bytes`);
const ck = Array.from(u.w), back2 = Float32Array.from(JSON.parse(JSON.stringify(ck)));
let d2 = 0; for (let i = 0; i < u.w.length; i++) if (back2[i] !== u.w[i]) d2++;
console.log(`checkpoint round trip, different: ${d2}`);
