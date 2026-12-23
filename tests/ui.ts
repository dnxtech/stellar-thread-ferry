/**
 * The app in a real browser, against a stand-in Testnet that answers with real
 * XDR, so that every failure can be forced.
 */
import { Networks, scValToNative, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import deployment from '../deployment.json' with { type: 'json' };
import { TESTNET } from '../src/core/config.js';
import { CROSS_ROW, ORIGINAL } from '../src/core/examples.js';
import { comparisonId, type Segment } from '../src/core/model.js';
import { recheck } from '../src/core/recheck.js';
import { startApp, type App } from './browser.js';
import { answer, simulated, type Scenario } from './fixtures.js';

let app: App;
let scenario: Scenario = {};
/** Held responses, so that a test can make one arrive late. */
let gate: Promise<void> | undefined;
let reads = 0;

/** Compares whatever stitches the page actually sent, as the contract would. */
function simulate(transaction: string) {
  const sent = TransactionBuilder.fromXDR(transaction, Networks.TESTNET) as Transaction;
  const operation = sent.operations[0];
  assert.ok(operation.type === 'invokeHostFunction');
  assert.ok(operation.func.type === 'hostFunctionTypeInvokeContract');
  const [a, b] = operation.func.invokeContract.args;
  return simulated(recheck({ a: scValToNative(a) as Segment[], b: scValToNative(b) as Segment[] }));
}

before(async () => {
  app = await startApp(4316);
  await app.page.route(`${TESTNET.rpcUrl}/**`, async (route) => {
    await gate;
    if (scenario.down) return route.abort('connectionrefused');
    const request = route.request().postDataJSON() as {
      id: number;
      method: string;
      params: { transaction?: string };
    };
    if (request.method === 'getLedgerEntries') reads += 1;
    const result =
      request.method === 'simulateTransaction'
        ? simulate(request.params.transaction!)
        : answer({ deployment, ...scenario }, request.method, request.params);
    await route.fulfill({ json: { jsonrpc: '2.0', id: request.id, result } });
  });
  await app.page.route(`${TESTNET.friendbotUrl}/**`, (route) => route.fulfill({ status: 500 }));
});
after(() => app.close());
beforeEach(async () => {
  scenario = {};
  gate = undefined;
  await app.page.goto(app.url);
  await app.page.evaluate(() => localStorage.clear());
});

const open = async (hash: string) => {
  await app.page.goto(`${app.url}${hash}`);
  await app.page.reload();
};
const status = () => app.page.locator('main .status');
const says = (text: string) => status().filter({ hasText: text }).waitFor();
const button = (name: string) => app.page.getByRole('button', { name, exact: true });
const hoops = () => app.page.locator('.bench svg.hoop');
const backVerdict = () => app.page.getByTestId('back-verdict');

test('the lesson shows matching fronts from the chain, and backs only after flipping', async () => {
  const { page } = app;
  await says('Read live from Testnet');
  assert.match(await page.getByTestId('front-verdict').innerText(), /Same front\..* 3 stitched/);
  assert.equal(await backVerdict().isVisible(), false);
  assert.equal(await page.getByText('(3,2) → (0,0)', { exact: true }).isVisible(), false);
  assert.deepEqual(await page.locator('.sewn b').allInnerTexts(), ['P Q R', 'R P Q']);

  const before = reads;
  await button('Flip both').press('Enter');
  await backVerdict().waitFor();
  assert.ok(reads > before, 'flipping reads the chain again');
  assert.match(await backVerdict().innerText(), /A: 0 diagonal crossings/);
  assert.match(
    await backVerdict().innerText(),
    /B: 1 diagonal crossing \(R → P, \(3,2\) → \(0,0\)\)/,
  );
  assert.equal(await page.locator('.crossing.diagonal').count(), 1);

  const evidence = page.getByTestId('evidence');
  assert.match(await evidence.innerText(), new RegExp(deployment.contractId));
  assert.equal(
    await evidence.getByRole('link', { name: /transaction/ }).getAttribute('href'),
    `${TESTNET.explorerUrl}/tx/${deployment.createTx}`,
  );
  assert.deepEqual(app.errors, []);
});

test('the lesson shows whatever the contract stores, not a built-in answer', async () => {
  scenario = { original: recheck(CROSS_ROW) };
  await open('');
  await says('Read live from Testnet');
  assert.match(await app.page.getByTestId('front-verdict').innerText(), /6 stitched threads/);
});

test('a failed flip clears the answer already on screen', async () => {
  await says('Read live from Testnet');
  scenario = { down: true };
  await button('Flip both').click();
  await says('Cannot verify the original edition');
  assert.equal(await hoops().count(), 0);
  assert.equal(await app.page.getByTestId('evidence').count(), 0);

  scenario = {};
  await button('Read again').click();
  await says('Read live from Testnet');
  assert.equal(await hoops().count(), 4);
});

const failures: [string, Scenario, RegExp][] = [
  ['another network', { passphrase: 'Another network' }, /not on Stellar Testnet/],
  ['a missing contract', { missing: true }, /may have been reset/],
  ['other code', { codeHash: 'cd'.repeat(32) }, /different code/],
  ['lapsed storage', { liveUntil: 1 }, /lapsed/],
];

for (const [name, failure, message] of failures) {
  test(`${name} shows no result`, async () => {
    scenario = failure;
    await open('');
    await says('Cannot verify');
    assert.match(await status().innerText(), message);
    assert.equal(await hoops().count(), 0);
  });
}

test('an answer that arrives after leaving the page is dropped', async () => {
  await says('Read live from Testnet');
  let release = () => {};
  gate = new Promise((resolve) => (release = resolve));
  await button('Flip both').click();
  await app.page.getByRole('link', { name: 'Sew your own' }).click();
  release();
  await app.page.waitForLoadState('networkidle');
  assert.equal(await hoops().count(), 0);
  assert.equal(await app.page.getByRole('heading', { name: 'Sew your own' }).count(), 1);
});

test('stitches drawn by keyboard are compared, and an edit clears the result', async () => {
  const { page } = app;
  await open('#/make');
  assert.equal(await button('Check on chain').isDisabled(), true);

  // Needle up at (0,0), down at (1,1), on board A.
  await page.getByRole('button', { name: 'Sampler A, hole 0,0', exact: true }).focus();
  for (const key of ['Enter', 'ArrowRight', 'ArrowDown', 'Enter']) await page.keyboard.press(key);
  // A second stitch from (3,0) to (2,1).
  await page.getByRole('button', { name: 'Sampler A, hole 3,0', exact: true }).click();
  await page.getByRole('button', { name: 'Sampler A, hole 2,1', exact: true }).click();
  await button('Start B from A').click();
  await button('Sew later: stitch 1 of sampler B').click();
  await button('Reverse stitch 1 of sampler B').click();

  await button('Check on chain').click();
  await says('The contract compared your samplers');
  assert.match(await page.getByTestId('front-verdict').innerText(), /Same front/);
  await button('Flip both').click();
  await backVerdict().waitFor();

  await button('Remove stitch 2 of sampler B').click();
  assert.equal(await hoops().count(), 0, 'the earlier result is gone');
  await button('Check on chain').click();
  await says('The contract compared your samplers');
  const verdict = await page.getByTestId('front-verdict').innerText();
  assert.match(verdict, /Different fronts\. Only on A: P \(0,0\) → \(1,1\)/);
  assert.equal(await page.locator('.bench .stitch.odd').count(), 1);

  await page.reload();
  assert.equal(await page.locator('.order[data-order=a] li').count(), 2, 'the drawing is kept');
  assert.deepEqual(app.errors, []);
});

test('the cross-stitch example has two diagonals behind one sampler only', async () => {
  await open('#/make');
  await button('Load the cross-stitch example').click();
  await button('Check on chain').click();
  await says('The contract compared your samplers');
  await button('Flip both').click();
  assert.match(await backVerdict().innerText(), /A: 0 diagonal crossings[^]*B: 2 diagonal/);
});

test('a failed publication says why and shows no result', async () => {
  await open('#/make');
  await button('Load the lesson’s stitches').click();
  await button('Publish on Testnet').click();
  await says('Friendbot could not fund the account');
  assert.equal(await app.page.locator('.bench').count(), 0);
  assert.equal(await button('Publish on Testnet').isEnabled(), true);
});

test('a published comparison opens by ID and can be changed', async () => {
  const { page } = app;
  scenario = { published: [{ filedAs: CROSS_ROW, comparison: recheck(CROSS_ROW) }] };
  const id = comparisonId(CROSS_ROW);
  await open('#/d/');
  await page.getByLabel('Open a published comparison by its ID').fill('nonsense');
  await button('Open').click();
  await page.getByRole('alert').filter({ hasText: '64 letters' }).waitFor();
  await page.getByLabel('Open a published comparison by its ID').fill(id);
  await button('Open').click();
  await says('Read live from Testnet');
  assert.match(await page.getByTestId('evidence').innerText(), new RegExp(`ledger 950[^]*`));
  assert.equal(await hoops().count(), 4);

  await button('Change these stitches').click();
  await page.locator('.order[data-order=b]').waitFor();
  assert.equal(await page.locator('.order[data-order=b] li').count(), 6);
});

test('an unknown ID shows no result', async () => {
  await open(`#/d/${comparisonId(ORIGINAL)}`);
  await says('Cannot verify this comparison');
  assert.match(await status().innerText(), /Nothing is published under that ID/);
  assert.equal(await hoops().count(), 0);
});

test('the pages fit a phone screen', async () => {
  const { page } = app;
  await page.setViewportSize({ width: 360, height: 740 });
  for (const hash of ['', '#/make', '#/d/']) {
    await open(hash);
    if (!hash) await says('Read live from Testnet');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.equal(overflow, 0, `no sideways scrolling on ${hash || 'the lesson'}`);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
});
