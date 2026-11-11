import { useState, useCallback } from 'react';

/**
 * Generic Interface for History State
 */
interface HistoryState<T> {
    past: T[];
    present: T;
    future: T[];
}

export function useStudioHistory<T>(initialPresent: T) {
    const [history, setHistory] = useState<HistoryState<T>>({
        past: [],
        present: initialPresent,
        future: []
    });

    const canUndo = history.past.length > 0;
    const canRedo = history.future.length > 0;

    /**
     * Undoes the last action, moving current state to future and popping from past.
     * Returns the new present state to be applied.
     */
    /**
     * Undoes the last action, moving current state to future and popping from past.
     * Returns the new present state to be applied.
     */
    const undo = useCallback((): T | null => {
        if (history.past.length === 0) return null;

        const previous = history.past[history.past.length - 1];
        const newPast = history.past.slice(0, history.past.length - 1);

        setHistory({
            past: newPast,
            present: previous,
            future: [history.present, ...history.future]
        });

        return previous;
    }, [history]);

    /**
     * Redoes the last undone action.
     * Returns the new present state to be applied.
     */
    const redo = useCallback((): T | null => {
        if (history.future.length === 0) return null;

        const next = history.future[0];
        const newFuture = history.future.slice(1);

        setHistory({
            past: [...history.past, history.present],
            present: next,
            future: newFuture
        });

        return next;
    }, [history]);

    /**
     * Pushes a new state to history.
     * Clears future stack.
     * @param newPresent The new state to record.
     */
    const pushState = useCallback((newPresent: T) => {
        setHistory(currentState => {
            // Optional: Prevent duplicate states (deep compare usually too expensive, but reference check is good)
            // Enhanced with JSON stringify for robust content check (prevents undoing to same state)
            if (currentState.present === newPresent || JSON.stringify(currentState.present) === JSON.stringify(newPresent)) {
                return currentState;
            }

            // Optional: Limit history size (e.g., 50 steps)
            const MAX_HISTORY = 50;
            const newPast = [...currentState.past, currentState.present];
            if (newPast.length > MAX_HISTORY) newPast.shift();

            return {
                past: newPast,
                present: newPresent,
                future: []
            };
        });
    }, []);

    /**
     * Reset history (e.g. on new project load)
     */
    const resetHistory = useCallback((initialState: T) => {
        setHistory({
            past: [],
            present: initialState,
            future: []
        });
    }, []);

    /**
     * Silently patches existing history snapshots (past, present, future) in place
     * without creating a new undo step. Used for background metadata resolution and
     * upgrading temporary blob: URLs to permanent storage URLs after upload.
     */
    const patchHistory = useCallback((patcher: (state: T) => T) => {
        setHistory(currentState => ({
            past: currentState.past.map(patcher),
            present: patcher(currentState.present),
            future: currentState.future.map(patcher),
        }));
    }, []);

    return {
        pushState,
        patchHistory,
        undo,
        redo,
        canUndo,
        canRedo,
        resetHistory
    };
}
