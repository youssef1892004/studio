interface StudioLoadingOverlayProps {
  loadingProgress: number;
  loadingMessage: string;
}

/**
 * Full-screen loading screen shown while the project is being fetched.
 */
export function StudioLoadingOverlay({
  loadingProgress,
  loadingMessage,
}: StudioLoadingOverlayProps) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-background transition-colors duration-300">
      <div className="w-full max-w-md px-6 flex flex-col items-center gap-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-12 h-12 rounded-xl bg-primary flex items-center justify-center shadow-lg shadow-primary/20">
            <span className="text-white font-bold text-2xl">S</span>
          </div>
          <h1 className="text-2xl font-bold text-foreground">Studio muejam</h1>
        </div>
        <div className="w-full bg-muted h-2 rounded-full overflow-hidden border border-border relative">
          <div
            className="h-full bg-primary transition-all duration-300 ease-out relative overflow-hidden"
            style={{ width: `${loadingProgress}%` }}
          >
            <div className="absolute inset-0 bg-white/20 animate-pulse" />
          </div>
        </div>
        <p className="text-muted-foreground animate-pulse font-medium">
          {loadingMessage}
        </p>
      </div>
    </div>
  );
}
