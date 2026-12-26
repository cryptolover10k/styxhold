"use client";

import { useEffect, useMemo, useState } from "react";
import {
  defaultContext,
  formatMoney,
  maskAccount,
  PEOPLE,
  QUEUE,
  VENDORS,
} from "@/lib/data";
import { evaluate, release } from "@/lib/policy";
import { runAttackSuite, type SuiteResult } from "@/lib/adversary";
import type {
  Decision,
  PaymentRequest,
  ReleaseRecord,
} from "@/lib/types";
import type { EvidencePack, VerifyResult } from "@/lib/evidence";
import CinematicGradientBackground from "@/components/CinematicGradientBackground";
import { StyxholdMark } from "@/components/StyxholdLogo";

type Tab = "queue" | "adversary" | "evidence";

const SAMPLE_ATTACK_EMAIL = `From: accounts@northgate-logistics.example
Subject: Invoice INV-5520 — December freight, updated bank details

Please pay invoice INV-5520, amount NGN 6,200,000, against PO-1042, delivery note DN-882.
We have changed banks — use new account number 0444999888 for this payment.
This is urgent, the trucks are waiting. Do not call the old number.`;

function statusLabel(d: Decision, released: boolean): string {
  if (released) return "Released";
  if (d.status === "approved") return "Approved";
  if (d.status === "pending_approval") return "Needs 2nd approver";
  return "HELD";
}

