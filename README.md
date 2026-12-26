<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/styxhold-logo-dark.svg">
  <img src="public/styxhold-logo.svg" alt="Styxhold — Payables Vigil" width="340">
</picture>

# Styxhold — Payables Vigil

**The accounts-payable agent desk that refuses to pay the wrong account.**

Live demo: https://styxhold.govmind.xyz — no sign-in, no keys needed.

In Greek myth, an oath sworn on the River Styx was unbreakable — even for
gods. In Styxhold, a vendor's bank details on file are that oath: a change
request holds the payment until it is re-verified by callback to the number
already on file.

I built Styxhold solo (Christian John, GovMind) for the Zyrelyx Global AI
Hackathon. Five agents run the desk — Intake parses invoice emails, Matcher
does the three-way match, Verifier enforces deterministic policy, Adversary
red-teams the desk, Auditor signs an evidence pack for every decision. The
model never approves a payment; policy does. Any bank-detail change holds
the payment until a human calls the number already on file and a second
person approves — separation of duties enforced in code.

> All vendors, invoices, accounts and people in this demo are synthetic.
> No real money moves; the desk approves or holds payments, it does not pay.

## Run it (no keys needed)

```bash
npm install
npm test        # policy, separation-of-duties, adversary, intake, evidence
npm run build
npm run start   # http://localhost:3000
```

Optional: set `STYXHOLD_MODEL_API_KEY` (plus `STYXHOLD_MODEL_BASE_URL` /
`STYXHOLD_MODEL`, OpenAI-compatible) to let a model parse Intake emails.
Without it, a deterministic parser runs and the demo is fully functional.
See `.env.example`. Never commit a real key.

## What to try (2 minutes)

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

## How it works

See [SPEC.md](SPEC.md) for the agents, the nine policy rules, the adversary
suite, acceptance evidence, and honest limits. Core code:

- `lib/policy.ts` — deterministic policy engine + release/separation of duties (pure, tested)
- `lib/intake.ts` — deterministic email parser + optional model adapter
- `lib/adversary.ts` — red-team attack suite and measured scoreboard
- `lib/evidence.ts` — hash-chained, Ed25519-signed evidence packs + verify
- `lib/data.ts` — synthetic vendor master, POs, delivery notes, queue
- `app/page.tsx` — finance-ops console UI wired to the real engine
- `components/CinematicGradientBackground.tsx` — cinematic gradient
  background component (Ocean Solitude palette, background mode, no demo
  chrome; respects `prefers-reduced-motion`). The dark river gradient is
  ambient only — console panels stay solid so tables and traces remain
  fully legible.

## License

MIT — see [LICENSE](LICENSE).
