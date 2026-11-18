'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { CreationChatWorkspace } from '@/components/creation-chat/CreationChatWorkspace';

export default function ProjectCreateChatPage() {
  const params = useParams();
  const projectId = typeof params?.id === 'string' ? params.id : Array.isArray(params?.id) ? params.id[0] : '';

  if (!projectId) {
    return null;
  }

  return <CreationChatWorkspace projectId={projectId} />;
}
