"use client";

import React, { useState } from 'react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/card';
import { Loader2 } from 'lucide-react';

export default function AIDemoPage() {
  const [transcript, setTranscript] = useState("لو عايز تكبر البيزنس بتاعك، أي تصميم ناجح لازم يحل مشكلة.");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<any>(null);

  const runWorkflow = async () => {
    setLoading(true);
    setResults(null);
    try {
      const res = await fetch('/api/ai-demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcriptText: transcript })
      });
      const data = await res.json();
      setResults(data);
    } catch (error) {
      console.error(error);
      setResults({ error: String(error) });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container mx-auto p-8 max-w-6xl space-y-6">
      <div>
        <h1 className="text-3xl font-bold mb-2">Internal AI Workflow Demo</h1>
        <p className="text-muted-foreground">Test the AI Director Pipeline (Transcript → Motion Plan)</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card>
          <div className="mb-4">
            <h2 className="text-xl font-semibold">1. Input Video / Transcript</h2>
          </div>
          <div className="space-y-4">
            <div>
               <p className="text-sm font-semibold mb-2">Simulated Video Source (test-video.mp4)</p>
               <video 
                 src="/test-video.mp4" 
                 controls 
                 className="w-full h-auto rounded-lg bg-black mb-4 aspect-video"
               />
            </div>
            <div>
              <p className="text-sm font-semibold mb-2">Transcript</p>
              <textarea 
                className="w-full p-3 border rounded-md min-h-[100px] text-sm font-mono text-black"
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
              />
            </div>
            <Button onClick={runWorkflow} isLoading={loading} className="w-full">
              Run AI Pipeline
            </Button>
          </div>
        </Card>

        <Card>
          <div className="mb-4">
            <h2 className="text-xl font-semibold">2. Generated Artifacts</h2>
          </div>
          <div className="h-[650px] overflow-auto bg-slate-950 text-slate-50 p-4 rounded-xl border border-slate-800">
            {results ? (
              <pre className="text-xs whitespace-pre-wrap font-mono text-left" dir="ltr">
                {JSON.stringify(results, null, 2)}
              </pre>
            ) : (
              <div className="h-full flex items-center justify-center text-slate-500">
                Run the pipeline to see the artifacts
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
