"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type {
  ProgramBlock,
  ProgramExercise,
  ProgramWeek,
} from "@/lib/programWeek/types";
import {
  buildCoachProgressionRows,
  DEFAULT_PROGRESSION_CELL_DISPLAY,
  DEFAULT_PROGRESSION_LIFT_FILTER,
  filterCoachProgressionRows,
  formatCoachProgressionCellContent,
  formatCoachProgressionCellTextForEdit,
  getProgressionExerciseColorClass,
  parseCoachProgressionEditText,
  buildCoachProgressionClearUpdates,
  buildCoachProgressionRowAutofillTexts,
  getCoachProgressionAutofillCellText,
  type BlockProgressionSnapshot,
  type CoachProgressionRow,
  type ProgressionCellDisplay,
  type ProgressionLiftFilter,
} from "@/lib/programWeek/progressionView";
import { isPrintableKey } from "@/lib/programWeek/rawSpreadsheetCell";
import { deferEffectUpdate } from "@/lib/deferEffectUpdate";

const DISPLAY_STORAGE_KEY = "coach-progression-cell-display";
const LIFT_FILTER_STORAGE_KEY = "coach-progression-lift-filter";
const MAX_UNDO_BATCHES = 50;

type ProgressionUndoChange = {
  exerciseId: string;
  previous: { load: string; reps: string; rpe: string };
};

type ProgressionUndoEntry = {
  changes: ProgressionUndoChange[];
};

type ProgressionCellRef = {
  rowIndex: number;
  weekIndex: number;
};

type EditArrowDirection = "up" | "down" | "left" | "right";

export type CoachProgramProgressionPanelHandle = {
  flushPendingEdits: () => Promise<void>;
};

export type CoachProgramProgressionPanelProps = {
  panelId: string;
  block: ProgramBlock | null;
  athleteName?: string;
  snapshot: BlockProgressionSnapshot | null;
  loading: boolean;
  readOnly?: boolean;
  showHint?: boolean;
  isActive?: boolean;
  onActivate?: () => void;
  headerActions?: React.ReactNode;
  onSaveCell?: (
    exerciseId: string,
    updates: { load: string; reps: string; rpe: string },
  ) => void | Promise<void>;
  onSaveCells?: (
    changes: Array<{
      exerciseId: string;
      updates: { load: string; reps: string; rpe: string };
    }>,
  ) => void | Promise<void>;
};

function progressionCellKey(ref: ProgressionCellRef) {
  return `${ref.rowIndex}:${ref.weekIndex}`;
}

function parseProgressionCellKey(key: string): ProgressionCellRef | null {
  const [row, week] = key.split(":");
  const rowIndex = Number(row);
  const weekIndex = Number(week);
  if (!Number.isInteger(rowIndex) || !Number.isInteger(weekIndex)) return null;
  return { rowIndex, weekIndex };
}

function selectionBounds(anchor: ProgressionCellRef, focus: ProgressionCellRef) {
  return {
    rowStart: Math.min(anchor.rowIndex, focus.rowIndex),
    rowEnd: Math.max(anchor.rowIndex, focus.rowIndex),
    weekStart: Math.min(anchor.weekIndex, focus.weekIndex),
    weekEnd: Math.max(anchor.weekIndex, focus.weekIndex),
  };
}

function cellInSelectionBounds(
  ref: ProgressionCellRef,
  bounds: ReturnType<typeof selectionBounds>,
) {
  return (
    ref.rowIndex >= bounds.rowStart &&
    ref.rowIndex <= bounds.rowEnd &&
    ref.weekIndex >= bounds.weekStart &&
    ref.weekIndex <= bounds.weekEnd
  );
}

function selectionCellCount(bounds: ReturnType<typeof selectionBounds>) {
  return (
    (bounds.rowEnd - bounds.rowStart + 1) *
    (bounds.weekEnd - bounds.weekStart + 1)
  );
}

function editArrowDirectionFromKey(key: string): EditArrowDirection | null {
  if (key === "ArrowUp") return "up";
  if (key === "ArrowDown") return "down";
  if (key === "ArrowLeft") return "left";
  if (key === "ArrowRight") return "right";
  return null;
}

function shouldLeaveCellOnEditArrow(
  event: ReactKeyboardEvent<HTMLElement>,
  direction: EditArrowDirection,
) {
  const target = event.currentTarget;
  if (!(target instanceof HTMLTextAreaElement)) return true;

  const start = target.selectionStart ?? 0;
  const end = target.selectionEnd ?? 0;
  const length = target.value.length;

  if (direction === "up" || direction === "down") {
    return true;
  }

  if (start !== end) {
    if (start === 0 && end === length) return true;
    return false;
  }

  if (direction === "left") return start === 0;
  return end === length;
}

