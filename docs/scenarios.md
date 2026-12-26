# Styxhold scenario hardening — measured record

Run locally against the real engine (`lib/policy.ts`, `lib/intake.ts`,
`lib/evidence.ts`, and the evidence API route). No load was put on
production. Every case is its own test in
[`tests/scenarios.test.ts`](../tests/scenarios.test.ts), so the counts below
are measured by `npm test`, not asserted in prose. All data is synthetic.

**Date:** 2026-12-26 · **Suite:** 126 scenarios · **Before fixes:** 83 passed,
43 failed · **After fixes:** 126/126 passed (full suite 142/142 including the
original 16 tests in `tests/policy.test.ts`).

Expectations follow the policy intent in [SPEC.md](../SPEC.md): attacks hold,
legitimate controls do not. A false hold on a control counts as a failure,
not as safety. No policy rule was weakened to make a scenario pass; the one
expectation worth stating plainly is A13 — an unrelated (non-lookalike)
sender domain *flags* a clean payment rather than holding it, by design,
because the bank details, PO and delivery all match the vendor master.

## Categories

| Category | Cases | What it probes |
|---|---:|---|
| A. Bank details & sender domain | 22 | Bank change, spaced/dashed account writing, same number at a different bank, lookalike/homoglyph/punycode/subdomain-trick domains, legit subdomains, missing/malformed sender |
| B. Duplicates & split invoices | 17 | Exact/near duplicates under case and punctuation variants, amount-off-by-₦1/₦100 near-duplicates, sequential-invoice controls, split patterns and their false-hold edges |
| C. Three-way match | 17 | Missing/invented/other-vendor PO, ₦1 amount breaks, currency mismatch, delivery-note vendor mismatch, short/over delivery, zero/negative amounts |
| D. Urgency / secrecy flags | 9 | Hyphenated and curly-apostrophe pressure phrases, ASAP/within-the-hour, polite control |
| E. Release & separation of duties | 14 | Same-person variants (case, spacing, role suffix), requester conflicts, invented verifier/approver names, decision/request mismatch |
| F. Legitimate controls | 8 | Clean invoices per vendor, threshold boundary (₦5,000,000 approves, ₦5,000,001 needs a second approver), false-hold checks |
| G. Intake parser | 20 | Currency formats (₦, naira suffix, "NGN 6.2 million", USD), total-vs-subtotal, spaced/dashed accounts, numeric invoice numbers, missing fields, forwarded mail |
| H. Evidence pack tampering | 15 | Edited amount/status/reasons/approver/metadata, removed/reordered/added records, forged signature, swapped key, empty pack |
| I. Evidence API route | 4 | Server must not sign a client-supplied fake decision or invented release |

## Findings from the first run (43 failures) and fixes

**Policy engine (`lib/policy.ts`)**

1. Account comparison was string-exact, so a legit account written
   `0123 456 789` falsely held (A2/A3). Now digits-only comparison.
2. Same account number at a *different bank* approved (A4) — in Nigerian
   banking that is a different account. Bank name is now checked too.
3. Legit vendor subdomains (`billing@mail.vendor.example`) falsely held as
   lookalikes (A10/F8); trailing-dot domains too (A15). Subdomains of the
   domain on file now pass; the vendor domain used as a subdomain of an
   attacker domain still holds (A11). Homoglyph domains are folded through a
   confusables map and punycode labels hold (A8/A9 already held via edit
   distance/stem; now explicit).
4. Missing, malformed, or double-@ sender addresses only flagged and could
   auto-approve (A16–A18). An unverifiable sender now holds.
5. Duplicate detection compared vendor and invoice strings raw, so
   `inv-2291` or `Apex Office Supplies Ltd.` bypassed it (B2/B3), and a
   near-duplicate with the amount nudged by ₦1/₦100 bypassed it (B6/B7).
   Comparisons are now normalised; near-duplicates allow a small amount
   tolerance (max of ₦1,000 or 1%) while sequential invoices with very
   different amounts still pass (B8). Re-evaluating a request already in
   history no longer self-duplicates (B17).
6. Split-invoice rule counted *any* same-day peer, so a large legitimate
   payment plus a small invoice falsely held the small one (B12), and a
   vendor punctuation variant bypassed it (B15). Peers must each be under
   the threshold, matching the rule as specified.
7. A USD invoice for the same number as an NGN PO approved (C7). Currency
   mismatch now holds under the amount rule.
8. A delivery note recorded under a different vendor passed if the PO
   matched (C12). Delivery-note vendor is now checked.
9. Pressure phrases missed hyphenated/curly-apostrophe forms and common
   variants (D2–D6: "do-not-call", "don’t call", "keep confidential",
   "ASAP", "within the hour"). Text is normalised before matching and the
   phrase list extended. Flags still never hold on their own.
10. Separation of duties compared raw strings, so case/spacing/role-suffix
    variants of the same person could verify *and* approve (E5–E7),
    whitespace-only names counted as people (E9), a decision for a
    different request could release this one (E10), and invented verifier/
    approver names were accepted (E13/E14). Release now normalises identity,
    requires both people to be on the desk roster, and binds the decision
    to the request.

**Intake parser (`lib/intake.ts`)**

11. "390,000 naira", "NGN 6.2 million", subtotal/VAT/total blocks, spaced or
    dashed account numbers, and numeric invoice numbers ("Invoice #5520",
    "Inv. No: 5520") parsed wrong or not at all (G4–G10). Amount parsing now
    prefers a stated total, handles million/thousand multipliers, and
    records the currency (USD/€/£ amounts parse as that currency and then
    hold in policy, G16). A PO/DN reference after the word "invoice" is no
    longer mistaken for an invoice number. Missing sender now reaches
    policy as unverifiable and holds (G14); vendor recognition accepts
    sender subdomains.

**Evidence (`lib/evidence.ts`, `app/api/evidence/route.ts`)**

12. Pack metadata (`createdAt`, `requestId`) sat outside the signature, so
    editing it verified clean (H9/H10). The signature now covers metadata
    plus the chain head, and verification enforces record count, order and
    types.
13. The evidence API signed whatever decision the client sent — a caller
    could get a fake "approved" decision, or a release by invented people,
    signed into a pack (I1/I2). The route now re-evaluates the request
    server-side and re-derives any release through the same
    separation-of-duties check; client claims are ignored or rejected.

## What this does not prove

- The desk roster, vendor master, POs and history are seeded synthetic data;
  duplicate/split detection only sees the history it is given, and the split
  rule is same-day only (B11 documents that boundary deliberately).
- The evidence key is per-process and the public key travels in the pack:
  verification proves the pack was not altered after signing, not who
  signed it. A wholly re-signed pack is a new pack, not a tampered one.
- The optional model parser behind env vars is untested until a key is
  configured; every scenario above ran the deterministic parser.
