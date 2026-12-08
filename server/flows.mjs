// Control-tower routes (Phase 3, ledger docs/pr-helper-migration.md P3-0):
// exposes the migrated pr-helper automation engine's read surface to the web
// client, replacing pr-helper's Vercel functions (api/[action].ts inbox
// handler, api/workflows.ts).
//
// Identity bridge: pr-helper's engine resolves the user from
// { login, githubUserId, installationId } (its GitHub App session). The local
// server authenticates with instance/member tokens instead, so flow routes
// adopt the single imported pr_helper_users row as the engine identity
// (single-user local product; P2-8 will widen this to role mapping).
//
// Board reads return the persisted projection directly (list* fan-out), so
// they need no GitHub credentials; live refresh rides the scheduled reconcile
// and the webhook receiver until P2-1 wires explicit credentials.

import { createHash } from 'node:crypto';
import * as store from './workflows-store.mjs';
import postgres from 'postgres';

let cachedIdentity = null;
let cachedIdentityUrl = '';

function databaseUrl() {
  return process.env.REPOGY_DATABASE_URL
    || process.env.PR_HELPER_GIT_DATABASE_URL
    || 'postgres://postgres:localdev@127.0.0.1:54329/pr_helper';
}

// One client per database URL. The flow routes used to create and tear down a
// postgres() client for the identity lookup, the generation-rule read and each
// rule write; a local app pays the connect latency on every board load and
// every settings save. Keep a small pool instead and let idle_timeout reap
// sockets when the desktop is unused.
let sharedSql = null;
let sharedSqlUrl = '';

function db() {
  const url = databaseUrl();
  if (sharedSql && sharedSqlUrl === url) return sharedSql;
  if (sharedSql && sharedSqlUrl !== url) void sharedSql.end({ timeout: 0 }).catch(() => undefined);
  sharedSql = postgres(url, { max: 3, prepare: false, connect_timeout: 10, idle_timeout: 60 });
  sharedSqlUrl = url;
  return sharedSql;
}

/** Close the pooled flow client (server shutdown or a database switch). */
export async function closeFlowDatabase() {
  const sql = sharedSql;
  sharedSql = null;
  sharedSqlUrl = '';
  if (sql) await sql.end({ timeout: 0 }).catch(() => undefined);
}

/**
 * Engine identity for the current single-user instance: the one imported
 * pr_helper_users row. Cached until the database URL changes.
 */
export async function flowIdentity() {
  const url = databaseUrl();
  if (cachedIdentity && cachedIdentityUrl === url) return cachedIdentity;
  const sql = db();
  const rows = await sql`
    SELECT github_login, github_user_id, github_installation_id
    FROM pr_helper_users ORDER BY created_at LIMIT 2`;
  if (rows.length === 0) {
    throw new Error('pr_helper_users 为空：先执行迁移导入（scripts/migration/import-supabase-data.mjs）');
  }
  if (rows.length > 1) {
    throw new Error(`pr_helper_users 有 ${rows.length} 行：多人身份桥接尚未配置（P2-8）`);
  }
  const row = rows[0];
  cachedIdentity = {
    login: row.github_login,
    githubUserId: row.github_user_id === null ? undefined : Number(row.github_user_id),
    installationId: row.github_installation_id || undefined,
  };
  cachedIdentityUrl = url;
  return cachedIdentity;
}

/**
 * Generation rules for the engine identity, read straight from the migrated
 * pr_helper_generation_rules table (content_hash + content).
 */
async function readGenerationRules(env, identity) {
  const sql = db();
  const rows = await sql`
    SELECT g.name, g.content_hash, g.content, g.created_at
    FROM pr_helper_generation_rules g
    JOIN pr_helper_users u ON u.id = g.user_id
    WHERE u.github_login = ${identity.login}
    ORDER BY g.created_at DESC`;
  return rows.map((row) => ({
    name: row.name || (row.content || '').trimStart().slice(0, 40).replace(/\s+/g, ' ') || row.content_hash.slice(0, 12),
    contentHash: row.content_hash,
    content: row.content,
    createdAt: row.created_at === null ? null : String(row.created_at),
    label: (row.content || '').trimStart().slice(0, 60).replace(/\s+/g, ' ') || row.content_hash.slice(0, 12),
  }));
}