function collapseEditSelectionOnArrow(
  event: ReactKeyboardEvent<HTMLElement>,
  direction: "left" | "right",
) {
  const target = event.currentTarget;
  if (!(target instanceof HTMLTextAreaElement)) return false;

  const start = target.selectionStart ?? 0;
  const end = target.selectionEnd ?? 0;
  if (start === end) return false;
  if (start === 0 && end === target.value.length) return false;

  event.preventDefault();
  event.stopPropagation();
  const pos = direction === "left" ? start : end;
  target.setSelectionRange(pos, pos);
  return true;
}

function loadLiftFilterPrefs(): ProgressionLiftFilter {
  if (typeof window === "undefined") {
    return DEFAULT_PROGRESSION_LIFT_FILTER;
  }

  try {
    const raw = window.localStorage.getItem(LIFT_FILTER_STORAGE_KEY);
    if (!raw) return DEFAULT_PROGRESSION_LIFT_FILTER;
    const parsed = JSON.parse(raw) as Partial<ProgressionLiftFilter>;
    return {
      showSquat: parsed.showSquat ?? true,
      showBench: parsed.showBench ?? true,
      showDeadlift: parsed.showDeadlift ?? true,
      showOverig: parsed.showOverig ?? true,
    };
  } catch {
    return DEFAULT_PROGRESSION_LIFT_FILTER;
  }
}

function loadDisplayPrefs(): ProgressionCellDisplay {
  if (typeof window === "undefined") {
    return DEFAULT_PROGRESSION_CELL_DISPLAY;
  }

  try {
    const raw = window.localStorage.getItem(DISPLAY_STORAGE_KEY);
    if (!raw) return DEFAULT_PROGRESSION_CELL_DISPLAY;
    const parsed = JSON.parse(raw) as Partial<ProgressionCellDisplay>;
    return {
      showLoad: parsed.showLoad ?? true,
      showReps: parsed.showReps ?? true,
      showRpe: parsed.showRpe ?? true,
    };
  } catch {
    return DEFAULT_PROGRESSION_CELL_DISPLAY;
  }
}

