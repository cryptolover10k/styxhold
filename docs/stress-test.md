# Styxhold stress test — measured record

Run 2026-12-26 against a **local production build** (`npm run build` +
`npm run start`, port 3100). Heavy load stayed local; production
(https://styxhold.govmind.xyz) only received light smoke checks after the
redeploy. All data synthetic. Regressions for every bug below live in
[`tests/stress.test.ts`](../tests/stress.test.ts) (18 tests), so the fixes
are measured by `npm test`, not asserted in prose.

**Machine caveat:** client and server shared one small VM (1.5 shared
CPUs), so absolute latencies are inflated and noisy. The numbers prove
behaviour under concurrency and abuse, not Vercel production latency.

## Load (pre-fix and post-fix runs, zero errors in both)

| Phase | Requests | Concurrency | Result |
|---|---:|---:|---|
| `GET /` | 500 | 50 | 500×200, ~281–325 req/s, p50 ~144–158ms, p95 ~242–340ms |
| `POST /api/intake` | 500 | 50 | 500×200, ~388–398 req/s, p50 ~105ms, p95 ~197ms |
| `POST /api/evidence` | 300 | 30 | 300×200, ~405–424 req/s, p50 ~67ms, p95 ~114–119ms |
| `POST /api/evidence/verify` | 300 | 30 | 300×200, ~415–426 req/s, p50 ~65ms, p95 ~110–119ms |
| Mixed burst (all four) | 1,000 | 100 | 1,000×200, ~484–521 req/s, p50 ~99–109ms, p95 ~272–649ms, p99 ~1.9–2.0s |
| Sustained intake | 13,185 in 20s | 20 | 13,185×200, ~659–665 req/s, p50 ~25ms, p95 ~60ms, max ~198–284ms |
| Second sustained intake | 10,562 in 15s | 20 | 10,562×200 (memory check, below) |

Total across both runs: **~42,000 requests, 0 errors, 0 non-200s** on
well-formed traffic. Tail latency at 100-way concurrency on this VM is the
ceiling signal: the app is CPU-bound per request (policy evaluation +
Ed25519 signing), single-process, no caching. That is far above hackathon
judging scale (a handful of judges clicking), and far below a real AP
platform — which would need the queue/history in a database and horizontal
scaling anyway.

**Memory:** server RSS rose ~219MB → ~442MB during the first load run,
plateaued at ~451MB through a second sustained run, then dropped to
~186MB after a few idle seconds (GC). Plateau-then-drop is heap growth
under load, not an unbounded leak; no per-process state accumulates
(requests are stateless, the only cache is the signing keypair).

## Abuse / edge inputs (41 probes)

Before fixes: **9 probes returned 500**, multi-megabyte bodies were
accepted and buffered, and one input crashed the browser UI. After fixes:
**zero 500s** — every probe returns 200 (held/flagged as policy dictates),
400 (malformed), 405, or 413 (body too large).

Bugs found and fixed:

1. **500s on wrong-typed fields.** Intake `raw` as number/object/array,
   evidence request with missing/numeric `currency`, numeric release
   verifier, and verify with `records` as string/object/`[null,null]` all
   threw TypeErrors. Routes now validate full field shapes
   (`lib/http.ts` + per-route checks); `verifyEvidencePack` and `release()`
   are defensive and report problems instead of throwing. Error responses
   never leaked stack traces (empty 500 body), but a 500 is a 500.
2. **No body-size limits.** 5MB bodies to evidence/verify were buffered and
   processed; a 100KB vendor name was echoed into a signed pack (202KB
   response). Bodies are now capped (intake 64KB, evidence/verify 256KB →
   413), and every request string field has a length cap.
3. **Verify amplification.** A pack with 20,000 records took 427ms and
   returned a 3.8MB problems list. Record count is now enforced before any
   per-record work and problems are capped at 20.
4. **Infinity amount crashed the client.** A pasted email with a 400-digit
   amount parsed to `Infinity`, JSON-serialised as `null`, and the browser
   then crashed rendering it. Amounts are now finite-capped in the parser
   (treated as unparsed → held), refused at the evidence API (`1e999`
   included), and `formatMoney` renders non-finite amounts as text.
   A finite-but-absurd amount (1e308) still signs into a pack — as a
   **held** decision, since it cannot match a PO. Negative amounts likewise
   hold. That is policy working, not a bug.
5. **Deeply nested payloads.** Canonical JSON hashing is depth-capped
   (32), so a payload nested thousands of levels fails verification
   cleanly instead of overflowing the stack.
6. **Intake request IDs** were `Date.now()`-based; 100 parallel pastes
   happened to get unique IDs, but same-millisecond collisions would
   corrupt queue keys/releases in the UI. Now `crypto.randomUUID()`.
7. **Malformed signing-key env** (`STYXHOLD_SIGNING_KEY_JWK`) would have
   500'd every evidence request; it now falls back to the documented
   ephemeral per-process key.

Unicode/emoji/RTL/null bytes in pasted mail, wrong content types, invalid
JSON, and 5,000-deep nested JSON all behave (held or 400, never 500).

## Concurrency / races

- 100 parallel identical intakes: 100×200, 100 unique request IDs.
- 50 parallel release attempts with verifier = approver (name variant):
  **50/50 refused**. Separation of duties has no race to win — it is a
  pure function re-derived server-side per request.
- 50 parallel *valid* releases: 50/50 succeed. Honest ceiling: release is
  stateless (no database in phase 1), so a valid release can be re-derived
  repeatedly; nothing is persisted or single-use. Production needs a
  ledger where release is a state transition.
- 50 tamper variants (amount, status, createdAt, record order, forged
  signature): **50/50 correctly rejected**.

## Evidence key across restarts

Generated a pack, killed the server, restarted, verified the old pack:
**ok** — the public key travels in the pack. The restarted process
generated a *different* keypair for new packs, as documented. This proves
integrity across restarts; it still does not prove signer identity.

## UI robustness

- Mobile (390×844) and desktop adversary screenshots checked visually:
  layout holds, stats/tabs wrap, panels legible. No console errors
  captured in headless runs.
- Fixed: release-form state and generated evidence packs leaked across
  selected cases (previous case's message/pack shown under a new heading)
  — both panels now key by request ID. Bank-compare box used raw string
  comparison, flagging spaced-but-legit account writing as a mismatch
  while policy approved it — now the same digits-only + bank-name
  comparison as the engine.
- Long unbroken vendor names/amounts now wrap inside panels; tables
  scroll horizontally on small screens instead of crushing.
- Keyboard: all controls are native buttons/selects/textarea; labels are
  now programmatically associated, the textarea has an aria-label, and
  `:focus-visible` outlines were added.
- Gradient: with `prefers-reduced-motion`, the WebGL background previously
  redrew full-screen at 60fps forever with a frozen clock; it now draws
  one static frame and stops (resize re-arms one frame). Without reduced
  motion the film grain intentionally keeps animating; hidden tabs skip
  drawing.

## Fitness verdict and known ceilings

Fit for hackathon judging scale with wide margin: ~42k local requests with
zero errors, abuse inputs refused cleanly, separation of duties and
evidence verification held under parallel attack. Known ceilings, stated
plainly:

- **No rate limiting** in the app itself (Vercel platform limits only);
  body caps bound per-request cost, not request count.
- **Stateless release** (above) and client-only queue state: pasted cases
  live in the browser tab and decisions recompute per render — fine for a
  judge session, not a shared desk.
- **Per-process signing key** unless `STYXHOLD_SIGNING_KEY_JWK` is set;
  packs verify across restarts but signer identity is unproven.
- Latency numbers are from a shared-CPU VM with the load client on the
  same box; they are behaviour evidence, not a production benchmark.
- The optional model parser remains untested until a key is configured;
  every run above used the deterministic parser.
