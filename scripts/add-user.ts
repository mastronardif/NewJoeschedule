// Adds a user and prints their setup link, where they pick a password. The owner's own account
// is made this way, with --admin; after that, the admin page (admin.html) adds the rest.
// Run it in the app container:
//
//   docker compose exec -T app node scripts/add-user.ts --admin "Frank M" frank@example.com
//   docker compose exec -T app node scripts/add-user.ts "Pat Smith" pat@example.com 2027-12-05
//   docker compose exec -T app node scripts/add-user.ts --link pat@example.com     (a new link)
import { PUBLIC_URL } from "../src/mail-gateway.ts";
import { createPool, createStore } from "../src/store.ts";

const args = process.argv.slice(2);
const admin = args.includes("--admin");
const relink = args.includes("--link");
const [first, second, third] = args.filter((arg) => !arg.startsWith("--"));

const pool = createPool();
const store = createStore(pool);
await store.migrate();
try {
  let token: string | null;
  if (relink) {
    const user = first ? await store.userForLogin(first) : null;
    if (!user) throw new Error(`No user with the email ${first}`);
    token = await store.newInvite(user.id);
  } else {
    if (!first || !second?.includes("@")) {
      throw new Error('Usage: add-user.ts [--admin] "Name" email [paid-until as YYYY-MM-DD]');
    }
    ({ token } = await store.addUser({ name: first, email: second, admin, paidUntil: third ?? null }));
  }
  console.log(`Setup link, good for 7 days:\n${new URL(`login.html?invite=${token}`, PUBLIC_URL).href}`);
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
