// The output contract of every agent that asks a model: the zod schema its answer must match, which
// is also the JSON schema the model is given. tests/contracts.test.ts checks each one against a valid
// and an invalid answer, checks that it converts to JSON schema, and fails when a new agent calls a
// model without being listed here.
import { z } from 'zod';
import { a11yOutputSchema } from './a11y/agent';
import { opCasesSchema } from './api/agent';
import { bugOutputSchema } from './bug/agent';
import { dataOutputSchema } from './data/agent';
import { executionOutputSchema } from './execution/agent';
import { exploreOutputSchema } from './explore/agent';
import { flakyOutputSchema } from './flaky/agent';
import { generatorOutputSchema } from './generator/agent';
import { healingOutputSchema } from './healing/agent';
import { judgeOutputSchema } from './judge';
import { planSchema } from './planner/agent';
import { releaseOutputSchema } from './release/agent';
import { reporterOutputSchema } from './reporter/agent';
import { requirementOutputSchema } from './requirement/agent';
import { storygenOutputSchema } from './storygen/agent';
import { reviewOutputSchema } from './review/agent';
import { selectionOutputSchema } from './selection/agent';
import { sqlOutputSchema } from './sql/agent';
import { readTestCases } from './testcase';
import { automateOutputSchema } from './testcase/steps';
import { testCasesOutputSchema } from './story/testcases';
import { triageOutputSchema } from './triage/agent';
import { usabilityOutputSchema } from './usability/agent';

/** Agent folder (or file) in src/ → its output schema. The api agent's depends on the operation. */
export const AGENT_OUTPUT_CONTRACTS = {
  a11y: a11yOutputSchema,
  api: opCasesSchema({
    operationId: 'createOrder',
    method: 'post',
    path: '/orders',
    summary: 'Place an order',
    requestSchema: { type: 'object' },
    statuses: [202, 400],
    secured: true,
  }),
  bug: bugOutputSchema,
  data: dataOutputSchema,
  execution: executionOutputSchema,
  explore: exploreOutputSchema,
  flaky: flakyOutputSchema,
  generator: generatorOutputSchema,
  healing: healingOutputSchema,
  judge: judgeOutputSchema,
  planner: planSchema,
  release: releaseOutputSchema,
  reporter: reporterOutputSchema,
  requirement: requirementOutputSchema,
  storygen: storygenOutputSchema,
  review: reviewOutputSchema,
  sql: sqlOutputSchema,
  selection: selectionOutputSchema,
  /** story/testcases.ts: the model rewords the rules' test cases from a story (the parser asks no model). */
  story: testCasesOutputSchema,
  /** testcase/steps.ts: the code inside each step; the schema has a field for each step of the case. */
  testcase: automateOutputSchema(
    readTestCases('Title: A case\n\nSteps:\n1. Click Login -> the error says "Username is required"')[0]!,
  ),
  triage: triageOutputSchema,
  usability: usabilityOutputSchema,
} satisfies Record<string, z.ZodType>;

export type ContractedAgent = keyof typeof AGENT_OUTPUT_CONTRACTS;
