/**
 * Three pages, chosen by the address: the original lesson, the drawing page and
 * a published comparison. Every result on them is a fresh answer from Testnet.
 */
import { Keypair, rpc } from '@stellar/stellar-sdk';
import deployment from '../../deployment.json' with { type: 'json' };
import { ChainError, checkOnChain, readContract, readRecord } from '../core/chain.js';
import { TESTNET } from '../core/config.js';
import { isComparisonId, type Orders } from '../core/model.js';
import { fundWithFriendbot, publishComparison } from '../core/publish.js';
import { bench, turnSoon } from './bench.js';
import { h } from './dom.js';
import { editor, saveDraft } from './editor.js';

const server = new rpc.Server(TESTNET.rpcUrl);
const view = document.querySelector('main')!;

/** Raised on every navigation and request, so that a late answer is dropped. */
let generation = 0;
/** The publishing transaction of each comparison published in this visit. */
const publishedBy = new Map<string, string>();
/** A throwaway Testnet account, held in memory only. */
let account: Promise<Keypair> | undefined;

function throwawayAccount(): Promise<Keypair> {
  account ??= (async () => {
    const keypair = Keypair.random();
    await fundWithFriendbot(keypair.publicKey());
    return keypair;
  })();
  // A failed funding is retried on the next attempt.
  account.catch(() => (account = undefined));
  return account;
}

const explorer = (kind: 'contract' | 'tx', id: string, text: string) =>
  h(
    'a',
    { href: `${TESTNET.explorerUrl}/${kind}/${id}`, target: '_blank', rel: 'noreferrer' },
    text,
  );

const short = (text: string) => `${text.slice(0, 8)}…${text.slice(-8)}`;

/** Where the page says what it is doing, and what went wrong. */
function status() {
  const element = h('p', { class: 'status', role: 'status', 'data-state': 'idle' });
  const set = (state: 'idle' | 'busy' | 'done' | 'failed', text: string) => {
    element.dataset.state = state;
    element.textContent = text;
  };
  return { element, set };
}

function explain(error: unknown): string {
  if (error instanceof ChainError) return error.message;
  return error instanceof Error ? error.message : String(error);
}

function evidence(...rows: [string, Node | string][]) {
  return h(
    'dl',
    { class: 'evidence', 'data-testid': 'evidence' },
    ...rows.flatMap(([term, value]) => [h('dt', {}, term), h('dd', {}, value)]),
  );
}

const contractRow = (): [string, Node] => [
  'Contract',
  explorer('contract', deployment.contractId, deployment.contractId),
];

function lessonPage() {
  const line = status();
  const result = h('div', { class: 'result' });
  const retry = h('button', { type: 'button', class: 'retry', hidden: true }, 'Read again');

  async function read(showBacks: boolean) {
    const mine = ++generation;
    retry.hidden = true;
    line.set('busy', 'Reading the original edition from Testnet…');
    if (showBacks) view.querySelector<HTMLButtonElement>('button.flip')!.disabled = true;
    try {
      const { original, readLedger } = await readContract(server, deployment);
      if (mine !== generation) return;
      const shown = bench(original, () => void read(true));
      result.replaceChildren(
        shown.element,
        evidence(
          contractRow(),
          ['Read at ledger', String(readLedger)],
          [
            'Created by',
            explorer('tx', deployment.createTx, `transaction ${short(deployment.createTx)}`),
          ],
          ['Code (SHA-256)', deployment.wasmHash],
        ),
      );
      line.set('done', `Read live from Testnet at ledger ${readLedger}.`);
      if (showBacks) turnSoon(shown);
    } catch (error) {
      if (mine !== generation) return;
      result.replaceChildren();
      retry.hidden = false;
      line.set('failed', `Cannot verify the original edition. ${explain(error)}`);
    }
  }

  retry.addEventListener('click', () => void read(false));
  view.replaceChildren(
    h(
      'div',
      { class: 'intro' },
      h('h2', {}, 'Two samplers, one front'),
      h(
        'p',
        {},
        'A and B were sewn with the same three stitches in a different order. Guess which one sends ' +
          'thread slantwise across the back, then flip both.',
      ),
    ),
    line.element,
    retry,
    result,
  );
  void read(false);
}

