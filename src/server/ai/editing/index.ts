/**
 * Muejam Studio — AI Editing Intelligence Engine (Phase 1 & Phase 2A/2B)
 * Public Module Exports
 */

export * from './editing-intelligence.types';
export * from './signals/SilenceClassifier';
export * from './signals/SignalAggregator';
export * from './signals/SceneAnalyzer';
export * from './signals/SemanticVisualClassifier';
export * from './planner/CreativeIntentEngine';
export * from './planner/EditPlanGenerator';

// Phase 2A & 2B Stock Media Intelligence Exports
export * from '../../providers/stock/IStockMediaProvider';
export * from '../../providers/stock/PixabayProvider';
export * from '../../providers/stock/PixabayCache';
export * from './search/stock-candidate.types';
export * from './search/AssetRankingEngine';
export * from './search/AssetSearchEngine';
export * from './execution/PlacementCalculator';

// Audio SFX Integration Exports
export * from '../../providers/sfx/ISfxProvider';
export * from '../../providers/sfx/SFXMintProvider';
export * from './search/SfxRankingEngine';
export * from './search/SfxSearchEngine';
