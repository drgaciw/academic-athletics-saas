/**
 * Tests for JevScorer & Jev Definition of Done (DoD) Rubrics
 */

import { describe, it, expect, jest, beforeEach, afterEach } from '@jest/globals';
import {
  JevScorer,
  jevScore,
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
    ];

    it('contains all 6 expected rubrics and resolves each by id', () => {
      expect(ALL_JEV_DOD_RUBRICS).toHaveLength(6);
      expect(ALL_JEV_DOD_RUBRICS.map((r) => r.id)).toEqual(expectedIds);

      for (const id of expectedIds) {
        const rubric = getJevDoDRubricById(id);
        expect(rubric).toBeDefined();
        expect(rubric?.id).toBe(id);
      }

      expect(getJevDoDRubricById('does-not-exist')).toBeUndefined();
    });

    it('generates valid wire payloads and contains all expected question keys for all 6 rubrics', () => {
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
  });
});
