// Code shared by the website, the API and the worker.
// Zod schemas describe the shape of data, check it at runtime,
// and also give us TypeScript types for free.
import { z } from "zod";

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export * from "./audioJobs";
export * from "./jam";
