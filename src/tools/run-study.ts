import { z } from "zod";
import { SimulatteClient } from "../client.js";
import type { RunStudyResponse } from "../types.js";

export const runStudySchema = z.object({
  sku: z.enum([
    "concept-viability",
    "claim-credibility",
    "brand-identity-test",
    "message-resonance",
    "price-sensitivity",
    "feature-priority",
    // "ad-copy" removed 2026-06-09 — ACT deprecated
    // "email-subject-test",  // EST deferred to Phase 2 — founder 2026-06-09
    "b2b-committee",
    "conjoint",
    "iris-pulse",
    "card-sort",
    "open-end",
    "ab-backlog",
    // "polarization-stress-test" folded into PreFlight v2 — task #210 PST-FOLD-001 (2026-06-11)
    "name-test",
    "founder-positioning",
    "ad-concept-resonance",
    "depth-interview",
    "custom-study",
    "iat",
    "counterfactual-positioning",
    "personalization-sensitivity",
    "regulated-claim-preflight",
    "volume-forecast",
    "brand-tracker",
    "creative-audit",
  ]),
  inputs: z.record(z.unknown()).describe("SKU-specific study inputs"),
  persona_pool_id: z
    .string()
    .optional()
    .describe(
      "ID of persona pool to use. Sent under the field name the chosen SKU expects (population_id, persona_pool, ...)"
    ),
  sample_size: z
    .number()
    .int()
    .min(1)
    .max(500)
    .optional()
    .describe("Number of synthetic personas to run (default varies by SKU)"),
});

export type RunStudyInput = z.infer<typeof runStudySchema>;

export const runStudyTool = {
  name: "simulatte_run_study",
  description:
    "Run a Simulatte synthetic research study. Choose from 26 SKUs covering concept testing, pricing, messaging, B2B committee simulation, depth interviews, and more. Returns a study_id you can poll with simulatte_get_results.",
  inputSchema: runStudySchema,
};

type PoolField =
  | "population_id"
  | "persona_pool"
  | "persona_pool_id"
  | "target_persona_pool_id";

/**
 * The body field each worker SKU endpoint reads the pool id from. The
 * worker's request models don't agree on a name, so one field can't serve
 * them all. null = the endpoint takes no pool. Line refs are the request
 * models in simulatte-forge-worker main.py.
 */
export const SKU_POOL_FIELD: Record<RunStudyInput["sku"], PoolField | null> = {
  "concept-viability": "population_id",            // ConceptViabilityRequest :9411
  "founder-positioning": "population_id",          // FounderPositioningRequest :9783
  "custom-study": "population_id",                 // shares ConceptViabilityRequest
  "claim-credibility": "persona_pool",             // ClaimCredibilityRequest :15898
  "brand-identity-test": "persona_pool",           // BrandIdentityTestRequest :16017
  "message-resonance": "persona_pool",             // MessageResonanceRequest :17542
  "price-sensitivity": "persona_pool",             // PriceSensitivityRequest :21176
  "feature-priority": "persona_pool",              // FeaturePriorityRequest :25369
  "ad-concept-resonance": "persona_pool",          // IrisStaticAdRequest :26757
  "name-test": "persona_pool",                     // NameTestRequest :31704
  "iris-pulse": "persona_pool",                    // PulseRequest :3365
  "card-sort": "persona_pool",                     // CardSortRequest :32788
  "ab-backlog": "persona_pool",                    // AbBacklogRequest :35638
  "open-end": "persona_pool",                      // OpenEndRequest :36134
  "conjoint": "persona_pool",                      // CbcRequest :37049
  "b2b-committee": "persona_pool_id",              // B2bCommitteeRequest :42121
  "depth-interview": "persona_pool_id",            // DepthInterviewRequest :42593
  "counterfactual-positioning": "persona_pool_id", // CounterfactualPositioningRequest :44856
  "iat": "persona_pool_id",                        // raw body, v1_iat :45136
  "personalization-sensitivity": "target_persona_pool_id", // :45580
  "creative-audit": "target_persona_pool_id",      // CreativeAuditRequest :46630
  "brand-tracker": "target_persona_pool_id",       // _BrandTrackerRequest :49623
  "volume-forecast": null,                         // exposure_engine VolumeForecastRequest
  "regulated-claim-preflight": null,               // hidden: 410 for every caller (:50284)
};

export async function handleRunStudy(
  client: SimulatteClient,
  input: RunStudyInput
): Promise<RunStudyResponse> {
  const { sku, inputs, persona_pool_id, sample_size } = input;
  const body: Record<string, unknown> = { ...inputs };
  const poolField = SKU_POOL_FIELD[sku];
  if (persona_pool_id && poolField) body[poolField] = persona_pool_id;
  if (sample_size) body.sample_size = sample_size;
  return client.post<RunStudyResponse>(`/v1/forge/${sku}`, body);
}
