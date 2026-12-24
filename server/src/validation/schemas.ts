import { z } from 'zod';

export const carrierInputSchema = z.object({
  id: z.string().optional(),
  carrierName: z.string().trim().min(1, 'Carrier name is required').max(200),
  outgoingShare: z.coerce.number().finite().min(0).max(100),
  incomingShare: z.coerce.number().finite().min(0).max(100),
  incomingRevenueRate: z.coerce.number().finite().min(0),
  outgoingCostRate: z.coerce.number().finite().min(0)
});

export const multiCarrierSimulationSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().max(240).optional(),
  description: z.string().max(1000).optional(),
  sourceOperator: z.string().trim().max(120).optional(),
  destinationCountry: z.string().trim().max(120).optional().nullable(),
  destinationOperator: z.string().trim().max(200).optional().nullable(),
  isSaved: z.boolean().optional(),
  isApproved: z.boolean().optional(),
  outgoingMinutes: z.coerce.number().finite().min(0),
  incomingMinutes: z.coerce.number().finite().min(0),
  outgoingRevenueRate: z.coerce.number().finite().min(0),
  sourceSimulationId: z.string().optional(),
  carriers: z.array(carrierInputSchema).max(100).optional()
});

export const approveScenarioSchema = z.object({
  scenarioId: z.string().optional(),
  scenarioName: z.string().trim().min(1).max(240).optional(),
  sourceSimulationName: z.string().trim().max(240).optional(),
  outgoingMinutes: z.coerce.number().finite().min(0).optional(),
  incomingMinutes: z.coerce.number().finite().min(0).optional(),
  outgoingRevenueRate: z.coerce.number().finite().min(0).optional(),
  carriers: z.array(carrierInputSchema).max(100).optional()
});

export const singleSimulationSchema = z.object({
  outgoingMinutes: z.coerce.number().finite().min(0).default(0),
  incomingMinutes: z.coerce.number().finite().min(0).default(0),
  outgoingShare: z.coerce.number().finite().min(0).default(0),
  incomingShare: z.coerce.number().finite().min(0).default(0),
  incomingRevenueRate: z.coerce.number().finite().min(0).default(0),
  outgoingCostRate: z.coerce.number().finite().min(0).default(0),
  outgoingRevenueRate: z.coerce.number().finite().min(0).default(0),
  interconnectCostRate: z.coerce.number().finite().min(0).default(0),
  cableCapacityCost: z.coerce.number().finite().min(0).default(0)
});

export const executiveOverviewQuerySchema = z.object({
  mode: z.enum(['saved_simulations', 'actual_records', 'demo_sample']).optional(),
  country: z.string().trim().max(120).optional(),
  operator: z.string().trim().max(200).optional(),
  search: z.string().trim().max(200).optional(),
  period: z.string().trim().max(20).optional()
});

export const rankingsQuerySchema = z.object({
  country: z.string().trim().max(120).optional(),
  operator: z.string().trim().max(200).optional(),
  search: z.string().trim().max(200).optional(),
  rankBy: z.enum(['profitMarginPct', 'netProfit']).optional(),
  sortBy: z
    .enum([
      'country',
      'operator',
      'incomingMinutes',
      'outgoingMinutes',
      'totalRevenue',
      'wholesaleCost',
      'netProfit',
      'profitMarginPct'
    ])
    .optional(),
  sortDir: z.enum(['asc', 'desc']).optional()
});

export const trafficRevenueQuerySchema = z.object({
  mode: z.enum(['saved_simulations', 'actual_records', 'demo_sample']).optional(),
  country: z.string().trim().max(120).optional(),
  operator: z.string().trim().max(200).optional(),
  period: z.string().trim().max(20).optional(),
  direction: z.enum(['BOTH', 'INCOMING', 'OUTGOING']).optional(),
  performance: z.enum(['ALL', 'Strong', 'Healthy', 'Low Margin', 'Loss-Making']).optional(),
  search: z.string().trim().max(200).optional()
});

