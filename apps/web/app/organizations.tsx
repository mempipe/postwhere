"use client";

import { useParams } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { answer, type Answer } from "./api";
import { useApi } from "./api-client";
import { artwork } from "./artwork";
import { useAuth } from "./auth-client";
import { useAutoRefresh } from "./auto-refresh";
import type { Profile } from "./channels";
import { elsewhere, type Elsewhere } from "./entries";
import {
  canStillGoOut,
  withProfile,
  type Publication,
  type Reminder,
  type Scheduler,
} from "./publishing";
import {
  answered,
  changed,
  daysBefore,
  listed,
  loadSchedule,
  profilesChanged,
  remindersChanged,
  type Part,
} from "./schedules";

// Worker looks for due work every 5 seconds, so a publication sent now shows
// its outcome within one or two refreshes.
const WORKING_MS = 10_000;
interface Organizations {
  userId: string;
  /** Null until Auth first lists the organizations. */
  parts: Part[] | null;
  /** The organization the page is about, or the last one used where a page names none. */
  current: Part | undefined;
  others: Elsewhere[];
  scheduler: Answer<Scheduler> | null;
  problem: string | null;
  /** Loads every organization again, and the list of them. */
  reload: () => Promise<void>;
  /** Loads the organization shown. */
  refresh: () => Promise<void>;
  showPublication: (publication: Publication) => void;
  changeReminders: (update: (reminders: Reminder[]) => Reminder[]) => void;
  showProfile: (id: string, saved?: Profile) => void;
  showEarlier: (from: Date) => void;
}

const Context = createContext<Organizations | null>(null);

export function useOrganizations() {
  const value = useContext(Context);
  if (!value) throw new Error("useOrganizations must be used inside OrganizationsProvider");
  return value;
}

/** Kept per user, because two people can share a browser. Storage can be refused. */
const lastUsed = {
  key: (userId: string) => `postwhere:organization:${userId}`,
  read(userId: string) {
    try {
      return localStorage.getItem(this.key(userId));
    } catch {
      return null;
    }
  },
  write(userId: string, organizationId: string) {
    try {
      localStorage.setItem(this.key(userId), organizationId);
    } catch {}
  },
};

/**
 * Every organization the person belongs to, each loaded by requests that name
 * it alone. Pages show one. The others are read for what needs the person.
 */
export function OrganizationsProvider({
  userId,
  children,
}: {
  userId: string;
  children: ReactNode;
}) {
  const api = useApi();
  const { client } = useAuth();
  const { organizationId: named } = useParams<{ organizationId?: string }>();
  const [parts, setParts] = useState<Part[] | null>(null);
  const [scheduler, setScheduler] = useState<Answer<Scheduler> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Numbers the requests and changes, so an older answer never replaces a newer one.
  const latest = useRef(0);
  const seen = useRef(0);
  const waited = useRef(new Map<string, Publication>());
  // Where each organization's finished work starts, once someone asked for more than a week.
  const earlier = useRef(new Map<string, Date>());

  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!named || !parts?.some(({ organization }) => organization.id === named)) return;
    last.current = named;
    lastUsed.write(userId, named);
  }, [named, parts, userId]);
  const currentId = named ?? last.current ?? lastUsed.read(userId);
  const current =
    parts?.find(({ organization }) => organization.id === currentId) ??
    (named ? undefined : parts?.[0]);
  const shownId = current?.organization.id;

  const list = useCallback(async () => {
    const request = ++latest.current;
    const organizations = (await client.organization.list().catch(() => null))?.data;
    if (request < seen.current) return null;
    seen.current = request;
    if (!organizations) {
      setProblem(
        "Your organizations could not be loaded, so this may be missing work or out of date.",
      );
      return null;
    }
    setProblem(null);
    const named = organizations.map(({ id, name, metadata }) => ({
      id,
      name,
      artwork: artwork(metadata),
    }));
    setParts((parts) => listed(parts ?? [], named));
    return named;
  }, [client]);

  const loadOne = useCallback(
    async (id: string) => {
      const request = ++latest.current;
      const from = earlier.current.get(id) ?? daysBefore(new Date(), 7);
      const sent = await answer(() => loadSchedule(api, id, from, waited.current));
      setParts((parts) => parts && answered(parts, id, request, sent));
      // The person may have just lost access, and then nothing of it may stay.
      if (sent.kind === "refused" && sent.code === "not_found") await list();
    },
    [api, list],
  );

  const checkScheduler = useCallback(
    async (id: string) => {
      // One status for the whole installation, so any organization can ask for it.
      setScheduler(await answer(() => api<Scheduler>(`/v1/orgs/${id}/scheduler`)));
    },
    [api],
  );

  const reload = useCallback(async () => {
    const organizations = await list();
    if (!organizations?.length) return;
    await Promise.all([
      ...organizations.map(({ id }) => loadOne(id)),
      checkScheduler(organizations[0].id),
    ]);
  }, [list, loadOne, checkScheduler]);

  const refresh = useCallback(async () => {
    if (shownId) await Promise.all([loadOne(shownId), checkScheduler(shownId)]);
  }, [shownId, loadOne, checkScheduler]);

  const schedule = current?.schedule;
  const working =
    !!schedule && (schedule.publications.some(canStillGoOut) || schedule.reminders.length > 0);
  useAutoRefresh(reload);
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, WORKING_MS);
    return () => clearInterval(timer);
  }, [working, refresh]);

  const change = (update: (parts: Part[], id: string, request: number) => Part[]) => {
    const request = ++latest.current;
    setParts((parts) => (parts && shownId ? update(parts, shownId, request) : parts));
  };

  return (
    <Context
      value={{
        userId,
        parts,
        current,
        others: elsewhere(parts ?? [], shownId ?? "", new Date()),
        scheduler,
        problem,
        reload,
        refresh,
        showPublication: (publication) =>
          change((parts, _, request) => changed(parts, publication, request)),
        changeReminders: (update) => {
          change((parts, id, request) => remindersChanged(parts, id, update, request));
          refresh();
        },
        showProfile: (id, saved) =>
          change((parts, organizationId, request) =>
            profilesChanged(
              parts,
              organizationId,
              (profiles) => withProfile(profiles, id, saved),
              request,
            ),
          ),
        showEarlier: (from) => {
          if (!shownId) return;
          earlier.current.set(shownId, from);
          refresh();
        },
      }}
    >
      {children}
    </Context>
  );
}
