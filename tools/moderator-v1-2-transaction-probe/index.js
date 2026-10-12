// Isolated CloudBase transaction probe. Never import this file from production code.
// No collection creation, no deletion, no admin_roles/admin_logs/users/system access.
const cloud = require('wx-server-sdk')

const COLLECTION = 'moderator_tx_probe'
const SENTINEL_ID = 'txprobe_guard_sentinel'
const ONLY_ALLOWED_TEST_ENV = 'cloudbase-5gz26l7717d976f6'
const WRITE_CONFIRMATION = 'WRITE_TEST_PROBE_ONLY'
// This first deployment is inspection-only, regardless of runtime settings.
const READ_ONLY_DEPLOYMENT = true
const SCENARIOS = new Set([
  'doubleAppoint', 'appointRevokeRace', 'duplicateRequest', 'auditFailure',
  'midFailure', 'conflictRetry', 'timeoutRetry', 'schoolIsolation'
])
function sdkVersion() {
  try { return require('wx-server-sdk/package.json').version } catch (error) { return 'unavailable' }
}

function checked(result, operation) {
  if (result && result.code) {
    const error = new Error(`${operation}: ${result.code}`)
    error.code = result.code
    throw error
  }
  return result
}

function one(result) {
  const data = checked(result, 'read').data
  return Array.isArray(data) ? data[0] || null : data || null
}

async function read(ref) { return one(await ref.get()) }
async function create(ref, data) {
  const match = String(ref.id).match(/^(txprobe_[a-z0-9]{8,24})_/)
  assert(match, 'document ID is outside the dedicated probe namespace')
  return checked(await ref.create({ ...data, runId: match[1] }), 'create')
}
async function update(ref, data) {
  const result = checked(await ref.update(data), 'update')
  if (result && result.updated !== undefined && result.updated !== 1) throw new Error('update did not affect exactly one record')
  return result
}

function assert(condition, message) { if (!condition) throw new Error(message) }
function denyEnvironment(code) {
  const error = new Error(code)
  error.code = code
  throw error
}
function checkedEnvironment(event) {
  const runtimeEnv = process.env.TCB_ENV
  const configuredEnv = process.env.BM_TX_PROBE_ALLOWED_ENV_ID
  if (runtimeEnv === undefined) denyEnvironment('TCB_ENV_MISSING')
  if (runtimeEnv.trim() === '') denyEnvironment('TCB_ENV_EMPTY')
  if (runtimeEnv !== ONLY_ALLOWED_TEST_ENV) denyEnvironment('TCB_ENV_MISMATCH')
  if (configuredEnv === undefined || configuredEnv.trim() === '') denyEnvironment('ENV_CONFIG_MISSING')
  if (configuredEnv !== ONLY_ALLOWED_TEST_ENV) denyEnvironment('ENV_CONFIG_MISMATCH')
  const deniedEnv = process.env.BM_TX_PROBE_DENY_ENV_ID
  if (typeof deniedEnv === 'string' && deniedEnv.trim() !== '' && runtimeEnv === deniedEnv) {
    denyEnvironment('ENV_DENIED')
  }
  if (!event || typeof event !== 'object') denyEnvironment('REQUEST_ENV_INVALID')
  if ((event.expectedEnvId !== undefined && event.expectedEnvId !== ONLY_ALLOWED_TEST_ENV) ||
      (event.envId !== undefined && event.envId !== ONLY_ALLOWED_TEST_ENV)) denyEnvironment('REQUEST_ENV_MISMATCH')
  // CloudBase documents TCB_ENV as the function runtime environment. The SDK
  // context is checked separately after an explicit, fixed-environment init.
  try { cloud.init({ env: ONLY_ALLOWED_TEST_ENV }) } catch (error) { denyEnvironment('SDK_INIT_ERROR') }
  let context
  try { context = cloud.getWXContext() } catch (error) { denyEnvironment('SDK_CONTEXT_ERROR') }
  if (!context || !context.ENV) denyEnvironment('SDK_ENV_MISSING')
  if (context.ENV !== ONLY_ALLOWED_TEST_ENV) denyEnvironment('SDK_ENV_MISMATCH')
  return context
}

