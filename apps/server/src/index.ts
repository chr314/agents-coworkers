import { signInPath } from '@agents-coworkers/core/links';
import { loadConfigOrExit, orExit, printedBase } from './config.ts';
import { startJobs } from './jobs.ts';
import { demoOffice, mainOffice } from './offices/main.ts';
import { createServer, serveOptions } from './server.ts';

const config = loadConfigOrExit();
const { ctx, app, claim } = orExit(() => createServer(config));

const server = Bun.serve(serveOptions(config, app));
ctx.live.attach(server);
const stopJobs = startJobs(ctx);
const main = mainOffice(ctx);
const demo = demoOffice(ctx);
if (demo) ctx.demo?.open(demo.id);
else if (ctx.demo) for (const office of ctx.offices.list()) ctx.demo.open(office.id);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    ctx.demo?.stop();
    stopJobs();
    server.stop(true);
    ctx.db.$client.close();
    process.exit(0);
  });
}

const base = printedBase(config, server.port);
console.log(`agents-coworkers listening on :${server.port}`);
if (main) console.log(`the office is at ${base}/${main.slug}`);
if (config.offices === 'open') {
  console.log(
    `anyone can make an office on the front page (OFFICES=open): ${ctx.offices.count()} so far, up to ${config.maxOffices}`,
  );
}
if (config.trustProxy === 0)
  console.log('behind a reverse proxy? Set TRUST_PROXY=1, or the limits per address count the proxy as one visitor');
if (claim)
  console.log(
    `\nnobody runs this server yet. Open this link to become its admin (good for 7 days, once):\n  ${base}${signInPath(claim)}\n`,
  );
if (demo) console.log(`a pretend team is working at ${base}/${demo.slug}, which anyone can watch`);
else if (config.demo) console.log('DEMO=1: a pretend team is working in every office');
if (!config.publicUrl)
  console.log('links the server hands out use the address each request came to; set PUBLIC_URL to fix one');
