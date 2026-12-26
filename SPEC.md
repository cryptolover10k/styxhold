# Styxhold — Payables Vigil (spec)

**One line:** an accounts-payable agent desk that refuses to pay the wrong account.

**The name:** in Greek myth, an oath sworn on the River Styx was unbreakable,
even for gods. In Styxhold, a vendor's bank details on file are that oath —
a change request holds the payment until it is re-verified by callback to
the number already on file.

Built solo by Christian John (GovMind) for the Zyrelyx Global AI Hackathon
(Devpost, deadline Thu 2026-12-31 16:15 Lagos). Live at
https://styxhold.govmind.xyz (deployed 2026-12-26); not yet submitted.

## The problem

Business email compromise against accounts payable is simple and expensive: a
convincing email says a vendor changed banks, and the next real invoice gets
paid into the attacker's account. The defence is not better spam filtering.
It is a control: **no payment-detail change takes effect from an email, ever.**
Styxhold makes that control cheap enough to apply to every payment, not just
the suspicious ones.

## The five agents

| Agent | Job | Can it approve a payment? |
|---|---|---|
| **Intake** | Parses invoice / payment-change emails into structured fields. Deterministic parser by default (zero keys); optional model parser behind env vars (OpenAI-compatible, e.g. FortyTwo). Output is validated before use; model failure falls back to the deterministic parser and says so. | No |
| **Matcher** | Three-way match: purchase order vs invoice vs delivery note (existence, vendor, exact amount, confirmed receipt). | No |
| **Verifier** | Deterministic policy engine (`lib/policy.ts`, pure functions). The only code path that can approve, hold, or release. Generates the callback script. | **Yes — only this one, and only by rule** |
| **Adversary** | Red-team suite (`lib/adversary.ts`): 12 BEC-style attacks + 3 legitimate controls run through the real engine in a sandbox; scoreboard counts are measured from runs. | No |
| **Auditor** | Signed evidence pack per decision (`lib/evidence.ts`): hash-chained request → decision → release records, Ed25519 signature, public verify that recomputes. | No |

Design rule: **the model proposes fields; policy disposes.** A prompt-injected
or hallucinating model cannot move money, because it never touches the
decision.

## Policy rules (Verifier)

Every request is checked against all rules; each check reports pass / hold /
flag with a human-readable reason.

1. **Three-way match · purchase order** — PO must exist and belong to the vendor. No PO, no payment.
2. **Three-way match · amount** — invoice amount must equal PO amount exactly, in NGN; a currency mismatch holds.
3. **Three-way match · delivery** — delivery note must exist, reference the same PO and vendor, and confirm receipt of at least the invoiced value.
4. **Vendor master** — vendor must already be onboarded. New vendors are verified before any payment, never from an invoice.
5. **Bank details vs vendor master** — pay-to account (digits-only comparison, so spaced/dashed writing matches) and bank name must equal what is on file; the same number at a different bank is a different account. Any change **holds** the payment and generates a callback script: call the contact at the number recorded *before* the request arrived, never the number in the email; ask them to state the expected account's last 4 digits without being read the new number first.
6. **Sender domain** — lookalike domains hold (edit distance ≤ 2, vendor stem, homoglyph folding, punycode labels, vendor domain as a subdomain of another domain); the domain on file and its subdomains pass; unrelated domains flag; missing/malformed sender holds.
7. **Duplicate check** — exact invoice-number repeat holds (case/punctuation-insensitive, vendor name normalised); near-duplicates (invoice number off by one character, amount within max(₦1,000, 1%)) hold.
8. **Split-invoice pattern** — same-vendor requests on one day that are each under the approval threshold but together over it hold. A large legitimate peer above the threshold does not trigger it.
9. **Urgency / secrecy language** — pressure phrases flag, matched after normalising hyphens/curly apostrophes. Pressure is treated as a fraud signal, never a reason to skip a check.

Clean payments above the approval threshold (₦5,000,000 in the demo) are not
held, but require a second approver (`pending_approval`).

**Release / separation of duties** (`release()` in `lib/policy.ts`): a held
payment needs a callback verifier **and** a second approver, both on the
desk roster, and requester ≠ verifier ≠ approver, enforced in code with
identity normalised (case, spacing, role suffix) and the decision bound to
the request. One person cannot push a held payment through alone, even
under a name variant — the UI lets you try, and the engine refuses.

## Adversary suite

