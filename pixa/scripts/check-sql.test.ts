// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkSql, MIGRATIONS_DIR, sqlFiles, views } from './check-sql.mjs';

const rules = (sql: string) => checkSql(sql, 'x.sql').map((p) => p.rule);

describe('check-sql', () => {
  it('passes the migrations', () => {
    const files = sqlFiles([MIGRATIONS_DIR]);
    expect(files.length).toBeGreaterThan(0);
    expect(files.flatMap((f) => checkSql(readFileSync(f, 'utf8'), f))).toEqual([]);
  });

  it.each([
    ['uuidv7', 'create table app.t (id uuid default uuidv7());'],
    ['virtual-generated-column', 'create table app.t (a int, b int generated always as (a * (a + 1)) virtual);'],
    ['returning-old-new', 'update app.t set a = 1 returning old.a, new.a;'],
    ['returning-old-new', 'delete from app.t returning old;'],
    ['without-overlaps', 'create table app.t (id int, during tstzrange, primary key (id, during without overlaps));'],
    ['casefold', 'select casefold(name) from app.t;'],
    ['extension', 'create extension if not exists pgcrypto;'],
    ['extension-function', "select crypt('x', gen_salt('bf'));"],
    ['extension-function', 'create table app.t (id uuid default uuid_generate_v4());'],
    ['alter-system', "alter system set work_mem = '64MB';"],
    ['role', 'create role admin superuser;'],
    ['role', 'do $$ begin alter role authenticator set statement_timeout = 0; end $$;'],
    ['database', 'alter database postgres set timezone = utc;'],
    ['copy-file', "copy app.t from '/tmp/t.csv';"],
    ['copy-file', "copy app.t to program 'gzip > /tmp/t.gz';"],
    ['event-trigger', 'create event trigger t on ddl_command_end execute function private.f();'],
    ['language', 'create language plpython3u;'],
    ['foreign-server', 'create server s foreign data wrapper postgres_fdw;'],
    ['replication-role', "set session_replication_role = 'replica';"],
    ['owner-to', 'alter table app.t owner to supabase_admin;'],
    ['superuser-function', "select pg_read_file('/etc/passwd');"],
    ['transaction-control', 'create table app.t (id int);\ncommit;'],
    ['transaction-control', 'begin;\ncreate table app.t (id int);'],
    ['concurrently', 'create index concurrently t_a on app.t (a);'],
    ['time', 'create table app.t (at timestamptz default now());'],
    ['time', 'create function private.f() returns date language sql as $$ select current_date $$;'],
    ['time', "select 'now'::timestamptz;"],
    ['time', "select timestamptz 'tomorrow';"],
    ['unqualified', 'create table t (id int);'],
    ['schema', 'create table public.t (id int);'],
    ['schema', 'create function public.f() returns int language sql as $$ select 1 $$;'],
    ['schema', 'create schema reporting;'],
  ])('%s: %s', (rule, sql) => {
    expect(rules(sql)).toContain(rule);
  });

  it.each([
    ['generated STORED', 'create table app.t (a int, b int generated always as (a * 2) stored);'],
    ['RETURNING columns', 'insert into app.t (a) values (1) returning id into v_id;'],
    ['a trigger returning new', 'create function private.f() returns trigger language plpgsql as $$ begin return new; end $$;'],
    ['blocks inside a body', 'create function private.f() returns void language plpgsql as $$ begin begin null; exception when others then null; end; end $$;'],
    ['words in strings', "insert into private.error_catalog values ('x', 'ask the owner to add it', 'create role');"],
    ['words in comments', '-- alter system, create role, now(), commit;\ncreate table app.t (id int);'],
    ['a JSON key named now', "select jsonb_build_object('now', private.clock_now());"],
    ['clock_now itself', 'create function private.clock_now() returns timestamptz language sql as $$ select now() $$;'],
    ['the time as a column name', 'create table app.t (at timestamptz default private.clock_now());'],
    ['an index in app', 'create index t_a on app.t (a);'],
    ['the core hash', "select sha256(convert_to('x', 'UTF8'));"],
  ])('allows %s', (_label, sql) => {
    expect(rules(sql)).toEqual([]);
  });

  it('keeps offsets: every view is as long as the source, with the same lines', () => {
    const sql = "select 1; -- note\n/* block\ncomment */ create function private.f() returns text language sql as $$ select 'a;b' $$;\n";
    const v = views(sql);
    for (const view of [v.text, v.code, v.top]) {
      expect(view).toHaveLength(sql.length);
      expect(view.split('\n')).toHaveLength(sql.split('\n').length);
    }
    expect(v.text).not.toContain('note');
    expect(v.code).not.toContain('a;b');
    expect(v.top).not.toContain('select \'');
  });

  it('reports the line', () => {
    const [problem] = checkSql('create table app.a (id int);\n\ncreate table app.b (at timestamptz default now());\n', 'x.sql');
    expect(problem).toMatchObject({ file: 'x.sql', line: 3, rule: 'time' });
  });
});