export const intelligenceQuerySchema = z.object({
  mode: z.enum(['saved_simulations', 'actual_records', 'demo_sample']).optional(),
  country: z.string().trim().max(120).optional(),
  operator: z.string().trim().max(200).optional(),
  period: z.string().trim().max(20).optional(),
  category: z
    .enum([
      'ALL',
      'INCREASE_PROFITABILITY',
      'REVIEW_WHOLESALE_RATES',
      'OPTIMISE_TRAFFIC_DISTRIBUTION',
      'INVESTIGATE_HIGH_COSTS',
      'IMPROVE_REVENUE_CONTRIBUTION',
      'MONITOR_COMMERCIAL_PERFORMANCE'
    ])
    .optional(),
  severity: z.enum(['ALL', 'critical', 'warning', 'opportunity', 'info']).optional(),
  search: z.string().trim().max(200).optional()
});

export const whatIfValuesSchema = z.object({
  outgoingMinutes: z.coerce.number().finite().min(0),
  incomingMinutes: z.coerce.number().finite().min(0),
  outgoingRevenueRate: z.coerce.number().finite().min(0),
  incomingRevenueRate: z.coerce.number().finite().min(0),
  outgoingCostRate: z.coerce.number().finite().min(0),
  outgoingShare: z.coerce.number().finite().min(0).max(100).optional(),
  incomingShare: z.coerce.number().finite().min(0).max(100).optional()
});

export const whatIfRequestSchema = z.object({
  country: z.string().trim().min(1).max(120),
  operator: z.string().trim().min(1).max(200),
  currency: z.string().trim().max(10).optional(),
  current: whatIfValuesSchema,
  proposedScenarios: z
    .array(whatIfValuesSchema.extend({ name: z.string().trim().min(1).max(120) }))
    .min(1)
    .max(6)
});

export const forecastQuerySchema = z.object({
  mode: z.enum(['actual_records', 'demo_sample']).optional(),
  country: z.string().trim().max(120).optional(),
  operator: z.string().trim().max(200).optional(),
  direction: z.enum(['BOTH', 'INCOMING', 'OUTGOING']).optional(),
  horizon: z.coerce
    .number()
    .int()
    .refine(v => v === 3 || v === 6 || v === 12, { message: 'horizon must be 3, 6, or 12 months' })
    .optional(),
  model: z.enum(['auto', 'moving_average', 'exponential_smoothing', 'linear_trend', 'seasonal']).optional(),
  scenario: z.enum(['conservative', 'base', 'optimistic']).optional(),
  format: z.enum(['csv', 'xlsx']).optional()
});

export const optimizationCarrierSchema = z.object({
  carrierName: z.string().trim().min(1).max(200),
  currentOutgoingShare: z.coerce.number().finite().min(0).max(100),
  currentIncomingShare: z.coerce.number().finite().min(0).max(100),
  incomingRevenueRate: z.coerce.number().finite().min(0),
  outgoingCostRate: z.coerce.number().finite().min(0),
  minOutgoingShare: z.coerce.number().finite().min(0).max(100).optional(),
  maxOutgoingShare: z.coerce.number().finite().min(0).max(100).optional(),
  minIncomingShare: z.coerce.number().finite().min(0).max(100).optional(),
  maxIncomingShare: z.coerce.number().finite().min(0).max(100).optional()
});

export const trafficOptimizationSchema = z.object({
  country: z.string().trim().min(1).max(120),
  outgoingMinutes: z.coerce.number().finite().min(0),
  incomingMinutes: z.coerce.number().finite().min(0),
  outgoingRevenueRate: z.coerce.number().finite().min(0),
  currency: z.string().trim().max(10).optional(),
  objective: z.enum(['MAX_NET_PROFIT', 'MIN_WHOLESALE_COST', 'BALANCED_DIVERSIFIED']).optional(),
  maxShiftPct: z.coerce.number().finite().min(0).max(100).optional(),
  constraintsConfigured: z.boolean().optional(),
  carriers: z.array(optimizationCarrierSchema).min(1).max(50)
});

export const rateSensitivitySchema = z.object({
  country: z.string().trim().min(1).max(120),
  outgoingMinutes: z.coerce.number().finite().min(0),
  incomingMinutes: z.coerce.number().finite().min(0),
  outgoingRevenueRate: z.coerce.number().finite().min(0),
  currency: z.string().trim().max(10).optional(),
  carriers: z.array(carrierInputSchema).min(1).max(50),
  deltasPct: z.array(z.coerce.number().finite().min(-90).max(200)).max(21).optional()
});

