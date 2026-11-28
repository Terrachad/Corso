// @ts-nocheck — debug: write a random network to a file (for testing the training gate)
import { writeFileSync } from 'node:fs';
import { Brain } from '../../src/sim/brain';
import { Rng } from '../../src/sim/rng';
writeFileSync(process.argv[2], JSON.stringify({ note: 'random (test)', generation: 0, brain: Brain.random(new Rng(5), 0.7).toJSON() }));
