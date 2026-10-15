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
    onUndo?: () => void;
    onRedo?: () => void;
    onSplit?: () => void;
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
    onUndo,
    onRedo,
    onSplit
}: UseKeyboardShortcutsProps) => {
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            // Ignore if typing in an input
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target as HTMLElement).isContentEditable) {
                return;
            }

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
                case 'KeyZ':
                    if (e.ctrlKey || e.metaKey) {
                        e.preventDefault();
                        if (e.shiftKey) {
                            onRedo?.();
                        } else {
                            onUndo?.();
                        }
                    }
                    break;
                case 'KeyY':
                    if (e.ctrlKey || e.metaKey) {
                        e.preventDefault();
                        onRedo?.();
                    }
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
        onUndo,
        onRedo,
        onSplit
    ]);
};
