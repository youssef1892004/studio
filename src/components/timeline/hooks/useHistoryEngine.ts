import { useState, useCallback } from 'react';
import { TimelineItem } from '@/lib/types';
import { HistoryActionType } from '@/lib/historyActions';
import { StudioBlock } from '@/lib/types';

export interface TimelineSnapshot {
    videoTrackItems: TimelineItem[];
    cards: StudioBlock[];
}

export interface HistoryEntry {
    action: HistoryActionType;
    before: TimelineSnapshot;
    after: TimelineSnapshot;
    timestamp: number;
}

const MAX_HISTORY = 50;

export const useHistoryEngine = () => {
    const [past, setPast] = useState<HistoryEntry[]>([]);
    const [future, setFuture] = useState<HistoryEntry[]>([]);

    const pushHistory = useCallback((action: HistoryActionType, beforeState: TimelineSnapshot, afterState: TimelineSnapshot) => {
        const entry: HistoryEntry = {
            action,
            before: beforeState,
            after: afterState,
            timestamp: Date.now()
        };

        setPast(prev => {
            const newPast = [...prev, entry];
            if (newPast.length > MAX_HISTORY) {
                return newPast.slice(newPast.length - MAX_HISTORY);
            }
            return newPast;
        });
        setFuture([]); // Clear future on new action
    }, []);

    const undo = useCallback((currentState: TimelineSnapshot): TimelineSnapshot | null => {
        if (past.length === 0) return null;

        const entryToUndo = past[past.length - 1];
        setPast(prev => prev.slice(0, prev.length - 1));
        
        // Push the CURRENT state as the 'before' for the future redo?
        // Actually, the future stack just needs the entry itself to reverse it later.
        setFuture(prev => [entryToUndo, ...prev]);

        return entryToUndo.before;
    }, [past]);

    const redo = useCallback((currentState: TimelineSnapshot): TimelineSnapshot | null => {
        if (future.length === 0) return null;

        const entryToRedo = future[0];
        setFuture(prev => prev.slice(1));
        setPast(prev => [...prev, entryToRedo]);

        return entryToRedo.after;
    }, [future]);

    const resetHistory = useCallback(() => {
        setPast([]);
        setFuture([]);
    }, []);

    const canUndo = past.length > 0;
    const canRedo = future.length > 0;

    return {
        pushHistory,
        undo,
        redo,
        canUndo,
        canRedo,
        resetHistory
    };
};
