const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const fs = require('node:fs')
const path = require('node:path')

const TEST_ENV = 'cloudbase-5gz26l7717d976f6'
const COLLECTION = 'moderator_tx_probe'
const probeDirectory = path.join(__dirname, '../tools/moderator-v1-2-transaction-probe')
let env = TEST_ENV
let reads = 0
let writes = 0
let databaseInitializations = 0
let sdkInitializations = []
let collections = []
let sentinel = null
const cloud = {
  DYNAMIC_CURRENT_ENV: Symbol('current'), init(config) { sdkInitializations.push(config) },
  database(config) {
    databaseInitializations++
    assert.deepEqual(config, { env: TEST_ENV })
    return { collection(name) {
      collections.push(name)
      return { doc(id) { return {
        get: async () => { reads++; return { data: id === 'txprobe_guard_sentinel' ? sentinel : null } },
        create: async () => { writes++; throw Error('unexpected write') },
        update: async () => { writes++; throw Error('unexpected write') }
      } } }
    } }
  },
  getWXContext: () => ({ ENV: env })
}
const original = Module._load
Module._load = function (request, parent, isMain) {
  if (request === 'wx-server-sdk') return cloud
  return original.call(this, request, parent, isMain)
}
let probe
try { probe = require('../tools/moderator-v1-2-transaction-probe/index.js') } finally { Module._load = original }

const validEvent = () => ({ action: 'run', scenario: 'doubleAppoint', runId: 'txprobe_abcdefgh',
  expectedEnvId: TEST_ENV, collection: COLLECTION, confirmWrite: 'WRITE_TEST_PROBE_ONLY' })

