/**
 * The approval frame (contracts 1.6, D26), as a check on a function's source
 * and as probe commands for the tests. M0 has no endpoint that asks for an
 * approval, so approvals.test.ts and concurrency.test.ts add a probe, and
 * catalog.test.ts holds every endpoint to the same frame:
 *
 *   begin
 *     perform private.lock_approver(p);
 *     begin
 *       …
 *     exception when sqlstate 'PXA01' then
 *       get stacked diagnostics v_detail = pg_exception_detail;
 *       return private.approval_failed(v_detail);
 *     end;
 *   end
 */

/** SQL without comments. */
export function stripComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ');
}

const FRAME = new RegExp(
  String.raw`^\s*(?:declare\b[\s\S]*?)?\bbegin\s+perform\s+private\.lock_approver\(\s*p\s*\)\s*;\s*begin\b(?<inner>[\s\S]*)` +
    String.raw`\bexception\s+when\s+sqlstate\s+'PXA01'\s+then\s+get\s+stacked\s+diagnostics\s+(?<v>\w+)\s*=\s*pg_exception_detail\s*;` +
    String.raw`\s*return\s+private\.approval_failed\(\s*\k<v>\s*\)\s*;\s*end\s*;\s*end\s*;?\s*$`,
  'i',
);

/**
 * The body (pg_proc.prosrc) has the frame: the approver locked first, at the
 * top level; one block around everything else, whose only handler catches
 * PXA01 and counts the attempt; nothing inside that catches every error.
 */
export function hasApprovalFrame(src: string): boolean {
  const m = FRAME.exec(stripComments(src));
  if (!m) return false;
  return !/\bwhen\s+others\b|'PXA01'/i.test(m.groups?.inner ?? '');
}

/** How many arguments the call that starts at `start` (after its opening parenthesis) has. */
function argumentCount(code: string, start: number): number {
  let depth = 0;
  let args = 1;
  let quoted = false;
  for (let i = start; i < code.length; i++) {
    const c = code[i];
    if (quoted) {
      if (c === "'") quoted = false;
    } else if (c === "'") {
      quoted = true;
    } else if (c === '(' || c === '[') {
      depth++;
    } else if (c === ')' || c === ']') {
      if (depth === 0) return args;
      depth--;
    } else if (c === ',' && depth === 0) {
      args++;
    }
  }
  return args;
}

/**
 * The body checks an approval: it passes one to private.require_perm (the
 * third argument), calls private.verify_approval, or has a piece of the frame.
 */
export function takesApproval(src: string): boolean {
  const code = stripComments(src);
  if (/\bprivate\.(?:verify_approval|lock_approver|approval_failed)\s*\(/i.test(code)) return true;
  for (const m of code.matchAll(/\bprivate\.require_perm\s*\(/gi)) {
    if (argumentCount(code, m.index + m[0].length) >= 3) return true;
  }
  return false;
}

/**
 * The probe's body. `framed`: as every approval command. `unframed`: without
 * private.lock_approver, as before D26's fix. `slow_handler`: framed, but the
 * PXA01 handler first waits for the advisory lock SLOW_HANDLER_LOCK, so a
 * test can hold a wrong PIN between its check and its count.
 */
export type ProbeKind = 'framed' | 'unframed' | 'slow_handler';
export const SLOW_HANDLER_LOCK = 73_100_001;

export function probeBody(name: string, kind: ProbeKind = 'framed'): string {
  const work = `
    ctx := private.begin_command('${name}', p);
    if ctx.replay is not null then
      return ctx.replay;
    end if;
    perform private.require_writable();
    perform private.require_perm(p ->> 'perm', (p ->> 'requested')::bigint, p -> 'approval');
    return private.finish_command(ctx, jsonb_build_object('ok', true),
      jsonb_build_object('entity_type', 'probe', 'summary', 'probe', 'reason', 'test'));`;
  const handler = `
    get stacked diagnostics v_detail = pg_exception_detail;${kind === 'slow_handler' ? `\n    perform pg_advisory_xact_lock(${SLOW_HANDLER_LOCK});` : ''}
    return private.approval_failed(v_detail);`;
  const declare = `
declare
  ctx private.command_ctx;
  v_detail text;`;
  if (kind === 'unframed') {
    return `${declare}
begin${work}
exception when sqlstate 'PXA01' then${handler}
end
`;
  }
  return `${declare}
begin
  perform private.lock_approver(p);
  begin${work}
  exception when sqlstate 'PXA01' then${handler}
  end;
end
`;
}

/** The probe as an api command members may call. */
export function probeSql(name: string, kind: ProbeKind = 'framed'): string {
  return `
create or replace function api.${name}(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$${probeBody(name, kind)}$$;
revoke execute on function api.${name}(jsonb) from public;
grant execute on function api.${name}(jsonb) to authenticated;`;
}
