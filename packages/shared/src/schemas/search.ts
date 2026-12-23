import { z } from 'zod';
import { IdSchema, UserStatusSchema } from './common';
import { TaskStatusSchema } from './tasks';

/** The owner's search box in the top bar (2026-12-23): team members, clients, projects, tasks. */
export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LENGTH = 80;
/** At most this many results of each kind. */
export const SEARCH_LIMIT_PER_KIND = 5;

export const SearchQuerySchema = z.object({
  q: z.string().trim().min(SEARCH_MIN_LENGTH).max(SEARCH_MAX_LENGTH),
});
export type SearchQuery = z.infer<typeof SearchQuerySchema>;

export const SearchResultsSchema = z.object({
  members: z.array(
    z.object({
      id: IdSchema,
      name: z.string(),
      email: z.string(),
      status: UserStatusSchema,
    }),
  ),
  clients: z.array(
    z.object({ id: IdSchema, name: z.string(), companyName: z.string().nullable() }),
  ),
  projects: z.array(z.object({ id: IdSchema, title: z.string() })),
  tasks: z.array(
    z.object({
      id: IdSchema,
      title: z.string(),
      status: TaskStatusSchema,
      projectId: IdSchema.nullable(),
    }),
  ),
});
export type SearchResults = z.infer<typeof SearchResultsSchema>;
