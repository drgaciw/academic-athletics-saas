/**
 * AI Evaluation Framework - Scorers Module
 *
 * Exports all scorer implementations and utilities
 */

// Types
export type {
  Scorer,
  ScorerResult,
  ScoringContext,
  ExactMatchScorerConfig,
  SemanticSimilarityScorerConfig,
  LLMJudgeScorerConfig,
  PrecisionRecallScorerConfig,
  RecallAtKScorerConfig,
  EvaluationRubric,
  RubricCriterion,
  AggregatedMetrics,
  CategoryMetrics,
  ScorerMetrics,
  TestCaseResult,
  DeepEqualityResult,
  Difference,
  JevQuestionType,
  JevNoulQuestion,
  JevChoiceQuestion,
  JevScoreQuestion,
  JevQuestion,
  JevRubric,
  JevWireQuestion,
  JevPayload,
  JevDecisionAction,
  JevQuestionEvaluation,
  JevScorerConfig,
} from './types';

// Exact Match Scorer
export { ExactMatchScorer, exactMatch } from './exact-match';

// Semantic Similarity Scorer
export {
  SemanticSimilarityScorer,
  semanticSimilarity,
} from './semantic-similarity';

// LLM Judge Scorer
export { LLMJudgeScorer, llmJudge, CommonRubrics } from './llm-judge';

// Jev Scorer & DoD Rubrics
export {
  JevScorer,
  jevScore,
  resolveWireModel,
  buildJevPayload,
  normalizeJevResponse,
  JevDoDRubrics,
  ALL_JEV_DOD_RUBRICS,
  getJevDoDRubricById,
} from './jev-scorer';

// Precision/Recall/F1 Scorer
export {
  PrecisionRecallScorer,
  precisionScorer,
  recallScorer,
  f1Scorer,
} from './precision-recall';

// Recall@K Scorer
export {
  RecallAtKScorer,
  RecallAtKSuite,
  recallAtK,
  CommonRecallConfigs,
} from './recall-at-k';

// Metrics and Aggregation
export {
  calculateMetrics,
  formatMetricsReport,
  metricsToJSON,
  metricsToCSV,
} from './metrics';
