'use client';

import React, { Component, ReactNode } from 'react';

interface Props {
    children: ReactNode;
}

interface State {
    hasError: boolean;
    error: Error | null;
}

/**
 * [REL-001] Error Boundary for the Timeline component.
 * Catches any runtime errors from Timeline or its children and shows a
 * recovery UI instead of unmounting the entire studio page.
 */
export class TimelineErrorBoundary extends Component<Props, State> {
    state: State = { hasError: false, error: null };

    static getDerivedStateFromError(error: Error): State {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, info: React.ErrorInfo) {
        // Log to console in all envs; in production, wire this to Sentry/Datadog
        console.error('[Timeline] Unhandled error:', error, info.componentStack);
    }

    handleReload = () => {
        this.setState({ hasError: false, error: null });
    };

    render() {
        if (this.state.hasError) {
            return (
                <div className="flex flex-col items-center justify-center h-full bg-black/80 text-white gap-4 p-8 text-center">
                    <div className="text-4xl">⚠️</div>
                    <h2 className="text-lg font-semibold">حدث خطأ في التايم لاين</h2>
                    <p className="text-sm text-gray-400 max-w-sm">
                        {this.state.error?.message || 'خطأ غير متوقع'}
                    </p>
                    <div className="flex gap-3">
                        <button
                            onClick={this.handleReload}
                            className="px-4 py-2 bg-primary text-white rounded-lg text-sm hover:bg-primary/80 transition-colors"
                        >
                            إعادة المحاولة
                        </button>
                        <button
                            onClick={() => window.location.reload()}
                            className="px-4 py-2 bg-white/10 text-gray-200 rounded-lg text-sm hover:bg-white/20 transition-colors"
                        >
                            إعادة تحميل الصفحة
                        </button>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}
