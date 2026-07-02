import { useState, useEffect, useRef, useCallback } from 'react';
import { ArrowLeft, Plus, Play, Pause, Trash2, LoaderCircle, Wand2, User as UserIcon } from 'lucide-react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { getProjectById, updateProject } from '@/lib/graphql';
import { StudioBlock, Project } from '@/lib/types';
import { v4 as uuidv4 } from 'uuid';
import CenteredLoader from '@/components/CenteredLoader';


export default function StudioMobileClient() {
  const [project, setProject] = useState<Project | null>(null);
  const [projectTitle, setProjectTitle] = useState("");
  const [projectDescription, setProjectDescription] = useState("");
  const [blocks, setBlocks] = useState<StudioBlock[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeBlockId, setActiveBlockId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const isInitialLoad = useRef(true);

  const params = useParams();
  const router = useRouter();
  const projectId = params.id as string;
  const { user, token, subscription } = useAuth();

  // Fetch project data
  useEffect(() => {
    if (!projectId || !token) {
      return;
    }

    const fetchData = async () => {
      setIsLoading(true);
      setError(null);
      try {
        const [projectData, blocksData] = await Promise.all([
          getProjectById(projectId),
          fetch(`/api/project/get-records?projectId=${projectId}`, {
            headers: { Authorization: `Bearer ${token}` },
          }).then(res => res.ok ? res.json() : []),
        ]);

        if (!projectData) {
          setError('Project not found.');
          return;
        }

        setProject(projectData);
        setProjectTitle(projectData.name || "Untitled Project");
        setProjectDescription(projectData.description || "");
        setBlocks(blocksData.map((block: StudioBlock) => ({ ...block, isGenerating: false })));

      } catch (err) {
        console.error("Failed to fetch project data:", err);
        setError("Failed to load project data. Please try again.");
      } finally {
        setIsLoading(false);
      }
    };

    fetchData();
  }, [projectId, token]);

  // Auto-save project metadata
  useEffect(() => {
    if (isInitialLoad.current) return;
    if (!token) return;
    
    const handler = setTimeout(() => {
      updateProject(projectId, projectTitle, projectDescription, token)
        .catch(err => console.error("Auto-save for metadata failed:", err));
    }, 2000);
    
    return () => clearTimeout(handler);
  }, [projectTitle, projectDescription, projectId, token]);

  // Save blocks function
  const saveBlocks = useCallback(async (blocksToSave: StudioBlock[]) => {
    try {
      await fetch(`/api/project/save-editor-blocks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: projectId,
          blocksJson: blocksToSave,
        }),
      });
    } catch (err) {
      console.error("Blocks save failed:", err);
    }
  }, [projectId]);

  // Auto-save blocks
  useEffect(() => {
    if (isInitialLoad.current) {
      isInitialLoad.current = false;
      return;
    }
    
    const handler = setTimeout(() => {
      if (blocks.length > 0) {
        saveBlocks(blocks);
      }
    }, 1000);
    
    return () => clearTimeout(handler);
  }, [blocks, saveBlocks]);

  // Calculate audio durations
  useEffect(() => {
    const calculateMissingDurations = async () => {
      const blocksToUpdate = blocks.filter(block => block.audioUrl && !block.duration);
      if (blocksToUpdate.length === 0) return;

      let hasUpdates = false;
      const updatedBlocks = await Promise.all(
        blocks.map(async (block) => {
          if (block.audioUrl && !block.duration) {
            try {
              const audio = new Audio(block.audioUrl);
              const duration = await new Promise<number>((resolve, reject) => {
                audio.addEventListener('loadedmetadata', () => resolve(audio.duration));
                audio.addEventListener('error', (e) => reject(e));
              });
              hasUpdates = true;
              return { ...block, duration };
            } catch (error) {
              console.warn(`Could not calculate duration for block ${block.id}:`, error);
            }
          }
          return block;
        })
      );

      if (hasUpdates) {
        setBlocks(updatedBlocks);
      }
    };
    calculateMissingDurations();
  }, [blocks]);

  // Audio player progress
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnded = () => {
      setIsPlaying(false);
      setActiveBlockId(null);
      setProgress(0);
    };
    const onTimeUpdate = () => {
      if (audio.duration) {
        setProgress((audio.currentTime / audio.duration) * 100);
      }
    };

    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('timeupdate', onTimeUpdate);

    return () => {
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('timeupdate', onTimeUpdate);
    };
  }, []);

  const addBlock = () => {
    const newBlockId = uuidv4();

    const newBlock: StudioBlock = {
      id: newBlockId,
      project_id: projectId,
      block_index: blocks.length.toString(),
      content: {
        time: Date.now(),
        blocks: [{ id: uuidv4(), type: 'paragraph', data: { text: '' } }],
        version: "2.28.2"
      },
      s3_url: '',
      created_at: new Date().toISOString(),
      isGenerating: false,
    };

    setBlocks(prev => [...prev, newBlock]);
    toast.success('Block added');
  };

  // Delete block
  const deleteBlock = async (id: string) => {
    setBlocks(blocks.filter(block => block.id !== id));
    toast.success('Block deleted');
  };

  // Update block content
  const updateBlockContent = (id: string, text: string) => {
    setBlocks(currentBlocks =>
      currentBlocks.map(block =>
        block.id === id
          ? {
              ...block,
              content: {
                ...block.content,
                blocks: [{ id: uuidv4(), type: 'paragraph', data: { text } }]
              }
            }
          : block
      )
    );
  };

  // Handle block text updates


  if (isLoading) {
    return <CenteredLoader message="Loading project..." />;
  }

  if (error) {
    return <div className="flex items-center justify-center h-screen text-red-500">{error}</div>;
  }

  if (!user) {
    return null;
  }

  return (
    <div className="min-h-screen bg-gray-100 font-sans">
      <header className="bg-white shadow-sm sticky top-0 z-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex h-16 items-center justify-between gap-4">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <Link href="/projects" className="p-2 rounded-full hover:bg-gray-100 flex-shrink-0">
                <ArrowLeft className="h-6 w-6 text-gray-700" />
              </Link>
              <input
                type="text"
                value={projectTitle}
                onChange={(e) => setProjectTitle(e.target.value)}
                className="text-lg font-semibold text-gray-800 bg-transparent border-0 focus:ring-0 truncate flex-1 min-w-0"
                placeholder="Untitled Project"
              />
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">

              {user && (
                <div className="flex items-center gap-2">
                    {subscription && (
                        <div className="text-xs font-medium text-gray-500 pr-2 border-r border-gray-200">
                            <span>{subscription.remaining_chars.toLocaleString()}</span> chars left
                        </div>
                    )}
                    <div className="h-8 w-8 rounded-full bg-gray-200 flex items-center justify-center">
                      <UserIcon className="h-5 w-5 text-gray-500" />
                    </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="p-4 sm:p-6">
        <div className="mx-auto max-w-3xl space-y-6">
          {blocks.map((block) => (
            <div
              key={block.id}
              className={`bg-white rounded-2xl shadow-sm border border-gray-200 p-5 relative overflow-hidden ${
                block.isGenerating ? 'opacity-75' : ''
              }`}
            >
              <div
                className="absolute top-0 left-0 h-full bg-indigo-100/50 transition-all duration-100 ease-linear"
                style={{ width: `0%` }}
              ></div>
              {block.isGenerating && (
                <div className="absolute inset-0 bg-white/50 backdrop-blur-sm flex items-center justify-center z-10">
                  <LoaderCircle className="h-6 w-6 animate-spin text-indigo-600" />
                </div>
              )}
              {block.error && (
                <div className="mb-2 p-2 bg-red-50 border border-red-200 rounded text-red-600 text-sm">
                  {block.error}
                </div>
              )}
              <textarea
                className="w-full resize-none border-0 bg-transparent p-1 focus:ring-0 text-gray-900 placeholder:text-gray-400"
                rows={4}
                placeholder="اكتب هنا..."
                value={block.content.blocks[0]?.data?.text || ''}
                onChange={(e) => updateBlockContent(block.id, e.target.value)}
                disabled={block.isGenerating}
              />
              <div className="mt-4 flex items-center justify-between border-t border-gray-100 pt-4">

                <button
                  onClick={() => deleteBlock(block.id)}
                  className="p-2 text-gray-500 hover:text-red-600 hover:bg-red-100 rounded-full transition-colors"
                  aria-label="Delete block"
                >
                  <Trash2 className="h-5 w-5" />
                </button>
              </div>
            </div>
          ))}

          <button
            onClick={addBlock}
            className="w-full py-4 border-2 border-dashed border-gray-300 rounded-2xl text-gray-500 hover:border-indigo-400 hover:text-indigo-600 transition-colors flex items-center justify-center gap-2"
          >
            <Plus className="h-5 w-5" />
            <span>Add Block</span>
          </button>
        </div>
      </main>
    </div>
  );
}