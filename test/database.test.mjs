// Runs the real migration in an in-memory Postgres and checks who can reach what.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const ANA = '00000000-0000-0000-0000-00000000000a', BOB = '00000000-0000-0000-0000-00000000000b';
const db = new PGlite();
// The parts of Supabase that the migration relies on, including its broad default grants.
await db.exec(`
  create role anon; create role authenticated; create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
  insert into auth.users values ('${ANA}'), ('${BOB}');`);
const dir = new URL('../supabase/migrations/', import.meta.url);
for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'));

const as = (who, sql) => db.transaction(async t => {
  await t.exec(`set local role ${who ? 'authenticated' : 'anon'}; select set_config('request.jwt.claim.sub', '${who || ''}', true)`);
  return t.query(sql);
});
const add = (who, owner, id = 's1', rest = `'Squat','w',100,5`) => as(who, `insert into sets (user_id, day, id, exercise, kind, a, b) values ('${owner}', '2026-12-27', '${id}', ${rest})`);

test('a person can add, read and change their own sets', async () => {
  await add(ANA, ANA); await add(BOB, BOB);
  assert.equal((await as(ANA, 'select * from sets')).rows.length, 1);
  assert.equal((await as(ANA, 'update sets set a = 105 returning a')).rows.length, 1);
});
test("nobody can read, change or delete someone else's sets", async () => {
  assert.equal((await as(BOB, `select * from sets where user_id = '${ANA}'`)).rows.length, 0);
  assert.equal((await as(BOB, `update sets set a = 1 where user_id = '${ANA}' returning a`)).rows.length, 0);
  assert.equal((await as(BOB, `delete from sets where user_id = '${ANA}' returning a`)).rows.length, 0);
  await assert.rejects(add(BOB, ANA, 's2'), /row-level security/);
  await assert.rejects(as(BOB, `update sets set user_id = '${ANA}', id = 'x' where user_id = '${BOB}'`), /row-level security/);
});
test('signed-out visitors can reach nothing', async () => {
  await assert.rejects(as(null, 'select * from sets'), /permission denied/);
  await assert.rejects(add(null, ANA, 's3'), /permission denied/);
  await assert.rejects(as(null, 'select delete_my_account()'), /permission denied/);
});
test('nonsense is refused', async () => {
  await assert.rejects(add(ANA, ANA, 'bad id!'), /check constraint/);
  await assert.rejects(add(ANA, ANA, 's4', `'Squat','zzz',1,1`), /check constraint/);
  await assert.rejects(add(ANA, ANA, 's5', `'Squat','w',-1,1`), /check constraint/);
});
test('deleting an account removes that person and their sets only', async () => {
  await as(ANA, 'select delete_my_account()');
  assert.deepEqual((await db.query('select id from auth.users')).rows, [{id: BOB}]);
  assert.deepEqual((await db.query('select distinct user_id from sets')).rows, [{user_id: BOB}]);
});
