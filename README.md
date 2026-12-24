**Demo video (1:58, narrated)**

https://github.com/user-attachments/assets/7a423cc4-b3f4-41c8-a8d7-282c6fa7c671

[Download the MP4](docs/demo.mp4?raw=true)

# Thread Ferry

Flip two matching embroidery samplers and see where the thread travelled.

Two pieces of stitching can look exactly alike from the front and still have
different backs, because the back records the order they were sewn in. Thread
Ferry shows that. A Soroban contract on Stellar Testnet compares the two fronts,
derives both backs, and stores the result where anyone can read it again.

![The lesson after flipping: B sends one thread diagonally across the back](docs/flip.png)

## Run it

Needs Node 22.12 or later and an internet connection. No wallet, no account, no
keys.

```bash
npm ci --ignore-scripts && npm start
```

Open <http://127.0.0.1:4306>.

## What it does

- **The lesson.** Samplers A and B hold the same three stitches, sewn P, Q, R and
  R, P, Q. **Flip both** reads the contract again and turns both hoops over. A has
  two short vertical crossings. B has one, plus a diagonal from (3,2) to (0,0).
- **Sew your own.** Draw up to 24 stitches on each sampler on an 8 by 8 grid, or
  copy A into B and change the order or direction of the stitches. **Check on
  chain** runs the contract's comparison as a free simulation. If the fronts
  differ, it says which stitches differ and never calls them the same.
- **Publish.** **Publish on Testnet** makes a throwaway key in the browser, funds
  it from Friendbot and stores the comparison on chain. You get a link that reads
  it back from the ledger, and a printable handout with both sides.
- **A real technique to compare.** **Load the cross-stitch example** sews three
  crosses two ways: a row of half stitches and back (often called the Danish
  method), or one cross at a time (the English method). The fronts match. The
  first back is all vertical; the second has two diagonals.

## Who it is for, and the problem

An embroidery teacher preparing a lesson from a front-only chart, for pupils who
do not have the samplers in their hands to turn over.

