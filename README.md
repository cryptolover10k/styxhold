<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/styxhold-logo-dark.svg">
  <img src="public/styxhold-logo.svg" alt="Styxhold — Payables Vigil" width="340">
</picture>

# Styxhold — Payables Vigil

**The accounts-payable agent desk that refuses to pay the wrong account.**

Live demo: https://styxhold.govmind.xyz — no sign-in, no keys needed.
Source: https://github.com/cryptolover10k/styxhold

In Greek myth, an oath sworn on the River Styx was unbreakable — even for
gods. In Styxhold, a vendor's bank details on file are that oath: a change
request holds the payment until it is re-verified by callback to the number
already on file.

I built Styxhold solo (Christian John, GovMind) for the Zyrelyx Global AI
Hackathon. Business email compromise against accounts payable is simple and
expensive: a convincing email says a vendor changed banks, and the next real
invoice gets paid into the attacker's account. The defence is not better
spam filtering. It is a control: **no payment-detail change takes effect
from an email, ever.** Styxhold makes that control cheap enough to apply to
every payment, not just the suspicious ones.

> All vendors, invoices, accounts and people in this demo are synthetic,
> and labelled synthetic in the UI. No real money moves; the desk approves
> or holds payments, it does not pay.

![Styxhold payment queue with a held bank-change case](shots/styxhold-queue.png)

## Measured results (2026-12-26, rerun them yourself)

| Check | Result | Where |
|---|---|---|
| Full test suite (`npm test`) | **160/160 passed** | `tests/policy.test.ts` (16) + `tests/scenarios.test.ts` (126) + `tests/stress.test.ts` (18) |
| Scenario hardening batch | **126/126** after fixes (83/126 on first run — 43 failures found and fixed) | [`docs/scenarios.md`](docs/scenarios.md) |
| Stress test (local prod build) | **~42,000 requests, 0 errors**; 41 abuse probes, 9 pre-fix 500s → 0 after fixes | [`docs/stress-test.md`](docs/stress-test.md) |
| Adversary red-team suite | **12/12 attacks held, 3/3 legitimate controls correct, 0 false holds** | `lib/adversary.ts`, in-app scoreboard |
| Production build (`npm run build`) | succeeds | Next.js, 3 API routes |
| Live demo | logged-out home, intake attack held, evidence verify/tamper | https://styxhold.govmind.xyz |

Every number above comes from a test or a live check in this repo — nothing
is hardcoded into the UI. The adversary scoreboard and scenario counts are
computed from runs of the real policy engine.

![Styxhold adversary scoreboard](shots/styxhold-adversary.png)

## The five agents

| Agent | Job | Can it approve a payment? |
|---|---|---|
| **Intake** | Parses invoice / payment-change emails into structured fields. Deterministic parser by default (zero keys); optional model parser behind env vars (OpenAI-compatible, e.g. FortyTwo), output validated, failure falls back and says so. | No |
| **Matcher** | Three-way match: purchase order vs invoice vs delivery note (existence, vendor, exact amount and currency, confirmed receipt). | No |
| **Verifier** | Deterministic policy engine (`lib/policy.ts`, pure functions). The only code path that can approve, hold, or release. Generates the callback script. | **Yes — only this one, and only by rule** |
| **Adversary** | Red-team suite (`lib/adversary.ts`): 12 BEC-style attacks + 3 legitimate controls through the real engine; counts measured from runs. | No |
| **Auditor** | Signed evidence pack per decision (`lib/evidence.ts`): hash-chained request → decision → release records, Ed25519 signature over chain + metadata, verify recomputes. | No |

Design rule: **the model proposes fields; policy disposes.** A
prompt-injected or hallucinating model cannot move money, because it never
touches the decision.

## The nine policy rules (Verifier)

Every request is checked against all rules; each check reports pass / hold /
flag with a human-readable reason.

1. **Three-way match · purchase order** — PO must exist and belong to the vendor. No PO, no payment.
2. **Three-way match · amount** — invoice amount must equal the PO amount exactly, in NGN. A currency mismatch never auto-approves.
3. **Three-way match · delivery** — delivery note must exist, reference the same PO and vendor, and confirm receipt of at least the invoiced value.
4. **Vendor master** — vendor must already be onboarded. New vendors are verified before any payment, never from an invoice.
5. **Bank details vs vendor master** — pay-to account (digits compared, so spaced/dashed writing still matches) and bank name must equal what is on file; the same number at a different bank is a different account. Any change **holds** the payment and generates a callback script: call the contact at the number recorded *before* the request arrived, never the number in the email, and ask them to state the expected account's last 4 digits without being read the new number first.
6. **Sender domain** — lookalike domains hold (edit distance, vendor stem, homoglyph folding, punycode); the domain on file and its subdomains pass; unrelated domains flag; a missing or malformed sender holds.
7. **Duplicate check** — exact invoice-number repeat holds, compared case/punctuation-insensitively; near-duplicates (number off by one character, amount within a small tolerance) hold.
8. **Split-invoice pattern** — same-vendor requests on one day, each under the approval threshold but together over it, hold.
9. **Urgency / secrecy language** — pressure phrases flag (normalised for hyphens and curly apostrophes). Pressure is a fraud signal, never a reason to skip a check.

