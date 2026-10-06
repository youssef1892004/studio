# Studio refactor notes

Behaviour is unchanged. Only structure moved.

## StudioPageClient.tsx (4540 -> 59 lines)
- `studio-page/hooks/` – one hook per concern. `useStudioController` calls them in the SAME order the
  effects had in the original component (this order matters: cards autosave must run before timeline autosave).
- `studio-page/components/` – the JSX split into layout sections (`StudioLayout`, `LeftToolPanel`, `PreviewArea`, `TimelineArea` ...).
- `studio-page/utils/` – pure helpers extracted from long handlers (`exportPlan`, `projectLoading`, `mergeServerBlocks`,
  `downloadBlob`, `sanitizeTtsText`, `appendVisualLayer`, `normalizeTransform`).
- `studio-page/legacy/` – members that were declared in the original file but never referenced. Kept unchanged, NOT wired in.
  Delete the folder once you are sure they are not needed.

## PropertiesPanel.tsx (1107 -> ~160 lines)
Sections live in `properties-panel/` (Text / Media / Audio / Animation / Canvas / Header + shared types, constants, utils).
`animationTab` state deliberately stays in the parent so it persists exactly as before.

## Deliberate small edits
- Removed stale `{BATOL}` dev markers + the commented-out mock projects block.
- Removed unused locals: `settings` (loader), `isGenerated` (subscription), an unused shadowed `typePriority` (export).
- Two identical "sub tab" blocks -> one `SubToolTabs` component; the IIFE for `isFullHeight` -> a plain const.
- `allVoices` in the loader is still unused (voice loading is disabled) – annotated, not removed.
