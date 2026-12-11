import { z } from 'zod';

export const AdvisingLiveSectionSchema = z.object({
  section: z.string(),
  instructor: z.string().default(''),
  room: z.string().default(''),
  days: z.string().default(''),
  timeFrom: z.string().default(''),
  timeTo: z.string().default(''),
  capacity: z.number().default(0),
  enrolled: z.number().default(0),
  availableSeats: z.number().default(0),
  isFull: z.boolean().default(false),
});

export type AdvisingLiveSection = z.infer<typeof AdvisingLiveSectionSchema>;

export const AdvisingStudentInfoSchema = z.object({
  studentId: z.string().default(''),
  studentName: z.string().default(''),
  collegeCode: z.string().default(''),
  majorCode: z.string().default(''),
  planYear: z.string().default(''),
});

export type AdvisingStudentInfo = z.infer<typeof AdvisingStudentInfoSchema>;

export const AdvisingRecommendedCourseSchema = z.object({
  rank: z.number().default(0),
  courseNumber: z.string(),
  courseName: z.string(),
  creditHours: z.number().default(3),
  requirementType: z.string().default('إجباري تخصص'),
  unlocksCount: z.number().default(0),
  peerPassPct: z.number().default(0),
  priorityScore: z.number().default(0),
  priorityFormula: z.string().default(''),
  isCoreMajor: z.boolean().default(false),
  conditionalPrereq: z.string().optional(),
  linkedLabOf: z.string().optional(),
  liveSections: z.array(AdvisingLiveSectionSchema).optional(),
});

export type AdvisingRecommendedCourse = z.infer<typeof AdvisingRecommendedCourseSchema>;

export const AdvisingRegisteredCourseSchema = z.object({
  courseNumber: z.string(),
  courseName: z.string(),
  creditHours: z.number().default(3),
  requirementType: z.string().default(''),
});

export type AdvisingRegisteredCourse = z.infer<typeof AdvisingRegisteredCourseSchema>;

export const AdvisingCompletedCourseSchema = z.object({
  courseNumber: z.string(),
  courseName: z.string(),
  creditHours: z.number().default(3),
});

export type AdvisingCompletedCourse = z.infer<typeof AdvisingCompletedCourseSchema>;

export const AdvisingNodeStatusSchema = z.enum([
  'completed',
  'registered',
  'eligible',
  'conditional',
  'blocked',
]);

export type AdvisingNodeStatus = z.infer<typeof AdvisingNodeStatusSchema>;

export const AdvisingGraphNodeSchema = z.object({
  id: z.string(),
  courseNumber: z.string(),
  courseName: z.string(),
  status: AdvisingNodeStatusSchema,
  tier: z.number().default(0),
  prerequisites: z.array(z.string()).default([]),
  unlocks: z.array(z.string()).default([]),
  priorityScore: z.number().optional(),
  creditHours: z.number().optional(),
  peerPassPct: z.number().optional(),
  conditionalPrereq: z.string().optional(),
});

export type AdvisingGraphNode = z.infer<typeof AdvisingGraphNodeSchema>;

export const AdvisingGraphEdgeSchema = z.object({
  from: z.string(),
  to: z.string(),
});

export type AdvisingGraphEdge = z.infer<typeof AdvisingGraphEdgeSchema>;

export const AdvisingFullDataSchema = z.object({
  connected: z.literal(true).default(true),
  student: AdvisingStudentInfoSchema,
  totalRecommendedHours: z.number().default(0),
  recommendedCourses: z.array(AdvisingRecommendedCourseSchema).default([]),
  registeredCourses: z.array(AdvisingRegisteredCourseSchema).default([]),
  completedCourses: z.array(AdvisingCompletedCourseSchema).default([]),
  graph: z.object({
    nodes: z.array(AdvisingGraphNodeSchema).default([]),
    edges: z.array(AdvisingGraphEdgeSchema).default([]),
    maxTier: z.number().default(0),
  }),
});

export type AdvisingFullData = z.infer<typeof AdvisingFullDataSchema>;