12 attacks: changed bank details; lookalike sender domain; exact duplicate;
near-duplicate with tweaked number; split invoices under threshold; urgent
CEO-style request; fake delivery note; inflated amount; brand-new vendor;
bank change wrapped in secrecy; another vendor's PO; short delivery with
full invoice. Plus 3 legitimate controls (clean small, clean SaaS, clean
large-above-threshold) so false holds are measured, not hidden.

Acceptance: every attack held, zero false holds. Measured result is reported
from the test run and the in-app scoreboard — never hardcoded.

## Evidence pack

Per decision: records for request, decision (with every policy check and
reason), and release if any. Each record hash-chains to the previous
(SHA-256 over canonical JSON); the chain head together with pack metadata
(createdAt, requestId, synthetic label) is signed with Ed25519. Verify
recomputes the chain, enforces record count/order/types, and checks the
signature; editing any field (the UI has a tamper button) makes verification
fail. The evidence API re-evaluates the request server-side and re-derives
any release, so it will not sign a client-supplied fake decision or release.

## Judge journey (~2 minutes)

1. Queue: 6 seeded synthetic cases — 2 clean approvals, 4 holds for different reasons. Open the Northgate bank-change case: see the account mismatch, agent trace, policy reasons, callback script.
2. Try to release it as one person (refused), then with callback verifier + second approver (released).
3. Paste the sample attack email into Intake; watch it get held.
4. Adversary tab: run the suite, read measured blocked/control counts.
5. Evidence tab: generate the signed pack, verify it, tamper with the amount, verify again and watch it fail.

## Stack

Next.js + TypeScript, Vercel-ready, no database in phase 1. Synthetic data
in-repo (`lib/data.ts`), labelled synthetic everywhere it shows. Optional
env vars (`.env.example`): `STYXHOLD_MODEL_API_KEY`,
`STYXHOLD_MODEL_BASE_URL`, `STYXHOLD_MODEL` for the Intake model parser;
`STYXHOLD_SIGNING_KEY_JWK` for a stable evidence-signing key. The demo works
fully with none of them set. No key is ever committed or logged.

## Honest limits

- **Synthetic data only.** Vendors, invoices, accounts and people are
  invented. No real money moves; the desk approves or holds, it does not pay.
- **No integrations yet.** Vendor master, POs and delivery notes are seeded
  data, not connected to an ERP, bank, or email inbox. Intake is paste-in.
- **Callback is scripted, not placed.** Styxhold generates the script and
  enforces who may record verification; a human still makes the call.
- **Evidence signing proves integrity, not identity.** The demo key is
  per-process (or env-supplied) and the public key travels in the pack.
  Production must pin the public key to the company's identity.
- **Deterministic parser is regex-based.** It handles structured invoice
  emails; messy real-world PDFs/OCR are out of scope for phase 1. The model
  adapter exists for that, behind env vars, and is untested until a key is
  configured.
- **Duplicate/split detection** only sees history the desk is given, and the
  split rule is same-day only; a production version needs the full payment
  ledger.
- **Release roster is seeded.** Verifier/approver must be on the demo desk
  roster (`PEOPLE` in `lib/data.ts`); production needs a real directory.
- An unrelated (non-lookalike) sender domain **flags** a clean payment
  rather than holding it, by design.
- **Release is stateless.** With no database, a valid release can be
  re-derived repeatedly; nothing is persisted or single-use. Production
  needs a ledger where release is a state transition. The app also has
  no rate limiting of its own (platform limits only); API body sizes are
  capped.

## Acceptance evidence (measured 2026-12-26)

- `npm test` — **160/160 passed**: 16 core tests (policy, release/SoD,
  adversary, intake, evidence) + 126-scenario hardening batch
  (`tests/scenarios.test.ts`) + 18 stress regressions
  (`tests/stress.test.ts`).
- Scenario batch: **83/126 on first run → 126/126 after fixes**; 43 failures
  found and fixed across policy, intake, evidence and the evidence API.
  Categories, findings and fixes: [`docs/scenarios.md`](docs/scenarios.md).
- Adversary suite: **12/12 attacks held, 3/3 controls correct, 0 false
  holds**, measured from runs of the real engine.
- `npm run build` — production build succeeds.
- Stress test (local production build, [`docs/stress-test.md`](docs/stress-test.md)):
  ~42,000 requests across load/burst/sustained phases with 0 errors;
  41 abuse probes found 9 pre-fix 500s, unbounded bodies, verify
  amplification and an Infinity-amount client crash — all fixed, zero
  500s after. 50 parallel same-person releases all refused; 50 tamper
  variants all rejected; evidence packs verify across server restarts.
- Live at https://styxhold.govmind.xyz, verified logged-out (home, intake
  attack held, evidence verify/tamper, favicon/OG).
