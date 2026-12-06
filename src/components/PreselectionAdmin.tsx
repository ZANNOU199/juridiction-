import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Plus, Save, Trash2 } from "lucide-react";

interface PreselectionCriterion {
  id: string;
  name: string;
  maxScore: string;
}

interface EventTournament {
  id: string;
  category: string;
  participants?: Array<{ id: string; name: string }>;
}

interface EventSummary {
  tournaments: EventTournament[];
  juryAccounts: Array<{ id: string; username: string }>;
}

interface ScoreRow {
  category: string;
  participantId: string;
  participantName: string;
  juryScores: Record<string, string>;
}

interface ScoreEntry {
  category: string;
  participantId: string;
  participantName: string;
  juryId: string;
  juryName: string;
  total: number;
}

function createCriterion(): PreselectionCriterion {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: "",
    maxScore: "10",
  };
}

function shuffleItems<T>(items: T[]): T[] {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [
      shuffled[randomIndex],
      shuffled[index],
    ];
  }
  return shuffled;
}

function buildScoreRows(
  tournaments: EventTournament[],
  juries: Array<{ id: string; username: string }>,
  savedScores: ScoreEntry[]
): ScoreRow[] {
  const scoreMap = new Map<string, string>();

  savedScores.forEach((entry) => {
    // Support multiple shapes: { category, participantId, juryId, total }
    // or wrapper { entry: { ... } } or legacy arrays
    const e = (entry as any)?.entry ? (entry as any).entry : entry;
    const category = e?.category || entry?.category || "";
    const participantId = e?.participantId || entry?.participantId || "";
    const juryId = e?.juryId || entry?.juryId || "";

    const key = `${category}::${participantId}::${juryId}`;

    // Determine a numeric total: prefer explicit total, otherwise sum scores array if present
    let totalVal: number | null = null;
    if (typeof e?.total === "number") {
      totalVal = e.total;
    } else if (Array.isArray(e?.scores)) {
      totalVal = e.scores.reduce((s: number, it: any) => s + (Number(it?.score) || 0), 0);
    } else if (typeof entry?.total === "number") {
      totalVal = entry.total;
    }

    if (totalVal !== null && totalVal !== undefined) {
      scoreMap.set(key, String(totalVal));
    }
  });

  return tournaments.flatMap((tournament) => {
    const participants = tournament.participants || [];
    return participants.map((participant, index) => ({
      category: tournament.category,
      participantId: participant.id,
      participantName: participant.name || `Participant ${index + 1}`,
      juryScores: Object.fromEntries(
        juries.map((jury) => {
          const key = `${tournament.category}::${participant.id}::${jury.id}`;
          return [jury.id, scoreMap.get(key) || ""];
        })
      ),
    }));
  });
}

