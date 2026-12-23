import { SEARCH_MIN_LENGTH, type SearchResults } from '@lk/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { searchAll } from '../api/search';
import { TASK_STATUS } from '../lib/labels';
import { Icon, type IconName } from './icons';

interface Hit {
  key: string;
  to: string;
  title: string;
  detail: string | undefined;
  /** The detail is an email: shown as written. */
  rawDetail?: boolean;
}

/** The results in display order, grouped by kind, each with where it opens. */
export function searchGroups(r: SearchResults): { label: string; icon: IconName; hits: Hit[] }[] {
  const groups: { label: string; icon: IconName; hits: Hit[] }[] = [
    {
      label: 'Team members',
      icon: 'team',
      hits: r.members.map((m) => ({
        key: `m-${m.id}`,
        to: `/owner/employees/${m.id}`,
        title: m.name,
        detail: m.status === 'ACTIVE' ? m.email : `${m.email} · Removed`,
        rawDetail: true,
      })),
    },
    {
      label: 'Clients',
      icon: 'clients',
      hits: r.clients.map((c) => ({
        key: `c-${c.id}`,
        to: '/owner/clients',
        title: c.name,
        detail: c.companyName ?? undefined,
      })),
    },
    {
      label: 'Projects',
      icon: 'folder',
      hits: r.projects.map((p) => ({
        key: `p-${p.id}`,
        to: `/owner/projects/${p.id}`,
        title: p.title,
        detail: undefined,
      })),
    },
    {
      label: 'Tasks',
      icon: 'tasks',
      hits: r.tasks.map((t) => ({
        key: `t-${t.id}`,
        to: t.projectId ? `/owner/projects/${t.projectId}` : '/owner/tasks',
        title: t.title,
        detail: TASK_STATUS[t.status].label,
      })),
    },
  ];
  return groups.filter((g) => g.hits.length > 0);
}

/** Waits until typing pauses before searching (one request, not one per key). */
function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * The owner's search box in the top bar: team members, clients, projects and tasks. Ctrl+K (⌘K on
 * a Mac) jumps to it; arrow keys move through the results; Enter opens one; Esc closes the list.
 */
export function GlobalSearch() {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const navigate = useNavigate();
  const q = useDebounced(text.trim(), 250);
  const enabled = q.length >= SEARCH_MIN_LENGTH;
  const results = useQuery({
    queryKey: ['search', q],
    queryFn: () => searchAll(q),
    enabled,
    staleTime: 15_000,
  });
  const groups = useMemo(() => (results.data ? searchGroups(results.data) : []), [results.data]);
  const hits = groups.flatMap((g) => g.hits);
  // New results can be shorter than the old ones.
  const current = Math.min(active, Math.max(hits.length - 1, 0));

  // Ctrl+K / ⌘K from anywhere on the page.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // A click or tap outside closes the list (a menu link too).
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const go = (hit: Hit | undefined) => {
    if (!hit) return;
    setOpen(false);
    setText('');
    void navigate(hit.to);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (e.key === 'ArrowDown' && hits.length > 0) {
      e.preventDefault();
      setOpen(true);
      setActive((current + 1) % hits.length);
    } else if (e.key === 'ArrowUp' && hits.length > 0) {
      e.preventDefault();
      setActive((current - 1 + hits.length) % hits.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(hits[current]);
    }
  };

  const showList = open && text.trim().length > 0;
  let index = -1;
  return (
    <div ref={boxRef} className="relative w-full max-w-xl">
      <label className="flex h-11 items-center gap-2 rounded-xl bg-white px-3 text-gray-900 shadow-sm ring-1 ring-white/30 focus-within:ring-2 focus-within:ring-sky-400">
        <Icon name="search" className="h-5 w-5 text-gray-500" />
        <span className="sr-only">Search</span>
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && hits[current] ? `${listId}-${current}` : undefined}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Search team members, tasks, clients…"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-gray-500"
          data-testid="global-search"
        />
        <kbd className="hidden rounded-md border border-gray-300 px-1.5 py-0.5 text-xs text-gray-600 lg:inline">
          {isMac ? '⌘K' : 'Ctrl K'}
        </kbd>
      </label>
      {showList && (
        <div
          id={listId}
          role="listbox"
          aria-label="Search results"
          className="absolute inset-x-0 top-12 z-30 max-h-[70vh] overflow-y-auto rounded-xl border border-gray-200 bg-white p-2 text-gray-900 shadow-xl"
        >
          {!enabled ? (
            <p className="px-3 py-2 text-sm text-gray-600">Type at least 2 letters.</p>
          ) : results.isPending ? (
            <p className="px-3 py-2 text-sm text-gray-600">Searching…</p>
          ) : results.isError ? (
            <p className="px-3 py-2 text-sm text-red-700">
              Search is not available right now. Try again.
            </p>
          ) : groups.length === 0 ? (
            <p className="px-3 py-2 text-sm text-gray-600">Nothing found for “{q}”.</p>
          ) : (
            groups.map((g) => (
              <div key={g.label} role="group" aria-label={g.label} className="py-1">
                <p className="px-3 pb-1 text-xs font-bold tracking-wider text-blue-800 uppercase">
                  {g.label}
                </p>
                {g.hits.map((hit) => {
                  index += 1;
                  const i = index;
                  return (
                    <div
                      key={hit.key}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={i === current}
                      tabIndex={-1}
                      onMouseEnter={() => setActive(i)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => go(hit)}
                      className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-1.5 ${i === current ? 'bg-blue-50' : ''}`}
                    >
                      <Icon name={g.icon} className="h-5 w-5 text-blue-700" />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">{hit.title}</span>
                        {hit.detail && (
                          <span
                            className={`block truncate text-xs text-gray-600 ${hit.rawDetail ? 'normal-case' : ''}`}
                          >
                            {hit.detail}
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