async function withGuardConfig(options, callback) {
  const previous = {
    allowed: process.env.BM_TX_PROBE_ALLOWED_ENV_ID,
    enabled: process.env.BM_TX_PROBE_ENABLE_WRITE,
    denied: process.env.BM_TX_PROBE_DENY_ENV_ID,
    runtime: process.env.TCB_ENV,
    env
  }
  try {
    env = options.env === undefined ? TEST_ENV : options.env
    if (options.runtime === null) delete process.env.TCB_ENV
    else process.env.TCB_ENV = options.runtime === undefined ? TEST_ENV : options.runtime
    if (options.allowed === null) delete process.env.BM_TX_PROBE_ALLOWED_ENV_ID
    else process.env.BM_TX_PROBE_ALLOWED_ENV_ID = options.allowed === undefined ? TEST_ENV : options.allowed
    if (options.enabled === null) delete process.env.BM_TX_PROBE_ENABLE_WRITE
    else process.env.BM_TX_PROBE_ENABLE_WRITE = options.enabled === undefined ? 'yes' : options.enabled
    if (options.denied === undefined || options.denied === null) delete process.env.BM_TX_PROBE_DENY_ENV_ID
    else process.env.BM_TX_PROBE_DENY_ENV_ID = options.denied
    reads = 0; writes = 0; databaseInitializations = 0; sdkInitializations = []; collections = []; sentinel = null
    await callback()
  } finally {
    env = previous.env
    for (const [name, value] of Object.entries({
      BM_TX_PROBE_ALLOWED_ENV_ID: previous.allowed,
      BM_TX_PROBE_ENABLE_WRITE: previous.enabled,
      BM_TX_PROBE_DENY_ENV_ID: previous.denied,
      TCB_ENV: previous.runtime
    })) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

async function assertDenied(event, expectedCode) {
  await assert.rejects(probe.main(event), error => {
    if (expectedCode) {
      assert.equal(error.message, expectedCode)
      assert.equal(error.code, expectedCode)
    }
    assert.doesNotMatch(error.message, /cloudbase-|another-env|SECRET|TOKEN/i)
    return true
  })
  assert.equal(reads, 0)
  assert.equal(writes, 0)
  assert.equal(databaseInitializations, 0)
  assert.deepEqual(collections, [])
}

test('default inspection checks the environment and performs no database operation', async () => {
  await withGuardConfig({}, async () => {
    for (const event of [{}, { ...validEvent(), action: 'cleanup' }, { ...validEvent(), action: 'delete' }]) {
      const result = await probe.main(event)
      assert.equal(result.writeEnabled, false)
    }
    assert.equal(reads, 0)
    assert.equal(writes, 0)
    assert.equal(databaseInitializations, 0)
    assert.deepEqual(collections, [])
    assert.deepEqual(sdkInitializations, [{ env: TEST_ENV }, { env: TEST_ENV }, { env: TEST_ENV }])
  })
})

test('confirmed test environment still rejects action run before database initialization', async () => {
  await withGuardConfig({}, async () => {
    await assertDenied(validEvent())
    assert.deepEqual(sdkInitializations, [{ env: TEST_ENV }])
  })
})

test('any other or empty runtime environment is denied before SDK and database initialization', async () => {
  for (const [candidate, code] of [['another-test-env', 'TCB_ENV_MISMATCH'], ['', 'TCB_ENV_EMPTY'], ['   ', 'TCB_ENV_EMPTY']]) {
    await withGuardConfig({ runtime: candidate, allowed: candidate }, async () => {
      await assertDenied({ ...validEvent(), expectedEnvId: candidate }, code)
      assert.deepEqual(sdkInitializations, [])
    })
  }
})

test('unknown trusted environment and forged event.envId are denied', async () => {
  await withGuardConfig({ runtime: null }, async () => {
    await assertDenied({ ...validEvent(), envId: TEST_ENV }, 'TCB_ENV_MISSING')
    assert.deepEqual(sdkInitializations, [])
  })
  await withGuardConfig({}, async () => {
    await assertDenied({ ...validEvent(), envId: 'another-env' }, 'REQUEST_ENV_MISMATCH')
    assert.deepEqual(sdkInitializations, [])
  })
  await withGuardConfig({ env: '' }, async () => {
    await assertDenied({ ...validEvent(), envId: TEST_ENV }, 'SDK_ENV_MISSING')
    assert.deepEqual(sdkInitializations, [{ env: TEST_ENV }])
  })
})

test('missing or mismatched environment configuration and request are denied', async () => {
  for (const [allowed, code] of [[null, 'ENV_CONFIG_MISSING'], ['', 'ENV_CONFIG_MISSING'], ['   ', 'ENV_CONFIG_MISSING'], ['another-test-env', 'ENV_CONFIG_MISMATCH']]) {
    await withGuardConfig({ allowed }, async () => { await assertDenied(validEvent(), code) })
  }
  await withGuardConfig({}, async () => { await assertDenied({ ...validEvent(), expectedEnvId: '' }, 'REQUEST_ENV_MISMATCH') })
})

test('default inspection also rejects wrong, empty and missing runtime environment', async () => {
  for (const runtime of ['another-env', '', '   ', null]) {
    await withGuardConfig({ runtime }, async () => {
      await assertDenied({}, runtime === null ? 'TCB_ENV_MISSING' : runtime.trim() === '' ? 'TCB_ENV_EMPTY' : 'TCB_ENV_MISMATCH')
      assert.deepEqual(sdkInitializations, [])
    })
  }
})

test('absent deny variable never turns a missing runtime into a false match', async () => {
  await withGuardConfig({ runtime: null, denied: null }, async () => {
    await assertDenied({}, 'TCB_ENV_MISSING')
    assert.deepEqual(sdkInitializations, [])
  })
  await withGuardConfig({ denied: null }, async () => {
    const result = await probe.main({})
    assert.equal(result.writeEnabled, false)
    assert.equal(databaseInitializations, 0)
    assert.equal(reads, 0)
    assert.equal(writes, 0)
  })
})

test('explicit deny environment and SDK mismatch are classified without exposing values', async () => {
  await withGuardConfig({ denied: TEST_ENV }, async () => {
    await assertDenied({}, 'ENV_DENIED')
    assert.deepEqual(sdkInitializations, [])
  })
  await withGuardConfig({ env: 'another-env' }, async () => {
    await assertDenied({}, 'SDK_ENV_MISMATCH')
    assert.deepEqual(sdkInitializations, [{ env: TEST_ENV }])
  })
})

test('both write confirmations remain mandatory', async () => {
  await withGuardConfig({ enabled: null }, async () => { await assertDenied(validEvent()) })
  await withGuardConfig({}, async () => { await assertDenied({ ...validEvent(), confirmWrite: '' }) })
})

test('only the dedicated collection and valid unique run ID are allowed', async () => {
  await withGuardConfig({}, async () => {
    await assertDenied({ ...validEvent(), collection: 'admin_roles' })
    await assertDenied({ ...validEvent(), runId: 'admin_roles_abcdefgh' })
    await assertDenied({ ...validEvent(), scenario: 'cleanup' })
  })
})

test('all confirmations and a valid sentinel still cannot enable writes in this deployment', async () => {
  await withGuardConfig({}, async () => {
    await assertDenied(validEvent())
    sentinel = { kind: 'probe-sentinel', namespace: 'moderator-v1-2-probe', envId: 'another-env' }
    await assertDenied(validEvent())
    sentinel.envId = TEST_ENV
    await assertDenied(validEvent())
  })
})

test('isolated deployment config pins one function, environment, runtime and SDK with writes disabled', () => {
  const config = JSON.parse(fs.readFileSync(path.join(probeDirectory, 'cloudbaserc.json')))
  const manifest = JSON.parse(fs.readFileSync(path.join(probeDirectory, 'package.json')))
  const lock = JSON.parse(fs.readFileSync(path.join(probeDirectory, 'package-lock.json')))
  assert.equal(config.envId, TEST_ENV)
  assert.equal(config.functions.length, 1)
  assert.equal(config.functions[0].name, 'moderatorV12TxProbe')
  assert.equal(config.functions[0].dir, '.')
  assert.equal(config.functions[0].handler, 'index.main')
  assert.equal(config.functions[0].runtime, 'Nodejs18.15')
  assert.deepEqual(config.functions[0].triggers, [])
  assert.equal(config.functions[0].envVariables.BM_TX_PROBE_ALLOWED_ENV_ID, TEST_ENV)
  assert.equal(config.functions[0].envVariables.BM_TX_PROBE_ENABLE_WRITE, 'no')
  assert.equal(manifest.name, config.functions[0].name)
  assert.equal(manifest.dependencies['wx-server-sdk'], '4.0.2')
  assert.equal(lock.packages['node_modules/wx-server-sdk'].version, '4.0.2')
  assert.equal(lock.packages[''].dependencies['wx-server-sdk'], '4.0.2')
})
