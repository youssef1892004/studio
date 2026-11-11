import { useEffect } from 'react';
import { TimelineItem } from '@/lib/types';

interface UseKeyboardShortcutsProps {
    handlePlayPause: () => void;
    handleSeek: (time: number) => void;
    totalDuration: number;
    currentTimeRef: React.MutableRefObject<number>;
    selectedItemIds: string[];
    onDeleteMultiple?: () => void;
    activeBlockId?: string | null;
    onDelete?: () => void;
    onSelectAll?: () => void;
    onCopy?: () => void;
    onPaste?: () => void;
    onDuplicate?: () => void;
    onUndo?: () => void;
    onRedo?: () => void;
    onSplit?: () => void;
    onToolChange?: (tool: 'select' | 'razor') => void;
}

export const useKeyboardShortcuts = ({
    handlePlayPause,
    handleSeek,
    totalDuration,
    currentTimeRef,
    selectedItemIds,
    onDeleteMultiple,
    activeBlockId,
    onDelete,
    onSelectAll,
    onCopy,
    onPaste,
    onDuplicate,
    onUndo,
    onRedo,
    onSplit,
    onToolChange
}: UseKeyboardShortcutsProps) => {
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            // Ignore if typing in an input, textarea, select, or contentEditable
            const target = e.target as HTMLElement | null;
            if (
                target instanceof HTMLInputElement ||
                target instanceof HTMLTextAreaElement ||
                target instanceof HTMLSelectElement ||
                target?.isContentEditable ||
                Boolean(target?.closest?.('[contenteditable="true"]'))
            ) {
                return;
            }

            // Note: Undo/Redo (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z) and single-key tool switches (V, C)
            // are handled authoritatively by useToolShortcuts to prevent duplicate invocations.
            switch (e.code) {
                case 'KeyC':
                    if (e.ctrlKey || e.metaKey) {
                        e.preventDefault();
                        onCopy?.();
                    }
                    break;
                case 'KeyV':
                    if (e.ctrlKey || e.metaKey) {
                        e.preventDefault();
                        onPaste?.();
                    }
                    break;
                case 'KeyD':
                    if (e.ctrlKey || e.metaKey) {
                        e.preventDefault();
                        onDuplicate?.();
                    }
                    break;
                case 'Home':
                    e.preventDefault();
                    handleSeek(0);
                    break;
                case 'KeyA':
                    if (e.ctrlKey || e.metaKey) {
                        e.preventDefault();
                        onSelectAll?.();
                    }
                    break;
                case 'KeyS':
                    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
                        e.preventDefault();
                        onSplit?.();
                    }
                    break;
                case 'Space':
                    e.preventDefault();
                    handlePlayPause();
                    break;
                case 'ArrowRight':
                    handleSeek(Math.min(totalDuration, currentTimeRef.current + 1));
                    break;
                case 'ArrowLeft':
                    handleSeek(Math.max(0, currentTimeRef.current - 1));
                    break;
                case 'Delete':
                case 'Backspace':
                    if (selectedItemIds.length > 0) {
                        onDeleteMultiple?.();
                    } else if (activeBlockId && onDelete) {
                        onDelete();
                    }
                    break;
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [
        handlePlayPause,
        handleSeek,
        totalDuration,
        currentTimeRef,
        selectedItemIds,
        activeBlockId,
        onDelete,
        onDeleteMultiple,
        onSelectAll,
        onCopy,
        onPaste,
        onDuplicate,
        onUndo,
        onRedo,
        onSplit,
        onToolChange
    ]);
};