The back of a piece is part of the craft. The Embroiderers' Guild of America
describes counted-thread awards where
[judges look at both the front and the back](https://egausa.org/community-spotlight-val-reece-technical-excellence-counted-thread/),
and stitchers discuss
[carrying thread across the back](https://needlework-tips-and-techniques.com/carrying-thread-across-the-back.html),
where it can show through to the front. The order of stitching decides those
crossings: one guide notes that the Danish method
[often leaves neat, vertical stitches on the back](https://cross-stitched.com/blogs/what-is-cross-stitch/cross-stitch-method).

Seeing the back of a stitch plan is not new. The
[Embroidery Stitch Path Planner](https://surfingcoder.com/apps/embroidery-stitch-path-planner/)
already previews the reverse-side path of a pattern, and estimates thread length,
which this project does not. What Thread Ferry adds is a controlled comparison of
two sewing orders: it checks that the two fronts really are the same, puts the two
backs next to each other, and publishes that check so others can read it without
trusting a screenshot.

We have not interviewed teachers or measured any effect on learning, and we claim
no users.

## On Testnet

Network `Test SDF Network ; September 2015`. `npm run deploy` rewrites this table.

<!-- deployment:start -->

| What                                | Testnet reference                                                                                                                                                                 |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contract                            | [`CCKZL2WCX2VC6D2BHXTCR3HOQB7JPGGVHWBEQVUM2RHTOTVOH4MXUTIR`](https://stellar.expert/explorer/testnet/contract/CCKZL2WCX2VC6D2BHXTCR3HOQB7JPGGVHWBEQVUM2RHTOTVOH4MXUTIR)           |
| Code (Wasm SHA-256)                 | `3fb95c6427d96bbabcd154a87c042dd73b172e1431dd752c1e4c7d2d269733a0`                                                                                                                |
| Upload transaction                  | [`af56b34ac6d1dff8ab1fc5124ad9ba065bbde92a251f59d9e9c8deb54f2a40ec`](https://stellar.expert/explorer/testnet/tx/af56b34ac6d1dff8ab1fc5124ad9ba065bbde92a251f59d9e9c8deb54f2a40ec) |
| Creation transaction                | [`fccdb5a7acb77ffc424d20d39d2c0e421cc943f2fcb948eddb5574ae9985302f`](https://stellar.expert/explorer/testnet/tx/fccdb5a7acb77ffc424d20d39d2c0e421cc943f2fcb948eddb5574ae9985302f) |
| Published cross-stitch example (ID) | `762f3b65affb8e04e1f9c372bc0f6396518d9f41aef974f0b88a7678e1ff1591`                                                                                                                |
| Its publishing transaction          | [`068ecd188bb7c890d01dddce8403b572198ef3b8b78dae1d9f557efca68de5c2`](https://stellar.expert/explorer/testnet/tx/068ecd188bb7c890d01dddce8403b572198ef3b8b78dae1d9f557efca68de5c2) |

<!-- deployment:end -->

With the app running, the published example opens at
<http://127.0.0.1:4306/#/d/762f3b65affb8e04e1f9c372bc0f6396518d9f41aef974f0b88a7678e1ff1591>.

## How a result is reached

1. **The contract derives it.** A stitch is a directed line between two holes. The
   two fronts are the same when they hold the same threads, ignoring direction,
   each the same number of times. A crossing runs from where one stitch goes down
   to where the next comes up. There is no way to pass in a verdict.
2. **The original edition is fixed at deployment.** The constructor computes it,
   and no function can change it.
3. **A published comparison is filed under the SHA-256 of its two sewing orders.**
   Publishing the same orders again keeps the first record, so nobody can
   overwrite or falsify it.
4. **The page reads ledger storage** with `getLedgerEntries`. It requires the
   Testnet passphrase, the recorded contract running the recorded code hash, live
   entries, and, for a published comparison, stored stitches that hash to the ID.
   Any failure clears the result and says why. It does not depend on old
   transactions, which the RPC server drops after about a week, or on a protocol
   version.

### Check it without the web page

```bash
npm run verify
```

```bash
npm run verify -- 762f3b65affb8e04e1f9c372bc0f6396518d9f41aef974f0b88a7678e1ff1591
```

Each reads the ledger, derives the result again with separate TypeScript written
from the rules, and reports `AGREES` or `MISMATCH`. With the Stellar CLI (put the
contract ID from the table above, and any funded Testnet account, in place of the
two names):

```bash
stellar contract invoke --id CONTRACT_ID --network testnet --source-account ACCOUNT --send=no -- original
```

## Limits

- Testnet only. It runs on your machine; no hosted copy is offered.
- It is a teaching model: ideal straight threads between holes on a square grid.
  It says nothing about tension, tails, knots, thread used or stitch quality, and
  does not say a diagonal is wrong.
- One strand per sampler, sewn continuously; no ending off and starting again.
- Stitches that cross are drawn flat; which thread lies on top is not modelled.
- The contract compares what it is given, not a photograph of real embroidery.
- A published comparison is kept for 90 days, and publishing it again renews it
  once fewer than 60 remain. The deployment is kept for about 150 days from 23
  December 2026. A Testnet reset removes both.
- The page trusts the public RPC server it reads from. It is not a light client.
- Publishing uses a throwaway key, so a record does not identify its publisher.

## Develop

```bash
npm test
```

Type-checks and builds, then runs the unit tests and the browser tests, which use
the installed Google Chrome against a stand-in RPC. `npm run test:live` uses real
Testnet and publishes a comparison.

The contract needs Rust 1.93.1 (set by `rust-toolchain.toml`) and Stellar CLI
30.0.1.

```bash
cargo test --manifest-path contract/Cargo.toml
```

```bash
npm run deploy
```

`deploy` builds the contract, uploads it, creates the original edition, publishes
the cross-stitch example, and rewrites `deployment.json` and the table above. It
uses the Testnet account in `DEPLOYER_SECRET`, or makes and funds a throwaway one.
Run it after a Testnet reset.

| Path       | What is in it                               |
| ---------- | ------------------------------------------- |
| `contract` | The Soroban contract and its tests          |
| `src/core` | Data model, ledger reads, publishing        |
| `src/web`  | The web app: hoops, drawing boards, handout |
| `scripts`  | Build, serve, deploy, verify                |
| `tests`    | Unit, browser and live tests                |

Built for Stellar Hacks: Full Orbit. MIT licensed.
