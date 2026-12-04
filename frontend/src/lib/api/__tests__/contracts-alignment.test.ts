import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CloudVaultApiClient } from "@/lib/api/client";
import {
  ATTEMPT_STATUS_VALUES,
  CONTAINMENT_ACTION_ID_VALUES,
  DATA_SENSITIVITY_TIER_VALUES,
  EVIDENCE_FLAG_STATUS_VALUES,
  EVIDENCE_ID_VALUES,
  FACT_OR_ASSUMPTION_VALUES,
  FACT_STATEMENT_ID_VALUES,
  FALLBACK_REASON_VALUES,
  FINDING_CLASSIFICATION_VALUES,
  FINDING_ID_VALUES,
  FINDING_SEVERITY_VALUES,
  GRADING_SUMMARY_MODE_VALUES,
  INBOX_THREAD_STATUS_VALUES,
  NOTIFICATION_DECISION_ID_VALUES,
  REGULATORY_POLICY_ID_VALUES,
  SKILL_ID_VALUES,
  THREAD_ID_VALUES,
  TONE_CRITERION_ID_VALUES,
  TONE_EVALUATION_MODE_VALUES,
  type HealthResponse,
} from "@/lib/api/types";
import {
  EMPTY_SUBMISSION,
  makeAttemptFixture,
  makeScenarioFixture,
  makeSubmitResultFixture,
} from "@/test-utils/fixtures";

const REPO_ROOT = path.resolve(__dirname, "../../../../..");
const COMMON_SCHEMA_PATH = path.join(REPO_ROOT, "backend/app/schemas/common.py");
const CONTRACTS_PATH = path.join(
  REPO_ROOT,
  "backend/app/services/scoring/contracts.py",
);
const SCENARIO_JSON_PATH = path.join(REPO_ROOT, "backend/app/data/scenario.json");

function extractPythonLiteral(source: string, symbolName: string): string[] {
  const escaped = symbolName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`${escaped}\\s*=\\s*Literal\\[([\\s\\S]*?)\\]`);
  const match = source.match(pattern);
  if (!match?.[1]) {
    throw new Error(`Could not find Literal declaration for ${symbolName}`);
  }
  const values: string[] = [];
  const stringPattern = /"([^"]+)"/g;
  let token: RegExpExecArray | null;
  while ((token = stringPattern.exec(match[1])) !== null) {
    if (token[1] !== undefined) {
      values.push(token[1]);
    }
  }
  return values;
}

