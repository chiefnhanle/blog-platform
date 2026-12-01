import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import type { Category, Post, Profile, TimelineMonth } from "../../shared/types";
import { api } from "../api";
import { Gallery } from "../components/Gallery";
import { PostCard } from "../components/PostCard";
import { Button, Icon, Spinner, type IconName } from "../components/ui";
import { HomeLink } from "../components/Wordmark";
import { useProfile } from "../profile";
import { matchesTags, parseTagQuery } from "../../shared/tags";
import type { PostLayout } from "../../shared/layout";

type View = "feed" | "gallery";

export function Home() {
  const { profile, refresh } = useProfile();
  const [params, setParams] = useSearchParams();
  const view: View = params.get("view") === "feed" ? "feed" : "gallery"; // gallery is the main view
  const feed = usePostPages();
  const { prepend } = feed;
  const months = useTimeline(profile?.postCount);
  const tabsAnchor = useRef<HTMLDivElement>(null);
  // Gallery edit view (owner only): unsaved tile layouts by post id, or null when not editing
  const [edits, setEdits] = useState<Record<string, PostLayout> | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // The tab bar is clear until posts scroll under it
  const [stuck, setStuck] = useState(false);
  const ready = profile !== null;
  useEffect(() => {
    const el = tabsAnchor.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(el);
    return () => io.disconnect();
  }, [ready]);

  // Posts made from the "+" sheet in the top bar
  useEffect(() => {
    const onCreated = (e: Event) => prepend((e as CustomEvent<Post>).detail);
    window.addEventListener("post-created", onCreated);
    return () => window.removeEventListener("post-created", onCreated);
  }, [prepend]);

  if (!profile) return <Spinner />;

  // ?tags= comes from clicking a #tag in a caption. Owner only: visitors don't see tags.
  const tagTerms = profile.isAdmin ? parseTagQuery(params.get("tags") ?? "") : [];
  // Each picked category option is a tag; a post must have all of them
  const picked = profile.categories.flatMap((c) => c.options.filter((o) => o.tag === params.get(c.key)));

  /** Change one URL param, keeping the others (view and category filters survive each other). */
  const setParam = (key: string, value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  const saveLayouts = async () => {
    if (!edits) return;
    const changed = Object.entries(edits).map(([id, layout]) => ({ id, layout }));
    setSaving(true);
    setSaveError(null);
    try {
      if (changed.length) await api.saveLayouts(changed);
      feed.setLayouts(edits);
      setEdits(null);
    } catch (e) {
      setSaveError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const jump = async (month: string | null) => {
    await feed.jumpTo(month ? startOfNextMonth(month) : null);
    // Scroll to just above the tabs (a sticky element can't be scrolled to itself)
    const top = (tabsAnchor.current?.getBoundingClientRect().top ?? 0) + window.scrollY;
    window.scrollTo({ top, behavior: "smooth" });
    requestAnimationFrame(() => window.dispatchEvent(new Event("scroll"))); // refresh the highlight
  };

  const shown = feed.posts?.filter((p) => picked.every((o) => p.tags.includes(o.tag)) && matchesTags(p, tagTerms)) ?? null;

  return (
    <div className="relative">
      <Timeline months={months} onJump={jump} />
      {/* Single-owner site: no visible profile card, but keep a heading for screen readers */}
      <h1 className="sr-only">{profile.displayName}</h1>

      {/* Gallery / Feed switcher with the site name (home link) in the middle */}
      <div ref={tabsAnchor} className="-mt-3 sm:-mt-6" />
      <div
        className={`sticky top-0 z-10 mb-8 grid h-[84px] grid-cols-[1fr_auto_1fr] border-b border-line transition-colors ${stuck ? "bg-bg/90 backdrop-blur" : ""}`}
      >
        <ViewTab icon="grid" label="Gallery" active={view === "gallery"} onClick={() => setParam("view", null)} />
        <div className="flex min-w-0 flex-col items-center">
          <HomeLink
            onClick={(e) => {
              const unsaved = edits !== null && Object.keys(edits).length > 0;
              if (unsaved && !confirm("Leave without saving your layout changes?")) e.preventDefault();
            }}
            className="justify-center max-xl:pb-1!"
          />
          <MonthPicker months={months} onJump={jump} />
        </div>
        <ViewTab icon="feed" label="Feed" active={view === "feed"} onClick={() => setParam("view", "feed")} />
      </div>

      {profile.isAdmin && view === "gallery" && feed.posts && feed.posts.length > 0 && (
        <LayoutBar
          editing={edits !== null}
          dirty={!!edits && Object.keys(edits).length > 0}
          saving={saving}
          error={saveError}
          onEdit={() => setEdits({})}
          onCancel={() => (setEdits(null), setSaveError(null))}
          onSave={saveLayouts}
        />
      )}

      {feed.posts && feed.posts.length > 0 && (
        <>
          <CategoryFilters categories={profile.categories} value={(key) => params.get(key) ?? ""} onChange={(key, tag) => setParam(key, tag || null)} />
          {tagTerms.length > 0 && (
            <div className="border-b border-line px-4 py-2">
              <button
                onClick={() => setParam("tags", null)}
                aria-label="Clear tag filter"
                className="flex items-center gap-1 rounded-full border border-fg bg-card px-2.5 py-1 text-sm"
              >
                {tagTerms.map((t) => `#${t}`).join(" ")} <Icon name="close" size={14} />
              </button>
            </div>
          )}
        </>
      )}

      {feed.posts === null || shown === null ? (
        <Spinner />
      ) : feed.posts.length === 0 ? (
        <p className="p-10 text-center text-muted">{profile.isAdmin ? "Your first photo goes here." : "Nothing here yet."}</p>
      ) : shown.length === 0 ? (
        feed.hasMore ? null : (
          <p className="p-10 text-center text-muted">
            No posts match {[...picked.map((o) => o.label), ...tagTerms.map((t) => `#${t}`)].join(" + ")}.
          </p>
        )
      ) : view === "feed" ? (
        shown.map((post) => (
          <div key={post.id} data-created={post.createdAt}>
            <PostCard
              post={post}
              profile={profile}
              onDeleted={() => {
                feed.remove(post.id);
                refresh();
              }}
            />
          </div>
        ))
      ) : (
        <Gallery posts={shown} edit={edits !== null} layouts={edits ?? undefined} onChange={(id, l) => setEdits((e) => ({ ...e, [id]: l }))} />
      )}

      {feed.hasMore && <LoadMore onVisible={feed.loadMore} />}
    </div>
  );
}

// ---------------------------------------------------------------- data

/** All loaded posts plus a cursor; loadMore fetches the next page. */
function usePostPages() {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const loading = useRef(false);

  useEffect(() => {
    api
      .posts()
      .then((page) => {
        setPosts(page.posts);
        setCursor(page.nextCursor);
      })
      .catch(console.error);
  }, []);

  /** Restart the list at posts older than `before` (null = newest). Used by the timeline. */
  const jumpTo = useCallback(async (before: string | null) => {
    loading.current = true;
    try {
      const page = await api.posts(before ?? undefined);
      setPosts(page.posts);
      setCursor(page.nextCursor);
    } finally {
      loading.current = false;
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (!cursor || loading.current) return;
    loading.current = true;
    try {
      const page = await api.posts(cursor);
      setPosts((p) => [...(p ?? []), ...page.posts]);
      setCursor(page.nextCursor);
    } finally {
      loading.current = false;
    }
  }, [cursor]);

  return {
    posts,
    hasMore: cursor !== null,
    loadMore,
    jumpTo,
    prepend: useCallback((post: Post) => setPosts((p) => (p && !p.some((x) => x.id === post.id) ? [post, ...p] : p)), []),
    remove: (id: string) => setPosts((p) => p?.filter((x) => x.id !== id) ?? null),
    /** Apply saved tile layouts without refetching */
    setLayouts: (layouts: Record<string, PostLayout>) =>
      setPosts((p) => p?.map((x) => (layouts[x.id] ? { ...x, layout: layouts[x.id] } : x)) ?? null),
  };
}

/** Calls onVisible whenever it scrolls near the viewport: the endless scroll trigger. */
function LoadMore({ onVisible }: { onVisible: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && onVisible(), { rootMargin: "800px" });
    io.observe(el);
    return () => io.disconnect();
  }, [onVisible]);
  return (
    <div ref={ref}>
      <Spinner />
    </div>
  );
}

// ---------------------------------------------------------------- pieces

/** Four category dropdowns in a 2x2 grid above the posts. */
function CategoryFilters({
  categories,
  value,
  onChange,
}: {
  categories: Category[];
  value: (key: string) => string;
  onChange: (key: string, tag: string) => void;
}) {
  const usable = categories.filter((c) => c.options.length > 0); // a new category shows once it has options
  if (usable.length === 0) return null;
  return (
    <div className="grid grid-cols-2 gap-2 border-b border-line px-4 py-3 lg:grid-cols-4">
      {usable.map((c) => (
        <CategorySelect key={c.key} label={c.label} options={c.options} value={value(c.key)} onChange={(tag) => onChange(c.key, tag)} />
      ))}
    </div>
  );
}

/**
 * A native <select> (so phones get their own picker) laid invisibly over a
 * styled face. Nothing picked: paler outline, "Type: Any". Picked: dark outline.
 */
function CategorySelect({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { label: string; tag: string }[];
  value: string;
  onChange: (tag: string) => void;
}) {
  const current = options.find((o) => o.tag === value);
  return (
    <div
      className={`relative flex min-w-0 items-center gap-1 rounded-full border px-3 py-2 text-sm transition-colors focus-within:border-accent ${
        current ? "border-fg bg-card text-fg" : "border-muted/60 text-muted hover:border-muted hover:text-fg"
      }`}
    >
      <span className="min-w-0 flex-1 truncate">
        {label}: <span className={current ? "font-semibold" : ""}>{current?.label ?? "Any"}</span>
      </span>
      <Icon name="chevronDown" size={16} />
      <select
        value={current ? value : ""}
        onChange={(e) => onChange(e.target.value)}
        aria-label={`Filter by ${label.toLowerCase()}`}
        className="absolute inset-0 cursor-pointer appearance-none opacity-0"
      >
        <option value="">Any</option>
        {options.map((o) => (
          <option key={o.tag} value={o.tag}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Owner-only strip above the gallery: "Edit layout", then Cancel / Save while editing. */
function LayoutBar({
  editing,
  dirty,
  saving,
  error,
  onEdit,
  onCancel,
  onSave,
}: {
  editing: boolean;
  dirty: boolean;
  saving: boolean;
  error: string | null;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  if (!editing) {
    return (
      <div className="flex justify-end border-b border-line px-4 py-2">
        <Button variant="outline" onClick={onEdit} className="flex items-center gap-1.5 py-1.5 text-sm">
          <Icon name="layout" size={16} /> Edit layout
        </Button>
      </div>
    );
  }
  return (
    <div className="sticky top-[84px] z-10 flex flex-wrap items-center gap-2 border-b border-line bg-bg/90 px-4 py-2 backdrop-blur">
      <p className="mr-auto text-sm text-muted">Pick a shape, use − / +, or drag a corner to resize.</p>
      {error && <p className="w-full text-sm text-red-500">{error}</p>}
      <Button variant="outline" onClick={onCancel} disabled={saving} className="py-1.5 text-sm">
        Cancel
      </Button>
      <Button onClick={onSave} disabled={saving || !dirty} className="py-1.5 text-sm">
        {saving ? "Saving…" : "Save"}
      </Button>
    </div>
  );
}

function ViewTab({ icon, label, active, onClick }: { icon: IconName; label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
      title={label}
      className={`-mb-px flex items-end justify-center gap-2 border-b-2 py-3 text-sm font-semibold transition-colors ${
        active ? "border-fg text-fg" : "border-transparent text-muted hover:text-fg"
      }`}
    >
      <Icon name={icon} size={18} />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

// ---------------------------------------------------------------- timeline

function startOfNextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString(); // Date.UTC months are 0-based, so m = next month
}

/** Month of the first post visible below the sticky tabs. */
function useVisibleMonth(): string | null {
  const [month, setMonth] = useState<string | null>(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const items = document.querySelectorAll<HTMLElement>("[data-created]");
      for (const el of items) {
        if (el.getBoundingClientRect().bottom > 120) {
          setMonth(el.dataset.created!.slice(0, 7));
          return;
        }
      }
    };
    const onScroll = () => (frame ||= requestAnimationFrame(update));
    window.addEventListener("scroll", onScroll, { passive: true });
    update();
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);
  return month;
}

/** Months that have posts, newest first. Refetched when the number of posts changes. */
function useTimeline(postCount: number | undefined): TimelineMonth[] {
  const [months, setMonths] = useState<TimelineMonth[]>([]);
  useEffect(() => {
    if (postCount !== undefined) api.timeline().then(setMonths).catch(console.error);
  }, [postCount]);
  return months;
}

function groupByYear(months: TimelineMonth[]): [string, TimelineMonth[]][] {
  const byYear = new Map<string, TimelineMonth[]>();
  for (const m of months) {
    const year = m.month.slice(0, 4);
    byYear.set(year, [...(byYear.get(year) ?? []), m]);
  }
  return [...byYear];
}

function monthName(month: string, style: Intl.DateTimeFormatOptions): string {
  return new Date(`${month}-15T00:00:00Z`).toLocaleDateString(undefined, { ...style, timeZone: "UTC" });
}

/**
 * The timeline on phones and tablets: the month you're looking at, in the empty strip
 * under the site name in the sticky bar, so it covers nothing and takes no extra room.
 * Tapping it opens the phone's own picker (an invisible native <select> on top).
 */
function MonthPicker({ months, onJump }: { months: TimelineMonth[]; onJump: (month: string | null) => void }) {
  const visible = useVisibleMonth();
  if (months.length === 0) return null;
  const current = months.find((m) => m.month === visible) ?? months[0];
  return (
    <div className="relative flex min-h-0 w-full flex-1 items-center justify-center rounded-md text-xs font-semibold text-muted has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-fg xl:hidden">
      <span aria-hidden className="flex items-center gap-1 whitespace-nowrap tabular-nums">
        <Icon name="calendar" size={14} />
        {monthName(current.month, { month: "short", year: "numeric" })}
        <Icon name="chevronDown" size={14} />
      </span>
      <select
        value={current.month}
        onChange={(e) => onJump(e.target.value === "latest" ? null : e.target.value)}
        aria-label="Timeline: jump to a month"
        // 16px: iOS zooms the page in on anything smaller
        className="absolute inset-0 w-full cursor-pointer appearance-none text-base opacity-0"
      >
        <option value="latest">Latest</option>
        {groupByYear(months).map(([year, list]) => (
          <optgroup key={year} label={year}>
            {list.map((m) => (
              <option key={m.month} value={m.month}>
                {monthName(m.month, { month: "long", year: "numeric" })} ({m.count})
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

/** Desktop-only month scrubber to the right of the feed, for moving through posts chronologically. */
function Timeline({ months, onJump }: { months: TimelineMonth[]; onJump: (month: string | null) => void }) {
  const visible = useVisibleMonth();
  if (months.length === 0) return null;

  return (
    <aside aria-label="Timeline" className="absolute top-0 left-full ml-10 hidden h-full w-36 xl:block">
      <nav className="sticky top-10 max-h-[calc(100vh-5rem)] overflow-y-auto border-l border-line pl-4 text-sm">
        <button onClick={() => onJump(null)} className="mb-3 block font-semibold text-muted hover:text-fg">
          Latest
        </button>
        {groupByYear(months).map(([year, list]) => (
          <div key={year} className="mb-3">
            <div className="mb-1 font-semibold">{year}</div>
            <ul>
              {list.map((m) => {
                const active = m.month === visible;
                return (
                  <li key={m.month}>
                    <button
                      onClick={() => onJump(m.month)}
                      aria-current={active ? "true" : undefined}
                      className={`relative flex w-full items-center justify-between py-0.5 text-left transition-colors ${
                        active ? "font-semibold text-fg" : "text-muted hover:text-fg"
                      }`}
                    >
                      {active && <span className="absolute top-1/2 -left-[17px] h-4 w-0.5 -translate-y-1/2 bg-fg" />}
                      <span>{monthName(m.month, { month: "long" })}</span>
                      <span className="text-xs text-muted tabular-nums">{m.count}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}