function preflight(event, context) {
  const runId = event && event.runId
  const scenario = event && event.scenario
  if (!event || event.expectedEnvId !== ONLY_ALLOWED_TEST_ENV ||
      event.confirmWrite !== WRITE_CONFIRMATION || process.env.BM_TX_PROBE_ENABLE_WRITE !== 'yes' ||
      event.collection !== COLLECTION || !/^txprobe_[a-z0-9]{8,24}$/.test(runId || '') ||
      !SCENARIOS.has(scenario)) throw new Error('probe preflight denied; no database write attempted')
  return { runId, scenario, actualEnv: context.ENV }
}

function ids(runId, scenario) {
  const prefix = `${runId}_${scenario}_`
  return { prefix, seat: suffix => `${prefix}seat_${suffix}`, log: suffix => `${prefix}log_${suffix}` }
}

async function seed(db, id, state = {}) {
  const ref = db.collection(COLLECTION).doc(id)
  await create(ref, { kind: 'seat', namespace: 'moderator-v1-2-probe', active: false, version: 0, ...state })
}

async function apply(db, seatId, logId, mode, options = {}) {
  const result = await db.runTransaction(async tx => {
    if (options.onAttempt) options.onAttempt()
    const seats = tx.collection(COLLECTION)
    const logs = tx.collection(COLLECTION)
    const logRef = logs.doc(logId)
    const oldLog = await read(logRef)
    if (oldLog) {
      assert(oldLog.mode === mode && oldLog.seatId === seatId, 'request ID reused with different operation')
      return { duplicate: true, version: oldLog.afterVersion }
    }
    const seatRef = seats.doc(seatId)
    const before = await read(seatRef)
    assert(before && before.kind === 'seat' && before.namespace === 'moderator-v1-2-probe', 'seat missing or outside probe scope')
    if (mode === 'appoint') assert(before.active === false, 'seat already active')
    if (mode === 'revoke') assert(before.active === true, 'seat already inactive')
    const next = { active: mode === 'appoint', version: before.version + 1, lastOperationId: logId }
    if (options.afterRead) await options.afterRead()
    await update(seatRef, next)
    if (options.failAfterSeat) throw new Error('intentional failure after seat update')
    await create(logRef, { kind: 'log', namespace: 'moderator-v1-2-probe', seatId, mode,
      beforeVersion: before.version, afterVersion: next.version })
    return { duplicate: false, version: next.version }
  })
  return checked(result, 'transaction')
}

function settled(promises) { return Promise.allSettled(promises) }
function successes(results) { return results.filter(item => item.status === 'fulfilled').length }