export const dataSourceScheduleSchema = z.object({
  scheduleInterval: z.enum(['MANUAL', 'HOURLY', 'DAILY', 'WEEKLY']),
  enabled: z.boolean(),
  maxRetries: z.coerce.number().int().min(0).max(5).optional(),
  notes: z.string().max(1000).optional()
});

export const stagedValidateSchema = z.object({
  stageId: z.string().uuid(),
  columnMapping: z.record(z.string(), z.string()).optional(),
  rowOverrides: z.record(z.string(), z.record(z.string(), z.union([z.string(), z.number()]))).optional(),
  persistAudit: z.boolean().optional()
});

export const stagedCommitSchema = z.object({
  stageId: z.string().uuid(),
  strategy: z.enum(['VERSION_HISTORY', 'SKIP_DUPLICATES', 'APPEND_ONLY']),
  dataSourceLabel: z.string().trim().max(120).optional(),
  provenance: z.enum(['ACTUAL', 'MANUAL', 'ESTIMATED', 'IMPORTED']).optional()
});

export const roleEnumSchema = z.enum([
  'ADMINISTRATOR',
  'ANALYST',
  'COMMERCIAL_MANAGER',
  'APPROVER',
  'VIEWER'
]);

export const bootstrapAdminSchema = z.object({
  email: z.string().trim().email('Valid email required').max(180),
  displayName: z.string().trim().min(2, 'Display name required').max(120),
  password: z.string().min(10, 'Password must be at least 10 characters').max(200)
});

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email required').max(180),
  password: z.string().min(1, 'Password is required').max(200)
});

export const createUserSchema = z.object({
  email: z.string().trim().email('Valid email required').max(180),
  displayName: z.string().trim().min(2).max(120),
  password: z.string().min(10, 'Password must be at least 10 characters').max(200),
  role: roleEnumSchema
});

export const updateUserSchema = z.object({
  displayName: z.string().trim().min(2).max(120).optional(),
  role: roleEnumSchema.optional(),
  isActive: z.boolean().optional(),
  newPassword: z.string().min(10, 'Password must be at least 10 characters').max(200).optional()
});

export const securityPolicySchema = z.object({
  preventSelfApproval: z.boolean().optional(),
  requireCommentOnReject: z.boolean().optional(),
  requireCommentOnChanges: z.boolean().optional(),
  sessionTtlMinutes: z.coerce.number().int().min(15).max(10080).optional()
});

export const approvalSubmitSchema = z.object({
  scenarioRefId: z.string().optional(),
  scenarioName: z.string().trim().min(2).max(240),
  sourceSimulationName: z.string().trim().max(240).optional(),
  destinationCountry: z.string().trim().max(120).optional(),
  destinationOperator: z.string().trim().max(200).optional(),
  assignedApproverId: z.string().optional().nullable(),
  submissionNotes: z.string().max(2000).optional(),
  baselineVarianceProfit: z.coerce.number().finite().optional().nullable(),
  currency: z.string().trim().max(10).optional(),
  outgoingMinutes: z.coerce.number().finite().min(0),
  incomingMinutes: z.coerce.number().finite().min(0),
  outgoingRevenueRate: z.coerce.number().finite().min(0),
  carriers: z.array(carrierInputSchema).min(1).max(100),
  submitImmediately: z.boolean().optional()
});

export const approvalDecisionSchema = z.object({
  action: z.enum(['START_REVIEW', 'APPROVE', 'REJECT', 'REQUEST_CHANGES']),
  comment: z.string().max(2000).optional()
});

export const approvalNewVersionSchema = z.object({
  outgoingMinutes: z.coerce.number().finite().min(0).optional(),
  incomingMinutes: z.coerce.number().finite().min(0).optional(),
  outgoingRevenueRate: z.coerce.number().finite().min(0).optional(),
  carriers: z.array(carrierInputSchema).min(1).max(100).optional(),
  submissionNotes: z.string().max(2000).optional(),
  submitImmediately: z.boolean().optional()
});

export function formatZodError(err: z.ZodError): string {
  return err.issues.map(i => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
}