function makePage() {
  const line = status();
  const result = h('div', { class: 'result' });
  const check = h('button', { type: 'button', class: 'primary' }, 'Check on chain');
  const publish = h('button', { type: 'button' }, 'Publish on Testnet');
  let busy = false;

  const arrange = (draft: Orders) => {
    check.disabled = publish.disabled = busy || !draft.a.length || !draft.b.length;
  };
  const boards = editor((draft) => {
    // A result describes the stitches it was asked about, not the new ones.
    generation += 1;
    busy = false;
    result.replaceChildren();
    line.set('idle', '');
    arrange(draft);
  });

  async function run(work: (orders: Orders, current: () => boolean) => Promise<void>) {
    const mine = ++generation;
    const current = () => mine === generation;
    busy = true;
    arrange(boards.draft());
    result.replaceChildren();
    try {
      await work(boards.draft(), current);
    } catch (error) {
      if (current()) line.set('failed', `No result. ${explain(error)}`);
    }
    if (current()) {
      busy = false;
      arrange(boards.draft());
    }
  }

  check.addEventListener('click', () =>
    run(async (orders, current) => {
      line.set('busy', 'Asking the contract to compare the two samplers…');
      const { comparison, readLedger } = await checkOnChain(server, deployment, orders);
      if (!current()) return;
      const shown = bench(comparison);
      result.replaceChildren(
        shown.element,
        evidence(
          contractRow(),
          ['Answered at ledger', String(readLedger)],
          ['Stored', 'No. This was a free simulation; publish it to give others a link.'],
        ),
      );
      line.set('done', 'The contract compared your samplers.');
      result.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }),
  );

  publish.addEventListener('click', () =>
    run(async (orders, current) => {
      line.set('busy', 'Funding a throwaway Testnet account…');
      const keypair = await throwawayAccount();
      if (!current()) return;
      line.set('busy', 'Publishing. Testnet takes a few seconds…');
      const { id, txHash } = await publishComparison(
        server,
        keypair,
        deployment.contractId,
        orders,
      );
      publishedBy.set(id, txHash);
      if (current()) location.hash = `#/d/${id}`;
    }),
  );

  view.replaceChildren(
    h(
      'div',
      { class: 'intro' },
      h('h2', {}, 'Sew your own'),
      h(
        'p',
        {},
        'Pick a hole for the needle to come up, then one where it goes down. Give both samplers the ' +
          'same front in a different order, and see whose back slants. The contract does the comparing.',
      ),
    ),
    boards.element,
    h('div', { class: 'actions' }, check, publish),
    line.element,
    result,
  );
  arrange(boards.draft());
}

function openForm(current = '') {
  const input = h('input', {
    id: 'open-id',
    name: 'id',
    value: current,
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: '64 characters',
  });
  const note = h('span', { class: 'form-note', role: 'alert' });
  return h(
    'form',
    {
      class: 'open',
      submit: (event: Event) => {
        event.preventDefault();
        const id = input.value.trim().toLowerCase();
        if (isComparisonId(id)) location.hash = `#/d/${id}`;
        else note.textContent = 'A comparison ID is 64 letters and digits, 0–9 and a–f.';
      },
    },
    h('label', { for: 'open-id' }, 'Open a published comparison by its ID'),
    input,
    h('button', { type: 'submit' }, 'Open'),
    note,
  );
}

function publishedPage(id: string) {
  const line = status();
  const result = h('div', { class: 'result' });

  async function read() {
    const mine = ++generation;
    result.replaceChildren();
    line.set('busy', 'Reading this comparison from the ledger…');
    try {
      const { record, readLedger } = await readRecord(server, deployment, id);
      if (mine !== generation) return;
      const shown = bench(record.comparison);
      const link = `${location.origin}${location.pathname}#/d/${id}`;
      const transaction = publishedBy.get(id);
      const copy = h('button', { type: 'button' }, 'Copy link');
      copy.addEventListener('click', () => {
        navigator.clipboard.writeText(link).then(
          () => (copy.textContent = 'Copied'),
          () => (copy.textContent = 'Copy it from the address bar'),
        );
      });
      const remix = h('button', { type: 'button' }, 'Change these stitches');
      remix.addEventListener('click', () => {
        const { a, b } = record.comparison;
        saveDraft({ a, b });
        location.hash = '#/make';
      });
      const print = h('button', { type: 'button', click: () => window.print() }, 'Print handout');
      result.replaceChildren(
        h('div', { class: 'actions' }, copy, print, remix),
        shown.element,
        evidence(
          contractRow(),
          ['Comparison ID', id],
          [
            'First published',
            `ledger ${record.ledger}, ${new Date(record.timestamp * 1000).toUTCString()}`,
          ],
          ['Read at ledger', String(readLedger)],
          ...(transaction
            ? [
                [
                  'Your transaction',
                  explorer('tx', transaction, `transaction ${short(transaction)}`),
                ] as [string, Node],
              ]
            : []),
          ['Check it yourself', h('code', {}, `npm run verify -- ${id}`)],
        ),
      );
      line.set('done', `Read live from Testnet at ledger ${readLedger}.`);
    } catch (error) {
      if (mine !== generation) return;
      line.set('failed', `Cannot verify this comparison. ${explain(error)}`);
    }
  }

  view.replaceChildren(
    h(
      'div',
      { class: 'intro' },
      h('h2', {}, 'A published comparison'),
      h(
        'p',
        {},
        'Read from the contract’s storage just now. The ID is the SHA-256 of the two sewing orders, ' +
          'and only the contract can write a result under it.',
      ),
    ),
    openForm(id),
    line.element,
    result,
  );
  void read();
}

function route() {
  generation += 1;
  const path = location.hash.replace(/^#\/?/, '');
  const [page, id = ''] = path.split('/');
  for (const link of document.querySelectorAll('nav a')) {
    const here = link.getAttribute('data-page') === (page || 'lesson');
    link.toggleAttribute('aria-current', here);
  }
  if (page === 'make') makePage();
  else if (page === 'd' && isComparisonId(id)) publishedPage(id);
  else if (page === 'd') {
    view.replaceChildren(
      h('div', { class: 'intro' }, h('h2', {}, 'A published comparison')),
      openForm(id),
    );
  } else lessonPage();
}

addEventListener('hashchange', route);
route();