async function runScenario(db, runId, scenario) {
  const key = ids(runId, scenario)
  const doc = id => db.collection(COLLECTION).doc(id)
  let outcomes
  let final
  if (scenario === 'doubleAppoint') {
    const seatId = key.seat('A')
    const attempt = suffix => db.runTransaction(async tx => {
      await create(tx.collection(COLLECTION).doc(seatId), { kind: 'seat', namespace: 'moderator-v1-2-probe', active: true, version: 1 })
      await create(tx.collection(COLLECTION).doc(key.log(suffix)), { kind: 'log', namespace: 'moderator-v1-2-probe', seatId, mode: 'appoint' })
    })
    outcomes = await settled([attempt('first'), attempt('second')])
    final = await read(doc(seatId))
    const logs = await Promise.all([read(doc(key.log('first'))), read(doc(key.log('second')))])
    assert(successes(outcomes) === 1 && final && final.active === true && logs.filter(Boolean).length === 1,
      'concurrent create did not produce exactly one seat and one log')
  } else if (scenario === 'appointRevokeRace') {
    const seatId = key.seat('A')
    await seed(db, seatId)
    outcomes = await settled([apply(db, seatId, key.log('appoint'), 'appoint'), apply(db, seatId, key.log('revoke'), 'revoke')])
    final = await read(doc(seatId))
    const logs = await Promise.all([read(doc(key.log('appoint'))), read(doc(key.log('revoke')))])
    assert(final && final.version === logs.filter(Boolean).length &&
      (final.version === 1 ? final.active === true : final.version === 2 && final.active === false),
    'appoint/revoke result is inconsistent with committed logs')
  } else if (scenario === 'duplicateRequest' || scenario === 'timeoutRetry') {
    const seatId = key.seat('A')
    await seed(db, seatId)
    const first = await apply(db, seatId, key.log('same-request'), 'appoint')
    // timeoutRetry deliberately discards first response; it does not create a real network timeout.
    const second = await apply(db, seatId, key.log('same-request'), 'appoint')
    final = await read(doc(seatId))
    assert(first.duplicate === false && second.duplicate === true && final.version === 1,
      'same request was applied more than once')
    outcomes = [{ status: 'fulfilled' }, { status: 'fulfilled' }]
  } else if (scenario === 'auditFailure' || scenario === 'midFailure') {
    const seatId = key.seat('A')
    await seed(db, seatId)
    if (scenario === 'auditFailure') await create(doc(key.log('duplicate')), { kind: 'log', namespace: 'moderator-v1-2-probe', seatId: 'reserved' })
    const attempt = scenario === 'auditFailure'
      ? db.runTransaction(async tx => {
        await update(tx.collection(COLLECTION).doc(seatId), { active: true, version: 1 })
        await create(tx.collection(COLLECTION).doc(key.log('duplicate')), { kind: 'log', namespace: 'moderator-v1-2-probe' })
      })
      : apply(db, seatId, key.log('failure'), 'appoint', { failAfterSeat: true })
    outcomes = await settled([attempt])
    final = await read(doc(seatId))
    assert(successes(outcomes) === 0 && final.active === false && final.version === 0,
      'failed transaction left an active seat')
  } else if (scenario === 'conflictRetry') {
    const seatId = key.seat('A')
    await seed(db, seatId, { active: true })
    let release
    const gate = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('conflict barrier timed out')), 5000)
      release = () => { clearTimeout(timer); resolve() }
    })
    let readers = 0
    const afterRead = () => { if (++readers === 2) release(); return gate }
    let firstReadA = true
    let firstReadB = true
    let attemptsA = 0
    let attemptsB = 0
    outcomes = await settled([
      apply(db, seatId, key.log('first'), 'revoke', { onAttempt: () => { attemptsA++ }, afterRead: () => firstReadA ? (firstReadA = false, afterRead()) : null }),
      apply(db, seatId, key.log('second'), 'revoke', { onAttempt: () => { attemptsB++ }, afterRead: () => firstReadB ? (firstReadB = false, afterRead()) : null })
    ])
    final = await read(doc(seatId))
    assert(final && final.active === false && final.version === 1 && successes(outcomes) === 1 &&
      attemptsA + attemptsB > 2, 'conflict retry was not observed or changed the seat more than once')
    final = { ...final, transactionAttempts: { first: attemptsA, second: attemptsB } }
  } else if (scenario === 'schoolIsolation') {
    const a = key.seat('A'); const b = key.seat('B')
    await Promise.all([seed(db, a), seed(db, b)])
    outcomes = await settled([apply(db, a, key.log('A'), 'appoint'), apply(db, b, key.log('B'), 'appoint')])
    final = { A: await read(doc(a)), B: await read(doc(b)) }
    assert(successes(outcomes) === 2 && final.A.active && final.B.active && final.A.version === 1 && final.B.version === 1,
      'independent school seats interfered')
  }
  return { scenario, passed: true, outcomes: outcomes.map(item => item.status === 'fulfilled' ? 'committed' : 'rejected'),
    final: final && (final.A ? { A: { active: final.A.active, version: final.A.version }, B: { active: final.B.active, version: final.B.version } }
      : { active: final.active, version: final.version, transactionAttempts: final.transactionAttempts || null }), recordPrefix: key.prefix }
}

exports.main = async (event = {}) => {
  const context = checkedEnvironment(event)
  if (READ_ONLY_DEPLOYMENT && event.action === 'run') {
    throw new Error('probe read-only deployment denied; no database initialized')
  }
  const base = { sdkVersion: sdkVersion(), nodeVersion: process.version, cloudEnv: context.ENV || null,
    allowedEnvConfigured: Boolean(process.env.BM_TX_PROBE_ALLOWED_ENV_ID), collection: COLLECTION,
    supportedScenarios: Array.from(SCENARIOS) }
  if (event.action !== 'run') return { ...base, writeEnabled: false, message: 'inspection only; no database operation' }
  const { runId, scenario } = preflight(event, context)
  const db = cloud.database({ env: ONLY_ALLOWED_TEST_ENV })
  // A precreated sentinel proves that this is the intended test collection.
  const sentinel = await read(db.collection(COLLECTION).doc(SENTINEL_ID))
  assert(sentinel && sentinel.kind === 'probe-sentinel' &&
    sentinel.namespace === 'moderator-v1-2-probe' && sentinel.envId === context.ENV,
  'test collection sentinel missing or environment mismatch; no write attempted')
  const result = await runScenario(db, runId, scenario)
  return { ...base, runId, ...result }
}
