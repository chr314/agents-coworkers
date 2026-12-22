import { signInPath } from '@agents-coworkers/core/links';
import { CLAIM_CODE_S } from '@agents-coworkers/protocol';
import { claimCode } from './auth/service.ts';
import { loadConfigOrExit, printedBase } from './config.ts';
import { removeOffice } from './offices/service.ts';
import { createServer } from './server.ts';

const USAGE = `bun run admin <command>

  claim                 print a link that makes its opener an admin (when nobody is)
  admin <id>            make an account an admin
  accounts              list accounts
  offices               list offices
  remove-office <slug>  delete an office with everything in it

Works on the database directly, next to a running server or not.`;

const config = loadConfigOrExit();
const { ctx } = createServer(config, { log: () => {}, onlyOpen: true });
const [command, arg] = process.argv.slice(2);
const base = printedBase(config);

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

switch (command) {
  case 'claim': {
    const code = claimCode(ctx);
    if (!code) stop('this server has an admin; they can make others admins on /admin');
    console.log(`${base}${signInPath(code)}  (once, within ${CLAIM_CODE_S / 86_400} days)`);
    break;
  }
  case 'admin': {
    const account = ctx.accounts.update(Number(arg), { admin: true }) ?? stop('no such account');
    console.log(`${account.name} is now an admin`);
    break;
  }
  case 'accounts':
    for (const a of ctx.accounts.list()) console.log(`${a.id}\t${a.admin ? 'admin' : ''}\t${a.name}`);
    break;
  case 'offices':
    for (const o of ctx.offices.list()) console.log(`${o.slug}\t${ctx.offices.memberCount(o.id)} members\t${o.name}`);
    break;
  case 'remove-office': {
    const office = ctx.offices.bySlug(arg ?? '') ?? stop('no such office');
    removeOffice(ctx, office);
    console.log(`removed ${office.slug}`);
    break;
  }
  default:
    console.log(USAGE);
}