/** Test hook: drop the cached identity (e.g. after pointing at another DB). */
export function resetFlowIdentityCache() {
  cachedIdentity = null;
  cachedIdentityUrl = '';
}

function environment() {
  return { ...process.env, DATABASE_URL: databaseUrl() };
}

/**
 * Identity + environment for callers outside the HTTP flow routes (the A2A
 * surface). Keeps the single-user identity bridge in one place.
 */
export async function engineContext() {
  return { identity: await flowIdentity(), env: environment() };
}

/**
 * Prime the workflow configuration probe cache before the first board load.
 * A cold desktop process otherwise pays two GitHub round-trips per tracked
 * workflow (~2.2s with 35 workflows) inside the inbox request; this runs the
 * same read off the request path. Failures stay silent because a missing
 * database or GitHub credential must only degrade to the normal cold path.
 */
export async function warmFlowConfiguration() {
  const { identity, env } = await engineContext();
  if (!identity.installationId) return;
  await store.listWorkflowConfigurationWarnings(env, identity);
}

/**
 * Control-tower routes. Auth is enforced by the caller (main.mjs runs this
 * after token resolution). Returns null when the path is not ours.
 *
 * Read routes mirror pr-helper's /api/[action]?action=inbox; write routes
 * mirror api/workflows.ts resource=automation (P3-3): enqueue / execute /
 * regenerate / takeover, plus the recovery-event registration from
 * api/[action].ts. They fail loudly until P2-1 lands the GitHub credentials —
 * the client surfaces the error message as-is.
 */