describe("Backend Pydantic <-> Frontend Contract Alignment", () => {
  it("matches every frontend Literal enum set against backend Python schemas and contracts", () => {
    const commonSource = fs.readFileSync(COMMON_SCHEMA_PATH, "utf-8");
    const contractsSource = fs.readFileSync(CONTRACTS_PATH, "utf-8");

    expect([...ATTEMPT_STATUS_VALUES]).toEqual(
      extractPythonLiteral(commonSource, "AttemptStatus"),
    );
    expect([...EVIDENCE_FLAG_STATUS_VALUES]).toEqual(
      extractPythonLiteral(commonSource, "EvidenceFlagStatus"),
    );
    expect([...FINDING_CLASSIFICATION_VALUES]).toEqual(
      extractPythonLiteral(commonSource, "FindingClassification"),
    );
    expect([...FINDING_SEVERITY_VALUES]).toEqual(
      extractPythonLiteral(commonSource, "FindingSeverity"),
    );
    expect([...INBOX_THREAD_STATUS_VALUES]).toEqual(
      extractPythonLiteral(commonSource, "InboxThreadStatus"),
    );
    expect([...SKILL_ID_VALUES]).toEqual(
      extractPythonLiteral(commonSource, "SkillId"),
    );

    expect([...EVIDENCE_ID_VALUES]).toEqual(
      extractPythonLiteral(contractsSource, "EvidenceId"),
    );
    expect([...FACT_STATEMENT_ID_VALUES]).toEqual(
      extractPythonLiteral(contractsSource, "FactStatementId"),
    );
    expect([...FACT_OR_ASSUMPTION_VALUES]).toEqual(
      extractPythonLiteral(contractsSource, "FactOrAssumption"),
    );
    expect([...FINDING_ID_VALUES]).toEqual(
      extractPythonLiteral(contractsSource, "FindingId"),
    );
    expect([...THREAD_ID_VALUES]).toEqual(
      extractPythonLiteral(contractsSource, "ThreadId"),
    );
    expect([...DATA_SENSITIVITY_TIER_VALUES]).toEqual(
      extractPythonLiteral(contractsSource, "DataSensitivityTier"),
    );
    expect([...REGULATORY_POLICY_ID_VALUES]).toEqual(
      extractPythonLiteral(contractsSource, "RegulatoryPolicyId"),
    );
    expect([...NOTIFICATION_DECISION_ID_VALUES]).toEqual(
      extractPythonLiteral(contractsSource, "NotificationDecisionId"),
    );
    expect([...CONTAINMENT_ACTION_ID_VALUES]).toEqual(
      extractPythonLiteral(contractsSource, "ContainmentActionId"),
    );
    expect([...TONE_CRITERION_ID_VALUES]).toEqual(
      extractPythonLiteral(contractsSource, "ToneCriterionId"),
    );
    expect([...TONE_EVALUATION_MODE_VALUES]).toEqual(
      extractPythonLiteral(contractsSource, "ToneEvaluationMode"),
    );
    expect([...FALLBACK_REASON_VALUES]).toEqual(
      extractPythonLiteral(contractsSource, "FallbackReason"),
    );
    expect([...GRADING_SUMMARY_MODE_VALUES]).toEqual(
      extractPythonLiteral(contractsSource, "GradingSummaryMode"),
    );
  });

  it("matches all static scenario option lists and IDs against backend/app/data/scenario.json", () => {
    const rawScenario = JSON.parse(
      fs.readFileSync(SCENARIO_JSON_PATH, "utf-8"),
    ) as {
      evidence_index: Array<{ id: string }>;
      fact_vs_assumption_statements: Array<{ id: string }>;
      triage_findings: Array<{ id: string }>;
      classification_options: string[];
      severity_options: string[];
      data_sensitivity_options: string[];
      regulatory_policy_options: Array<{ id: string }>;
      notification_decision_options: Array<{ id: string }>;
      containment_action_options: Array<{ id: string }>;
      inbox_threads: Array<{ id: string }>;
    };

    expect(rawScenario.evidence_index.map((e) => e.id)).toEqual([
      ...EVIDENCE_ID_VALUES,
    ]);
    expect(rawScenario.fact_vs_assumption_statements.map((f) => f.id)).toEqual([
      ...FACT_STATEMENT_ID_VALUES,
    ]);
    expect(rawScenario.triage_findings.map((f) => f.id)).toEqual([
      ...FINDING_ID_VALUES,
    ]);
    expect(rawScenario.classification_options).toEqual([
      ...FINDING_CLASSIFICATION_VALUES,
    ]);
    expect(rawScenario.severity_options).toEqual([...FINDING_SEVERITY_VALUES]);
    expect(rawScenario.data_sensitivity_options).toEqual([
      ...DATA_SENSITIVITY_TIER_VALUES,
    ]);
    expect(rawScenario.regulatory_policy_options.map((o) => o.id)).toEqual([
      ...REGULATORY_POLICY_ID_VALUES,
    ]);
    expect(rawScenario.notification_decision_options.map((o) => o.id)).toEqual([
      ...NOTIFICATION_DECISION_ID_VALUES,
    ]);
    expect(rawScenario.containment_action_options.map((o) => o.id)).toEqual([
      ...CONTAINMENT_ACTION_ID_VALUES,
    ]);
    expect(rawScenario.inbox_threads.map((t) => t.id)).toEqual([
      ...THREAD_ID_VALUES,
    ]);
  });

  it("parses full Health, Scenario, AttemptHydration, 38-item SubmitAttempt, and workspace mutation payloads accurately", async () => {
    const healthPayload: HealthResponse = {
      status: "ok",
      database: "connected",
      service: "cloudvault-api",
      version: "0.1.0",
      environment: "development",
    };
    const scenarioPayload = makeScenarioFixture();
    const submittedResult = makeSubmitResultFixture(5);
    const hydratedPayload = makeAttemptFixture({
      status: "submitted",
      revision: 5,
      submitted_at: "2026-11-18T10:05:00Z",
      evidence_items: [
        {
          evidence_id: "E1",
          opened_at: "2026-11-18T09:21:00Z",
          flag_status: "flagged_critical",
          notes: "Public s3:GetObject allowed",
          updated_at: "2026-11-18T09:22:00Z",
        },
      ],
      triage_decisions: [
        {
          finding_id: "F1",
          classification: null,
          severity: null,
          notes: "Initial draft",
          updated_at: "2026-11-18T09:23:00Z",
        },
      ],
      result: submittedResult,
    });

    const draftResponsePayload = {
      attempt_id: hydratedPayload.attempt_id,
      revision: 4,
      ...EMPTY_SUBMISSION,
      correlated_evidence_ids: ["E1", "E2", "E3", "E4"],
      data_sensitivity: "Restricted / KYC-PII",
      regulatory_policy_ids: ["GDPR_ART_33", "SOC2_CC6_1", "INTERNAL_IR_POLICY"],
      notification_decision: "escalate_dpo_assess_72h",
      containment_actions: ["restrict_public_bucket_access"],
      containment_order: ["restrict_public_bucket_access"],
      updated_at: "2026-11-18T09:50:00Z",
    };

    const replyResponsePayload = {
      attempt_id: hydratedPayload.attempt_id,
      revision: 3,
      reply_id: "44444444-4444-4444-8444-444444444444",
      thread_id: "dpo_legal",
      reply_text: "Confirmed verified findings.",
      submitted_at: "2026-11-18T09:40:00Z",
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(healthPayload)))
      .mockResolvedValueOnce(new Response(JSON.stringify(scenarioPayload)))
      .mockResolvedValueOnce(new Response(JSON.stringify(hydratedPayload)))
      .mockResolvedValueOnce(new Response(JSON.stringify(replyResponsePayload)))
      .mockResolvedValueOnce(new Response(JSON.stringify(draftResponsePayload)))
      .mockResolvedValueOnce(new Response(JSON.stringify(submittedResult)));

    const client = new CloudVaultApiClient({ fetchImpl: fetchMock });

    const health = await client.getHealth();
    expect(health.database).toBe("connected");

    const scenario = await client.getScenario();
    expect(scenario.classification_options).toEqual([
      "True Positive",
      "False Positive",
    ]);

    const attempt = await client.getAttempt(hydratedPayload.attempt_id);
    expect(attempt.triage_decisions[0]?.classification).toBeNull();
    expect(attempt.result?.skill_scores).toHaveLength(3);
    const totalScoreItems = attempt.result?.skill_scores.reduce(
      (sum, skill) => sum + skill.items.length,
      0,
    );
    expect(totalScoreItems).toBe(38);
    expect(attempt.result?.tone_provenance).toHaveLength(3);

    const reply = await client.createInboxReply(
      hydratedPayload.attempt_id,
      "dpo_legal",
      { expected_revision: 2, reply_text: "Confirmed verified findings." },
    );
    expect("thread_status" in reply).toBe(false);

    const draft = await client.saveSubmissionDraft(hydratedPayload.attempt_id, {
      expected_revision: 3,
      submission: EMPTY_SUBMISSION,
    });
    expect("submission" in draft).toBe(false);
    expect(draft.correlated_evidence_ids).toEqual(["E1", "E2", "E3", "E4"]);

    const submitted = await client.submitAttempt(hydratedPayload.attempt_id, {
      expected_revision: 4,
    });
    expect(submitted.total_score).toBe(84);
    expect(submitted.max_total_score).toBe(100);
    expect(submitted.grading_summary_mode).toBe("deterministic_only");
  });
});