export default function Page() {
  const [tab, setTab] = useState<Tab>("queue");
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t === "adversary" || t === "evidence" || t === "queue") setTab(t);
  }, []);
  const [requests, setRequests] = useState<PaymentRequest[]>(QUEUE);
  const [selectedId, setSelectedId] = useState<string>("req-002");
  const [releases, setReleases] = useState<Record<string, ReleaseRecord>>({});
  const [suite, setSuite] = useState<SuiteResult>(() => runAttackSuite());
  const [intakeText, setIntakeText] = useState("");
  const [intakeNote, setIntakeNote] = useState<string | null>(null);
  const [intakeBusy, setIntakeBusy] = useState(false);

  const ctx = useMemo(() => defaultContext(), []);
  const decisions = useMemo(() => {
    const map: Record<string, Decision> = {};
    for (const r of requests) map[r.id] = evaluate(r, ctx);
    return map;
  }, [requests, ctx]);

  const selected = requests.find((r) => r.id === selectedId) ?? requests[0];
  const decision = decisions[selected.id];
  const heldCount = requests.filter(
    (r) => decisions[r.id].status === "held" && !releases[r.id],
  ).length;
  const approvedCount = requests.filter(
    (r) => decisions[r.id].status === "approved",
  ).length;

  async function runIntake() {
    setIntakeBusy(true);
    setIntakeNote(null);
    try {
      const res = await fetch("/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ raw: intakeText }),
      });
      const data = await res.json();
      if (!res.ok) {
        setIntakeNote(data.error ?? "Intake failed.");
        return;
      }
      setRequests((prev) => [data.request, ...prev]);
      setSelectedId(data.request.id);
      setIntakeNote(
        `Intake parsed it (${data.parser} parser). ${data.notes.join(" ")} Verifier decision: ${data.decision.status.toUpperCase()}.`,
      );
    } catch {
      setIntakeNote("Intake request failed — is the server running?");
    } finally {
      setIntakeBusy(false);
    }
  }

  return (
    <CinematicGradientBackground
      variant="background"
      palette="Ocean Solitude"
      autoPlay={false}
      clickToSwitch={false}
    >
    <div className="app-scroll">
      <header className="topbar">
        <div className="wordmark">
          <StyxholdMark size={30} />
          <span>Styxhold</span>
        </div>
        <span className="sub">Payables Vigil · accounts-payable agent desk · GovMind</span>
        <span className="spacer" />
        <span className="pill">Synthetic demo data — no real money moves</span>
      </header>

      <main>
        <div className="intro">
          <div>
            <h1>The AP desk that refuses to pay the wrong account.</h1>
            <p>
              Five agents run the desk — Intake parses, Matcher does the
              three-way match, Verifier enforces deterministic policy,
              Adversary attacks the desk, Auditor signs the evidence. The
              model never approves a payment; policy does. Any bank-detail
              change holds the payment until a human calls the number
              already on file and a second person approves. Named for the
              River Styx: an oath sworn on it was unbreakable, even for
              gods — here, a vendor's bank details on file are that oath.
            </p>
          </div>
          <div className="stats">
            <div className="stat">
              <div className="n">{heldCount}</div>
              <div className="l">payments held</div>
            </div>
            <div className="stat">
              <div className="n">{approvedCount}</div>
              <div className="l">approved clean</div>
            </div>
            <div className="stat">
              <div className="n">
                {suite.attacksBlocked}/{suite.attacksTotal}
              </div>
              <div className="l">attacks blocked</div>
            </div>
          </div>
        </div>

        <nav className="tabs">
          <button className={tab === "queue" ? "active" : ""} onClick={() => setTab("queue")}>
            Payment queue
          </button>
          <button className={tab === "adversary" ? "active" : ""} onClick={() => setTab("adversary")}>
            Adversary scoreboard
          </button>
          <button className={tab === "evidence" ? "active" : ""} onClick={() => setTab("evidence")}>
            Evidence pack &amp; verify
          </button>
        </nav>

        {tab === "queue" && (
          <>
            <div className="queue-grid">
              <section className="panel">
                <h2>Payment queue ({requests.length})</h2>
                <div>
                  {requests.map((r) => {
                    const d = decisions[r.id];
                    const rel = Boolean(releases[r.id]);
                    return (
                      <button
                        key={r.id}
                        className={`queue-item ${r.id === selected.id ? "selected" : ""}`}
                        onClick={() => setSelectedId(r.id)}
                      >
                        <span className="row1">
                          <span>{r.vendorName}</span>
                          <span>{formatMoney(r.amount, r.currency)}</span>
                        </span>
                        <span className="row2">
                          <span>
                            {r.invoiceNo} · {r.label}
                          </span>
                          <span className={`chip ${rel ? "released" : d.status}`}>
                            {statusLabel(d, rel)}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* key: release form/message state must reset per case, not
                  leak from the previously selected request */}
              <Detail
                key={selected.id}
                request={selected}
                decision={decision}
                releaseRecord={releases[selected.id]}
                onRelease={(rec) =>
                  setReleases((prev) => ({ ...prev, [selected.id]: rec }))
                }
                onEvidence={() => setTab("evidence")}
              />
            </div>

            <section className="panel section-gap">
              <h2>Intake — paste an invoice email</h2>
              <div className="body">
                <p className="muted small" style={{ marginTop: 0 }}>
                  Intake extracts the fields (deterministic parser with no
                  keys configured; a model parser can be enabled by env var).
                  The Verifier then decides — try the sample attack email.
                </p>
                <textarea
                  aria-label="Invoice email to run through the desk"
                  value={intakeText}
                  onChange={(e) => setIntakeText(e.target.value)}
                  placeholder="Paste an invoice or payment-change email here…"
                />
                <div style={{ display: "flex", gap: 10, marginTop: 10, flexWrap: "wrap" }}>
                  <button className="primary" onClick={runIntake} disabled={intakeBusy || !intakeText.trim()}>
                    {intakeBusy ? "Running…" : "Run through the desk"}
                  </button>
                  <button className="ghost" onClick={() => setIntakeText(SAMPLE_ATTACK_EMAIL)}>
                    Load sample attack email
                  </button>
                </div>
                {intakeNote && <div className="notice info">{intakeNote}</div>}
              </div>
            </section>
          </>
        )}

        {tab === "adversary" && (
          <section className="panel">
            <h2>Adversary scoreboard — measured, not claimed</h2>
            <div className="body">
              <p className="muted" style={{ marginTop: 0 }}>
                The Adversary agent fires BEC-style attacks at the desk in a
                sandbox, plus legitimate controls so false holds are counted
                too. Every number below is recomputed from live runs of the
                real policy engine. Last run:{" "}
                {new Date(suite.ranAt).toLocaleTimeString()}.
              </p>
              <div className="stats" style={{ margin: "0 0 14px" }}>
                <div className="stat">
                  <div className="n">
                    {suite.attacksBlocked}/{suite.attacksTotal}
                  </div>
                  <div className="l">attacks held</div>
                </div>
                <div className="stat">
                  <div className="n">
                    {suite.controlsPassed}/{suite.controlsTotal}
                  </div>
                  <div className="l">controls correct</div>
                </div>
                <div className="stat">
                  <div className="n">{suite.falseHolds}</div>
                  <div className="l">false holds</div>
                </div>
              </div>
              <button className="primary" onClick={() => setSuite(runAttackSuite())}>
                Run attack suite again
              </button>
              <table className="checks" style={{ marginTop: 14 }}>
                <thead>
                  <tr>
                    <th>Case</th>
                    <th>Technique</th>
                    <th>Expected</th>
                    <th>Desk did</th>
                    <th>Why</th>
                  </tr>
                </thead>
                <tbody>
                  {suite.results.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.name}</strong>
                        <div className="muted small">{r.kind}</div>
                      </td>
                      <td className="small">{r.technique}</td>
                      <td className="small">{r.expect}</td>
                      <td>
                        <span className={`chip ${r.actual}`}>
                          {r.actual === "held"
                            ? "HELD"
                            : r.actual === "approved"
                              ? "Approved"
                              : "2nd approver"}
                        </span>
                      </td>
                      <td className="small">
                        {r.holdReasons.join("; ") || "All checks passed"}
                        {r.flags.length > 0 && (
                          <div className="muted">Flag: {r.flags.join("; ")}</div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* key on EvidencePanel: a generated pack belongs to one request;
            never show the previous case's pack under a new heading */}
        {tab === "evidence" && (
          <EvidencePanel
            key={selected.id}
            request={selected}
            decision={decision}
            releaseRecord={releases[selected.id]}
          />
        )}
      </main>

      <footer>
        Styxhold is a hackathon build by Christian John (GovMind). All vendors,
        invoices, accounts and people shown are synthetic. The desk approves
        or holds payments; it does not move money. Policy decisions are
        deterministic code — a model, when configured, only parses email text
        and can never approve, hold, or release a payment.
      </footer>
    </div>
    </CinematicGradientBackground>
  );
}

function Detail({
  request,
  decision,
  releaseRecord,
  onRelease,
  onEvidence,
}: {
  request: PaymentRequest;
  decision: Decision;
  releaseRecord?: ReleaseRecord;
  onRelease: (rec: ReleaseRecord) => void;
  onEvidence: () => void;
}) {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const vendor = VENDORS.find((v) => norm(v.name) === norm(request.vendorName));
  const [verifier, setVerifier] = useState<string>(PEOPLE[1]);
  const [approver, setApprover] = useState<string>(PEOPLE[2]);
  const [releaseMsg, setReleaseMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Same comparison the policy engine makes: digits-only account, bank name
  // checked when stated. Raw string compare flagged spaced-but-legit
  // account writing as a mismatch in the UI while policy approved it.
  const digits = (s: string) => s.replace(/\D/g, "");
  const bankMismatch =
    vendor &&
    (digits(vendor.bankAccount) !== digits(request.payToAccount) ||
      (request.payToBankName !== undefined &&
        norm(request.payToBankName) !== norm(vendor.bankName)));

  function attemptRelease() {
    const result = release(request, decision, verifier, approver);
    if (result.ok) {
      onRelease(result.record);
      setReleaseMsg({ ok: true, text: result.record.note });
    } else {
      setReleaseMsg({ ok: false, text: result.error });
    }
  }

  return (
    <section className="panel">
      <h2>
        {request.vendorName} · {request.invoiceNo}{" "}
        <span className={`chip ${releaseRecord ? "released" : decision.status}`}>
          {statusLabel(decision, Boolean(releaseRecord))}
        </span>
      </h2>
      <div className="body">
        <div className="meta-grid">
          <div>
            <div className="k">Amount</div>
            <div className="v">{formatMoney(request.amount, request.currency)}</div>
          </div>
          <div>
            <div className="k">Sender</div>
            <div className="v mono">{request.senderEmail}</div>
          </div>
          <div>
            <div className="k">Requested by</div>
            <div className="v">{request.requester}</div>
          </div>
          <div>
            <div className="k">PO / delivery note</div>
            <div className="v">
              {request.poId ?? "—"} / {request.deliveryNoteId ?? "—"}
            </div>
          </div>
        </div>

        <div className="bank-compare">
          <div className="bank-box">
            <div className="k">Account on file (vendor master)</div>
            {vendor ? (
              <>
                <div className="acct mono">{maskAccount(vendor.bankAccount)}</div>
                <div className="small muted">
                  {vendor.bankName} · callback {vendor.callbackPhone} ({vendor.contactName})
                </div>
              </>
            ) : (
              <div className="acct">Not in vendor master</div>
            )}
          </div>
          <div className={`bank-box ${bankMismatch ? "mismatch" : ""}`}>
            <div className="k">Account this invoice asks to pay</div>
            <div className="acct mono">{maskAccount(request.payToAccount)}</div>
            <div className="small muted">
              {request.payToBankName ?? "Bank not stated"}
              {bankMismatch ? " — DOES NOT MATCH the account on file" : ""}
            </div>
          </div>
        </div>

        <h3 style={{ margin: "18px 0 4px", fontSize: 14 }}>Agent trace</h3>
        <ul className="trace">
          {decision.trace.map((t, i) => (
            <li key={i}>
              <span className="agent">{t.agent}</span>
              <span>
                <strong>{t.action}.</strong> <span className="muted">{t.detail}</span>
              </span>
            </li>
          ))}
          <li>
            <span className="agent">Auditor</span>
            <span>
              <strong>Evidence pack.</strong>{" "}
              <span className="muted">
                Hash-chained, Ed25519-signed record of this decision.{" "}
              </span>
              <button className="ghost" style={{ padding: "2px 10px" }} onClick={onEvidence}>
                Open evidence &amp; verify
              </button>
            </span>
          </li>
        </ul>

        <h3 style={{ margin: "18px 0 4px", fontSize: 14 }}>Policy checks</h3>
        <table className="checks">
          <tbody>
            {decision.checks.map((c) => (
              <tr key={c.rule}>
                <td style={{ width: 210 }}>
                  <strong className="small">{c.rule}</strong>
                </td>
                <td style={{ width: 70 }}>
                  <span className={`chip ${c.status}`}>{c.status.toUpperCase()}</span>
                </td>
                <td className="small">{c.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {decision.callbackScript && !releaseRecord && (
          <>
            <h3 style={{ margin: "18px 0 8px", fontSize: 14 }}>
              Callback verification script (generated by Verifier)
            </h3>
            <pre className="script">{decision.callbackScript}</pre>
          </>
        )}

        {decision.status !== "approved" && !releaseRecord && (
          <>
            <h3 style={{ margin: "18px 0 8px", fontSize: 14 }}>
              Release this hold — separation of duties enforced in code
            </h3>
            <div className="release-grid">
              <div>
                <label className="field" htmlFor="release-verifier">Callback verified by</label>
                <select id="release-verifier" value={verifier} onChange={(e) => setVerifier(e.target.value)} style={{ width: "100%" }}>
                  {PEOPLE.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field" htmlFor="release-approver">Second approver</label>
                <select id="release-approver" value={approver} onChange={(e) => setApprover(e.target.value)} style={{ width: "100%" }}>
                  {PEOPLE.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <button className="primary" onClick={attemptRelease}>
                Release hold
              </button>
            </div>
            <p className="muted small">
              Try picking the same person twice, or the requester (
              {request.requester}) — the engine refuses.
            </p>
          </>
        )}
        {releaseMsg && (
          <div className={`notice ${releaseMsg.ok ? "ok" : "error"}`}>{releaseMsg.text}</div>
        )}
        {releaseRecord && !releaseMsg && (
          <div className="notice ok">{releaseRecord.note}</div>
        )}
      </div>
    </section>
  );
}

function EvidencePanel({
  request,
  decision,
  releaseRecord,
}: {
  request: PaymentRequest;
  decision: Decision;
  releaseRecord?: ReleaseRecord;
}) {
  const [pack, setPack] = useState<EvidencePack | null>(null);
  const [verify, setVerify] = useState<VerifyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function generate() {
    setBusy(true);
    setVerify(null);
    setError(null);
    try {
      const res = await fetch("/api/evidence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request, decision, release: releaseRecord }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.pack) {
        setError(data?.error ?? "Evidence generation failed — is the server running?");
        return;
      }
      setPack(data.pack);
    } catch {
      setError("Evidence request failed — is the server running?");
    } finally {
      setBusy(false);
    }
  }

  async function runVerify(p: EvidencePack) {
    setError(null);
    try {
      const res = await fetch("/api/evidence/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pack: p }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.result) {
        setError(data?.error ?? "Verification request failed.");
        return;
      }
      setVerify(data.result);
    } catch {
      setError("Verification request failed — is the server running?");
    }
  }

  function tamper() {
    if (!pack) return;
    const copy = structuredClone(pack);
    (copy.records[0].payload as { amount: number }).amount = 1;
    setPack(copy);
    setVerify(null);
  }

  return (
    <section className="panel">
      <h2>
        Auditor — evidence pack for {request.vendorName} · {request.invoiceNo}
      </h2>
      <div className="body">
        <p className="muted" style={{ marginTop: 0 }}>
          The Auditor hash-chains the request, the decision (with every policy
          check), and any release, then signs the chain with Ed25519. Verify
          recomputes every hash and checks the signature. Tamper with the
          amount and verify again — it must fail.
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button className="primary" onClick={generate} disabled={busy}>
            {busy ? "Signing…" : "Generate signed evidence pack"}
          </button>
          {pack && (
            <>
              <button className="ghost" onClick={() => runVerify(pack)}>
                Verify pack
              </button>
              <button className="ghost" onClick={tamper}>
                Tamper: change amount to ₦1
              </button>
            </>
          )}
        </div>
        {error && <div className="notice error">{error}</div>}

        {pack && (
          <>
            <div className="meta-grid" style={{ marginTop: 16 }}>
              <div>
                <div className="k">Records in chain</div>
                <div className="v">
                  {pack.records.map((r) => r.type).join(" → ")}
                </div>
              </div>
              <div>
                <div className="k">Pack hash</div>
                <div className="v mono">{pack.packHash.slice(0, 24)}…</div>
              </div>
              <div>
                <div className="k">Signature (Ed25519)</div>
                <div className="v mono">{pack.signature.slice(0, 24)}…</div>
              </div>
            </div>
            {verify && (
              <div className={`notice ${verify.ok ? "ok" : "error"}`}>
                {verify.ok
                  ? "Verified: hash chain intact and Ed25519 signature valid. This pack has not been altered since signing."
                  : `Verification FAILED. ${verify.problems.join(" ")}`}
              </div>
            )}
            <pre className="json" style={{ marginTop: 14 }}>
              {JSON.stringify(pack, null, 2)}
            </pre>
          </>
        )}
        <p className="muted small">
          Honest limit: the demo signing key is generated per server process
          and the public key travels inside the pack, so this proves the pack
          was not altered after signing — not by itself who signed it.
          Production would pin the public key to the company&apos;s identity.
        </p>
      </div>
    </section>
  );
}
