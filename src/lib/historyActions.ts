// src/lib/historyActions.ts

export const HISTORY_ACTIONS = {
    MOVE_ITEMS: 'MOVE_ITEMS',
    RESIZE_ITEMS: 'RESIZE_ITEMS',
    DELETE_ITEMS: 'DELETE_ITEMS',
    PASTE_ITEMS: 'PASTE_ITEMS',
    ADD_ITEMS: 'ADD_ITEMS',
    TRIM_ITEMS: 'TRIM_ITEMS',
    SPLIT_ITEMS: 'SPLIT_ITEMS',
    UPDATE_PROPERTY: 'UPDATE_PROPERTY'
} as const;

export type HistoryActionType = keyof typeof HISTORY_ACTIONS;
