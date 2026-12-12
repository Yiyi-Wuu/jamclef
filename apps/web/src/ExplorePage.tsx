// Everyone's public jams, newest first, with a search box and filters. Open
// to anyone, signed in or not.
//
// The search is kept in the address (?q=groove&bpmMin=100), so a search can
// be shared or bookmarked, and Back after opening a jam returns to it.
import { useEffect, useMemo, useState } from "react";
import {
  jamSearchSchema,
  MAX_BPM,
  MAX_SEARCH_LENGTH,
  MIN_BPM,
  timeSignature,
} from "@jamclef/shared";
import type { JamSearch, PostedWithin } from "@jamclef/shared";
import { COMMON_SIGNATURES } from "./components/TimeSignaturePicker";
import { TopBar } from "./components/TopBar";
import { JamSection } from "./components/JamSection";

/** How long typing must pause before searching, in ms, so each key press isn't a request. */
const TYPING_PAUSE_MS = 300;

const POSTED_CHOICES: { value: PostedWithin; label: string }[] = [
  { value: "day", label: "Past day" },
  { value: "week", label: "Past week" },
  { value: "month", label: "Past month" },
  { value: "year", label: "Past year" },
];

/** The form's fields, as typed. Empty means no filter. */
interface Fields {
  q: string;
  bpmMin: string;
  bpmMax: string;
  beatsPerBar: string;
  beatUnit: string;
  postedWithin: string;
}

const FIELD_NAMES: (keyof Fields)[] = [
  "q",
  "bpmMin",
  "bpmMax",
  "beatsPerBar",
  "beatUnit",
  "postedWithin",
];

const NO_FIELDS: Fields = {
  q: "",
  bpmMin: "",
  bpmMax: "",
  beatsPerBar: "",
  beatUnit: "",
  postedWithin: "",
};

function fieldsFromAddress(): Fields {
  const params = new URLSearchParams(window.location.search);
  const fields = { ...NO_FIELDS };
  for (const name of FIELD_NAMES) fields[name] = params.get(name) ?? "";
  return fields;
}

/** The search to send, or the problem with what's typed. */
export function searchFrom(fields: Fields): { search: JamSearch } | { problem: string } {
  const typed = Object.fromEntries(
    FIELD_NAMES.filter((name) => fields[name].trim() !== "").map((name) => [name, fields[name]]),
  );
  const check = jamSearchSchema.safeParse(typed);
  if (!check.success) {
    return { problem: `Check the filters: BPM goes from ${MIN_BPM} to ${MAX_BPM}, lowest first.` };
  }
  return { search: check.data };
}

/** `value`, once it has stayed the same for `ms`. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export function ExplorePage() {
  const [fields, setFields] = useState(fieldsFromAddress);
  const settled = useSettled(fields, TYPING_PAUSE_MS);
  const result = useMemo(() => searchFrom(settled), [settled]);
  // The last good search stays shown while a filter is half typed.
  const [search, setSearch] = useState<JamSearch>(() => {
    const first = searchFrom(fields);
    return "search" in first ? first.search : {};
  });
  // Updating state during render when its input changes, as React's docs
  // suggest, instead of in an effect that would render twice.
  const [seenResult, setSeenResult] = useState(result);
  if (result !== seenResult) {
    setSeenResult(result);
    // The same search as before keeps its old object, so the list doesn't reload.
    if ("search" in result && JSON.stringify(result.search) !== JSON.stringify(search)) {
      setSearch(result.search);
    }
  }

  // Keep the address in step with the search.
  useEffect(() => {
    if (!("search" in result)) return;
    const params = new URLSearchParams();
    for (const name of FIELD_NAMES) {
      if (settled[name].trim() !== "") params.set(name, settled[name].trim());
    }
    const query = params.size > 0 ? `?${params}` : "";
    window.history.replaceState(null, "", `${window.location.pathname}${query}`);
  }, [result, settled]);

  const searching = Object.keys(search).length > 0;

  function change(name: keyof Fields, value: string) {
    setFields((current) => ({ ...current, [name]: value }));
  }

  return (
    <main className="page">
      <TopBar current="explore" />
      <h1 className="page-title">Explore</h1>

      <form
        className="player search-form"
        role="search"
        aria-label="Search jams"
        onSubmit={(event) => event.preventDefault()}
      >
        <label className="field">
          Search
          <span className="search-input">
            <SearchIcon />
            <input
              type="search"
              placeholder="Jam title or person"
              maxLength={MAX_SEARCH_LENGTH}
              value={fields.q}
              onChange={(event) => change("q", event.target.value)}
            />
          </span>
        </label>
        <div className="field-row">
          <label className="field">
            BPM from
            <input
              type="number"
              inputMode="numeric"
              min={MIN_BPM}
              max={MAX_BPM}
              placeholder="Any"
              value={fields.bpmMin}
              onChange={(event) => change("bpmMin", event.target.value)}
            />
          </label>
          <label className="field">
            BPM to
            <input
              type="number"
              inputMode="numeric"
              min={MIN_BPM}
              max={MAX_BPM}
              placeholder="Any"
              value={fields.bpmMax}
              onChange={(event) => change("bpmMax", event.target.value)}
            />
          </label>
          <label className="field">
            Time signature
            <select
              value={
                fields.beatsPerBar && fields.beatUnit
                  ? `${fields.beatsPerBar}/${fields.beatUnit}`
                  : ""
              }
              onChange={(event) => {
                const [top = "", bottom = ""] = event.target.value.split("/");
                setFields((current) => ({ ...current, beatsPerBar: top, beatUnit: bottom }));
              }}
            >
              <option value="">Any</option>
              {COMMON_SIGNATURES.map((signature) => {
                const text = timeSignature(signature);
                return (
                  <option key={text} value={text}>
                    {text}
                  </option>
                );
              })}
            </select>
          </label>
          <label className="field">
            Posted
            <select
              value={fields.postedWithin}
              onChange={(event) => change("postedWithin", event.target.value)}
            >
              <option value="">Any time</option>
              {POSTED_CHOICES.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {"problem" in result && (
          <p className="player-status notice is-error" role="status">
            {result.problem}
          </p>
        )}
        {searching && (
          <div className="player-controls">
            <button type="button" className="toggle-button" onClick={() => setFields(NO_FIELDS)}>
              Clear search
            </button>
          </div>
        )}
      </form>

      <JamSection
        kind="public"
        title={searching ? "Matching jams" : "Newest public jams"}
        empty={
          searching
            ? "No public jams match. Try fewer words or wider filters."
            : "No public jams yet. Owners can list a jam here from its share box."
        }
        search={search}
      />
    </main>
  );
}

/** A magnifying glass, drawn like the lucide icon set's "search". */
function SearchIcon() {
  return (
    <svg
      className="search-icon"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </svg>
  );
}
