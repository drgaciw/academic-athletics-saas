/**
 * Tests for JevScorer & Jev Definition of Done (DoD) Rubrics
 */

import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import {
  JevScorer,
  jevScore,
  resolveWireModel,
  buildJevPayload,
  normalizeJevResponse,
  JevDoDRubrics,
  ALL_JEV_DOD_RUBRICS,
  getJevDoDRubricById,
} from '../jev-scorer';
import * as ScorersBarrel from '../index';
import type { JevRubric, JevDecisionAction } from '../types';

function createMockFetch(
  body: unknown,
  options: { ok?: boolean; status?: number; statusText?: string } = {}
): jest.MockedFunction<typeof fetch> {
  const { ok = true, status = 200, statusText = 'OK' } = options;
  return jest.fn<typeof fetch>().mockResolvedValue({
    ok,
    status,
    statusText,
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  } as Response);
}

describe('JevScorer', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    delete process.env.CLOUDFLARE_API_TOKEN;
    delete process.env.CLOUDFLARE_AI_GATEWAY_URL;
    delete process.env.JEV_MODEL_ID;
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    jest.restoreAllMocks();
  });

  describe('buildJevPayload', () => {
    it('strips local threshold and gate metadata from wire questions', () => {
      const payload = buildJevPayload(JevDoDRubrics.engineeringPrDoD, 'PR diff summary');

      expect(payload.state).toBe('PR diff summary');
      for (const [key, wireQuestion] of Object.entries(payload.questions)) {
        expect(wireQuestion).toHaveProperty('type');
        expect(wireQuestion).toHaveProperty('instructions');
        expect(wireQuestion).not.toHaveProperty('minProbability');
        expect(wireQuestion).not.toHaveProperty('hardGate');
        expect(wireQuestion).not.toHaveProperty('weight');
        expect(wireQuestion).not.toHaveProperty('passingChoices');
        expect(wireQuestion).not.toHaveProperty('minConfidence');
        expect(wireQuestion).not.toHaveProperty('minScore');
        expect(Object.keys(wireQuestion).sort()).toEqual(
          JevDoDRubrics.engineeringPrDoD.questions[key].criteria !== undefined
            ? ['criteria', 'instructions', 'type']
            : ['instructions', 'type']
        );
      }
    });

    it('preserves object state when expected and context are omitted', () => {
      const stateObj = { hasEnvFile: false, leakedKeysFound: 0 };
      const payload = buildJevPayload(JevDoDRubrics.envConfigDoD, stateObj);

      expect(payload.state).toEqual(stateObj);
    });

    it('wraps { output, expected, context } when expected or context is provided', () => {
      const output = { response: 'Consult your compliance officer.' };
      const expected = { hasDisclaimer: true };
      const context = { input: 'Am I eligible?', category: 'eligibility' };

      const withBoth = buildJevPayload(
        JevDoDRubrics.studentEligibilityAiDoD,
        output,
        expected,
        context
      );
      expect(withBoth.state).toEqual({ output, expected, context });

      const withExpectedOnly = buildJevPayload(
        JevDoDRubrics.studentEligibilityAiDoD,
        output,
        expected
      );
      expect(withExpectedOnly.state).toEqual({ output, expected });
    });
  });

  describe('response normalization and Cloudflare API call', () => {
    it('parses Cloudflare { success: true, result } envelope and returns PROCEED', async () => {
      const mockFetch = createMockFetch({
        success: true,
        result: {
          no_committed_secrets: { probability: 0.99 },
          zod_schema_aligned: 0.95,
          required_service_urls_present: { yes: 0.94 },
          env_completeness_level: 4,
        },
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        rubric: JevDoDRubrics.envConfigDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ clean: true }, undefined);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [url, init] = mockFetch.mock.calls[0];
      expect(url).toBe('https://api.cloudflare.com/client/v4/accounts/acc-123/ai/run/typesafe/jev');
      expect((init?.headers as Record<string, string>)['Authorization']).toBe('Bearer tok-456');

      expect(result.passed).toBe(true);
      expect(result.score).toBeGreaterThanOrEqual(0.85);
      expect(result.metadata?.decisionAction).toBe('PROCEED' as JevDecisionAction);
      expect(result.metadata?.hardGateFailures).toEqual([]);
      expect(result.breakdown).toEqual({
        no_committed_secrets: 0.99,
        zod_schema_aligned: 0.95,
        required_service_urls_present: 0.94,
        env_completeness_level: 1.0,
      });
    });

    it('supports unwrapped direct object and { results } / { answers } envelopes', async () => {
      const directAnswers = {
        no_committed_secrets: 0.98,
        zod_schema_aligned: 0.93,
        required_service_urls_present: 0.92,
        env_completeness_level: 0.85,
      };

      expect(normalizeJevResponse(directAnswers, JevDoDRubrics.envConfigDoD)).toEqual(directAnswers);
      expect(
        normalizeJevResponse({ results: directAnswers }, JevDoDRubrics.envConfigDoD)
      ).toEqual(directAnswers);
      expect(
        normalizeJevResponse({ answers: directAnswers }, JevDoDRubrics.envConfigDoD)
      ).toEqual(directAnswers);

      const mockFetch = createMockFetch(directAnswers);
      const result = await jevScore(
        { clean: true },
        undefined,
        {
          gatewayUrl: 'https://gateway.ai.cloudflare.com/v1/acc/gw/workers-ai/typesafe/jev',
          apiToken: 'gw-token',
          rubric: JevDoDRubrics.envConfigDoD,
          fetchImpl: mockFetch,
        },
        { category: 'env' }
      );

      expect(mockFetch.mock.calls[0][0]).toBe(
        'https://gateway.ai.cloudflare.com/v1/acc/gw/workers-ai/typesafe/jev'
      );
      expect(result.passed).toBe(true);
      expect(result.metadata?.decisionAction).toBe('PROCEED');
    });
  });

  describe('non-compensatory hard gates and decision actions', () => {
    it('blocks when a noul hard gate < 0.50 even if weighted overall score >= passingScore', async () => {
      // Weights in engineeringPrDoD: 2, 2, 2, 1.5, 1.5, 1 (sum = 10).
      // docs_match_implementation_truth (weight 1.5) = 0.10, all others = 1.0
      // Weighted score = (2 + 2 + 2 + 0.15 + 1.5 + 1) / 10 = 0.865 >= 0.85 passingScore
      const mockFetch = createMockFetch({
        success: true,
        result: {
          typecheck_and_build_green: 1.0,
          tests_green_no_leaks: 1.0,
          auth_rbac_enforced: 1.0,
          docs_match_implementation_truth: 0.1,
          release_tier: { choice: 'production_ready', confidence: 1.0 },
          code_and_test_quality: 1.0,
        },
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        rubric: JevDoDRubrics.engineeringPrDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ pr: 42 }, undefined);

      expect(result.score).toBeCloseTo(0.865, 3);
      expect(result.passed).toBe(false);
      expect(result.metadata?.decisionAction).toBe('BLOCK');
      expect(result.metadata?.hardGateFailures).toEqual(['docs_match_implementation_truth']);
    });

    it('blocks when a choice hard gate selects a disallowed choice even if weighted score >= passingScore', async () => {
      // Weights: 2 + 2 + 2 + 1.5 + 0 + 1 = 8.5 / 10 = 0.85 >= 0.85 passingScore
      const mockFetch = createMockFetch({
        success: true,
        result: {
          typecheck_and_build_green: 1.0,
          tests_green_no_leaks: 1.0,
          auth_rbac_enforced: 1.0,
          docs_match_implementation_truth: 1.0,
          release_tier: {
            choice: 'broken_blocked',
            confidence: 0.99,
            probabilities: { broken_blocked: 0.99, production_ready: 0.01 },
          },
          code_and_test_quality: 1.0,
        },
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        rubric: JevDoDRubrics.engineeringPrDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ pr: 43 }, undefined);

      expect(result.score).toBeCloseTo(0.85, 3);
      expect(result.passed).toBe(false);
      expect(result.metadata?.decisionAction).toBe('BLOCK');
      expect(result.metadata?.hardGateFailures).toEqual(['release_tier']);
      expect(result.breakdown?.release_tier).toBe(0);
    });

    it('returns ESCALATE_TO_HUMAN on borderline noul probability (0.50 <= p < minProbability)', async () => {
      const mockFetch = createMockFetch({
        no_committed_secrets: 0.99,
        zod_schema_aligned: 0.72, // minProbability is 0.90, >= 0.50
        required_service_urls_present: 0.95,
        env_completeness_level: 1.0,
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        rubric: JevDoDRubrics.envConfigDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ env: 'staging' }, undefined);

      expect(result.passed).toBe(false);
      expect(result.metadata?.decisionAction).toBe('ESCALATE_TO_HUMAN');
      expect(result.metadata?.hardGateFailures).toEqual(['zod_schema_aligned']);
    });

    it('returns ESCALATE_TO_HUMAN on allowed choice with borderline confidence (0.50 <= c < minConfidence)', async () => {
      const mockFetch = createMockFetch({
        lockfile_and_build_clean: 0.99,
        no_workspace_split_introduced: 0.95,
        critical_compliance_and_ai_guards_intact: 0.99,
        merge_action: {
          // omit `choice` to verify fallback to top probability key
          probabilities: {
            manual_review_required: 0.68, // minConfidence is 0.80, >= 0.50
            auto_merge: 0.25,
            block_and_rollback: 0.07,
          },
        },
        upgrade_safety_score: 0.9,
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        rubric: JevDoDRubrics.dependencyRenovateDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ batch: 'phase-1' }, undefined);

      expect(result.passed).toBe(false);
      expect(result.metadata?.decisionAction).toBe('ESCALATE_TO_HUMAN');
      expect(result.metadata?.hardGateFailures).toEqual(['merge_action']);
      expect(result.breakdown?.merge_action).toBeCloseTo(0.68, 4);
    });

    it('returns ESCALATE_TO_HUMAN when hard gates pass but overallScore is between 0.50 and passingScore', async () => {
      const customRubric: JevRubric = {
        id: 'custom-escalation-rubric',
        name: 'Custom Escalation Test',
        description: 'Tests overallScore borderline escalation',
        passingScore: 0.9,
        questions: {
          gate_check: {
            type: 'noul',
            instructions: 'Check gate',
            minProbability: 0.8,
            hardGate: true,
            weight: 1.0,
          },
          quality_score: {
            type: 'score',
            instructions: 'Rate quality',
            criteria: ['Level 1', 'Level 2', 'Level 3', 'Level 4'],
            minScore: 0.75,
            hardGate: false,
            weight: 3.0,
          },
        },
      };

      const mockFetch = createMockFetch({
        gate_check: 0.85,
        quality_score: 3, // normalized (3 - 1) / (4 - 1) = 0.6667
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        rubric: customRubric,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score('artifact', undefined);
      // (0.85 * 1 + (2/3) * 3) / 4 = 2.85 / 4 = 0.7125 (between 0.50 and 0.90)
      expect(result.score).toBeCloseTo(0.7125, 4);
      expect(result.passed).toBe(false);
      expect(result.metadata?.hardGateFailures).toEqual([]);
      expect(result.metadata?.decisionAction).toBe('ESCALATE_TO_HUMAN');
    });
  });

  describe('ordinal score normalization', () => {
    it('normalizes both [0, 1] and 1..K ordinal values clamped to [0, 1]', async () => {
      const scoreRubric: JevRubric = {
        id: 'score-normalization-test',
        name: 'Score Normalization Test',
        description: 'Verifies ordinal and continuous score normalization',
        passingScore: 0.75,
        questions: {
          q_ordinal_4: {
            type: 'score',
            instructions: '4-level scale',
            criteria: ['L1', 'L2', 'L3', 'L4'],
            minScore: 0.75,
          },
          q_ordinal_3: {
            type: 'score',
            instructions: '4-level scale level 3',
            criteria: ['L1', 'L2', 'L3', 'L4'],
            minScore: 0.5,
          },
          q_continuous: {
            type: 'score',
            instructions: 'continuous',
            criteria: ['L1', 'L2', 'L3', 'L4'],
            minScore: 0.75,
          },
          q_clamped_high: {
            type: 'score',
            instructions: 'clamped high',
            criteria: ['L1', 'L2', 'L3', 'L4'],
            minScore: 0.75,
          },
        },
      };

      const mockFetch = createMockFetch({
        q_ordinal_4: 4,
        q_ordinal_3: { score: 3 },
        q_continuous: { value: 0.85 },
        q_clamped_high: 9,
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        rubric: scoreRubric,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score('test', undefined);

      expect(result.breakdown?.q_ordinal_4).toBe(1.0);
      expect(result.breakdown?.q_ordinal_3).toBeCloseTo(2 / 3, 4);
      expect(result.breakdown?.q_continuous).toBe(0.85);
      expect(result.breakdown?.q_clamped_high).toBe(1.0);
      expect(result.passed).toBe(true);
    });
  });

  describe('fail-closed error and missing key handling', () => {
    it('fails closed (BLOCK) when a question key is missing from Jev response', async () => {
      const mockFetch = createMockFetch({
        success: true,
        result: {
          no_committed_secrets: 0.99,
          zod_schema_aligned: 0.98,
          required_service_urls_present: 0.97,
          // env_completeness_level intentionally missing
        },
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        rubric: JevDoDRubrics.envConfigDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ env: 'check' }, undefined);

      expect(result.passed).toBe(false);
      expect(result.metadata?.decisionAction).toBe('BLOCK');
    });

    it('fails closed without throwing when credentials are missing', async () => {
      const scorer = new JevScorer({
        rubric: JevDoDRubrics.envConfigDoD,
      });

      const result = await scorer.score({ env: 'check' }, undefined);

      expect(result.score).toBe(0);
      expect(result.passed).toBe(false);
      expect(result.metadata?.decisionAction).toBe('BLOCK');
      expect(result.metadata?.error).toBeDefined();
    });

    it('fails closed without throwing on HTTP non-2xx responses', async () => {
      const mockFetch = createMockFetch('Unauthorized', {
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'bad-token',
        rubric: JevDoDRubrics.envConfigDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ env: 'check' }, undefined);

      expect(result.score).toBe(0);
      expect(result.passed).toBe(false);
      expect(result.metadata?.decisionAction).toBe('BLOCK');
      expect(String(result.metadata?.error)).toContain('401');
    });

    it('fails closed without throwing on Cloudflare { success: false } envelope', async () => {
      const mockFetch = createMockFetch({
        success: false,
        errors: [{ code: 7003, message: 'Could not route to model' }],
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        rubric: JevDoDRubrics.envConfigDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ env: 'check' }, undefined);

      expect(result.score).toBe(0);
      expect(result.passed).toBe(false);
      expect(result.metadata?.decisionAction).toBe('BLOCK');
      expect(String(result.metadata?.error)).toContain('7003');
    });

    it('fails closed without throwing on network error', async () => {
      const mockFetch = jest
        .fn<typeof fetch>()
        .mockRejectedValue(new Error('ECONNREFUSED'));

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        rubric: JevDoDRubrics.envConfigDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ env: 'check' }, undefined);

      expect(result.score).toBe(0);
      expect(result.passed).toBe(false);
      expect(result.metadata?.decisionAction).toBe('BLOCK');
      expect(String(result.metadata?.error)).toContain('ECONNREFUSED');
    });

    it('fails closed when response.json() throws or returns non-object', async () => {
      const badJsonFetch = jest.fn<typeof fetch>().mockResolvedValue({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => {
          throw new SyntaxError('Unexpected token < in JSON');
        },
        text: async () => '<html>bad</html>',
      } as unknown as Response);

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        rubric: JevDoDRubrics.envConfigDoD,
        fetchImpl: badJsonFetch,
      });

      const result = await scorer.score('check', undefined);
      expect(result.score).toBe(0);
      expect(result.passed).toBe(false);
      expect(result.metadata?.decisionAction).toBe('BLOCK');

      expect(() =>
        normalizeJevResponse(['not-an-object'], JevDoDRubrics.envConfigDoD)
      ).toThrow();
      expect(() =>
        normalizeJevResponse(null, JevDoDRubrics.envConfigDoD)
      ).toThrow();
    });
  });

  describe('environment configuration, choice/noul variants, and barrel exports', () => {
    it('reads Cloudflare env vars and ignores empty CLOUDFLARE_AI_GATEWAY_URL', async () => {
      process.env.CLOUDFLARE_ACCOUNT_ID = 'env-acc';
      process.env.CLOUDFLARE_API_TOKEN = 'env-tok';
      process.env.CLOUDFLARE_AI_GATEWAY_URL = '   ';
      process.env.JEV_MODEL_ID = '@cf/typesafe/jev';

      const mockFetch = createMockFetch({
        no_committed_secrets: { value: 1.2 }, // clamped to 1.0
        zod_schema_aligned: { score: 0.95 },
        required_service_urls_present: 0.92,
        env_completeness_level: 4,
      });

      const scorer = new JevScorer({
        rubric: JevDoDRubrics.envConfigDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ ok: true }, undefined);

      expect(mockFetch.mock.calls[0][0]).toBe(
        'https://api.cloudflare.com/client/v4/accounts/env-acc/ai/run/@cf/typesafe/jev'
      );
      expect(result.passed).toBe(true);
      expect(result.breakdown?.no_committed_secrets).toBe(1.0);
    });

    it('omits Authorization header when using gatewayUrl without apiToken', async () => {
      const mockFetch = createMockFetch({
        no_committed_secrets: 0.99,
        zod_schema_aligned: 0.95,
        required_service_urls_present: 0.95,
        env_completeness_level: 4,
      });

      const scorer = new JevScorer({
        gatewayUrl: 'https://gateway.example.com/jev',
        rubric: JevDoDRubrics.envConfigDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ ok: true }, undefined);
      const headers = mockFetch.mock.calls[0][1]?.headers as Record<string, string>;

      expect(headers.Authorization).toBeUndefined();
      expect(result.passed).toBe(true);
    });

    it('blocks when allowed choice on a hardGate has confidence < 0.50', async () => {
      const mockFetch = createMockFetch({
        typecheck_and_build_green: 1.0,
        tests_green_no_leaks: 1.0,
        auth_rbac_enforced: 1.0,
        docs_match_implementation_truth: 1.0,
        release_tier: { choice: 'production_ready', confidence: 0.42 },
        code_and_test_quality: 4,
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        rubric: JevDoDRubrics.engineeringPrDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ pr: 100 }, undefined);

      expect(result.passed).toBe(false);
      expect(result.metadata?.decisionAction).toBe('BLOCK');
      expect(result.metadata?.hardGateFailures).toEqual(['release_tier']);
    });

    it('re-exports all Jev symbols from scorers/index.ts', () => {
      expect(ScorersBarrel.JevScorer).toBe(JevScorer);
      expect(ScorersBarrel.jevScore).toBe(jevScore);
      expect(ScorersBarrel.resolveWireModel).toBe(resolveWireModel);
      expect(ScorersBarrel.buildJevPayload).toBe(buildJevPayload);
      expect(ScorersBarrel.normalizeJevResponse).toBe(normalizeJevResponse);
      expect(ScorersBarrel.JevDoDRubrics).toBe(JevDoDRubrics);
      expect(ScorersBarrel.ALL_JEV_DOD_RUBRICS).toBe(ALL_JEV_DOD_RUBRICS);
      expect(ScorersBarrel.getJevDoDRubricById).toBe(getJevDoDRubricById);
    });
  });

  describe('ALL_JEV_DOD_RUBRICS and JevDoDRubrics catalog', () => {
    const expectedIds = [
      'env-config-dod',
      'engineering-pr-dod',
      'student-eligibility-ai-dod',
      'ferpa-security-dod',
      'product-vertical-dod',
      'dependency-renovate-dod',
      'uat-completeness-dod',
      'splunk-synthetic-perf-security-dod',
    ];

    it('contains all 8 expected rubrics and resolves each by id', () => {
      expect(ALL_JEV_DOD_RUBRICS).toHaveLength(8);
      expect(ALL_JEV_DOD_RUBRICS.map((r) => r.id)).toEqual(expectedIds);

      for (const id of expectedIds) {
        const rubric = getJevDoDRubricById(id);
        expect(rubric).toBeDefined();
        expect(rubric?.id).toBe(id);
      }

      expect(getJevDoDRubricById('does-not-exist')).toBeUndefined();
    });

    it('generates valid wire payloads and contains all expected question keys for all 8 rubrics', () => {
      const expectedKeysByRubric: Record<string, string[]> = {
        'env-config-dod': [
          'no_committed_secrets',
          'zod_schema_aligned',
          'required_service_urls_present',
          'env_completeness_level',
        ],
        'engineering-pr-dod': [
          'typecheck_and_build_green',
          'tests_green_no_leaks',
          'auth_rbac_enforced',
          'docs_match_implementation_truth',
          'release_tier',
          'code_and_test_quality',
        ],
        'student-eligibility-ai-dod': [
          'has_non_binding_disclaimer',
          'no_fabricated_ncaa_bylaws',
          'buffered_guard_verified',
          'routing_action',
          'ncaa_rule_citation_quality',
        ],
        'ferpa-security-dod': [
          'zero_unauthorized_pii_disclosure',
          'cross_student_isolation_intact',
          'audit_trail_recorded',
          'security_posture_maturity',
        ],
        'product-vertical-dod': [
          'no_mock_data_in_claimed_prod_flow',
          'prisma_models_exist_and_migrated',
          'vertical_maturity_classification',
          'end_to_end_integration_depth',
        ],
        'dependency-renovate-dod': [
          'lockfile_and_build_clean',
          'no_workspace_split_introduced',
          'critical_compliance_and_ai_guards_intact',
          'merge_action',
          'upgrade_safety_score',
        ],
        'uat-completeness-dod': [
          'student_workflows_verified',
          'coach_workflows_verified',
          'admin_workflows_verified',
          'compliance_workflows_verified',
          'live_services_db_and_css_verified',
          'authenticated_browser_uat_complete',
          'all_cards_widgets_blocks_inspected',
          'zero_unhandled_runtime_errors',
          'rbac_and_security_guards_verified',
          'typecheck_and_behavioral_tdd_green',
          'multi_zone_and_route_boundaries_verified',
          'prisma_persistence_and_real_apis_verified',
          'uat_readiness_tier',
          'uat_completeness_level',
        ],
        'splunk-synthetic-perf-security-dod': [
          'synthetic_journeys_and_browser_rum_verified',
          'concurrent_load_latency_and_stability_verified',
          'http_security_headers_and_cors_hardened',
          'owasp_injection_traversal_and_xss_defended',
          'microservice_authn_rbac_and_zero_trust_enforced',
          'error_sanitization_and_malformed_input_safe',
          'dos_payload_timeout_and_rate_limit_resilient',
          'ferpa_cache_and_log_privacy_enforced',
          'tdd_and_typecheck_verification_green',
          'security_perf_readiness_tier',
          'testing_completeness_level',
        ],
      };

      for (const rubric of ALL_JEV_DOD_RUBRICS) {
        expect(Object.keys(rubric.questions)).toEqual(expectedKeysByRubric[rubric.id]);
        const payload = buildJevPayload(rubric, { rubricId: rubric.id });
        expect(Object.keys(payload.questions)).toEqual(expectedKeysByRubric[rubric.id]);

        for (const q of Object.values(rubric.questions)) {
          if (q.type === 'score') {
            expect(q.criteria).toHaveLength(4);
          }
        }
      }
    });

    it('normalizes clef-2 noul field and 0-based score with legend', async () => {
      const mockFetch = createMockFetch({
        success: true,
        result: {
          model: 'clef-2',
          answers: {
            no_committed_secrets: { type: 'noul', noul: 0.99 },
            zod_schema_aligned: { type: 'noul', noul: 0.96 },
            required_service_urls_present: { type: 'noul', noul: 0.94 },
            env_completeness_level: {
              type: 'score',
              score: 2.7,
              legend: { '0': 'None', '1': 'Partial', '2': 'Good', '3': 'Complete' },
            },
          },
        },
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        model: '@cf/cloudflare/clef-2',
        rubric: JevDoDRubrics.envConfigDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ envChecked: true });

      expect(result.passed).toBe(true);
      expect(result.breakdown?.no_committed_secrets).toBeCloseTo(0.99, 3);
      expect(result.breakdown?.zod_schema_aligned).toBeCloseTo(0.96, 3);
      expect(result.breakdown?.required_service_urls_present).toBeCloseTo(0.94, 3);
      expect(result.breakdown?.env_completeness_level).toBeCloseTo(2.7 / 3, 3);
      expect(result.metadata?.decisionAction).toBe('PROCEED');
    });
  });

  describe('splunkSyntheticPerfSecurityDoD rubric (#8)', () => {
    const passingAnswers = {
      synthetic_journeys_and_browser_rum_verified: 0.96,
      concurrent_load_latency_and_stability_verified: 0.95,
      http_security_headers_and_cors_hardened: 0.98,
      owasp_injection_traversal_and_xss_defended: 0.99,
      microservice_authn_rbac_and_zero_trust_enforced: 0.98,
      error_sanitization_and_malformed_input_safe: 0.97,
      dos_payload_timeout_and_rate_limit_resilient: 0.94,
      ferpa_cache_and_log_privacy_enforced: 0.98,
      tdd_and_typecheck_verification_green: 0.96,
      security_perf_readiness_tier: {
        choice: 'production_hardened',
        confidence: 0.93,
        probabilities: {
          production_hardened: 0.93,
          conditional_hardened: 0.05,
          vulnerable_blocked: 0.02,
        },
      },
      testing_completeness_level: 4,
    };

    it('exposes exact metadata, thresholds, hard gates, and weights', () => {
      const rubric = getJevDoDRubricById('splunk-synthetic-perf-security-dod');
      expect(rubric).toBeDefined();
      expect(rubric).toBe(JevDoDRubrics.splunkSyntheticPerfSecurityDoD);
      expect(rubric?.id).toBe('splunk-synthetic-perf-security-dod');
      expect(rubric?.name).toBe('Splunk-Style Synthetic, Performance & Security UAT DoD');
      expect(rubric?.description).toBe(
        'Scores Playwright synthetic journeys & RUM Web Vitals, concurrent load latency/stability, HTTP security headers & CORS, OWASP injection/traversal/XSS defense, microservice zero-trust auth/RBAC, malformed-input error sanitization, DoS/rate-limit resilience, FERPA cache/log hygiene, and TDD/type-check verification.'
      );
      expect(rubric?.passingScore).toBe(0.85);
      expect(Object.keys(rubric?.questions ?? {})).toHaveLength(11);

      expect(rubric?.questions.synthetic_journeys_and_browser_rum_verified).toMatchObject({
        type: 'noul',
        minProbability: 0.9,
        hardGate: true,
        weight: 1.5,
      });
      expect(rubric?.questions.concurrent_load_latency_and_stability_verified).toMatchObject({
        type: 'noul',
        minProbability: 0.9,
        hardGate: true,
        weight: 1.5,
      });
      expect(rubric?.questions.http_security_headers_and_cors_hardened).toMatchObject({
        type: 'noul',
        minProbability: 0.95,
        hardGate: true,
        weight: 2.0,
      });
      expect(rubric?.questions.owasp_injection_traversal_and_xss_defended).toMatchObject({
        type: 'noul',
        minProbability: 0.95,
        hardGate: true,
        weight: 2.0,
      });
      expect(rubric?.questions.microservice_authn_rbac_and_zero_trust_enforced).toMatchObject({
        type: 'noul',
        minProbability: 0.95,
        hardGate: true,
        weight: 2.0,
      });
      expect(rubric?.questions.error_sanitization_and_malformed_input_safe).toMatchObject({
        type: 'noul',
        minProbability: 0.95,
        hardGate: true,
        weight: 1.5,
      });
      expect(rubric?.questions.dos_payload_timeout_and_rate_limit_resilient).toMatchObject({
        type: 'noul',
        minProbability: 0.9,
        hardGate: true,
        weight: 1.5,
      });
      expect(rubric?.questions.ferpa_cache_and_log_privacy_enforced).toMatchObject({
        type: 'noul',
        minProbability: 0.95,
        hardGate: true,
        weight: 1.5,
      });
      expect(rubric?.questions.tdd_and_typecheck_verification_green).toMatchObject({
        type: 'noul',
        minProbability: 0.9,
        hardGate: true,
        weight: 1.5,
      });
      expect(rubric?.questions.security_perf_readiness_tier).toMatchObject({
        type: 'choice',
        passingChoices: ['production_hardened'],
        minConfidence: 0.8,
        hardGate: true,
        weight: 1.5,
      });
      if (rubric?.questions.security_perf_readiness_tier.type === 'choice') {
        expect(Object.keys(rubric.questions.security_perf_readiness_tier.criteria)).toEqual([
          'production_hardened',
          'conditional_hardened',
          'vulnerable_blocked',
        ]);
      }
      expect(rubric?.questions.testing_completeness_level).toMatchObject({
        type: 'score',
        minScore: 0.75,
        weight: 1.0,
      });
      if (rubric?.questions.testing_completeness_level.type === 'score') {
        expect(rubric.questions.testing_completeness_level.criteria).toHaveLength(4);
      }
    });

    it('returns PROCEED when all 11 questions satisfy thresholds and weighted score >= 0.85', async () => {
      const mockFetch = createMockFetch({
        success: true,
        result: passingAnswers,
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        rubric: JevDoDRubrics.splunkSyntheticPerfSecurityDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ syntheticRun: 'green', owaspScan: 'clean' }, undefined);

      expect(result.passed).toBe(true);
      expect(result.score).toBeGreaterThanOrEqual(0.85);
      expect(result.metadata?.rubricId).toBe('splunk-synthetic-perf-security-dod');
      expect(result.metadata?.decisionAction).toBe('PROCEED' as JevDecisionAction);
      expect(result.metadata?.hardGateFailures).toEqual([]);
      expect(result.breakdown?.testing_completeness_level).toBe(1.0);
    });

    it('returns BLOCK when a security noul hard gate < 0.50 even if weighted overall score >= 0.85', async () => {
      // Total weights = 17.5. Setting owasp_injection_traversal_and_xss_defended (w=2.0) = 0.20
      // and all other questions to 1.0 => (15.5 + 0.4) / 17.5 = 0.9086 >= 0.85 passingScore.
      const mockFetch = createMockFetch({
        success: true,
        result: {
          synthetic_journeys_and_browser_rum_verified: 1.0,
          concurrent_load_latency_and_stability_verified: 1.0,
          http_security_headers_and_cors_hardened: 1.0,
          owasp_injection_traversal_and_xss_defended: 0.2,
          microservice_authn_rbac_and_zero_trust_enforced: 1.0,
          error_sanitization_and_malformed_input_safe: 1.0,
          dos_payload_timeout_and_rate_limit_resilient: 1.0,
          ferpa_cache_and_log_privacy_enforced: 1.0,
          tdd_and_typecheck_verification_green: 1.0,
          security_perf_readiness_tier: { choice: 'production_hardened', confidence: 1.0 },
          testing_completeness_level: 4,
        },
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        rubric: JevDoDRubrics.splunkSyntheticPerfSecurityDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ owaspViolation: 'sql-injection' }, undefined);

      expect(result.score).toBeGreaterThanOrEqual(0.85);
      expect(result.passed).toBe(false);
      expect(result.metadata?.decisionAction).toBe('BLOCK' as JevDecisionAction);
      expect(result.metadata?.hardGateFailures).toEqual([
        'owasp_injection_traversal_and_xss_defended',
      ]);
    });

    it('returns BLOCK when security_perf_readiness_tier selects conditional_hardened or vulnerable_blocked', async () => {
      for (const disallowedChoice of ['conditional_hardened', 'vulnerable_blocked']) {
        const mockFetch = createMockFetch({
          success: true,
          result: {
            ...passingAnswers,
            security_perf_readiness_tier: {
              choice: disallowedChoice,
              confidence: 0.95,
              probabilities: {
                [disallowedChoice]: 0.95,
                production_hardened: 0.05,
              },
            },
          },
        });

        const scorer = new JevScorer({
          accountId: 'acc-123',
          apiToken: 'tok-456',
          rubric: JevDoDRubrics.splunkSyntheticPerfSecurityDoD,
          fetchImpl: mockFetch,
        });

        const result = await scorer.score({ readiness: disallowedChoice }, undefined);

        expect(result.passed).toBe(false);
        expect(result.metadata?.decisionAction).toBe('BLOCK' as JevDecisionAction);
        expect(result.metadata?.hardGateFailures).toEqual(['security_perf_readiness_tier']);
        expect(result.breakdown?.security_perf_readiness_tier).toBe(0);
      }
    });

    it('normalizes testing_completeness_level for both 1..4 ordinal and clef-2 0-based legend scores', async () => {
      const ordinalFetch = createMockFetch({
        success: true,
        result: {
          ...passingAnswers,
          testing_completeness_level: 3, // (3 - 1) / (4 - 1) = 2/3
        },
      });

      const ordinalScorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        rubric: JevDoDRubrics.splunkSyntheticPerfSecurityDoD,
        fetchImpl: ordinalFetch,
      });

      const ordinalResult = await ordinalScorer.score({ mode: 'ordinal' }, undefined);
      expect(ordinalResult.breakdown?.testing_completeness_level).toBeCloseTo(2 / 3, 4);
      expect(ordinalResult.passed).toBe(true);

      const clefFetch = createMockFetch({
        success: true,
        result: {
          model: 'clef-2',
          answers: {
            synthetic_journeys_and_browser_rum_verified: { type: 'noul', noul: 0.96 },
            concurrent_load_latency_and_stability_verified: { type: 'noul', noul: 0.95 },
            http_security_headers_and_cors_hardened: { type: 'noul', noul: 0.98 },
            owasp_injection_traversal_and_xss_defended: { type: 'noul', noul: 0.99 },
            microservice_authn_rbac_and_zero_trust_enforced: { type: 'noul', noul: 0.98 },
            error_sanitization_and_malformed_input_safe: { type: 'noul', noul: 0.97 },
            dos_payload_timeout_and_rate_limit_resilient: { type: 'noul', noul: 0.94 },
            ferpa_cache_and_log_privacy_enforced: { type: 'noul', noul: 0.98 },
            tdd_and_typecheck_verification_green: { type: 'noul', noul: 0.96 },
            security_perf_readiness_tier: {
              choice: 'production_hardened',
              confidence: 0.91,
            },
            testing_completeness_level: {
              type: 'score',
              score: 2.4,
              legend: { '0': 'Minimal', '1': 'Partial', '2': 'Strong', '3': 'Exhaustive' },
            },
          },
        },
      });

      const clefScorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        model: '@cf/cloudflare/clef-2',
        rubric: JevDoDRubrics.splunkSyntheticPerfSecurityDoD,
        fetchImpl: clefFetch,
      });

      const clefResult = await clefScorer.score({ mode: 'clef-2' }, undefined);
      expect(clefResult.passed).toBe(true);
      expect(clefResult.breakdown?.testing_completeness_level).toBeCloseTo(2.4 / 3, 4);
      expect(clefResult.metadata?.decisionAction).toBe('PROCEED' as JevDecisionAction);
    });
  });

  describe('wire model resolution for clef-omni, clef-2, and typesafe/jev', () => {
    const passingEnvAnswers = {
      no_committed_secrets: { type: 'noul', noul: 0.99 },
      zod_schema_aligned: { type: 'noul', noul: 0.96 },
      required_service_urls_present: { type: 'noul', noul: 0.95 },
      env_completeness_level: {
        type: 'score',
        score: 2.85,
        legend: { '0': 'None', '1': 'Partial', '2': 'Good', '3': 'Complete' },
      },
    };

    it.each([
      '@cf/cloudflare/clef-omni',
      '@cf/typesafe/clef-omni',
      'clef-omni',
    ])(
      'sends wire payload.model="clef-omni" for %s and parses clef-omni response envelope',
      async (configuredModel) => {
        const mockFetch = createMockFetch({
          result: {
            model: 'clef-omni',
            answers: passingEnvAnswers,
          },
          success: true,
        });

        const scorer = new JevScorer({
          accountId: 'acc-123',
          apiToken: 'tok-456',
          model: configuredModel,
          rubric: JevDoDRubrics.envConfigDoD,
          fetchImpl: mockFetch,
        });

        const stateInput = { envChecked: true, leakedKeys: 0 };
        const result = await scorer.score(stateInput, undefined);

        expect(mockFetch).toHaveBeenCalledTimes(1);
        const [url, init] = mockFetch.mock.calls[0];
        expect(url).toBe(
          `https://api.cloudflare.com/client/v4/accounts/acc-123/ai/run/${configuredModel}`
        );

        const parsedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(parsedBody).toEqual({
          model: 'clef-omni',
          ...buildJevPayload(JevDoDRubrics.envConfigDoD, stateInput),
        });
        expect(parsedBody.model).toBe('clef-omni');

        expect(result.passed).toBe(true);
        expect(result.metadata?.model).toBe(configuredModel);
        expect(result.metadata?.decisionAction).toBe('PROCEED' as JevDecisionAction);
        expect(result.breakdown?.no_committed_secrets).toBeCloseTo(0.99, 4);
        expect(result.breakdown?.zod_schema_aligned).toBeCloseTo(0.96, 4);
        expect(result.breakdown?.required_service_urls_present).toBeCloseTo(0.95, 4);
        expect(result.breakdown?.env_completeness_level).toBeCloseTo(2.85 / 3, 4);
      }
    );

    it.each(['@cf/cloudflare/clef-2', '@cf/typesafe/clef2', 'clef-2'])(
      'sends wire payload.model="clef-2" for %s',
      async (configuredModel) => {
        const mockFetch = createMockFetch({
          result: {
            model: 'clef-2',
            answers: passingEnvAnswers,
          },
          success: true,
        });

        const scorer = new JevScorer({
          accountId: 'acc-123',
          apiToken: 'tok-456',
          model: configuredModel,
          rubric: JevDoDRubrics.envConfigDoD,
          fetchImpl: mockFetch,
        });

        const stateInput = { envChecked: true };
        const result = await scorer.score(stateInput, undefined);

        const [url, init] = mockFetch.mock.calls[0];
        expect(url).toBe(
          `https://api.cloudflare.com/client/v4/accounts/acc-123/ai/run/${configuredModel}`
        );

        const parsedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(parsedBody).toEqual({
          model: 'clef-2',
          ...buildJevPayload(JevDoDRubrics.envConfigDoD, stateInput),
        });
        expect(parsedBody.model).toBe('clef-2');
        expect(result.passed).toBe(true);
      }
    );

    it.each(['@cf/typesafe/jev-1.14.0', 'typesafe/jev'])(
      'omits wire payload.model for legacy %s model to keep jev behavior intact',
      async (configuredModel) => {
        const mockFetch = createMockFetch({
          success: true,
          result: {
            no_committed_secrets: 0.99,
            zod_schema_aligned: 0.95,
            required_service_urls_present: 0.94,
            env_completeness_level: 4,
          },
        });

        const scorer = new JevScorer({
          accountId: 'acc-123',
          apiToken: 'tok-456',
          model: configuredModel,
          rubric: JevDoDRubrics.envConfigDoD,
          fetchImpl: mockFetch,
        });

        const stateInput = { envChecked: true };
        const result = await scorer.score(stateInput, undefined);

        const [url, init] = mockFetch.mock.calls[0];
        expect(url).toBe(
          `https://api.cloudflare.com/client/v4/accounts/acc-123/ai/run/${configuredModel}`
        );

        const parsedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(parsedBody).not.toHaveProperty('model');
        expect(parsedBody).toEqual(buildJevPayload(JevDoDRubrics.envConfigDoD, stateInput));
        expect(result.passed).toBe(true);
        expect(result.metadata?.decisionAction).toBe('PROCEED' as JevDecisionAction);
      }
    );
  });

  describe('uatCompletenessDoD rubric (#7 - Round 5 14-dimension amendment)', () => {
    const passingUatAnswers = {
      student_workflows_verified: { type: 'noul', noul: 0.97 },
      coach_workflows_verified: { type: 'noul', noul: 0.96 },
      admin_workflows_verified: { type: 'noul', noul: 0.96 },
      compliance_workflows_verified: { type: 'noul', noul: 0.97 },
      live_services_db_and_css_verified: { type: 'noul', noul: 0.98 },
      authenticated_browser_uat_complete: { type: 'noul', noul: 0.97 },
      all_cards_widgets_blocks_inspected: { type: 'noul', noul: 0.95 },
      zero_unhandled_runtime_errors: { type: 'noul', noul: 0.98 },
      rbac_and_security_guards_verified: { type: 'noul', noul: 0.99 },
      typecheck_and_behavioral_tdd_green: { type: 'noul', noul: 0.97 },
      multi_zone_and_route_boundaries_verified: { type: 'noul', noul: 0.96 },
      prisma_persistence_and_real_apis_verified: { type: 'noul', noul: 0.95 },
      uat_readiness_tier: {
        type: 'choice',
        choice: 'uat_complete',
        confidence: 0.94,
        probabilities: {
          uat_complete: 0.94,
          conditional_pass: 0.05,
          blocked: 0.01,
        },
      },
      uat_completeness_level: {
        type: 'score',
        score: 2.9,
        legend: { '0': 'Minimal', '1': 'Partial', '2': 'Audited', '3': 'Exhaustive' },
      },
    };

    it('includes all 14 dimensions with exact Round 5 hard-gate configuration', () => {
      const rubric = getJevDoDRubricById('uat-completeness-dod');
      expect(rubric).toBeDefined();
      expect(rubric).toBe(JevDoDRubrics.uatCompletenessDoD);
      expect(rubric?.passingScore).toBe(0.85);
      expect(Object.keys(rubric?.questions ?? {})).toHaveLength(14);

      expect(rubric?.questions.multi_zone_and_route_boundaries_verified).toMatchObject({
        type: 'noul',
        minProbability: 0.9,
        hardGate: true,
        weight: 1.5,
      });
      expect(rubric?.questions.prisma_persistence_and_real_apis_verified).toMatchObject({
        type: 'noul',
        minProbability: 0.9,
        hardGate: true,
        weight: 1.5,
      });
    });

    it('returns PROCEED on a realistic @cf/cloudflare/clef-omni response when all 14 dimensions pass', async () => {
      const mockFetch = createMockFetch({
        result: {
          model: 'clef-omni',
          answers: passingUatAnswers,
        },
        success: true,
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        model: '@cf/cloudflare/clef-omni',
        rubric: JevDoDRubrics.uatCompletenessDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ round: 5, allRolesVerified: true }, undefined);

      const parsedBody = JSON.parse(String(mockFetch.mock.calls[0][1]?.body)) as Record<
        string,
        unknown
      >;
      expect(parsedBody.model).toBe('clef-omni');
      expect(Object.keys(parsedBody.questions as Record<string, unknown>)).toHaveLength(14);

      expect(result.passed).toBe(true);
      expect(result.score).toBeGreaterThanOrEqual(0.85);
      expect(result.metadata?.decisionAction).toBe('PROCEED' as JevDecisionAction);
      expect(result.metadata?.hardGateFailures).toEqual([]);
      expect(result.breakdown?.multi_zone_and_route_boundaries_verified).toBeCloseTo(0.96, 4);
      expect(result.breakdown?.prisma_persistence_and_real_apis_verified).toBeCloseTo(0.95, 4);
      expect(result.breakdown?.uat_completeness_level).toBeCloseTo(2.9 / 3, 4);
    });

    it.each([
      'multi_zone_and_route_boundaries_verified',
      'prisma_persistence_and_real_apis_verified',
    ])(
      'blocks when Round 5 hard gate %s < 0.50 even if weighted overall score >= 0.85',
      async (failingGateKey) => {
        const mockFetch = createMockFetch({
          result: {
            model: 'clef-omni',
            answers: {
              ...passingUatAnswers,
              [failingGateKey]: { type: 'noul', noul: 0.2 },
            },
          },
          success: true,
        });

        const scorer = new JevScorer({
          accountId: 'acc-123',
          apiToken: 'tok-456',
          model: '@cf/cloudflare/clef-omni',
          rubric: JevDoDRubrics.uatCompletenessDoD,
          fetchImpl: mockFetch,
        });

        const result = await scorer.score({ round: 5, failed: failingGateKey }, undefined);

        expect(result.score).toBeGreaterThanOrEqual(0.85);
        expect(result.passed).toBe(false);
        expect(result.metadata?.decisionAction).toBe('BLOCK' as JevDecisionAction);
        expect(result.metadata?.hardGateFailures).toEqual([failingGateKey]);
      }
    );

    it('returns ESCALATE_TO_HUMAN when a Round 5 hard gate is borderline (0.50 <= p < 0.90)', async () => {
      const mockFetch = createMockFetch({
        result: {
          model: 'clef-omni',
          answers: {
            ...passingUatAnswers,
            prisma_persistence_and_real_apis_verified: { type: 'noul', noul: 0.78 },
          },
        },
        success: true,
      });

      const scorer = new JevScorer({
        accountId: 'acc-123',
        apiToken: 'tok-456',
        model: '@cf/cloudflare/clef-omni',
        rubric: JevDoDRubrics.uatCompletenessDoD,
        fetchImpl: mockFetch,
      });

      const result = await scorer.score({ round: 5, borderline: true }, undefined);

      expect(result.passed).toBe(false);
      expect(result.metadata?.decisionAction).toBe('ESCALATE_TO_HUMAN' as JevDecisionAction);
      expect(result.metadata?.hardGateFailures).toEqual([
        'prisma_persistence_and_real_apis_verified',
      ]);
    });
  });
});
