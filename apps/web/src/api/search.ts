import { SearchResultsSchema, type SearchResults } from '@lk/shared';
import { apiGet } from './client';
import { toQuery } from './query';

/** Owner: team members, clients, projects and tasks matching the text (top-bar search). */
export const searchAll = (q: string): Promise<SearchResults> =>
  apiGet(`/search${toQuery({ q })}`, SearchResultsSchema);