export async function handleFlowsRoute(ctx) {
  const { method, pathname, query, body } = ctx;
  if (!pathname.startsWith('/api/flows')) return null;

  try {
    // Control-tower writes are owner-only: member tokens may read the board
    // but cannot enqueue/execute engine actions or edit credentials.
    if (method !== 'GET' && ctx.identity?.role !== 'admin') {
      return { status: 403, json: { error: 'admin access required' } };
    }

    const identity = await flowIdentity();
    const env = environment();
    const payload = body && typeof body === 'object' ? body : {};

    // --- Write routes (P3-3), mirroring api/workflows.ts resource=automation
    // --- and the recovery/rerun registrations from api/[action].ts. They fail
    // --- loudly until P2-1 lands the GitHub credentials.
    if (method === 'POST' && pathname === '/api/flows/automation') {
      const actionId = typeof payload.actionId === 'number' ? payload.actionId : Number(payload.actionId);
      switch (query.get('action')) {
        case 'execute':
          return { status: 200, json: { result: await store.executeWorkflowAutomationAction(env, identity, actionId) } };
        case 'regenerate':
          return { status: 200, json: { result: await store.regenerateAutomationMessage(env, identity, actionId) } };
        case 'takeover':
          return {
            status: 200,
            json: {
              result: await store.takeoverAutomationAction(
                env, identity, actionId,
                typeof payload.title === 'string' ? payload.title : '',
                typeof payload.body === 'string' ? payload.body : '',
              ),
            },
          };
        case undefined:
        case '':
        case null: {
          // Plain POST = enqueue a new automation action (board/drawer buttons).
          const result = await store.enqueueWorkflowAutomationAction(env, identity, {
            workflowId: typeof payload.workflowId === 'string' ? payload.workflowId : '',
            stageIndex: typeof payload.stageIndex === 'number' ? payload.stageIndex : -1,
            source: typeof payload.source === 'string' ? payload.source : '',
            kind: payload.kind === 'merge-pr' || payload.kind === 'advance-stage' ? payload.kind : 'create-pr',
            idempotencyKey: typeof payload.idempotencyKey === 'string' ? payload.idempotencyKey : '',
          });
          return { status: 200, json: { action: result } };
        }
        default:
          return { status: 400, json: { error: `unknown automation action: ${query.get('action')}` } };
      }
    }

    if (method === 'POST' && pathname === '/api/flows/recovery-event') {
      if (typeof payload.workflowId !== 'string' || typeof payload.stageIndex !== 'number' || typeof payload.source !== 'string') {
        return { status: 400, json: { error: '无效的失败恢复请求' } };
      }
      await store.recordRecoveryEvent(env, identity, {
        workflowId: payload.workflowId,
        stageIndex: payload.stageIndex,
        source: payload.source,
      });
      return { status: 200, json: { ok: true } };
    }

    if (method === 'POST' && pathname === '/api/flows/rerun-actions') {
      if (typeof payload.workflowId !== 'string' || typeof payload.stageIndex !== 'number' || typeof payload.source !== 'string') {
        return { status: 400, json: { error: '无效的 Actions 重跑请求' } };
      }
      const result = await store.rerunFailedActions(env, identity, {
        workflowId: payload.workflowId,
        stageIndex: payload.stageIndex,
        source: payload.source,
      });
      return { status: 200, json: { result } };
    }

    if (method === 'POST' && pathname === '/api/flows/deployment-rollback') {
      if (typeof payload.workflowId !== 'string' || typeof payload.source !== 'string'
        || typeof payload.stageIndex !== 'number' || payload.stageIndex < 0
        || !['vercel', 'cloudflare'].includes(payload.provider)
        || typeof payload.runId !== 'number' || payload.runId <= 0) {
        return { status: 400, json: { error: '无效的部署回滚请求' } };
      }
      const result = await store.requestDeploymentRollback(env, identity, {
        workflowId: payload.workflowId,
        stageIndex: payload.stageIndex,
        source: payload.source,
        provider: payload.provider,
        runId: payload.runId,
      });
      return { status: 200, json: { ok: true, result } };
    }

    if (method === 'POST' && pathname === '/api/flows/deployment-retry') {
      if (typeof payload.workflowId !== 'string' || typeof payload.source !== 'string'
        || typeof payload.stageIndex !== 'number' || payload.stageIndex < 0
        || !['vercel', 'cloudflare'].includes(payload.provider)
        || typeof payload.runId !== 'number' || payload.runId <= 0) {
        return { status: 400, json: { error: '无效的部署重跑请求' } };
      }
      const result = await store.retryDeploymentRun(env, identity, {
        workflowId: payload.workflowId,
        stageIndex: payload.stageIndex,
        source: payload.source,
        provider: payload.provider,
        runId: payload.runId,
      });
      return { status: 200, json: { ok: true, result } };
    }

    // --- Workflow payload writes (P3-4), mirroring api/workflows.ts PUT/
    // --- PATCH/DELETE. Upstream re-verifies repository ownership via the
    // GitHub App API (IDOR guard); locally the token itself is the boundary
    // (single-user), so that check has no remote counterpart until P2-1.
    if (method === 'PUT' && pathname === '/api/flows/workflows') {
      if (!store.isStoredWorkflow(payload.workflow)) {
        return { status: 400, json: { error: '无效的流程负载' } };
      }
      const saved = await store.upsertWorkflow(env, identity, payload.workflow);
      // Either toggle earns an immediate sweep upstream. Without credentials
      // locally the sweep degrades to the scheduled/webhook reconcile.
      const shouldReconcile = (saved.automationActivated.create || saved.automationActivated.merge || saved.gatesChanged)
        && Boolean(identity.installationId);
      // A failed inline sweep must not fail the save itself — the workflow is
      // already persisted and the scheduled/webhook reconcile catches up.
      const reconciliation = shouldReconcile
        ? await store.reconcileRealtime(env, { installationId: identity.installationId, repository: saved.workflow.repository, eventName: 'automation_enabled' }, 'manual').catch(() => null)
        : null;
      return { status: 200, json: { ok: true, workflow: saved.workflow, automationActivated: saved.automationActivated, gatesChanged: saved.gatesChanged, reconciliation } };
    }

    if (method === 'PATCH' && pathname === '/api/flows/workflows') {
      if (typeof payload.workflowId !== 'string' || typeof payload.stageId !== 'string') {
        return { status: 400, json: { error: '无效的步骤删除请求' } };
      }
      const workflow = await store.removeWorkflowStage(
        env, identity, payload.workflowId, payload.stageId,
        typeof payload.stageIndex === 'number' ? payload.stageIndex : undefined,
        typeof payload.source === 'string' ? payload.source : undefined,
        typeof payload.target === 'string' ? payload.target : undefined,
      );
      return { status: 200, json: { ok: true, workflow } };
    }

    if (method === 'DELETE' && pathname === '/api/flows/workflows') {
      if (typeof payload.id !== 'string') {
        return { status: 400, json: { error: '无效的流程删除请求' } };
      }
      await store.removeWorkflow(env, identity, payload.id);
      return { status: 200, json: { ok: true } };
    }

    // Read-only flow preflight (P3-13): app access, branches, PR
    // mergeability, upstream dependencies, Actions and Environments. It
    // never mutates the workflow; the board renders findings + fix hints.
    // `all: true` aggregates every active flow (the old board-level
    // /api/preflight): sequential per-flow checks, fail-soft per flow.
    if (method === 'POST' && pathname === '/api/flows/preflight') {
      if (payload.all === true) {
        const workflows = await store.listWorkflows(env, identity);
        const results = [];
        const errors = [];
        for (const workflow of workflows.filter((candidate) => !candidate.archived)) {
          try {
            results.push(await store.preflightWorkflow(env, identity, workflow.id));
          } catch (error) {
            errors.push({ workflowId: workflow.id, message: error instanceof Error ? error.message : String(error) });
          }
        }
        return { status: 200, json: { results, errors } };
      }
      if (typeof payload.workflowId !== 'string' || !payload.workflowId.trim()) {
        return { status: 400, json: { error: '无效的流程预检请求' } };
      }
      const preflight = await store.preflightWorkflow(env, identity, payload.workflowId);
      return { status: 200, json: { preflight } };
    }

    if (method === 'POST' && pathname === '/api/flows/repair-context') {
      if (typeof payload.workflowId !== 'string' || typeof payload.stageIndex !== 'number') {
        return { status: 400, json: { error: '无效的修复任务请求' } };
      }
      const context = await store.codexRepairContext(
        env, identity, payload.workflowId, payload.stageIndex,
        typeof payload.source === 'string' ? payload.source : undefined,
        typeof payload.pullNumber === 'number' ? payload.pullNumber : undefined,
      );
      return { status: 200, json: context };
    }

    // --- AI automation credentials (M-E5, P3-4 tail): the auto-create flow
    // --- generates PR messages with these credentials; without them the
    // --- action fails into manual takeover. Mirrors resource=ai-credentials.
    if (pathname === '/api/flows/ai-credentials') {
      if (method === 'GET') {
        return { status: 200, json: { credential: await store.getAiAutomationCredential(env, identity) } };
      }
      if (method === 'DELETE') {
        await store.deleteAiAutomationCredential(env, identity);
        return { status: 200, json: { ok: true } };
      }
      if (method === 'POST') {
        if (query.get('action') === 'test-saved') {
          return { status: 200, json: await store.testSavedAiAutomationCredential(env, identity) };
        }
        const baseUrl = typeof payload.baseUrl === 'string' ? payload.baseUrl.trim() : '';
        const model = typeof payload.model === 'string' ? payload.model.trim() : '';
        const apiKey = typeof payload.apiKey === 'string' ? payload.apiKey.trim() : '';
        const saved = await store.saveAiAutomationCredential(env, identity, {
          baseUrl, model, apiKey,
          autoGeneratePrMessage: payload.autoGeneratePrMessage === true,
          autoConfirmPrCreation: payload.autoConfirmPrCreation === true,
        });
        return { status: 200, json: { credential: saved } };
      }
      return { status: 405, json: { error: 'method not allowed' } };
    }

    // Teams (P2-8): the migrated engine already owns the four-role model and
    // membership checks; these routes expose the original api/workflows.ts
    // `resource=teams` contract (GET list/members, POST create/member/
    // remove-member/share-workflow).
    if (pathname === '/api/flows/teams') {
      const teamId = query.get('teamId') || undefined;
      if (method === 'GET') {
        if (teamId) return { status: 200, json: { members: await store.listTeamMembers(env, identity, teamId) } };
        return { status: 200, json: { teams: await store.listTeams(env, identity) } };
      }
      if (method !== 'POST') return null;
      if (payload.action === 'create' && typeof payload.name === 'string') {
        return { status: 201, json: { team: await store.createTeam(env, identity, payload.name) } };
      }
      if (payload.action === 'member' && typeof payload.teamId === 'string'
        && typeof payload.githubLogin === 'string' && typeof payload.role === 'string') {
        await store.addTeamMember(env, identity, payload.teamId, payload.githubLogin, payload.role);
        return { status: 200, json: { ok: true } };
      }
      if (payload.action === 'remove-member' && typeof payload.teamId === 'string'
        && typeof payload.githubLogin === 'string') {
        await store.removeTeamMember(env, identity, payload.teamId, payload.githubLogin);
        return { status: 200, json: { ok: true } };
      }
      if (payload.action === 'share-workflow' && typeof payload.teamId === 'string'
        && typeof payload.workflowId === 'string') {
        await store.shareWorkflowWithTeam(env, identity, payload.teamId, payload.workflowId);
        return { status: 200, json: { ok: true } };
      }
      return { status: 400, json: { error: '无效的团队请求' } };
    }

    // Generation rules library (M-E tail): the local PG carries the migrated
    // rules (hash+content, no name column — the original kept names client
    // side); list them so the editor can pin one when enabling auto-create.
    if (method === 'GET' && pathname === '/api/flows/rules') {
      const rules = await readGenerationRules(env, identity);
      return { status: 200, json: { rules } };
    }

    // Generation rule create/update/delete (rules manager dialog). Names are
    // a local-only column (migration 049); content dedupes by sha256 hash.
    if (pathname === '/api/flows/rules' && (method === 'POST' || method === 'DELETE')) {
      const name = typeof payload.name === 'string' ? payload.name.trim() : '';
      const content = typeof payload.content === 'string' ? payload.content : '';
      const contentHash = method === 'POST'
        ? createHash('sha256').update(content).digest('hex')
        : String(payload.contentHash ?? '');
      if (method === 'POST' && (!name || !content.trim())) {
        return { status: 400, json: { error: 'rule needs a name and non-empty content' } };
      }
      if (method === 'POST') {
        try {
          store.validateGenerationRuleContent(content);
        } catch (error) {
          return { status: 400, json: { error: error instanceof Error ? error.message : 'invalid generation rule' } };
        }
      }
      if (method === 'DELETE' && !contentHash) {
        return { status: 400, json: { error: 'contentHash required' } };
      }
      const wsql = db();
      const uidRows = await wsql`SELECT id FROM pr_helper_users WHERE github_login = ${identity.login} LIMIT 1`;
      const uid = uidRows[0]?.id;
      if (!uid) return { status: 400, json: { error: 'unknown engine user' } };
      if (method === 'POST') {
        await wsql`
          INSERT INTO pr_helper_generation_rules (user_id, name, content_hash, content)
          VALUES (${uid}, ${name}, ${contentHash}, ${content})
          ON CONFLICT (user_id, content_hash) DO UPDATE SET name = ${name}, content = ${content}`;
        return { status: 200, json: { ok: true, contentHash, name } };
      }
      await wsql`DELETE FROM pr_helper_generation_rules WHERE user_id = ${uid} AND content_hash = ${contentHash}`;
      return { status: 200, json: { ok: true } };
    }

    if (method !== 'GET') return null;

    // --- Read routes ---

    // Board payload: the same eleven-collection fan-out pr-helper's
    // /api/[action]?action=inbox served. A page load renders the persisted
    // projection; an explicit `refresh=1` reconciles inline within the realtime
    // budget and leaves the remainder to the scheduled sweep.
    //
    // Reads that need GitHub App credentials (dynamic branch-source stages)
    // degrade to empty collections with a warning instead of failing the
    // whole board: until P2-1 lands the credentials locally, the persisted
    // projection is still complete for static-route workflows.
    if (pathname === '/api/flows/inbox') {
      const refresh = query.get('refresh') === '1';
      const repository = query.get('repository') || undefined;
      let reconciliationScheduled = false;
      let reconciliation = null;
      if (refresh && identity.installationId) {
        reconciliationScheduled = true;
        reconciliation = await store.reconcileRealtime(
          env,
          { installationId: identity.installationId, repository, eventName: 'inbox_refresh' },
          'inbox_refresh',
        );
      }
      const reads = {};
      /** @type {Array<[string, (env: unknown, identity: unknown, reads: unknown) => Promise<unknown>]>} */
      const readNames = [
        ['items', store.listActionableStages],
        ['states', store.listWorkflowStageStates],
        ['events', store.listRecentWorkflowStageEvents],
        ['deployments', store.listWorkflowStageDeployments],
        ['deploymentRuns', store.listWorkflowStageDeploymentRuns],
        ['configurationWarnings', store.listWorkflowConfigurationWarnings],
        ['syncHealth', store.listSyncHealth],
        ['runs', store.listWorkflowRuns],
        ['timeline', store.listWorkflowTimeline],
        ['recoveryStatuses', store.listRecoveryStatuses],
        ['automation', (env, identity, reads) => store.listWorkflowAutomationActions(env, identity, undefined, true, reads)],
      ];
      const settled = await Promise.allSettled(
        readNames.map(([, fn]) => fn(env, identity, reads)),
      );
      const json = {};
      const readWarnings = [];
      settled.forEach((outcome, i) => {
        const [key] = readNames[i];
        if (outcome.status === 'fulfilled') {
          json[key] = outcome.value;
        } else {
          json[key] = [];
          readWarnings.push({ source: key, message: outcome.reason?.message || String(outcome.reason) });
        }
      });
      return { status: 200, json: { ...json, readWarnings, reconciliationScheduled, reconciliation } };
    }

    // Deployment configuration options (P3-10): actions workflows and GitHub
    // Environments come from the managed repository, never from repogy's
    // own deployment surface.
    if (pathname === '/api/flows/deployment-options') {
      const repository = query.get('repository') || '';
      if (!/^[^/\s]+\/[^/\s]+$/.test(repository)) {
        return { status: 400, json: { error: '无效的仓库参数（需要 owner/repo）' } };
      }
      return { status: 200, json: await store.listDeploymentOptions(env, identity, repository) };
    }

    // Raw workflow payloads (editor, P3-4).
    if (pathname === '/api/flows/workflows') {
      const workflows = await store.listWorkflows(env, identity);
      return { status: 200, json: { workflows } };
    }

    // Operation audit log (M-F14; CSV export is a client-side concern).
    if (pathname === '/api/flows/audit') {
      const limit = Math.max(1, Math.min(500, Number(query.get('limit')) || 100));
      const entries = await store.listOperationAuditLogs(env, identity, limit);
      return { status: 200, json: { entries } };
    }

    return { status: 404, json: { error: 'unknown flows route' } };
  } catch (err) {
    return { status: 500, json: { error: err.message || 'flows route failed' } };
  }
}
