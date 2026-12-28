import { StudioLoadingOverlay } from '@/components/studio/studio-page/components/StudioLoadingOverlay';

export default function Loading() {
  return <StudioLoadingOverlay loadingProgress={45} loadingMessage="Loading Studio muejam..." />;
}