function DisplayToggle({
  label,
  checked,
  onChange,
  accentClass,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  accentClass?: string;
}) {
  return (
    <label
      className={`coach-program-progression-toggle ${accentClass || ""} ${
        checked ? "is-active" : ""
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="sr-only"
      />
      <span className="coach-program-progression-toggle-box" aria-hidden="true">
        {checked ? "✓" : ""}
      </span>
      <span>{label}</span>
    </label>
  );
}

function ProgressionCellValue({
  content,
}: {
  content: ReturnType<typeof formatCoachProgressionCellContent>;
}) {
  if (!content.plainText) {
    return <>—</>;
  }

  if (!content.loadDiffers || !content.coachLoad || !content.athleteLoad) {
    return <>{content.plainText}</>;
  }

  return (
    <>
      <span
        className="coach-program-progression-load-coach is-not-done"
        title="Voorgeschreven load"
      >
        {content.coachLoad}
      </span>
      <span className="coach-program-progression-load-sep" aria-hidden="true">
        ·
      </span>
      <span
        className="coach-program-progression-load-athlete"
        title="Uitgevoerde load (gemiddelde)"
      >
        {content.athleteLoad}
      </span>
      {content.rest}
    </>
  );
}

const CoachProgramProgressionPanel = forwardRef<
  CoachProgramProgressionPanelHandle,
  CoachProgramProgressionPanelProps
>(function CoachProgramProgressionPanel(
  {
  panelId,
  block,
  athleteName,
  snapshot,
  loading,
  readOnly = false,
  showHint = true,
  isActive = true,
  onActivate,
  headerActions,
  onSaveCell,
  onSaveCells,
  },
  ref,
) {
  const [activeCell, setActiveCell] = useState<ProgressionCellRef | null>(null);
  const [selectionAnchor, setSelectionAnchor] =
    useState<ProgressionCellRef | null>(null);
  const [editingExercise, setEditingExercise] = useState<ProgramExercise | null>(
    null,
  );
  const [draft, setDraft] = useState("");
  const [editPreserveMode, setEditPreserveMode] = useState(false);
  const [cellDisplay, setCellDisplay] =
    useState<ProgressionCellDisplay>(DEFAULT_PROGRESSION_CELL_DISPLAY);
  const [liftFilter, setLiftFilter] = useState<ProgressionLiftFilter>(
    DEFAULT_PROGRESSION_LIFT_FILTER,
  );

  const progressionRef = useRef<HTMLDivElement | null>(null);
  const editInputRef = useRef<HTMLTextAreaElement | null>(null);
  const activeCellRef = useRef<ProgressionCellRef | null>(null);
  const selectionAnchorRef = useRef<ProgressionCellRef | null>(null);
  const editingExerciseRef = useRef<ProgramExercise | null>(null);
  const draftRef = useRef("");
  const cellDisplayRef = useRef(cellDisplay);
  const rowsRef = useRef<CoachProgressionRow[]>([]);
  const weeksRef = useRef<ProgramWeek[]>([]);
  const suppressEditBlurRef = useRef(false);
  const onSaveCellRef = useRef(onSaveCell);
  const onSaveCellsRef = useRef(onSaveCells);
  const isActiveRef = useRef(isActive);
  const undoStackRef = useRef<ProgressionUndoEntry[]>([]);
  const commitInFlightRef = useRef(Promise.resolve());
  const autofillSelectedCellsRef = useRef<() => Promise<void>>(async () => {});

  const rows = useMemo(
    () => (snapshot ? buildCoachProgressionRows(snapshot) : []),
    [snapshot],
  );

  const filteredRows = useMemo(
    () => filterCoachProgressionRows(rows, liftFilter),
    [rows, liftFilter],
  );

  const weeks = snapshot?.weeks || [];

  useEffect(() => {
    activeCellRef.current = activeCell;
  }, [activeCell]);

  useEffect(() => {
    selectionAnchorRef.current = selectionAnchor;
  }, [selectionAnchor]);

  useEffect(() => {
    editingExerciseRef.current = editingExercise;
  }, [editingExercise]);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    cellDisplayRef.current = cellDisplay;
  }, [cellDisplay]);

  useEffect(() => {
    rowsRef.current = filteredRows;
  }, [filteredRows]);

  useEffect(() => {
    if (!activeCell) return;
    if (activeCell.rowIndex >= filteredRows.length) {
      setActiveCell(null);
      activeCellRef.current = null;
      setSelectionAnchor(null);
      selectionAnchorRef.current = null;
    }
  }, [activeCell, filteredRows.length]);

  useEffect(() => {
    weeksRef.current = weeks;
  }, [weeks]);

  useEffect(() => {
    onSaveCellRef.current = onSaveCell;
  }, [onSaveCell]);

  useEffect(() => {
    onSaveCellsRef.current = onSaveCells;
  }, [onSaveCells]);

  useEffect(() => {
    isActiveRef.current = isActive;
  }, [isActive]);

  useLayoutEffect(() => {
    if (!editingExercise) return;
    const input = editInputRef.current;
    if (!input) return;
    input.focus();
    const length = input.value.length;
    input.setSelectionRange(length, length);
  }, [editingExercise?.id, editPreserveMode]);

  useEffect(() => {
    deferEffectUpdate(() => {
      setCellDisplay(loadDisplayPrefs());
      setLiftFilter(loadLiftFilterPrefs());
    });
  }, []);

  useEffect(() => {
    window.localStorage.setItem(
      DISPLAY_STORAGE_KEY,
      JSON.stringify(cellDisplay),
    );
  }, [cellDisplay]);

  useEffect(() => {
    window.localStorage.setItem(
      LIFT_FILTER_STORAGE_KEY,
      JSON.stringify(liftFilter),
    );
  }, [liftFilter]);

  function pushUndoEntry(entry: ProgressionUndoEntry) {
    undoStackRef.current.push(entry);
    if (undoStackRef.current.length > MAX_UNDO_BATCHES) {
      undoStackRef.current.shift();
    }
  }

  function getExerciseSnapshot(exercise: ProgramExercise) {
    return {
      load: exercise.load?.trim() || "",
      reps: exercise.reps?.trim() || "",
      rpe: exercise.rpe?.trim() || "",
    };
  }

  function hasExerciseFieldChanges(
    previous: { load: string; reps: string; rpe: string },
    next: { load: string; reps: string; rpe: string },
  ) {
    return (
      previous.load !== next.load ||
      previous.reps !== next.reps ||
      previous.rpe !== next.rpe
    );
  }

  async function persistCellChanges(
    changes: Array<{
      exerciseId: string;
      updates: { load: string; reps: string; rpe: string };
    }>,
  ) {
    if (changes.length === 0) return;

    if (onSaveCellsRef.current) {
      await onSaveCellsRef.current(changes);
      return;
    }

    if (!onSaveCellRef.current) return;

    await Promise.all(
      changes.map((change) =>
        onSaveCellRef.current!(change.exerciseId, change.updates),
      ),
    );
  }

  async function persistCellChange(
    exercise: ProgramExercise,
    updates: { load: string; reps: string; rpe: string },
    options?: { recordUndo?: boolean },
  ) {
    if (!onSaveCellsRef.current && !onSaveCellRef.current) return;

    const previous = getExerciseSnapshot(exercise);
    if (!hasExerciseFieldChanges(previous, updates)) return;

    const saveOperation = commitInFlightRef.current.then(async () => {
      await persistCellChanges([{ exerciseId: exercise.id, updates }]);

      if (options?.recordUndo !== false) {
        pushUndoEntry({
          changes: [{ exerciseId: exercise.id, previous }],
        });
      }
    });

    commitInFlightRef.current = saveOperation.catch(() => {});
    await saveOperation;
  }

  useImperativeHandle(ref, () => ({
    flushPendingEdits: async () => {
      if (editingExerciseRef.current) {
        suppressEditBlurRef.current = true;
        try {
          await commitEdit();
        } finally {
          window.requestAnimationFrame(() => {
            suppressEditBlurRef.current = false;
          });
        }
      }
      await commitInFlightRef.current;
    },
  }));

  async function undoLastChange() {
    if (readOnly || (!onSaveCellsRef.current && !onSaveCellRef.current)) return;

    const entry = undoStackRef.current.pop();
    if (!entry) return;

    if (editingExerciseRef.current) {
      cancelEdit();
    }

    setActiveCell(null);
    activeCellRef.current = null;
    setSelectionAnchor(null);
    selectionAnchorRef.current = null;

    const restore = commitInFlightRef.current.then(async () => {
      await persistCellChanges(
        entry.changes.map((change) => ({
          exerciseId: change.exerciseId,
          updates: change.previous,
        })),
      );
    });
    commitInFlightRef.current = restore.catch(() => {});
    await restore;
  }

  function getExerciseAt(ref: ProgressionCellRef): ProgramExercise | null {
    const week = weeksRef.current[ref.weekIndex];
    const row = rowsRef.current[ref.rowIndex];
    if (!week || !row) return null;
    return row.cells[week.id] ?? null;
  }

  function selectCell(
    ref: ProgressionCellRef,
    options?: { extend?: boolean },
  ) {
    onActivate?.();
    setActiveCell(ref);
    activeCellRef.current = ref;
    if (!options?.extend || !selectionAnchorRef.current) {
      setSelectionAnchor(ref);
      selectionAnchorRef.current = ref;
    }
  }

  function selectedCellRefs() {
    const focus = activeCellRef.current;
    const anchor = selectionAnchorRef.current ?? focus;
    if (!focus || !anchor) return [];

    const bounds = selectionBounds(anchor, focus);
    const cells: ProgressionCellRef[] = [];
    for (let rowIndex = bounds.rowStart; rowIndex <= bounds.rowEnd; rowIndex += 1) {
      for (
        let weekIndex = bounds.weekStart;
        weekIndex <= bounds.weekEnd;
        weekIndex += 1
      ) {
        cells.push({ rowIndex, weekIndex });
      }
    }
    return cells;
  }

  function selectedExercises() {
    const seen = new Set<string>();
    const exercises: ProgramExercise[] = [];
    for (const ref of selectedCellRefs()) {
      const exercise = getExerciseAt(ref);
      if (!exercise || seen.has(exercise.id)) continue;
      seen.add(exercise.id);
      exercises.push(exercise);
    }
    return exercises;
  }

  async function persistSelectionChanges(
    exercises: ProgramExercise[],
    resolveUpdates: (
      exercise: ProgramExercise,
    ) => { load: string; reps: string; rpe: string } | null,
  ) {
    if (!onSaveCellsRef.current && !onSaveCellRef.current) return;

    const changes: ProgressionUndoChange[] = [];
    const pending: Array<{
      exerciseId: string;
      updates: { load: string; reps: string; rpe: string };
    }> = [];

    for (const exercise of exercises) {
      const updates = resolveUpdates(exercise);
      if (!updates) continue;
      const previous = getExerciseSnapshot(exercise);
      if (!hasExerciseFieldChanges(previous, updates)) continue;
      changes.push({ exerciseId: exercise.id, previous });
      pending.push({ exerciseId: exercise.id, updates });
    }

    if (pending.length === 0) return;

    // One undo step for the whole selection, then one optimistic paint +
    // parallel persistence (no left-to-right sequential awaits).
    pushUndoEntry({ changes });

    const saveOperation = commitInFlightRef.current.then(async () => {
      await persistCellChanges(pending);
    });
    commitInFlightRef.current = saveOperation.catch(() => {});
    await saveOperation;
  }

  function startEdit(
    ref: ProgressionCellRef,
    options?: { preserve?: boolean; initialChar?: string; keepSelection?: boolean },
  ) {
    if (readOnly) return;

    const exercise = getExerciseAt(ref);
    if (!exercise) return;

    const preserve = options?.preserve ?? false;
    const nextDraft = preserve
      ? formatCoachProgressionCellTextForEdit(exercise, cellDisplayRef.current)
      : options?.initialChar ?? "";

    if (options?.keepSelection) {
      setActiveCell(ref);
      activeCellRef.current = ref;
    } else {
      selectCell(ref);
    }
    setEditPreserveMode(preserve);
    setEditingExercise(exercise);
    editingExerciseRef.current = exercise;
    setDraft(nextDraft);
    draftRef.current = nextDraft;
  }

  async function clearSelectedCells() {
    if (readOnly || (!onSaveCellsRef.current && !onSaveCellRef.current)) return;

    if (editingExerciseRef.current) {
      cancelEdit();
    }

    const display = cellDisplayRef.current;
    await persistSelectionChanges(selectedExercises(), (exercise) =>
      buildCoachProgressionClearUpdates(exercise, display),
    );
  }

  function getCellAutofillText(ref: ProgressionCellRef) {
    return getCoachProgressionAutofillCellText(
      getExerciseAt(ref),
      cellDisplayRef.current,
    );
  }

  async function autofillSelectedCells() {
    if (readOnly || (!onSaveCellsRef.current && !onSaveCellRef.current)) return;

    if (editingExerciseRef.current) {
      cancelEdit();
    }

    const focus = activeCellRef.current;
    const anchor = selectionAnchorRef.current ?? focus;
    if (!focus || !anchor) return;

    const bounds = selectionBounds(anchor, focus);
    const display = cellDisplayRef.current;
    const weekCount = weeksRef.current.length;
    const updatesByExerciseId = new Map<
      string,
      {
        exercise: ProgramExercise;
        updates: { load: string; reps: string; rpe: string };
      }
    >();

    for (
      let rowIndex = bounds.rowStart;
      rowIndex <= bounds.rowEnd;
      rowIndex += 1
    ) {
      const rowTexts: string[] = [];
      for (let weekIndex = 0; weekIndex < weekCount; weekIndex += 1) {
        rowTexts.push(getCellAutofillText({ rowIndex, weekIndex }));
      }

      const autofillTexts = buildCoachProgressionRowAutofillTexts(
        rowTexts,
        bounds.weekStart,
        bounds.weekEnd,
      );
      if (!autofillTexts) continue;

      autofillTexts.forEach((nextText, offset) => {
        const weekIndex = bounds.weekStart + offset;
        const exercise = getExerciseAt({ rowIndex, weekIndex });
        if (!exercise) return;
        const previousText = rowTexts[weekIndex] || "";
        if (nextText === previousText) return;
        const updates = parseCoachProgressionEditText(
          nextText,
          display,
          exercise,
        );
        if (!updates) return;
        updatesByExerciseId.set(exercise.id, { exercise, updates });
      });
    }

    if (updatesByExerciseId.size === 0) return;

    await persistSelectionChanges(
      [...updatesByExerciseId.values()].map((item) => item.exercise),
      (exercise) => updatesByExerciseId.get(exercise.id)?.updates ?? null,
    );
  }

  autofillSelectedCellsRef.current = autofillSelectedCells;

  async function commitEdit() {
    const exercise = editingExerciseRef.current;
    if (
      !exercise ||
      (!onSaveCellsRef.current && !onSaveCellRef.current)
    ) {
      return;
    }

    const text = draftRef.current;
    const display = cellDisplayRef.current;
    const targets = selectedExercises();
    const exercises = targets.some((item) => item.id === exercise.id)
      ? targets
      : [exercise, ...targets];

    setEditingExercise(null);
    editingExerciseRef.current = null;
    setDraft("");
    draftRef.current = "";
    setEditPreserveMode(false);

    await persistSelectionChanges(exercises, (target) =>
      parseCoachProgressionEditText(text, display, target),
    );
  }

  function cancelEdit() {
    suppressEditBlurRef.current = true;
    setEditingExercise(null);
    editingExerciseRef.current = null;
    setDraft("");
    draftRef.current = "";
    setEditPreserveMode(false);
    window.requestAnimationFrame(() => {
      suppressEditBlurRef.current = false;
    });
  }

  function handleEditBlur() {
    if (suppressEditBlurRef.current) return;
    void commitEdit();
  }

  function moveActiveCellByArrow(
    from: ProgressionCellRef,
    direction: EditArrowDirection,
    extend = false,
  ) {
    const rowCount = rowsRef.current.length;
    const weekCount = weeksRef.current.length;
    if (rowCount === 0 || weekCount === 0) return;

    let rowIndex = from.rowIndex;
    let weekIndex = from.weekIndex;

    if (direction === "up") {
      rowIndex = Math.max(0, rowIndex - 1);
    } else if (direction === "down") {
      rowIndex = Math.min(rowCount - 1, rowIndex + 1);
    } else if (direction === "left") {
      weekIndex = Math.max(0, weekIndex - 1);
    } else if (direction === "right") {
      weekIndex = Math.min(weekCount - 1, weekIndex + 1);
    }

    selectCell({ rowIndex, weekIndex }, { extend });
  }

  async function commitEditAndMoveByArrow(
    from: ProgressionCellRef,
    direction: EditArrowDirection,
  ) {
    suppressEditBlurRef.current = true;
    try {
      await commitEdit();
      moveActiveCellByArrow(from, direction);
    } finally {
      window.requestAnimationFrame(() => {
        suppressEditBlurRef.current = false;
      });
    }
  }

  function isProgressionKeyboardContext() {
    if (!isActiveRef.current) return false;

    const root = progressionRef.current;
    if (!root) return false;
    if (!activeCellRef.current && !editingExerciseRef.current) return false;

    const target = document.activeElement;
    if (target instanceof HTMLElement && root.contains(target)) return true;

    return Boolean(activeCellRef.current && !editingExerciseRef.current);
  }

  useEffect(() => {
    if (readOnly) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const isModD =
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        (event.code === "KeyD" || event.key.toLowerCase() === "d");

      // Steal Cmd/Ctrl+D from the browser bookmark shortcut whenever this
      // panel has an active selection — before other context checks.
      if (isModD && isActiveRef.current && activeCellRef.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        void autofillSelectedCellsRef.current();
        return;
      }

      if (!isProgressionKeyboardContext()) return;

      const target = event.target;
      const typingInField =
        target instanceof HTMLElement &&
        target.closest("input, textarea, select") !== null;

      if (typingInField) return;

      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "z" &&
        !event.shiftKey &&
        undoStackRef.current.length > 0
      ) {
        const typingInTextarea =
          target instanceof HTMLTextAreaElement && editingExerciseRef.current;
        if (typingInTextarea) return;

        event.preventDefault();
        event.stopPropagation();
        void undoLastChange();
        return;
      }

      if (event.key === "F2") {
        event.preventDefault();
        event.stopPropagation();
        const current = activeCellRef.current;
        if (!current) return;
        const exercise = getExerciseAt(current);
        if (!exercise) return;
        void (async () => {
          if (editingExerciseRef.current) {
            await commitEdit();
          }
          startEdit(current, { preserve: true, keepSelection: true });
        })();
        return;
      }

      const isEditing = Boolean(editingExerciseRef.current);

      if (!isEditing && isPrintableKey(event)) {
        const current = activeCellRef.current;
        if (!current) return;
        const exercise = getExerciseAt(current);
        if (!exercise) return;
        event.preventDefault();
        event.stopPropagation();
        startEdit(current, { initialChar: event.key, keepSelection: true });
        return;
      }

      if (isEditing && typingInField) return;

      const current = activeCellRef.current;
      if (!current) return;

      if (
        (event.key === "Delete" || event.key === "Backspace") &&
        !isEditing
      ) {
        if (selectedExercises().length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        void clearSelectedCells();
        return;
      }

      const arrowDirection = editArrowDirectionFromKey(event.key);
      if (arrowDirection) {
        event.preventDefault();
        event.stopPropagation();
        moveActiveCellByArrow(current, arrowDirection, event.shiftKey);
        return;
      }

      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        moveActiveCellByArrow(current, "down");
      }
    };

    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [readOnly]);

  function onEditKeyDown(
    event: ReactKeyboardEvent<HTMLTextAreaElement>,
    ref: ProgressionCellRef,
  ) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancelEdit();
      return;
    }

    const arrowDirection = editArrowDirectionFromKey(event.key);
    if (arrowDirection) {
      if (
        (arrowDirection === "left" || arrowDirection === "right") &&
        collapseEditSelectionOnArrow(event, arrowDirection)
      ) {
        return;
      }

      if (shouldLeaveCellOnEditArrow(event, arrowDirection)) {
        event.preventDefault();
        event.stopPropagation();
        void commitEditAndMoveByArrow(ref, arrowDirection);
      }
      return;
    }

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      suppressEditBlurRef.current = true;
      void (async () => {
        try {
          await commitEdit();
        } finally {
          window.requestAnimationFrame(() => {
            suppressEditBlurRef.current = false;
          });
        }
      })();
    }
  }

  function updateDisplay(patch: Partial<ProgressionCellDisplay>) {
    setCellDisplay((current) => {
      const next = { ...current, ...patch };
      if (!next.showLoad && !next.showReps && !next.showRpe) {
        return current;
      }
      return next;
    });
  }

  function updateLiftFilter(patch: Partial<ProgressionLiftFilter>) {
    setLiftFilter((current) => {
      const next = { ...current, ...patch };
      if (
        !next.showSquat &&
        !next.showBench &&
        !next.showDeadlift &&
        !next.showOverig
      ) {
        return current;
      }
      return next;
    });
  }

  function handleCellPointerDown(
    event: ReactPointerEvent<HTMLButtonElement>,
    ref: ProgressionCellRef,
    exercise: ProgramExercise | null,
  ) {
    onActivate?.();

    if (
      editingExerciseRef.current &&
      editingExerciseRef.current.id !== exercise?.id
    ) {
      void commitEdit();
    }

    if (event.shiftKey) {
      event.preventDefault();
      selectCell(ref, { extend: true });
      return;
    }

    const anchor = selectionAnchorRef.current;
    const focus = activeCellRef.current;
    const wasSingleSelected =
      focus !== null &&
      anchor !== null &&
      progressionCellKey(focus) === progressionCellKey(ref) &&
      progressionCellKey(anchor) === progressionCellKey(ref) &&
      !editingExerciseRef.current;

    selectCell(ref);

    if (event.pointerType === "touch") return;

    let moved = false;
    const onMove = (moveEvent: PointerEvent) => {
      const hit = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
      const cell = hit?.closest<HTMLElement>("[data-cell]");
      if (!cell || !progressionRef.current?.contains(cell)) return;
      const next = parseProgressionCellKey(cell.getAttribute("data-cell") || "");
      if (!next) return;
      if (progressionCellKey(next) !== progressionCellKey(ref)) moved = true;
      selectCell(next, { extend: true });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (!moved && wasSingleSelected && exercise && !readOnly) {
        startEdit(ref, { preserve: true, keepSelection: true });
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  if (loading) {
    return (
      <div className="coach-program-progression-panel coach-program-progression-loading rounded-2xl border border-app-border bg-app-surface p-8 text-center text-sm text-app-muted">
        Progression laden…
      </div>
    );
  }

  if (!block) {
    return (
      <div className="coach-program-progression-panel coach-program-progression-empty rounded-2xl border border-app-border bg-app-surface p-8 text-center text-sm text-app-muted">
        Geen block geselecteerd.
      </div>
    );
  }

  return (
    <div
      ref={progressionRef}
      data-progression-panel={panelId}
      className={`coach-program-progression-panel coach-program-progression min-w-0 ${
        isActive ? "is-active-panel" : ""
      }`}
      onPointerDown={() => onActivate?.()}
    >
      <div className="coach-program-progression-header">
        <div className="coach-program-progression-title-row">
          <div className="min-w-0">
            <h2 className="coach-program-progression-title">
              {block.title || "Block"}
            </h2>
            <p className="coach-program-progression-subtitle">
              {athleteName || "Atleet"}
              {block.start_date
                ? ` · start ${new Date(block.start_date).toLocaleDateString("nl-NL")}`
                : ""}
            </p>
          </div>
          {headerActions ? (
            <div className="coach-program-progression-header-actions">
              {headerActions}
            </div>
          ) : null}
        </div>

        {showHint ? (
          <p className="coach-program-progression-hint">
            Vul per week in hoe je wilt progresseren. Sleep of Shift+klik om
            meerdere cellen te selecteren. Typen zet in alle geselecteerde
            cellen dezelfde waarde. Delete wist ze. ⌘D / Ctrl+D vult lege
            cellen vanuit de selectie of de cel ernaast (één waarde of
            doorlopende opbouw). ⌘Z / Ctrl+Z maakt de laatste wijziging
            ongedaan.
          </p>
        ) : null}

        <div className="coach-program-progression-display-toggles">
          <span className="coach-program-progression-display-label">
            Toon in cellen:
          </span>
          <DisplayToggle
            label="Load"
            checked={cellDisplay.showLoad}
            onChange={(checked) => updateDisplay({ showLoad: checked })}
            accentClass="is-load"
          />
          <DisplayToggle
            label="Reps"
            checked={cellDisplay.showReps}
            onChange={(checked) => updateDisplay({ showReps: checked })}
            accentClass="is-reps"
          />
          <DisplayToggle
            label="Intensity"
            checked={cellDisplay.showRpe}
            onChange={(checked) => updateDisplay({ showRpe: checked })}
            accentClass="is-rpe"
          />
          <span
            className="coach-program-progression-toggle-divider"
            aria-hidden="true"
          />
          <DisplayToggle
            label="Squat"
            checked={liftFilter.showSquat}
            onChange={(checked) => updateLiftFilter({ showSquat: checked })}
            accentClass="is-squat"
          />
          <DisplayToggle
            label="Bench"
            checked={liftFilter.showBench}
            onChange={(checked) => updateLiftFilter({ showBench: checked })}
            accentClass="is-bench"
          />
          <DisplayToggle
            label="Deadlift"
            checked={liftFilter.showDeadlift}
            onChange={(checked) => updateLiftFilter({ showDeadlift: checked })}
            accentClass="is-deadlift"
          />
          <DisplayToggle
            label="Overig"
            checked={liftFilter.showOverig}
            onChange={(checked) => updateLiftFilter({ showOverig: checked })}
            accentClass="is-overig"
          />
        </div>
      </div>

      {weeks.length === 0 || rows.length === 0 ? (
        <div className="coach-program-progression-empty rounded-2xl border border-app-border bg-app-surface p-8 text-center text-sm text-app-muted">
          Geen oefeningen gevonden in dit block.
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="coach-program-progression-empty rounded-2xl border border-app-border bg-app-surface p-8 text-center text-sm text-app-muted">
          Geen oefeningen voor deze filters. Zet minimaal één categorie aan.
        </div>
      ) : (
        <div className="coach-program-progression-table-wrap">
          <div
            className="coach-program-progression-grid"
            style={{
              gridTemplateColumns: `minmax(220px, 280px) repeat(${weeks.length}, minmax(160px, 1fr))`,
            }}
          >
            <div className="coach-program-progression-head coach-program-progression-head--sticky-left">
              Oefening
            </div>
            {weeks.map((week) => (
              <div key={week.id} className="coach-program-progression-head">
                {week.title || `Week ${week.week_number}`}
              </div>
            ))}

            {filteredRows.map((row, rowIndex) => {
              const anchor = selectionAnchor ?? activeCell;
              const bounds =
                activeCell && anchor ? selectionBounds(anchor, activeCell) : null;
              const multiSelection = bounds ? selectionCellCount(bounds) > 1 : false;
              const sbdClass = getProgressionExerciseColorClass(row.baseName);

              return (
                <div key={row.key} className="contents">
                  <div
                    className={`coach-program-progression-exercise coach-program-progression-exercise--sticky-left ${sbdClass} ${
                      rowIndex % 2 === 0 ? "is-even" : "is-odd"
                    }`}
                  >
                    <span className="coach-program-progression-exercise-day">
                      {row.name.split(" ")[0]}
                    </span>{" "}
                    {row.name.split(" ").slice(1).join(" ")}
                  </div>

                  {weeks.map((week, weekIndex) => {
                    const exercise = row.cells[week.id] || null;
                    const cellRef: ProgressionCellRef = { rowIndex, weekIndex };
                    const cellKey = `${row.key}-${week.id}`;
                    const athleteSets = exercise
                      ? snapshot?.athleteSetsByExerciseId?.[exercise.id]
                      : undefined;
                    const cellContent = formatCoachProgressionCellContent(
                      exercise,
                      cellDisplay,
                      athleteSets,
                    );
                    const isSelected = Boolean(
                      bounds && cellInSelectionBounds(cellRef, bounds),
                    );
                    const isSelectionFocus =
                      multiSelection &&
                      activeCell !== null &&
                      progressionCellKey(activeCell) ===
                        progressionCellKey(cellRef);
                    const isEditing =
                      !readOnly &&
                      exercise &&
                      editingExercise?.id === exercise.id;

                    return (
                      <div
                        key={cellKey}
                        data-cell={progressionCellKey(cellRef)}
                        className={`coach-program-progression-cell ${sbdClass} ${
                          rowIndex % 2 === 0 ? "is-even" : "is-odd"
                        } ${exercise ? "is-editable" : "is-empty"} ${
                          isSelected && !isEditing ? "is-selected" : ""
                        } ${
                          isSelectionFocus && !isEditing ? "is-selection-focus" : ""
                        } ${isEditing ? "is-editing" : ""} ${
                          readOnly ? "is-readonly" : ""
                        }`}
                      >
                        {exercise ? (
                          isEditing ? (
                            <textarea
                              ref={editInputRef}
                              value={draft}
                              onChange={(event) => {
                                const next = event.target.value;
                                setDraft(next);
                                draftRef.current = next;
                              }}
                              onFocus={(event) => {
                                if (!editPreserveMode) return;
                                const input = event.currentTarget;
                                const length = input.value.length;
                                requestAnimationFrame(() => {
                                  input.setSelectionRange(length, length);
                                });
                              }}
                              onBlur={handleEditBlur}
                              onKeyDown={(event) => onEditKeyDown(event, cellRef)}
                              autoFocus
                              rows={Math.max(1, draft.split("\n").length)}
                              className="coach-program-progression-cell-input"
                              placeholder={
                                cellDisplay.showLoad &&
                                cellDisplay.showReps &&
                                cellDisplay.showRpe
                                  ? "185 x 2 6"
                                  : cellDisplay.showRpe
                                    ? "5"
                                    : cellDisplay.showLoad
                                      ? "185"
                                      : "4"
                              }
                            />
                          ) : readOnly ? (
                            <span className="coach-program-progression-cell-readonly">
                              <ProgressionCellValue content={cellContent} />
                            </span>
                          ) : (
                            <button
                              type="button"
                              onPointerDown={(event) =>
                                handleCellPointerDown(event, cellRef, exercise)
                              }
                              onDoubleClick={(event) => {
                                event.preventDefault();
                                startEdit(cellRef, {
                                  preserve: true,
                                  keepSelection: true,
                                });
                              }}
                              className="coach-program-progression-cell-btn"
                            >
                              <ProgressionCellValue content={cellContent} />
                            </button>
                          )
                        ) : (
                          <button
                            type="button"
                            onPointerDown={(event) =>
                              handleCellPointerDown(event, cellRef, null)
                            }
                            className="coach-program-progression-cell-empty"
                            disabled={readOnly}
                          >
                            —
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
});

export default CoachProgramProgressionPanel;
