import {
  PersonalTemplate,
  PersonalTemplateSummary,
  SaveTemplatePayload,
  UpdateTemplatePayload,
  InstantiateProjectOptions,
} from './types';

function getAuthHeaders(token?: string | null): Record<string, string> {
  const resolvedToken =
    token || (typeof window !== 'undefined' ? localStorage.getItem('token') : null);
  return {
    'Content-Type': 'application/json',
    ...(resolvedToken ? { Authorization: `Bearer ${resolvedToken}` } : {}),
  };
}

/**
 * Fetches summaries of all personal templates belonging to the logged-in user.
 */
export async function fetchPersonalTemplates(token?: string): Promise<PersonalTemplateSummary[]> {
  const res = await fetch('/api/templates', {
    method: 'GET',
    headers: getAuthHeaders(token),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `HTTP ${res.status}: Failed to fetch templates`);
  }

  const data = await res.json();
  return data.templates || [];
}

/**
 * Fetches full template details (including full native project data) by ID.
 */
export async function fetchPersonalTemplateById(id: string, token?: string): Promise<PersonalTemplate> {
  const res = await fetch(`/api/templates/${id}`, {
    method: 'GET',
    headers: getAuthHeaders(token),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `HTTP ${res.status}: Failed to fetch template`);
  }

  const data = await res.json();
  return data.template;
}

/**
 * Saves current project as a reusable personal template.
 */
export async function saveCurrentProjectAsTemplate(
  payload: SaveTemplatePayload,
  token?: string
): Promise<PersonalTemplate> {
  const res = await fetch('/api/templates', {
    method: 'POST',
    headers: getAuthHeaders(token),
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    const err = new Error(errorData.error || `HTTP ${res.status}: Failed to save template`);
    (err as any).issues = errorData.issues;
    throw err;
  }

  const data = await res.json();
  return data.template;
}

/**
 * Updates metadata for an existing template.
 */
export async function updateTemplateMetadata(
  id: string,
  updates: UpdateTemplatePayload,
  token?: string
): Promise<PersonalTemplate> {
  const res = await fetch(`/api/templates/${id}`, {
    method: 'PATCH',
    headers: getAuthHeaders(token),
    body: JSON.stringify(updates),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `HTTP ${res.status}: Failed to update template`);
  }

  const data = await res.json();
  return data.template;
}

/**
 * Duplicates a template.
 */
export async function duplicatePersonalTemplate(id: string, token?: string): Promise<PersonalTemplate> {
  const res = await fetch(`/api/templates/${id}/duplicate`, {
    method: 'POST',
    headers: getAuthHeaders(token),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `HTTP ${res.status}: Failed to duplicate template`);
  }

  const data = await res.json();
  return data.template;
}

/**
 * Deletes a template permanently.
 */
export async function deletePersonalTemplate(id: string, token?: string): Promise<void> {
  const res = await fetch(`/api/templates/${id}`, {
    method: 'DELETE',
    headers: getAuthHeaders(token),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `HTTP ${res.status}: Failed to delete template`);
  }
}

/**
 * Creates an independent native project from the template.
 * Returns the newly created project ID and name.
 */
export async function createProjectFromTemplate(
  id: string,
  options?: InstantiateProjectOptions,
  token?: string
): Promise<{ id: string; name: string }> {
  const res = await fetch(`/api/templates/${id}/use`, {
    method: 'POST',
    headers: getAuthHeaders(token),
    body: JSON.stringify(options || {}),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `HTTP ${res.status}: Failed to use template`);
  }

  const data = await res.json();
  return data.project;
}