export function PreselectionAdmin() {
  const { eventSlug } = useParams<{ eventSlug: string }>();
  const navigate = useNavigate();

  const [criteria, setCriteria] = useState<PreselectionCriterion[]>([createCriterion()]);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingScores, setSavingScores] = useState(false);
  const [scoreSaved, setScoreSaved] = useState(false);
  const [eventData, setEventData] = useState<EventSummary>({
    tournaments: [],
    juryAccounts: [],
  });
  const [savedScoresRaw, setSavedScoresRaw] = useState<any[]>([]);
  const [preselectionActive, setPreselectionActive] = useState(false);
  const [preselectionIndex, setPreselectionIndex] = useState(0);
  const [scoreRows, setScoreRows] = useState<ScoreRow[]>([]);
  const eventDataRef = useRef<EventSummary>({ tournaments: [], juryAccounts: [] });
  const scoreRowOrderRef = useRef<string[]>([]);

  const orderScoreRows = (rows: ScoreRow[]) => {
    const rowsByKey = new Map(
      rows.map((row) => [`${row.category}::${row.participantId}`, row]),
    );
    let previousOrder = scoreRowOrderRef.current;
    if (previousOrder.length === 0 && eventSlug) {
      try {
        const storedOrder = window.localStorage.getItem(
          `preselection-order:${eventSlug}`,
        );
        const parsedOrder: unknown = storedOrder ? JSON.parse(storedOrder) : [];
        if (Array.isArray(parsedOrder)) {
          previousOrder = parsedOrder.filter(
            (key): key is string => typeof key === "string",
          );
        }
      } catch {
        previousOrder = [];
      }
    }

    const existingOrder = previousOrder.filter((key) => rowsByKey.has(key));
    const existingKeys = new Set(existingOrder);
    const newKeys = shuffleItems(
      [...rowsByKey.keys()].filter((key) => !existingKeys.has(key)),
    );
    const nextOrder = existingOrder.length
      ? [...existingOrder, ...newKeys]
      : shuffleItems([...rowsByKey.keys()]);

    scoreRowOrderRef.current = nextOrder;
    if (eventSlug) {
      try {
        window.localStorage.setItem(
          `preselection-order:${eventSlug}`,
          JSON.stringify(nextOrder),
        );
      } catch {
        // Keep the in-memory order if browser storage is unavailable.
      }
    }
    return nextOrder
      .map((key) => rowsByKey.get(key))
      .filter((row): row is ScoreRow => Boolean(row));
  };

  const randomizeScoreRows = () => {
    const currentOrder = scoreRowOrderRef.current;
    if (currentOrder.length < 2) return;

    let nextOrder = shuffleItems(currentOrder);
    if (nextOrder.every((key, index) => key === currentOrder[index])) {
      nextOrder = [...nextOrder.slice(1), nextOrder[0]];
    }

    scoreRowOrderRef.current = nextOrder;
    if (eventSlug) {
      try {
        window.localStorage.setItem(
          `preselection-order:${eventSlug}`,
          JSON.stringify(nextOrder),
        );
      } catch {
        // Keep the in-memory order if browser storage is unavailable.
      }
    }

    const rowsByKey = new Map(
      scoreRows.map((row) => [
        `${row.category}::${row.participantId}`,
        row,
      ]),
    );
    const reorderedRows = nextOrder
      .map((key) => rowsByKey.get(key))
      .filter((row): row is ScoreRow => Boolean(row));
    setScoreRows(reorderedRows);

    const firstRow = reorderedRows[0];
    const firstTournament = eventData.tournaments.find(
      (tournament) => tournament.category === firstRow?.category,
    );
    const firstParticipantIndex = firstTournament?.participants?.findIndex(
      (participant) => participant.id === firstRow?.participantId,
    ) ?? -1;
    if (firstParticipantIndex >= 0) {
      void setCurrentParticipantIndex(firstParticipantIndex);
    }
  };

  const setCurrentParticipantIndex = async (index: number) => {
    setPreselectionIndex(index);
    if (!eventSlug) return;

    try {
      const res = await fetch(`/api/preselection/${eventSlug}/current`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ index }),
      });
      if (res.ok) {
        const json = await res.json();
        setPreselectionIndex(Number(json.currentIndex ?? index));
      }
    } catch (error) {
      console.error("Failed to update current preselection participant", error);
    }
  };

  const getParticipantsInListOrder = (tournament: EventTournament) => {
    const participantsById = new Map(
      (tournament.participants || []).map((participant) => [
        participant.id,
        participant,
      ]),
    );

    return scoreRowOrderRef.current
      .filter((key) => key.startsWith(`${tournament.category}::`))
      .map((key) => participantsById.get(key.slice(tournament.category.length + 2)))
      .filter((participant): participant is { id: string; name: string } =>
        Boolean(participant),
      );
  };

  useEffect(() => {
    eventDataRef.current = eventData;
  }, [eventData]);

  useEffect(() => {
    const loadPageData = async () => {
      if (!eventSlug) {
        setLoading(false);
        return;
      }

      scoreRowOrderRef.current = [];

      try {
        const [criteriaRes, eventRes, scoresRes] = await Promise.all([
          fetch(`/api/preselection/${eventSlug}`),
          fetch(`/api/events/${eventSlug}`),
          fetch(`/api/preselection/${eventSlug}/scores`),
        ]);

        const loadedCriteria = criteriaRes.ok
          ? ((await criteriaRes.json())?.criteria as Array<Partial<PreselectionCriterion>> | undefined)
          : [];
        const loadedEvent = eventRes.ok ? await eventRes.json() : null;
        const loadedScores = scoresRes.ok
          ? (((await scoresRes.json())?.scores) || [])
          : [];

        const tournaments = (loadedEvent?.tournaments || []) as EventTournament[];
        const juries = (loadedEvent?.juryAccounts || []) as Array<{ id: string; username: string }>;

        setCriteria(
          loadedCriteria && loadedCriteria.length > 0
            ? loadedCriteria.map((item, index) => ({
                id: `${Date.now()}-${index}`,
                name: item.name || "",
                maxScore: item.maxScore?.toString() || "10",
              }))
            : [createCriterion()]
        );

        setEventData({ tournaments, juryAccounts: juries });
        const normalized = Array.isArray(loadedScores) ? loadedScores : [];
        setSavedScoresRaw(normalized);
        const orderedRows = orderScoreRows(
          buildScoreRows(tournaments, juries, normalized),
        );
        setScoreRows(orderedRows);

        // fetch preselection mode + index
        try {
          const modeRes = await fetch(`/api/preselection/${eventSlug}/mode`);
          if (modeRes.ok) {
            const modeJson = await modeRes.json();
            setPreselectionActive(Boolean(modeJson.active));
            const currentIndex = Number(modeJson.currentIndex ?? 0);
            const firstParticipantId = orderedRows[0]?.participantId;
            const firstParticipantIndex = tournaments[0]?.participants?.findIndex(
              (participant) => participant.id === firstParticipantId,
            ) ?? -1;

            if (
              currentIndex === 0 &&
              normalized.length === 0 &&
              firstParticipantIndex >= 0
            ) {
              await setCurrentParticipantIndex(firstParticipantIndex);
            } else {
              setPreselectionIndex(currentIndex);
            }
          }
        } catch (e) {
          // ignore
        }
      } catch (error) {
        console.error("Failed to load preselection data", error);
      } finally {
        setLoading(false);
      }
    };

    loadPageData();
    // start polling saved scores so admin table updates live when juries send
    const poll = setInterval(async () => {
      if (!eventSlug) return;
      try {
        const res = await fetch(`/api/preselection/${eventSlug}/scores-flat`);
        if (!res.ok) return;
        const json = await res.json();
        const loadedScores = json.scores || [];
        setSavedScoresRaw(Array.isArray(loadedScores) ? loadedScores : []);
        // Use eventDataRef to always get the latest data
        const tournaments = eventDataRef.current.tournaments || [];
        const juries = eventDataRef.current.juryAccounts || [];
        setScoreRows(orderScoreRows(buildScoreRows(tournaments, juries, Array.isArray(loadedScores) ? loadedScores : [])));
      } catch (e) {
        // ignore polling errors
      }
    }, 2500);
    // Listen for cross-tab updates (BroadcastChannel or storage fallback)
    try {
      const BroadcastChannelCtor = (window as any).BroadcastChannel;
      const bc = typeof BroadcastChannelCtor === "function" ? new BroadcastChannelCtor(`preselection-${eventSlug}`) : null;
      const onMessage = (msg: any) => {
        if (!eventSlug) return;
        if (msg?.data?.type === "scoresUpdated" || msg?.type === "scoresUpdated") {
          fetch(`/api/preselection/${eventSlug}/scores-flat`).then((r) => r.ok && r.json()).then((j) => {
            const loaded = (j?.scores) || [];
            setSavedScoresRaw(Array.isArray(loaded) ? loaded : []);
            setScoreRows(orderScoreRows(buildScoreRows(eventDataRef.current.tournaments, eventDataRef.current.juryAccounts, Array.isArray(loaded) ? loaded : [])));
          }).catch(() => {});
        }
      };
      if (bc) {
        bc.addEventListener?.("message", onMessage);
      }
      const onStorage = (e: StorageEvent) => {
        if (!e.key || !eventSlug) return;
        if (e.key === `preselection-refresh-${eventSlug}`) {
          fetch(`/api/preselection/${eventSlug}/scores-flat`).then((r) => r.ok && r.json()).then((j) => {
            const loaded = (j?.scores) || [];
            setSavedScoresRaw(Array.isArray(loaded) ? loaded : []);
            setScoreRows(orderScoreRows(buildScoreRows(eventDataRef.current.tournaments, eventDataRef.current.juryAccounts, Array.isArray(loaded) ? loaded : [])));
          }).catch(() => {});
        }
      };
      window.addEventListener("storage", onStorage);

      return () => {
        clearInterval(poll);
        try { if (bc) bc.removeEventListener?.("message", onMessage); } catch (e) {}
        window.removeEventListener("storage", onStorage);
      };
    } catch (e) {
      clearInterval(poll);
      return () => clearInterval(poll);
    }
  }, [eventSlug]);

  const updateCriterion = (id: string, field: "name" | "maxScore", value: string) => {
    setCriteria((prev) =>
      prev.map((criterion) => (criterion.id === id ? { ...criterion, [field]: value } : criterion))
    );
    setSaved(false);
  };

  const addCriterion = () => {
    setCriteria((prev) => [...prev, createCriterion()]);
    setSaved(false);
  };

  const removeCriterion = (id: string) => {
    setCriteria((prev) => {
      const next = prev.filter((criterion) => criterion.id !== id);
      return next.length > 0 ? next : [createCriterion()];
    });
    setSaved(false);
  };

  const handleSaveCriteria = async () => {
    const cleanedCriteria = criteria
      .map((criterion) => ({
        ...criterion,
        name: criterion.name.trim(),
        maxScore: criterion.maxScore.trim(),
      }))
      .filter((criterion) => criterion.name.length > 0);

    if (cleanedCriteria.length === 0) {
      alert("Ajoutez au moins un critère de notation.");
      return;
    }

    const invalidScore = cleanedCriteria.find((criterion) => {
      const parsed = Number(criterion.maxScore);
      return !criterion.maxScore || Number.isNaN(parsed) || parsed <= 0;
    });

    if (invalidScore) {
      alert("Le score maximum doit être un nombre supérieur à 0.");
      return;
    }

    if (!eventSlug) {
      alert("Aucun événement n’est associé à cette page.");
      return;
    }

    try {
      setSaving(true);
      const res = await fetch(`/api/preselection/${eventSlug}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ criteria: cleanedCriteria }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || "Failed to save");
      }

      setSaved(true);
    } catch (error) {
      console.error("Failed to save preselection criteria", error);
      alert("L’enregistrement a échoué.");
    } finally {
      setSaving(false);
    }
  };

  const updateScore = (participantId: string, juryId: string, value: string) => {
    setScoreRows((prev) =>
      prev.map((row) =>
        row.participantId === participantId
          ? {
              ...row,
              juryScores: {
                ...row.juryScores,
                [juryId]: value,
              },
            }
          : row
      )
    );
    setScoreSaved(false);
  };

  const handleSaveScores = async () => {
    if (!eventSlug) {
      alert("Aucun événement n’est associé à cette page.");
      return;
    }

    try {
      setSavingScores(true);
      const juryLookup = Object.fromEntries(
        eventData.juryAccounts.map((jury) => [jury.id, jury.username])
      );

      const scores: ScoreEntry[] = scoreRows.flatMap((row) =>
        Object.entries(row.juryScores)
          .filter(([, value]) => typeof value === "string" && value.trim() !== "")
          .map(([juryId, value]) => ({
            category: row.category,
            participantId: row.participantId,
            participantName: row.participantName,
            juryId,
            juryName: juryLookup[juryId] || "Jury",
            total: Number(value),
          }))
      );

      const res = await fetch(`/api/preselection/${eventSlug}/scores`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scores }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || "Failed to save scores");
      }

      setScoreSaved(true);
      // refresh saved raw scores and ranking
      // After saving, refresh saved scores from server (to include jury submissions too)
      try {
        const refreshed = await fetch(`/api/preselection/${eventSlug}/scores`);
        const refreshedJson = refreshed.ok ? (await refreshed.json())?.scores || [] : [];
        const normalized = Array.isArray(refreshedJson) ? refreshedJson : [];
        setSavedScoresRaw(normalized);
        setScoreRows(orderScoreRows(buildScoreRows(eventData.tournaments, eventData.juryAccounts, normalized)));
      } catch (e) {
        // fallback to what we have
        setSavedScoresRaw(scores);
        setScoreRows(orderScoreRows(buildScoreRows(eventData.tournaments, eventData.juryAccounts, scores)));
      }
    } catch (error) {
      console.error("Failed to save preselection scores", error);
      alert("L’enregistrement des points a échoué.");
    } finally {
      setSavingScores(false);
    }
  };

  const hasSavedFor = (participantId: string, juryId: string) => {
    for (const item of savedScoresRaw) {
      const e = item.entry ? item.entry : item;
      if (!e) continue;
      if (e.participantId === participantId && e.juryId === juryId) return true;
      // also accept ScoreEntry format
      if (e.participantId === participantId && e.juryId === juryId) return true;
    }
    return false;
  };

  const getSavedValue = (participantId: string, juryId: string) => {
    for (const item of savedScoresRaw) {
      const e = item.entry ? item.entry : item;
      if (!e) continue;
      if (e.participantId === participantId && e.juryId === juryId) {
        // If e.total or e.scores available
        if (typeof e.total === "number") return e.total;
        if (Array.isArray(e.scores)) {
          return e.scores.reduce((sum: number, s: any) => sum + (Number(s.score) || 0), 0);
        }
      }
    }
    return null;
  };

  const togglePreselection = async (active: boolean) => {
    if (!eventSlug) return;
    try {
      const res = await fetch(`/api/preselection/${eventSlug}/mode`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active }),
      });
      if (res.ok) {
        const json = await res.json();
        setPreselectionActive(Boolean(json.active));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const advanceToNext = async () => {
    if (!eventSlug) return;
    try {
      const tournament = eventData.tournaments[0];
      const participants = tournament?.participants || [];
      const orderedParticipants = tournament
        ? getParticipantsInListOrder(tournament)
        : [];
      const nextParticipant = orderedParticipants.find(
        (participant) => !passedParticipants.has(participant.id),
      );
      const nextIndex = participants.findIndex(
        (participant) => participant.id === nextParticipant?.id,
      );
      if (nextIndex >= 0) await setCurrentParticipantIndex(nextIndex);
    } catch (e) {
      console.error(e);
    }
  };

  const launchMatchForParticipant = async (participantId: string) => {
    if (!eventSlug) return;
    try {
      const tournaments = eventData.tournaments || [];
      const participants = (tournaments[0]?.participants) || [];
      const idx = participants.findIndex((p) => p.id === participantId);
      if (idx < 0) return;

      const res = await fetch(`/api/preselection/${eventSlug}/current`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ index: idx }),
      });
      if (res.ok) {
        const json = await res.json();
        setPreselectionIndex(Number(json.currentIndex || idx));
      }
    } catch (e) {
      console.error("Failed to launch match for participant", e);
    }
  };

  const cancelCurrentMatch = async (participantId?: string) => {
    if (!eventSlug) return;
    try {
      // send -1 to indicate no current participant (best-effort)
      const res = await fetch(`/api/preselection/${eventSlug}/current`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ index: -1 }),
      });
      if (res.ok) {
        const json = await res.json();
        setPreselectionIndex(Number(json.currentIndex ?? -1));
      } else {
        // fallback: clear locally
        setPreselectionIndex(-1);
      }
    } catch (e) {
      console.error("Failed to cancel current match", e);
      setPreselectionIndex(-1);
    }
  };

  const resetPreselection = async () => {
    if (!eventSlug) return;
    const ok = window.confirm("Réinitialiser les présélections ? Cela remettra à zéro les notes et l’avancement.");
    if (!ok) return;

    try {
      const res = await fetch(`/api/preselection/${eventSlug}/reset`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) throw new Error("Failed to reset preselection");

      setSavedScoresRaw([]);
      setScoreRows(orderScoreRows(buildScoreRows(eventData.tournaments, eventData.juryAccounts, [])));
      const firstTournament = eventData.tournaments[0];
      const firstParticipant = firstTournament
        ? getParticipantsInListOrder(firstTournament)[0]
        : undefined;
      const firstParticipantIndex = firstTournament?.participants?.findIndex(
        (participant) => participant.id === firstParticipant?.id,
      ) ?? 0;
      await setCurrentParticipantIndex(firstParticipantIndex);
      setPreselectionActive(false);
      setScoreSaved(false);
      setSaved(false);
      alert("Les présélections ont été réinitialisées.");
    } catch (e) {
      console.error(e);
      alert("La réinitialisation a échoué.");
    }
  };

  const allJuriesSubmittedForCurrent = () => {
    const tournaments = eventData.tournaments || [];
    const juries = eventData.juryAccounts || [];
    const participants = (tournaments[0]?.participants) || [];
    const participant = participants[preselectionIndex];
    if (!participant) return false;

    // Normalize saved scores to entries with participantId and juryId
    const entries: Array<{ participantId?: string; juryId?: string }> = [];
    for (const item of savedScoresRaw) {
      if (!item) continue;
      if (item.participantId && item.juryId) {
        entries.push({ participantId: item.participantId, juryId: item.juryId });
      } else if (item.entry) {
        const en = item.entry;
        if (en.participantId && en.juryId) entries.push({ participantId: en.participantId, juryId: en.juryId });
      } else if (Array.isArray(item)) {
        for (const sub of item) {
          if (sub.participantId && sub.juryId) entries.push({ participantId: sub.participantId, juryId: sub.juryId });
        }
      }
    }

    const submittedJuries = new Set(entries.filter(e => e.participantId === participant.id).map(e => e.juryId));
    return submittedJuries.size >= juries.length && juries.length > 0;
  };

  const allParticipantsRated = useMemo(() => {
    const tournaments = eventData.tournaments || [];
    const juries = eventData.juryAccounts || [];
    const participants = tournaments.flatMap((tournament) => tournament.participants || []);

    if (participants.length === 0 || juries.length === 0) return false;

    const entries: Array<{ participantId?: string; juryId?: string }> = [];
    for (const item of savedScoresRaw) {
      if (!item) continue;
      if (item.participantId && item.juryId) {
        entries.push({ participantId: item.participantId, juryId: item.juryId });
      } else if (item.entry) {
        const en = item.entry;
        if (en.participantId && en.juryId) entries.push({ participantId: en.participantId, juryId: en.juryId });
      } else if (Array.isArray(item)) {
        for (const sub of item) {
          if (sub.participantId && sub.juryId) entries.push({ participantId: sub.participantId, juryId: sub.juryId });
        }
      }
    }

    const byParticipant = new Map<string, Set<string>>();
    entries.forEach((entry) => {
      if (!entry.participantId || !entry.juryId) return;
      const set = byParticipant.get(entry.participantId) || new Set<string>();
      set.add(entry.juryId);
      byParticipant.set(entry.participantId, set);
    });

    return participants.every((participant) => (byParticipant.get(participant.id)?.size || 0) >= juries.length);
  }, [eventData, savedScoresRaw]);

  const canAdvance = !allParticipantsRated && allJuriesSubmittedForCurrent();

  const maxPossibleScore = useMemo(() => {
    return criteria.reduce((sum, criterion) => {
      const parsed = Number(criterion.maxScore);
      return sum + (Number.isFinite(parsed) && parsed > 0 ? parsed : 10);
    }, 0);
  }, [criteria]);

  const currentListPosition = useMemo(() => {
    const tournament = eventData.tournaments[0];
    const currentParticipant = tournament?.participants?.[preselectionIndex];
    if (!tournament || !currentParticipant) return preselectionIndex + 1;

    const position = getParticipantsInListOrder(tournament).findIndex(
      (participant) => participant.id === currentParticipant.id,
    );
    return position >= 0 ? position + 1 : preselectionIndex + 1;
  }, [eventData.tournaments, preselectionIndex, scoreRows]);

  const rankedRows = useMemo(() => {
    return [...scoreRows]
      .map((row) => {
        const totalScore = Object.values(row.juryScores).reduce<number>((sum, rawValue) => {
          const parsed = Number(rawValue);
          return sum + (Number.isFinite(parsed) ? parsed : 0);
        }, 0);

        return { ...row, totalScore };
      })
      .sort((a, b) => b.totalScore - a.totalScore);
  }, [scoreRows]);

  const passedParticipants = useMemo(() => {
    // determine participants that have submissions from all juries
    const juries = eventData.juryAccounts || [];
    const tournaments = eventData.tournaments || [];
    const participants = (tournaments[0]?.participants) || [];
    const map = new Map<string, Set<string>>();
    for (const item of savedScoresRaw) {
      // normalize structure
      if (!item) continue;
      if (item.participantId && item.juryId) {
        const set = map.get(item.participantId) || new Set<string>();
        set.add(item.juryId);
        map.set(item.participantId, set);
      } else if (item.entry) {
        const en = item.entry;
        if (en.participantId && en.juryId) {
          const set = map.get(en.participantId) || new Set<string>();
          set.add(en.juryId);
          map.set(en.participantId, set);
        }
      } else if (Array.isArray(item)) {
        for (const sub of item) {
          if (sub.participantId && sub.juryId) {
            const set = map.get(sub.participantId) || new Set<string>();
            set.add(sub.juryId);
            map.set(sub.participantId, set);
          }
        }
      }
    }

    const passed = new Set<string>();
    for (const p of participants) {
      const set = map.get(p.id) || new Set<string>();
      if (set.size >= juries.length && juries.length > 0) {
        passed.add(p.id);
      }
    }
    return passed;
  }, [savedScoresRaw, eventData]);

  const juryTotals = useMemo(() => {
    return eventData.juryAccounts.reduce<Record<string, number>>((acc, jury) => {
      acc[jury.id] = scoreRows.reduce((sum, row) => {
        const parsed = Number(row.juryScores[jury.id]);
        return sum + (Number.isFinite(parsed) ? parsed : 0);
      }, 0);
      return acc;
    }, {});
  }, [eventData.juryAccounts, scoreRows]);

  const overallTotal = useMemo(() => {
    return Object.values(juryTotals).reduce<number>((sum, value) => sum + Number(value || 0), 0);
  }, [juryTotals]);

  return (
    <div className="min-h-screen bg-surface-dark bg-[radial-gradient(circle_at_50%_50%,_rgba(30,41,59,0.2)_0%,_rgba(5,5,5,1)_100%)] p-6">
      <div className="max-w-7xl mx-auto">
        <div className="flex items-center gap-4 mb-8">
          <button onClick={() => navigate(`/admin`)} className="flex items-center gap-2 text-white/40 hover:text-white transition-colors">
            <ArrowLeft className="w-5 h-5" />
            <span className="text-sm font-bold uppercase">Retour</span>
          </button>
          <div>
            <h1 className="text-3xl font-black italic text-white uppercase">Préselection</h1>
            <p className="text-sm text-white/45 mt-1">Définissez les critères, puis visualisez les points par jury et le classement.</p>
          </div>
        </div>

        <div className="space-y-8">
          <div className="bg-white/5 border border-white/10 p-6 md:p-8">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-xl font-black italic text-white uppercase">Critères de notation</h2>
                <p className="text-sm text-white/50 mt-1">{eventSlug ? `Événement : ${eventSlug}` : "Configuration locale"}</p>
              </div>
              <button onClick={handleSaveCriteria} disabled={saving} className="bg-green-600/30 hover:bg-green-600/50 border border-green-500/30 text-green-300 px-4 py-2 font-bold uppercase flex items-center gap-2 transition-all disabled:opacity-60">
                <Save className="w-4 h-4" />
                {saving ? "Enregistrement..." : "Enregistrer"}
              </button>
            </div>

            {saved && <div className="mb-6 border border-green-500/30 bg-green-500/10 px-4 py-3 text-sm text-green-300">Critères enregistrés avec succès.</div>}

            {loading ? (
              <div className="text-white/50">Chargement…</div>
            ) : (
              <div className="space-y-4">
                {criteria.map((criterion, index) => (
                  <div key={criterion.id} className="grid gap-3 md:grid-cols-[2fr_1fr_auto] items-end p-4 bg-white/5 border border-white/10">
                    <div>
                      <label className="block text-[10px] font-bold text-white/60 uppercase mb-2">Critère {index + 1}</label>
                      <input type="text" value={criterion.name} onChange={(e) => updateCriterion(criterion.id, "name", e.target.value)} placeholder="Ex. Technique" className="w-full bg-white/5 border border-white/10 text-white px-3 py-2 placeholder-white/20 focus:outline-none focus:border-white/30" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-white/60 uppercase mb-2">Note max.</label>
                      <input type="number" min="1" value={criterion.maxScore} onChange={(e) => updateCriterion(criterion.id, "maxScore", e.target.value)} className="w-full bg-white/5 border border-white/10 text-white px-3 py-2 focus:outline-none focus:border-white/30" />
                    </div>
                    <button type="button" onClick={() => removeCriterion(criterion.id)} className="p-2 border border-white/10 hover:bg-red-500/20 text-white/60 hover:text-red-300 transition-all" title="Supprimer ce critère">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                <button type="button" onClick={addCriterion} className="w-full border border-dashed border-white/20 hover:border-white/40 text-white/70 hover:text-white py-3 font-bold uppercase flex items-center justify-center gap-2 transition-all">
                  <Plus className="w-4 h-4" />
                  Ajouter un critère
                </button>
              </div>
            )}
          </div>

          <div className="bg-white/5 border border-white/10 p-6 md:p-8">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-xl font-black italic text-white uppercase">Tableau de présélection</h2>
                <p className="text-sm text-white/50 mt-1">Note maximale possible : {maxPossibleScore} points</p>
              </div>
                <div className="flex items-center gap-3">
                  <button onClick={handleSaveScores} disabled={savingScores} className="bg-blue-600/30 hover:bg-blue-600/50 border border-blue-500/30 text-blue-200 px-4 py-2 font-bold uppercase flex items-center gap-2 transition-all disabled:opacity-60">
                    <Save className="w-4 h-4" />
                    {savingScores ? "Sauvegarde..." : "Sauvegarder les points"}
                  </button>

                  <div className="flex items-center gap-2">
                    <label className="text-sm text-white/60">Mode préselection</label>
                    <button onClick={() => togglePreselection(!preselectionActive)} className={`px-3 py-2 font-bold uppercase rounded ${preselectionActive ? "bg-red-600 text-black" : "bg-white/5 text-white/60"}`}>
                      {preselectionActive ? "Actif" : "Inactif"}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-sm text-white/60">Index</label>
                    <div className="px-3 py-2 bg-white/5 text-white/80">{currentListPosition}</div>
                  </div>
                  <button onClick={resetPreselection} className="px-3 py-2 font-bold uppercase bg-red-600/30 hover:bg-red-600/40 border border-red-500/30 text-red-200">
                    Réinitialiser les présélections
                  </button>
                  <button
                    onClick={() => navigate(`/publicclassement/${eventSlug}`)}
                    disabled={!allParticipantsRated}
                    className={`px-3 py-2 font-bold uppercase ${allParticipantsRated ? "bg-red-500/30 hover:bg-red-500/40 border border-red-400/30 text-red-200 hidden" : "bg-white/5 text-white/40 cursor-not-allowed"}`}
                  >
                    Afficher classement
                  </button>
                  <button onClick={advanceToNext} disabled={!canAdvance} className={`px-3 py-2 font-bold uppercase ${canAdvance ? "bg-green-600 text-black" : "bg-white/5 text-white/60"}`}>
                    Match suivant
                  </button>
                </div>
            </div>

            {scoreSaved && <div className="mb-6 border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-sm text-blue-200">Les points ont bien été enregistrés.</div>}

            {eventData.juryAccounts.length === 0 ? (
              <div className="text-white/50">Aucun jury n’a encore été associé à cet événement.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm text-left text-white/80">
                  <thead>
                    <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-white/50">
                      <th className="px-3 py-3">Participant</th>
                      <th className="px-3 py-3">Catégorie</th>
                      {eventData.juryAccounts.map((jury) => (
                        <th key={jury.id} className="px-3 py-3 whitespace-nowrap">{jury.username}</th>
                      ))}
                      <th className="px-3 py-3">Total</th>
                      <th className="px-3 py-3">Classement</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rankedRows.map((row, index) => (
                      <tr key={`${row.participantId}-${row.category}`} className="border-b border-white/10">
                          <td className="px-3 py-3 font-semibold text-white">{row.participantName}</td>
                          <td className="px-3 py-3 text-white/60">{row.category}</td>
                          {eventData.juryAccounts.map((jury) => {
                            const saved = hasSavedFor(row.participantId, jury.id);
                            const savedVal = getSavedValue(row.participantId, jury.id);
                            return (
                              <td key={`${row.participantId}-${jury.id}`} className="px-3 py-3">
                                <input
                                  type="number"
                                  min="0"
                                  max={maxPossibleScore}
                                  value={savedVal != null ? String(savedVal) : row.juryScores[jury.id] || ""}
                                  onChange={(e) => updateScore(row.participantId, jury.id, e.target.value)}
                                  className={`w-24 border border-white/10 px-2 py-1 focus:outline-none focus:border-white/30 ${saved ? "bg-green-600/30 text-black" : "bg-white/5 text-white"}`}
                                  disabled={saved}
                                />
                              </td>
                            );
                          })}
                          <td className="px-3 py-3 font-bold text-red-300">{row.totalScore}</td>
                          <td className="px-3 py-3 font-bold text-white">#{index + 1}</td>
                          <td className="px-3 py-3">
                            {/* Match column: show Lancer / Annuler depending on state */}
                            {(() => {
                              const juries = eventData.juryAccounts || [];
                              const submitted = (() => {
                                let count = 0;
                                for (const item of savedScoresRaw) {
                                  const e = item.entry ? item.entry : item;
                                  if (!e) continue;
                                  if (e.participantId === row.participantId && e.juryId) count++;
                                }
                                return count >= juries.length && juries.length > 0;
                              })();

                              const tournaments = eventData.tournaments || [];
                              const participants = (tournaments[0]?.participants) || [];
                              const participantIndex = participants.findIndex((p) => p.id === row.participantId);
                              const isCurrent = participantIndex === preselectionIndex;

                              if (isCurrent) {
                                return (
                                  <div className="flex items-center gap-2">
                                    <button disabled className="px-3 py-1 font-bold uppercase rounded bg-white/5 text-white/40 cursor-not-allowed">
                                      Lancer
                                    </button>
                                    <button
                                      onClick={() => cancelCurrentMatch(row.participantId)}
                                      className="px-3 py-1 font-bold uppercase rounded bg-red-600 text-white hover:bg-red-500"
                                    >
                                      Annuler
                                    </button>
                                  </div>
                                );
                              }

                              // If there is a current launched participant and juries haven't all submitted for them,
                              // block launching other participants until submissions are complete.
                              const isBlocking = preselectionIndex >= 0 && !allJuriesSubmittedForCurrent() && participantIndex !== preselectionIndex;

                              return (
                                <button
                                  onClick={() => launchMatchForParticipant(row.participantId)}
                                  disabled={submitted || isBlocking}
                                  className={`px-3 py-1 font-bold uppercase rounded ${submitted || isBlocking ? "bg-white/5 text-white/40 cursor-not-allowed" : "bg-indigo-600 text-white hover:bg-indigo-500"}`}
                                  title={submitted ? "Tous les jurys ont noté" : isBlocking ? "Un participant est en cours de notation" : "Lancer ce participant"}
                                >
                                  Lancer
                                </button>
                              );
                            })()}
                          </td>
                        </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="pt-4 border-t border-white/10 flex justify-end">
              <button
                type="button"
                onClick={randomizeScoreRows}
                disabled={scoreRows.length < 2}
                className="px-4 py-2 font-bold uppercase bg-white/10 hover:bg-white/20 border border-white/15 text-white disabled:opacity-40"
              >
                Random
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
