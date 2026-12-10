import { CompletionResultSchema, type CompletionQuery, type CompletionResult } from '@lk/shared';
import { apiGet } from './client';
import { toQuery } from './query';

/** Phase 14: the Completion page. The server decides the scope (owner, sub-admin, employee). */
export const fetchCompletion = (query: CompletionQuery): Promise<CompletionResult> =>
  apiGet(`/completion${toQuery({ ...query })}`, CompletionResultSchema);
