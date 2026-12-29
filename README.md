<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/styxhold-logo-dark.svg">
  <img src="public/styxhold-logo.svg" alt="Styxhold — Payables Vigil" width="340">
</picture>

# Styxhold — Payables Vigil

![tests](https://img.shields.io/badge/tests-160%20passing-1f7a4d)
![scenarios](https://img.shields.io/badge/scenarios-126%2F126-1f7a4d)
![adversary](https://img.shields.io/badge/adversary-12%2F12%20held-c0392b)
![false holds](https://img.shields.io/badge/false%20holds-0-1f7a4d)
[![live](https://img.shields.io/badge/live-styxhold.govmind.xyz-244a73)](https://styxhold.govmind.xyz)
![license](https://img.shields.io/badge/license-MIT-blue)

**When a convincing email tells finance a vendor changed banks, Styxhold
holds the payment until a human calls the number already on file and a
second person approves — so the next real invoice cannot be paid into an
attacker's account.**

Business email compromise against accounts payable does not break your
systems; it breaks your process. The invoice is genuine, the amount is
genuine, the goods arrived. Only the destination account changed, and it
changed by email. Styxhold is built on one control: **no payment-detail
change takes effect from an email, ever** — applied to every payment, not
just the suspicious ones, because applying it costs a deterministic policy
check instead of a human review queue.

> **What it means for your money.** A vendor's bank details on file are
> treated as settled fact. An email asking to change them does not update
> anything; it holds the payment, generates a callback script for the
> contact recorded *before* the request arrived, and requires two other
> people — a callback verifier and a second approver — before a kobo can
> move. The attacker who owns the inbox still does not own the phone
> number on file, and cannot be both people.

In Greek myth, an oath sworn on the River Styx was unbreakable — even for
gods. In Styxhold, a vendor's bank details on file are that oath: a change
request holds the payment until it is re-verified by callback to the number
already on file.

**Live and submitted.** The desk is live at
[styxhold.govmind.xyz](https://styxhold.govmind.xyz) (no sign-in, no keys),
submitted to the Zyrelyx Global AI Hackathon on Devpost, and every number
in this README is re-runnable from this repo with `npm test`.

**[Demo video](https://youtu.be/zBzjXX4wlWg)** ·
**[Live desk](https://styxhold.govmind.xyz)** ·
**[Devpost submission](https://devpost.com/software/styxhold-payables-vigil)** ·
**[Architecture & setup](SPEC.md)** ·
**[Check every number](#measured)**

I built Styxhold solo (Christian John, GovMind) for the Zyrelyx Global AI
Hackathon. Solo voice throughout: where this README says "I", it means me.

> All vendors, invoices, accounts and people in this demo are synthetic,
> and labelled synthetic in the UI. No real money moves; the desk approves
> or holds payments, it does not pay.

![Styxhold payment queue with a held bank-change case](shots/styxhold-queue.png)

### Who it's for

Styxhold is built for the people who release vendor payments and carry the loss when one goes to the wrong account:

- **Finance and accounts-payable teams** at companies that pay vendors by bank transfer — especially where one person can update bank details and release payment, which is exactly the gap BEC exploits.
- **Founders and operations leads at small companies** who approve payments from email threads and cannot afford a full AP department or a fraud loss.
- **Controllers and auditors** who need proof of who verified what, when — every Styxhold decision produces a signed evidence pack instead of a forwarded email chain.
- **Companies adding AI agents to finance workflows** who need the agent to parse and draft without ever being able to approve money movement.

It is not a bank, an ERP, or a payment rail: Styxhold sits in front of the payment as the control desk that approves, holds, or refuses — the money still moves through the company's existing bank.

### What only Styxhold does

- **The model can never approve a payment.** Five agents run the desk, but
  exactly one code path can approve, hold, or release: a deterministic
  policy engine (`lib/policy.ts`, pure functions). Intake's model parser —
  when one is configured at all — only proposes structured fields. A
  prompt-injected or hallucinating model becomes a parsing-quality
  problem, not a payment risk, because it never touches the decision.
- **A bank-detail change is a hold, not an update.** The pay-to account
  and bank name are compared against the vendor master on every request.
  Any difference holds the payment and generates a callback script that
  tells the verifier exactly what to ask — including asking the vendor to
  state the expected account's last 4 digits *without being read the new
  number first*, so a coached or compromised contact cannot simply agree.
- **One person cannot release a held payment, even under a name variant.**
  Release requires a callback verifier and a second approver, both on the
  desk roster, with requester ≠ verifier ≠ approver enforced in code after
  normalising case, spacing, and role suffixes. I attacked this with
  50 parallel same-person release attempts: **50/50 refused**, because
  separation of duties is a pure function re-derived server-side per
  request — there is no race to win.
- **It red-teams itself, in the open.** The Adversary agent runs 12
  BEC-style attacks and 3 legitimate controls through the real engine, in
  the live UI, and the scoreboard counts are measured from the run —
  **12/12 attacks held, 3/3 controls correct, 0 false holds**. False holds
  are measured, not hidden: a control that holds counts as a failure.
- **Every decision leaves signed evidence.** The Auditor emits a
  hash-chained, Ed25519-signed evidence pack per decision. The evidence
  API re-evaluates the request server-side, so it will not sign a
  client-supplied fake "approved" decision — I found that hole in my own
  first version during hardening, fixed it, and kept the regression test.
- **Every number below is re-checked by one command**, `npm test`, with
  no keys and nothing to configure.

### What the evidence shows

Each finding links to its record and to the test that re-measures it.

1. **The desk holds the attack and passes the legitimate payment.**
   12 BEC-style attacks (changed bank details, lookalike sender domain,
   exact and near duplicates, split invoices, urgent CEO-style request,
   fake delivery note, inflated amount, brand-new vendor, secrecy-wrapped
   bank change, another vendor's PO, short delivery) — **12/12 held** —
   against 3 legitimate controls (clean small, clean SaaS, clean
   above-threshold) — **3/3 correct, 0 false holds**. Run it in the live
   Adversary tab, or in `lib/adversary.ts` via `npm test`.
2. **Hardening found 43 real failures, and all 43 are fixed.** A
   126-scenario batch against the real engine went **83/126 on first run
   → 126/126 after fixes**, with no policy rule weakened to get there.
   The biggest find: the evidence API originally signed whatever decision
   the client sent. Others: separation of duties bypassable by name
   variant, the same account number at a different bank approving, a USD
   invoice approving against an NGN purchase order, duplicate checks
   bypassable by nudging the amount ₦1. Full record:
   [`docs/scenarios.md`](docs/scenarios.md).
3. **Legitimate payments are not collateral damage.** The same batch
   caught false holds — a legit account written with spaces, a vendor
   subdomain sender, a large legitimate payment making a small invoice
   look like a split — and each was fixed without opening the attack it
   sat next to. The one deliberate boundary: an unrelated (non-lookalike)
   sender domain *flags* a clean payment rather than holding it, because
   bank details, PO, and delivery still have to match the vendor master.
4. **Abuse inputs refuse cleanly.** 41 abuse probes against a local
   production build found 9 HTTP 500s, unbounded request bodies, verify
   amplification, and a 400-digit amount that crashed the browser UI.
   After fixes: **zero 500s**, body caps enforced (64KB intake, 256KB
   evidence), absurd amounts sign only as *held*. Record:
   [`docs/stress-test.md`](docs/stress-test.md).
5. **It holds up under load and parallel attack.** ~42,000 requests
   across load, burst, and sustained phases: **0 errors**. 50 parallel
   tamper variants on evidence packs: **50/50 rejected**. Evidence packs
   verify across server restarts. The honest ceiling is stated in the
   same document: stateless release needs a ledger in production.
6. **The full suite is 160 tests, all passing, re-run for this README**
   on 2026-12-26: 16 core + 126 scenarios + 18 stress regressions.

### Every control it enforces

| Control | What Styxhold does with it | Where |
|---|---|---|
| **Deterministic policy core** | Nine rules check every request; each reports pass / hold / flag with a human-readable reason. Pure functions, so every decision is reproducible | `lib/policy.ts` |
| **Bank-detail hold + callback** | Account digits and bank name vs vendor master; any change holds and generates a callback script to the number already on file | Rule 5, UI case detail |
| **Separation of duties** | Release needs roster verifier + second approver, requester ≠ verifier ≠ approver, identity normalised, decision bound to request | `release()` in `lib/policy.ts` |
| **Three-way match** | PO exists and belongs to the vendor; invoice amount equals PO exactly, in NGN; delivery note confirms receipt of at least the invoiced value | Rules 1–3 |
| **Sender-domain defence** | Lookalikes hold (edit distance, vendor stem, homoglyph folding, punycode, vendor-as-subdomain trick); domain on file and its subdomains pass; missing/malformed sender holds | Rule 6 |
| **Duplicate & split detection** | Exact/near duplicates under case and punctuation variants; same-day splits each under the ₦5,000,000 threshold but together over it | Rules 7–8 |
| **Pressure flagging** | Urgency/secrecy phrases flag after normalising hyphens and curly apostrophes; pressure never skips a check | Rule 9 |
| **Untrusted-model intake** | Deterministic parser by default (zero keys); optional OpenAI-compatible model parser, output validated, failure falls back and says so | `lib/intake.ts` |
| **Signed evidence** | Hash-chained request → decision → release, Ed25519 over chain + metadata; server re-evaluates before signing; verify recomputes | `lib/evidence.ts`, `app/api/evidence/` |
| **Self red-team** | 12 attacks + 3 controls through the real engine, measured live in the UI | `lib/adversary.ts` |

### Measured

| What | Measured |
|---|---|
| Adversary red-team: BEC-style attacks through the real engine | **12/12 held** |
| Legitimate controls in the same suite | **3/3 correct, 0 false holds** |
| Scenario hardening batch (bank/domain, duplicates/split, three-way, urgency, release, controls, intake, evidence tamper, evidence API) | **126/126** after fixes; **83/126** on first run, 43 failures found and fixed |
| Full test suite (`npm test`, re-run 2026-12-26) | **160/160 passed** (16 core + 126 scenarios + 18 stress regressions) |
| Load, local production build: page, intake, evidence, verify, mixed burst, sustained | **~42,000 requests, 0 errors**; sustained intake ~659–665 req/s |
| Abuse probes (wrong types, oversized bodies, nested payloads, Infinity amounts) | 41 probes; **9 pre-fix 500s → 0 after fixes** |
| Parallel same-person release attempts | **50/50 refused** |
| Parallel evidence tamper variants | **50/50 rejected** |
| Parallel identical intakes | 100/100 accepted, 100 unique request IDs |
| Evidence pack across server restart | verifies **ok** (public key travels in the pack) |
| Production build | succeeds; 3 API routes |
| Live demo, logged out | home loads, sample attack email held, evidence verify clean / tamper fails |

Machine caveat, stated plainly: the load client and server shared one
small VM (1.5 shared CPUs), so latencies in
[`docs/stress-test.md`](docs/stress-test.md) prove behaviour under
concurrency and abuse, not Vercel production latency.

### Check it yourself in 2 minutes

1. Open **[styxhold.govmind.xyz](https://styxhold.govmind.xyz)** — no
   sign-in. Open the Northgate Logistics case: the invoice asks to pay an
   account that does not match the vendor master. Read the agent trace,
   every policy check with its reason, and the callback script.
2. Try to release it with the same person as verifier and approver —
   refused. Then with two different people — released.
3. Intake tab: load the sample attack email and run it through the desk.
   Held.
4. Adversary tab: 12 attacks + 3 controls, measured live against the
   real engine.
5. Evidence tab: generate the signed pack, verify it, tamper with the
   amount, verify again and watch it fail.
6. Or from source: `npm install && npm test` — every number above,
   re-measured on your machine, no keys needed.

### For the judges

| Judged on | Where to see it |
|---|---|
| **Technical Architecture & Engineering Depth (35%)** | Deterministic policy core as pure functions (`lib/policy.ts`); five agents with exactly one approval path; hash-chained Ed25519 evidence with server-side re-evaluation; 160 tests including a 126-scenario hardening batch and 18 stress regressions; architecture in [SPEC.md](SPEC.md) and the diagram below |
| **Innovation & Originality (25%)** | The control, not the filter: bank details as an unbreakable oath, change = hold + callback + separation of duties; model treated as an untrusted parser so prompt injection cannot move money; a self red-team agent whose scoreboard is measured live, with false holds counted as failures |
| **Real-World Utility & Scalability (25%)** | BEC against accounts payable is a process attack every finance team faces; the desk applies the control to every payment at policy-check cost; stress record shows ~42k requests with 0 errors and states its ceilings (ledger, integrations, rate limiting) instead of hiding them |
| **Execution & Demo Clarity (15%)** | Live desk with a 2-minute judge journey, [demo video](https://youtu.be/zBzjXX4wlWg) of the real app, screenshots below, honest limits in the UI and this README, synthetic data labelled everywhere |

### How it runs

An invoice or payment-change email enters through Intake, which proposes
structured fields. Matcher checks the three-way match. Verifier — the
deterministic policy engine — is the only agent that can approve, hold, or
release, and it writes the callback script when bank details change.
Adversary attacks the same engine in a sandbox so the scoreboard is always
measured, never asserted. Auditor signs an evidence pack for every
decision, and the evidence API re-derives the decision server-side before
signing, so a client cannot get a fake approval signed. Nobody has to
trust the model, the email, or the client: each is checked against
something recorded before the request arrived.

## Architecture

```mermaid
flowchart LR
    Email["Invoice / payment-change email<br/>(paste-in Intake, synthetic)"] --> Intake
    Queue["Seeded payment queue<br/>6 synthetic cases"] --> Matcher
    subgraph Desk["Styxhold desk"]
        Intake["1 · Intake<br/>deterministic parser<br/>optional model, validated"]
        Matcher["2 · Matcher<br/>three-way match<br/>PO · invoice · delivery"]
        Verifier["3 · Verifier<br/>deterministic policy<br/>nine rules, pure functions"]
        Adversary["4 · Adversary<br/>12 attacks + 3 controls<br/>measured scoreboard"]
        Auditor["5 · Auditor<br/>hash-chained, Ed25519-signed<br/>evidence pack"]
        Intake --> Matcher --> Verifier
        Adversary -. attacks .-> Verifier
        Verifier --> Auditor
    end
    Master[("Vendor master · POs<br/>delivery notes · history<br/>seeded, synthetic")] --> Matcher
    Master --> Verifier
    Verifier -->|clean| Approve["Approve<br/>(second approver if<br/>above ₦5,000,000)"]
    Verifier -->|any rule holds| Hold["Hold + callback script<br/>call the number on file"]
    Hold --> Release["Release only with<br/>verifier + second approver<br/>requester ≠ verifier ≠ approver"]
    Release --> Auditor
    Auditor --> Verify["Public verify<br/>recompute chain + signature<br/>tamper fails"]
```

The trust boundaries are the design. The email is untrusted. The model,
when configured, is untrusted — its output is validated and it cannot
approve. The client is untrusted — the evidence API re-evaluates the
request server-side before signing anything. What is trusted is only what
was recorded before the request arrived: the vendor master, the purchase
order, the delivery note, the desk roster, and the policy rules.

## The five agents

| Agent | Job | Can it approve a payment? |
|---|---|---|
| **Intake** | Parses invoice / payment-change emails into structured fields. Deterministic parser by default (zero keys); optional model parser behind env vars (OpenAI-compatible, e.g. FortyTwo), output validated, failure falls back and says so. | No |
| **Matcher** | Three-way match: purchase order vs invoice vs delivery note (existence, vendor, exact amount and currency, confirmed receipt). | No |
| **Verifier** | Deterministic policy engine (`lib/policy.ts`, pure functions). The only code path that can approve, hold, or release. Generates the callback script. | **Yes — only this one, and only by rule** |
| **Adversary** | Red-team suite (`lib/adversary.ts`): 12 BEC-style attacks + 3 legitimate controls through the real engine; counts measured from runs. | No |
| **Auditor** | Signed evidence pack per decision (`lib/evidence.ts`): hash-chained request → decision → release records, Ed25519 signature over chain + metadata, verify recomputes. | No |

Design rule: **the model proposes fields; policy disposes.**

## The nine policy rules (Verifier)

Every request is checked against all nine rules; each check reports
pass / hold / flag with a human-readable reason, shown in the UI trace.

| # | Rule | Holds when | Why |
|---|---|---|---|
| 1 | Three-way match · purchase order | PO missing, invented, or belongs to another vendor | No PO, no payment |
| 2 | Three-way match · amount | Invoice amount ≠ PO amount, or currency differs (NGN expected) | A USD invoice for the same number as an NGN PO is not the same payment |
| 3 | Three-way match · delivery | Delivery note missing, wrong PO/vendor, or received value below invoiced value | Pay for what arrived |
| 4 | Vendor master | Vendor not already onboarded | New vendors are verified before any payment, never from an invoice |
| 5 | Bank details vs vendor master | Pay-to account digits or bank name differ from what is on file | The oath rule: change = hold + callback to the number already on file |
| 6 | Sender domain | Lookalike (edit distance, vendor stem, homoglyph, punycode, subdomain trick), or sender missing/malformed | The email's origin is part of the evidence |
| 7 | Duplicate check | Exact invoice repeat, or near-duplicate (number off by one character, amount within max(₦1,000, 1%)) | Compared case/punctuation-insensitively, so `inv-2291` cannot slip past `INV-2291` |
| 8 | Split-invoice pattern | Same-vendor, same-day requests each under ₦5,000,000 but together over it | Splitting to dodge approval is held for review |
| 9 | Urgency / secrecy language | Never holds alone — flags | Pressure is a fraud signal, never a reason to skip a check |

Clean payments above the approval threshold (₦5,000,000 in the demo) are
not held, but require a second approver. Account comparison is
digits-only, so a legit account written `0123 456 789` still matches —
while the same number at a different bank correctly holds, because in
Nigerian banking that is a different account.

**Release** of a held payment needs a callback verifier and a second
approver from the desk roster, with requester ≠ verifier ≠ approver
enforced in code — identity compared after normalising case, spacing and
role suffix, and the decision bound to the request. The UI lets you try
releasing as one person; the engine refuses.

## Live now

| Surface | Where | Notes |
|---|---|---|
| Live desk | https://styxhold.govmind.xyz | No sign-in, no keys; synthetic data labelled in the UI |
| Demo video | https://youtu.be/zBzjXX4wlWg | Real app footage; synthetic narration disclosed in the description |
| Devpost submission | https://devpost.com/software/styxhold-payables-vigil | Submitted 2026-12-26, editable until the Dec 31 deadline |
| Source | https://github.com/cryptolover10k/styxhold | MIT; `npm test` re-measures every number here |
| Intake API | `POST /api/intake` | Paste an email; body capped at 64KB |
| Evidence API | `POST /api/evidence` | Server re-evaluates; will not sign a client-supplied decision |
| Verify API | `POST /api/evidence/verify` | Recomputes chain + signature; tamper fails |

Verified logged-out after deploy: home loads the real app (no login
wall), the sample bank-change attack email is held, evidence packs verify
clean and fail after tampering, favicon and social image serve.

![Styxhold adversary scoreboard](shots/styxhold-adversary.png)

## Why the email is the attack

The classic accounts-payable fraud needs no malware and no breach. The
attacker learns a real vendor relationship — from a compromised mailbox, a
leaked invoice, or simple guessing — then sends one convincing message:
*we have changed banks, please update our details.* The next genuine
invoice, for genuine goods, is paid into the attacker's account. By the
time anyone notices, the money has moved on.

Spam filtering cannot fix this, because the message may come from the real
mailbox. Training helps until someone is busy, new, or pressured — and
pressure language ("urgent", "keep this confidential", "do not call") is
part of the attack precisely because it works on people. The defence that
holds is procedural: payment details change only through a channel
recorded before the request, verified by a person the requester cannot
also be. That is the control Styxhold automates, so it can run on every
payment instead of only the ones that look suspicious.

### Won't a legitimate bank change get stuck?

It gets held, not stuck — that is the point. The hold generates the
callback script, the verifier calls the number already on file, the
vendor states the expected account's last 4 digits, a second person
approves, and the release is recorded in the signed evidence pack. A real
change costs one phone call. A fraudulent one costs the attacker the
whole scheme, because they do not control the number on file.

### Won't ordinary payments false-hold?

That failure mode is measured, not assumed away. The adversary suite
includes legitimate controls (0 false holds), the scenario batch includes
a legitimate-controls category with the threshold boundary (₦5,000,000
approves; ₦5,000,001 needs a second approver, not a hold), and hardening
specifically fixed false holds on spaced account numbers, vendor
subdomain senders, and large-legitimate-peer split lookalikes. Where a
boundary is deliberate — unrelated sender domain flags rather than holds —
it is stated in the open, in the UI and in
[`docs/scenarios.md`](docs/scenarios.md).

### What if the model is prompt-injected?

Then Intake proposes wrong fields, and policy holds the payment, because
the fields will not match the vendor master, PO, and delivery note. The
model has no approval path to inject into. And in the default demo there
is no model at all: the deterministic parser runs with zero keys, which is
what every measured number in this README ran on.

## The seeded queue, case by case

The live desk opens on six synthetic cases — clean approvals and holds
for different reasons — so a judge sees the whole decision surface in one
screen:

| Case | What it shows |
|---|---|
| Brightstack Software, ₦2,400,000 | Clean approval: PO, delivery, bank details, and sender all match |
| Northgate Logistics, ₦6,200,000 | **Held**: pay-to account does not match the vendor master; callback script generated |
| Apex Office Supplies, ₦845,000 | **Held**: duplicate of an invoice already in payment history |
| Kaduna Print Works, ₦612,000 | **Held**: invoiced above the purchase order / delivered value |
| Swiftbridge Consulting, ₦1,750,000 | **Held**: vendor not on the vendor master — new vendors verify before payment |
| Apex Office Supplies, ₦390,000 | Clean approval at small value |

## Hardening: 43 failures found and fixed

The 126-scenario batch ([`docs/scenarios.md`](docs/scenarios.md)) probed
nine categories: bank details & sender domain (22), duplicates & split
invoices (17), three-way match (17), urgency flags (9), release &
separation of duties (14), legitimate controls (8), intake parser (20),
evidence tampering (15), and the evidence API route (4). First run:
**83 passed, 43 failed.** After fixes: **126/126**, no rule weakened.

The findings that mattered most, in my own first version:

- **The evidence API signed whatever decision the client sent.** A caller
  could get a fake "approved" decision, or a release by invented people,
  signed into a pack. The route now re-evaluates server-side and
  re-derives any release through the same separation-of-duties check.
- **Separation of duties compared raw strings.** Case, spacing, and
  role-suffix variants of one person could verify *and* approve;
  whitespace-only names counted as people; invented names were accepted.
  Identity is now normalised, roster-only, and bound to the request.
- **Same number, different bank, approved.** Bank name is now checked
  alongside account digits.
- **Currency was decoration.** A USD invoice for the same number as an
  NGN PO approved. Currency mismatch now holds.
- **Duplicates hid behind punctuation and ₦1 nudges.** Comparisons are
  normalised; near-duplicates allow a small amount tolerance while
  sequential invoices with very different amounts still pass.
- **Evidence metadata sat outside the signature.** Editing `createdAt`
  or `requestId` verified clean. The signature now covers metadata plus
  the chain head, and verification enforces record count, order, types.

## Stress test: abuse, load, and races

[`docs/stress-test.md`](docs/stress-test.md) records the full run against
a local production build — heavy load never touched production.

| Phase | Requests | Concurrency | Result |
|---|---:|---:|---|
| `GET /` | 500 | 50 | 500×200 |
| `POST /api/intake` | 500 | 50 | 500×200 |
| `POST /api/evidence` | 300 | 30 | 300×200 |
| `POST /api/evidence/verify` | 300 | 30 | 300×200 |
| Mixed burst | 1,000 | 100 | 1,000×200 |
| Sustained intake | 13,185 in 20s | 20 | 13,185×200, ~659–665 req/s |
| Second sustained run | 10,562 in 15s | 20 | 10,562×200, memory plateaued then dropped — heap growth, no leak evidence |

41 abuse probes — wrong-typed fields, 5MB bodies, 20,000-record verify
amplification, a 400-digit amount that parsed to `Infinity` and crashed
the browser, deeply nested payloads, malformed signing-key env — found
9 pre-fix 500s and unbounded bodies. After fixes: **zero 500s**; every
probe returns 200 (held/flagged as policy dictates), 400, 405, or 413.
Every bug has a regression test in `tests/stress.test.ts`.

## Security model

- **Trust nothing that arrived with the request.** Email, model output,
  and client claims are all checked against records that predate it:
  vendor master, PO, delivery note, roster, policy.
- **Approval lives in one place.** `lib/policy.ts` is pure and tested;
  there is no second approval path in the UI, the API, or the model
  adapter to route around it.
- **Evidence is tamper-evident.** SHA-256 hash chain over canonical JSON
  (depth-capped), Ed25519 signature over chain head + metadata, record
  count/order/types enforced on verify, problems capped so verification
  cannot be amplified.
- **The server signs only what it re-derived.** The evidence API
  re-evaluates the request and any release itself; client-supplied
  decisions are ignored or rejected.
- **Bounded inputs everywhere.** Body caps (64KB intake, 256KB
  evidence/verify), per-field length caps, finite-amount guards,
  full field-shape validation, no stack traces in error responses.
- **Secrets stay out.** No key is committed or logged; the demo needs
  none. Optional env vars are named in `.env.example`, never valued in
  the repo.

## Run it yourself

```bash
npm install
npm test          # 160 tests: policy, separation of duties, adversary,
                  # intake, evidence, 126 scenarios, 18 stress regressions
npm run build     # production build
npm run start     # http://localhost:3000 — the full desk, zero keys
npm run typecheck # tsc --noEmit
```

Optional configuration (see `.env.example`; never commit a real key):

| Variable | What it does | Default |
|---|---|---|
| `STYXHOLD_MODEL_API_KEY` | Enables the model parser for Intake (OpenAI-compatible) | unset — deterministic parser |
| `STYXHOLD_MODEL_BASE_URL` | Model endpoint base URL | provider default in `.env.example` |
| `STYXHOLD_MODEL` | Model name | provider default in `.env.example` |
| `STYXHOLD_SIGNING_KEY_JWK` | Stable Ed25519 evidence-signing key (JWK JSON) | ephemeral per-process key |
| `NEXT_PUBLIC_SITE_URL` | Canonical site URL for metadata/OG | localhost fallback |

Stack: Next.js 15 + TypeScript, React 19, no database in phase 1,
deployed on Vercel. The cinematic gradient background component
(Ocean Solitude palette, background mode, no demo chrome, respects
`prefers-reduced-motion`) is ambient only — console panels stay solid so
tables and traces remain fully legible.

## Honest limits

- **Synthetic data only.** Vendors, invoices, accounts, people and the
  desk roster are invented. No real money moves; the desk approves or
  holds, it does not pay.
- **No integrations yet.** Vendor master, POs, delivery notes and payment
  history are seeded data, not connected to an ERP, bank, or email inbox.
  Intake is paste-in. Duplicate/split detection only sees the history the
  desk is given, and the split rule is same-day only.
- **Callback is scripted, not placed.** Styxhold generates the script and
  enforces who may record verification; a human still makes the call.
- **Evidence signing proves integrity, not identity.** The demo key is
  per-process (or env-supplied) and the public key travels in the pack,
  so verification proves the pack was not altered after signing — not who
  signed it. Production must pin the public key to the company's
  identity.
- **Deterministic parser is regex-based.** It handles structured invoice
  emails and common amount/account formats; messy PDFs/OCR are out of
  scope. The model adapter exists for that, behind env vars, and is
  untested until a key is configured.
- **Release is stateless.** With no database, a valid release can be
  re-derived repeatedly (50/50 valid parallel releases succeed); nothing
  is persisted or single-use. Production needs a ledger where release is
  a state transition. The app also has no rate limiting of its own
  (platform limits only); API body sizes are capped.
- An unrelated (non-lookalike) sender domain **flags** a clean payment
  rather than holding it, by design — bank details, PO and delivery still
  have to match the vendor master for approval.

## What's next

1. **Integrations** — ERP vendor master, bank account-name enquiry, and
   inbox intake to replace the seeded data and paste-in flow.
2. **Release ledger** — persistent, single-use release as a state
   transition, with the full payment history behind duplicate/split
   detection.
3. **Identity-pinned evidence** — evidence public key pinned to company
   identity, real directory behind the desk roster.
4. **Document intake** — OCR/PDF invoices through the model adapter,
   still proposing fields only, still unable to approve.
5. **Rate limiting and audit export** — app-level limits, and evidence
   packs exportable to the finance team's existing audit trail.

## Repository

| Path | What is there |
|---|---|
| `lib/policy.ts` | Deterministic policy engine + release/separation of duties (pure, tested) |
| `lib/intake.ts` | Deterministic email parser + optional model adapter |
| `lib/adversary.ts` | Red-team attack suite and measured scoreboard |
| `lib/evidence.ts` | Hash-chained, Ed25519-signed evidence packs + verify |
| `lib/data.ts` | Synthetic vendor master, POs, delivery notes, queue, roster |
| `lib/http.ts` | Request validation and body caps |
| `app/page.tsx` | Finance-ops console UI wired to the real engine |
| `app/api/` | Intake, evidence create (server re-evaluates), evidence verify |
| `components/` | Riverbend S logo; cinematic gradient background (Ocean Solitude) |
| `tests/policy.test.ts` | 16 core tests: policy, release/SoD, adversary, intake, evidence |
| `tests/scenarios.test.ts` | 126-scenario hardening batch |
| `tests/stress.test.ts` | 18 stress/abuse regressions |
| `docs/scenarios.md` | Scenario categories, findings, fixes, before/after counts |
| `docs/stress-test.md` | Load/abuse/concurrency record, bugs fixed, known ceilings |
| `SPEC.md` | Full spec: agents, rules, judge journey, honest limits |
| `shots/` | Real screenshots of the live desk |

## License

MIT — see [LICENSE](LICENSE). I built Styxhold solo; team GovMind.
