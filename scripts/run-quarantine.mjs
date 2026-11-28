// Reporter.preprocess() (1.62): a reporter applies one TestRun action to the 4 tests named in quarantine.json.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { meta, playwright, save, stats, tests, WORK } from './lib.mjs';

const LISTED = ['pay with saved card', 'apply gift voucher', 'filter by price', 'sort by rating'];
const ARMS = [
  { name: 'no quarantine', action: '' },
  { name: 'skip', action: 'skip' },
  { name: 'fixme', action: 'fixme' },
  { name: 'fail', action: 'fail' },
  { name: 'exclude', action: 'exclude' },
  { name: 'skip, with --reporter=dot on the command line', action: 'skip', args: ['--reporter=dot'] },
  { name: 'skip, with --add-reporter=dot on the command line', action: 'skip', args: ['--add-reporter=dot'] },
];
const ranFile = join(WORK, 'quarantine-ran.txt');
let info;

const runs = ARMS.map(({ name, action, args = [] }) => {
  rmSync(ranFile, { force: true });
  const { exit, report } = playwright('quarantine', { env: { QUARANTINE: action, RAN_FILE: ranFile }, args });
  if (report) info ??= meta(report);
  const bodiesRun = existsSync(ranFile) ? readFileSync(ranFile, 'utf8').trim().split('\n') : [];
  const all = report ? tests(report) : null;
  console.log(`${name}: exit ${exit}`);
  return {
    arm: name, action: action || null, args, exit,
    // --reporter replaces every reporter of the config, so that arm writes no JSON report
    jsonReport: all ? { tests: all.length, ...stats(report) } : null,
    bodiesRun: bodiesRun.length,
    listedBodiesRun: LISTED.filter((title) => bodiesRun.includes(title)),
    listed: all && LISTED.map((title) => {
      const t = all.find((x) => x.title === title);
      return t ? { title, outcome: t.outcome, status: t.attempts[0].status, annotations: t.annotations.map((a) => `${a.type}: ${a.description}`) } : { title, outcome: 'not in the report' };
    }),
  };
});

save('quarantine', { meta: { ...info, tests: 12, alwaysFail: LISTED.slice(0, 3), fixedButStillListed: LISTED[3], workers: 1, runsPerArm: 1 }, runs });