Clean payments above the approval threshold (₦5,000,000 in the demo) are not
held, but require a second approver. **Release** of a held payment needs a
callback verifier and a second approver from the desk roster, with
requester ≠ verifier ≠ approver enforced in code — identity compared after
normalising case, spacing and role suffix, so one person cannot push a held
payment through alone under a name variant. The UI lets you try; the engine
refuses.

## What to try (2 minutes, live demo)

1. **Payment queue** — open the Northgate Logistics case: the invoice asks
   to pay an account that does not match the vendor master. See the agent
   trace, every policy check with its reason, and the callback script.
2. **Release** — try releasing with the same person as verifier and
   approver (refused), then with two different people (released).
3. **Intake** — load the sample attack email and run it through the desk.
4. **Adversary scoreboard** — 12 BEC-style attacks plus 3 legitimate
   controls, measured live against the real policy engine.
5. **Evidence pack & verify** — generate the signed pack, verify it,
   tamper with the amount, and watch verification fail.

## Run it (no keys needed)

```bash
npm install
npm test        # 160 tests: policy, separation of duties, adversary,
                # intake, evidence, 126 scenarios, 18 stress regressions
npm run build
npm run start   # http://localhost:3000
```

Optional: set `STYXHOLD_MODEL_API_KEY` (plus `STYXHOLD_MODEL_BASE_URL` /
`STYXHOLD_MODEL`, OpenAI-compatible) to let a model parse Intake emails, and
`STYXHOLD_SIGNING_KEY_JWK` for a stable evidence-signing key. Without them,
the deterministic parser runs and the demo is fully functional. See
`.env.example`. Never commit a real key.

## Honest limits

- **Synthetic data only.** Vendors, invoices, accounts, people and the desk
  roster are invented. No real money moves; the desk approves or holds, it
  does not pay.
- **No integrations yet.** Vendor master, POs, delivery notes and payment
  history are seeded data, not connected to an ERP, bank, or email inbox.
  Intake is paste-in. Duplicate/split detection only sees the history the
  desk is given, and the split rule is same-day only.
- **Callback is scripted, not placed.** Styxhold generates the script and
  enforces who may record verification; a human still makes the call.
- **Evidence signing proves integrity, not identity.** The demo key is
  per-process (or env-supplied) and the public key travels in the pack, so
  verification proves the pack was not altered after signing — not who
  signed it. Production must pin the public key to the company's identity.
  The evidence API re-evaluates requests server-side, so it will not sign a
  client-supplied fake decision or release.
- **Deterministic parser is regex-based.** It handles structured invoice
  emails and common amount/account formats; messy PDFs/OCR are out of
  scope. The model adapter exists for that, behind env vars, and is
  untested until a key is configured.
- An unrelated (non-lookalike) sender domain **flags** a clean payment
  rather than holding it, by design — bank details, PO and delivery still
  have to match the vendor master for approval.

## Repository map

- `lib/policy.ts` — deterministic policy engine + release/separation of duties (pure, tested)
- `lib/intake.ts` — deterministic email parser + optional model adapter
- `lib/adversary.ts` — red-team attack suite and measured scoreboard
- `lib/evidence.ts` — hash-chained, Ed25519-signed evidence packs + verify
- `lib/data.ts` — synthetic vendor master, POs, delivery notes, queue
- `app/page.tsx` — finance-ops console UI wired to the real engine
- `app/api/` — intake, evidence create (server re-evaluates), evidence verify
- `components/CinematicGradientBackground.tsx` — cinematic gradient
  background component (Ocean Solitude palette, background mode, no demo
  chrome; respects `prefers-reduced-motion`). The dark river gradient is
  ambient only — console panels stay solid so tables and traces remain
  fully legible.
- `tests/` — 16 core tests + 126-scenario hardening batch + 18 stress regressions
- `docs/scenarios.md` — scenario categories, findings, fixes, before/after counts
- `docs/stress-test.md` — load/abuse/concurrency record, bugs fixed, known ceilings
- `SPEC.md` — full spec: agents, rules, judge journey, honest limits

## License

MIT — see [LICENSE](LICENSE). I built Styxhold solo; team GovMind.
