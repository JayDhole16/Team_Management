import { SEARCH_LIMIT_PER_KIND, type SearchResults } from '@lk/shared';
import type { ServiceContext } from './context';

/**
 * The owner's top-bar search (2026-12-23): up to five team members, clients, projects and tasks
 * whose name, email, company or title contains the text. Owner only (the route says so).
 */
export async function search(ctx: ServiceContext, q: string): Promise<SearchResults> {
  const { search: repo } = ctx.data.repos;
  const take = SEARCH_LIMIT_PER_KIND;
  const [members, clients, projects, tasks] = await Promise.all([
    repo.members(q, take),
    repo.clients(q, take),
    repo.projects(q, take),
    repo.tasks(q, take),
  ]);
  return { members, clients, projects, tasks };
}
