import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

const schema = "combined_local_cutover_fixture";
const table = `${schema}.affected_records`;
const control = `${schema}.admitted_connection`;
const guard = `${schema}.prevent_unadmitted_write`;
const admit = `update ${control} set pid=pg_backend_pid(),
  started=(select backend_start from pg_stat_activity where pid=pg_backend_pid());`;

async function waitForMarker(session, marker) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (session.stdout.includes(marker)) return;
    if (session.child.exitCode !== null) throw new Error("Disposable write-fence operator disconnected unexpectedly.");
    await delay(100);
  }
  throw new Error("Disposable write-fence operator did not confirm admission.");
}

export async function proveWriteFence(client) {
  assert.equal(client.port, 56624);
  assert.match(client.database, /^p03_combined_upgrade_\d+$/);
  assert.equal(await client.run("select inet_server_addr()='127.0.0.1'::inet and session_user='postgres'"), "t");

  await client.run(`
    create schema ${schema};
    create table ${table}(id int primary key, value text);
    insert into ${table} values (1,'preserved');
    create table ${control}(only_row boolean primary key check(only_row), pid int, started timestamptz);
    insert into ${control} values (true, null, null);
    revoke all on ${control} from public, anon, authenticated, service_role;
    grant usage on schema ${schema} to authenticated, service_role;
    grant select,insert,update,delete,truncate on ${table} to authenticated, service_role;
    create function ${guard}() returns trigger language plpgsql security definer set search_path=pg_catalog as $body$
    begin
      if session_user <> 'postgres' or not exists (
        select from ${control} gate join pg_stat_activity active on active.pid=gate.pid and active.backend_start=gate.started
        where gate.only_row and active.pid=pg_backend_pid()
      ) then raise exception 'Synthetic cutover write fence' using errcode='55006'; end if;
      return null;
    end
    $body$;
    revoke all on function ${guard}() from public, anon, authenticated, service_role;
  `);

  let release;
  try {
    release = client.start(`begin; ${admit}
      create trigger cutover_fixture before insert or update or delete or truncate on ${table}
        for each statement execute function ${guard}();
      alter table ${table} enable always trigger cutover_fixture;
      commit;
      \\echo FENCE_ARMED`, { interactive: true });
    await waitForMarker(release, "FENCE_ARMED");

    assert.equal(await client.run(`set role authenticated; select value from ${table} where id=1;`), "preserved");
    for (const [role, operation] of [
      ["authenticated", `insert into ${table} values (2,'unexpected')`],
      ["service_role", `update ${table} set value='unexpected'`],
      ["service_role", `delete from ${table}`],
      ["service_role", `truncate ${table}`],
    ]) {
      await assert.rejects(client.run(`set role ${role}; ${operation};`), /55006: Synthetic cutover write fence/);
    }
    release.child.stdin.write(`begin; update ${table} set value='operator checkpoint' where id=1; commit;\n\\echo CHECKPOINT\n`);
    await waitForMarker(release, "CHECKPOINT");
    release.child.stdin.end();
    assert.equal((await release.done).code, 0);
    assert.equal(await client.run(`select value from ${table} where id=1`), "operator checkpoint");

    // Another direct operator connection cannot write until the cutover scope
    // is reviewed and that new connection is explicitly admitted.
    await assert.rejects(client.run(`update ${table} set value='stale connection';`), /55006: Synthetic cutover write fence/);
    await client.run(`begin; ${admit}
      update ${table} set value='reviewed retry' where id=1;
      drop trigger cutover_fixture on ${table}; commit;`);
    assert.equal(await client.run(`set role service_role; update ${table} set value='resumed' where id=1 returning value;`), "resumed");
  } finally {
    release?.child.stdin.destroy();
    await release?.done;
    await client.run(`drop table ${table},${control}; drop function ${guard}(); drop schema ${schema};`);
  }
}
