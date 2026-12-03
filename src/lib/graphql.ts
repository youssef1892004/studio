// src/lib/graphql.ts
import { SubscriptionClient } from 'subscriptions-transport-ws';
import { Project, StudioBlock } from "./types";
import { getEnv } from "./env";

// Configure Node.js DNS to prefer IPv4 over IPv6 to prevent ConnectTimeoutError (UND_ERR_CONNECT_TIMEOUT) on external GraphQL endpoints
if (typeof window === 'undefined') {
  try {
    const dns = require('node:dns');
    if (dns && typeof dns.setDefaultResultOrder === 'function') {
      dns.setDefaultResultOrder('ipv4first');
    }
  } catch (_) {}
}

// Helper to safely extract client JWT token
const getClientAuthToken = (): string | null => {
  if (typeof window === 'undefined') return null;
  try {
    const stored = localStorage.getItem('token');
    if (stored) return stored;
  } catch {}
  const value = `; ${document.cookie}`;
  const parts = value.split('; token=');
  if (parts.length === 2) return parts.pop()?.split(';').shift() || null;
  return null;
};

// Helper to get config dynamically
const getConfig = () => {
  // 1. Try Runtime Env (Docker/Window Client Side)
  if (typeof window !== 'undefined') {
    const winEnv = (window as any).__ENV || {};
    return {
      HASURA_GRAPHQL_URL: winEnv.NEXT_PUBLIC_HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL,
    };
  }
  // 2. Fallback to Server Env / Build Support
  return {
    HASURA_GRAPHQL_URL: process.env.HASURA_GRAPHQL_URL || process.env.NEXT_PUBLIC_HASURA_GRAPHQL_URL,
    HASURA_ADMIN_SECRET: process.env.HASURA_ADMIN_SECRET
  };
};

interface GraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message: string }>;
}

// محتوى البلوك قد يكون نصًا عاديًا (مثل "السلام عليكم") أو JSON لسجل EditorJS.
// هذه الدالة تُعيده بصيغة OutputData آمنة دائمًا.
function normalizeBlockContent(raw: any) {
  if (!raw) {
    return { blocks: [] };
  }
  if (typeof raw === 'object') {
    return raw;
  }
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch (_) {
      const text = raw;
      return {
        time: Date.now(),
        blocks: [
          { id: 'plain-text', type: 'paragraph', data: { text } }
        ],
        version: '2.28.2'
      };
    }
  }
  return { blocks: [] };
}

async function fetchGraphQL<T>(query: string, variables: Record<string, any>, customHeaders?: Record<string, string>): Promise<GraphQLResponse<T>> {
  const { HASURA_GRAPHQL_URL } = getConfig();

  const isClient = typeof window !== 'undefined';
  const targetUrl = HASURA_GRAPHQL_URL || (isClient ? '/api/graphql' : 'https://graphql.muejam.com/v1/graphql');

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(customHeaders || {}),
  };

  // Only attach admin secret on the server side
  const serverAdminSecret = !isClient ? process.env.HASURA_ADMIN_SECRET : undefined;
  if (serverAdminSecret) {
    headers['x-hasura-admin-secret'] = serverAdminSecret;
  } else if (isClient && !headers['Authorization']) {
    const token = getClientAuthToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  let attempts = 0;
  const maxAttempts = 3;

  while (attempts < maxAttempts) {
    attempts++;
    try {
      const serverSignal =
        !isClient && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(attempts === 1 ? 2500 : attempts === 2 ? 4500 : 10000)
          : undefined;
      const response = await fetch(targetUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ query, variables }),
        ...(serverSignal ? { signal: serverSignal } : {}),
      });

      if (!response.ok) {
        if (response.status >= 500 && attempts < maxAttempts) {
          await new Promise((r) => setTimeout(r, attempts * 500));
          continue;
        }
        throw new Error(`Network error: ${response.status} ${response.statusText}`);
      }

      return await response.json();
    } catch (err: any) {
      console.warn(`[fetchGraphQL] Attempt ${attempts} failed:`, err?.message || err);

      // In browser, if direct fetch failed (e.g. CORS/Failed to fetch), fallback immediately to local /api/graphql proxy
      if (isClient && targetUrl !== '/api/graphql' && attempts < maxAttempts) {
        try {
          console.info('[fetchGraphQL] Falling back to local /api/graphql proxy...');
          const proxyRes = await fetch('/api/graphql', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(headers['Authorization'] ? { Authorization: headers['Authorization'] } : {}),
            },
            body: JSON.stringify({ query, variables }),
          });
          if (proxyRes.ok) {
            return await proxyRes.json();
          }
        } catch (proxyErr) {
          console.warn('[fetchGraphQL] Proxy fallback attempt failed:', proxyErr);
        }
      }

      if (attempts >= maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, attempts * (!isClient ? 200 : 600)));
    }
  }

  throw new Error('Failed to fetch GraphQL data after multiple attempts.');
}

interface ExecuteGraphQLOptions {
  query: string;
  variables?: Record<string, any>;
  headers?: Record<string, string>;
}

export async function executeGraphQL<T>({ query, variables, headers = {} }: ExecuteGraphQLOptions): Promise<GraphQLResponse<T>> {
  const { HASURA_GRAPHQL_URL } = getConfig();

  if (!HASURA_GRAPHQL_URL) {
    throw new Error("Required Hasura environment variable (NEXT_PUBLIC_HASURA_GRAPHQL_URL) is not set.");
  }

  const defaultHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const serverAdminSecret = typeof window === 'undefined' ? process.env.HASURA_ADMIN_SECRET : undefined;
  if (serverAdminSecret) {
    defaultHeaders['x-hasura-admin-secret'] = serverAdminSecret;
    
    // If a JWT is provided, extract its claims to impersonate the user safely
    if (headers['Authorization'] && headers['Authorization'].startsWith('Bearer ')) {
      try {
        const tokenStr = headers['Authorization'].split(' ')[1];
        const payloadBase64 = tokenStr.split('.')[1];
        const payloadJson = Buffer.from(payloadBase64, 'base64').toString('utf8');
        const payload = JSON.parse(payloadJson);
        const claims = payload['https://hasura.io/jwt/claims'] || {};
        
        if (claims['x-hasura-role']) {
            defaultHeaders['x-hasura-role'] = claims['x-hasura-role'];
        } else if (claims['x-hasura-default-role']) {
            defaultHeaders['x-hasura-role'] = claims['x-hasura-default-role'];
        }

        if (claims['x-hasura-user-id']) {
            defaultHeaders['x-hasura-user-id'] = claims['x-hasura-user-id'];
        }
        
        // Remove the Authorization header so Hasura relies purely on impersonation
        delete headers['Authorization'];
      } catch (e) {
        console.error("Failed to decode JWT for impersonation", e);
      }
    }
  } else if (typeof window !== 'undefined' && !headers['Authorization']) {
    const token = getClientAuthToken();
    if (token) {
      defaultHeaders['Authorization'] = `Bearer ${token}`;
    }
  }

  let response: Response | undefined;
  let attempts = 0;
  const isServer = typeof window === 'undefined';
  const maxAttempts = isServer ? 3 : 2;

  while (attempts < maxAttempts) {
    try {
      const serverSignal =
        isServer && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(attempts === 0 ? 4000 : 7000)
          : undefined;
      response = await fetch(HASURA_GRAPHQL_URL, {
        method: 'POST',
        headers: {
          ...defaultHeaders,
          ...headers,
        },
        body: JSON.stringify({ query, variables }),
        ...(serverSignal ? { signal: serverSignal } : {}),
      });
      break;
    } catch (err: any) {
      attempts++;
      if (!isServer) {
        try {
          const proxyRes = await fetch('/api/graphql', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(headers['Authorization'] ? { Authorization: headers['Authorization'] } : {}),
            },
            body: JSON.stringify({ query, variables }),
          });
          if (proxyRes.ok) {
            response = proxyRes;
            break;
          }
        } catch (_) {}
      }
      if (attempts >= maxAttempts) throw err;
      console.warn(`[GraphQL Fetch] Retrying Hasura connection (attempt ${attempts + 1})...`, err?.message || err);
      await new Promise((resolve) => setTimeout(resolve, isServer ? 250 : 1000));
    }
  }

  if (!response) {
    throw new Error('Failed to connect to GraphQL backend');
  }

  if (!response.ok) {
    if (response.status >= 500 && response.status < 600) {
      throw new Error('Service Temporarily Unavailable. Please try again later.');
    }
    throw new Error(`Network error: ${response.status} ${response.statusText}`);
  }

  const result = await response.json();

  if (result.errors && typeof window !== 'undefined') {
    const isJwtExpired = result.errors.some((e: any) =>
      e.message?.includes('Could not verify JWT: JWTExpired') ||
      e.message?.includes('JWTExpired') ||
      e.extensions?.code === 'invalid-jwt'
    );

    if (isJwtExpired) {
      console.warn("JWT Expired. Redirecting to login...");
      localStorage.removeItem('user');
      document.cookie = 'token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
      window.location.href = '/login';
      // Return empty result to prevent immediate crashes before redirect
      return { data: undefined, errors: result.errors };
    }
  }

  return result;
}



// --- Project Functions ---

export const getProjectsByUserId = async (userId: string, token: string): Promise<Project[]> => {
  const query = `
    query GetProjects($userId: uuid!) {
      Voice_Studio_projects(where: {user_id: {_eq: $userId}}, order_by: {crated_at: desc}) {
        id
        name
        description
        created_at: crated_at
        user_id
      }
    }
  `;
  const response = await executeGraphQL<{ Voice_Studio_projects: Project[] }>({
    query,
    variables: { userId },
    headers: {
      'Authorization': `Bearer ${token}`
    }
  });
  if (response.errors) throw new Error(response.errors[0].message);
  return response.data?.Voice_Studio_projects || [];
};

export const getUserUsage = async (userId: string, token: string): Promise<{ charsUsed: number, projectsCount: number }> => {
  const query = `
    query GetUserUsage($userId: uuid!, $startDate: timestamptz!) {
      Voice_Studio_projects_aggregate(where: {user_id: {_eq: $userId}}) {
        aggregate {
          count
        }
      }
      usage_logs_aggregate: Voice_Studio_usage_logs_aggregate(where: {user_id: {_eq: $userId}, created_at: {_gte: $startDate}}) {
        aggregate {
          sum {
            chars_used
          }
        }
      }
    }
  `;

  // Calculate start of current month
  const date = new Date();
  const firstDay = new Date(date.getFullYear(), date.getMonth(), 1).toISOString();

  const response = await executeGraphQL<{
    Voice_Studio_projects_aggregate: { aggregate: { count: number } },
    usage_logs_aggregate: { aggregate: { sum: { chars_used: number } } }
  }>({
    query,
    variables: { userId, startDate: firstDay },
    headers: {
      'Authorization': `Bearer ${token}`
    }
  });

  if (response.errors) {
    console.error("Failed to fetch usage:", JSON.stringify(response.errors, null, 2));
    // Return default values if table/permissions not ready yet
    return { charsUsed: 0, projectsCount: 0 };
  }

  return {
    charsUsed: response.data?.usage_logs_aggregate?.aggregate?.sum?.chars_used || 0,
    projectsCount: response.data?.Voice_Studio_projects_aggregate?.aggregate?.count || 0
  };
};

export const INSERT_ASSET = `
  mutation InsertAsset($image_url: jsonb, $video_url: jsonb, $voice_url: jsonb, $project_id: uuid) {
    insert_Voice_Studio_Asset(objects: {image_url: $image_url, video_url: $video_url, voice_url: $voice_url, project_id: $project_id}) {
          returning {
            id
            project_id
            image_url
            video_url
            voice_url
          }
        }
      }
    `;

export const DELETE_ASSET = `
  mutation DeleteAsset($id: uuid!) {
    delete_Voice_Studio_Asset_by_pk(id: $id) {
      id
    }
  }
`;

export const insertProject = async (name: string, description: string, userId: string): Promise<Project> => {
  // Ensure name is present and not just whitespace
  if (!name || !name.trim()) throw new Error("Project name is required");

  // Use distinct variable names to avoid any potential binding conflicts
  const mutation = `
      mutation InsertProjects($desc: String, $projectName: String, $createdAt: timestamptz!, $userId: uuid!) {
        insert_Voice_Studio_projects(objects: {description: $desc, name: $projectName, crated_at: $createdAt, user_id: $userId}) {
          returning {
            id
            name
            description
            created_at: crated_at
            user_id
          }
        }
      }
    `;

  const variables = {
    projectName: name.trim(), // Trim to ensure no empty strings
    desc: description || "",
    createdAt: new Date().toISOString(),
    userId: userId,
  };

  const response = await executeGraphQL<{ insert_Voice_Studio_projects: { returning: Project[] } }>({
    query: mutation,
    variables,
  });

  if (response.errors) {
    console.error("Insert Project Errors:", response.errors);
    const rawMsg = response.errors[0]?.message || "";
    if (rawMsg.includes("PROJECT_LIMIT_REACHED")) {
      throw new Error("لقد وصلت للحد الأقصى المسموح به (3 مشاريع). يرجى حذف مشروع قديم لإنشاء مشروع جديد.");
    }
    throw new Error(rawMsg);
  }

  return response.data!.insert_Voice_Studio_projects.returning[0];
};

/**
 * @deprecated DO NOT USE directly: blind `_set: { blocks_json }` overwrites concurrent
 * Timeline revisions, `aiMetadata`, and `projectAssetRegistry`.
 * Use `/api/project/save-timeline` (optimistic CAS) or `/api/projects/update-blocks` (`patch`)
 * backed by `src/server/project/project-blocks-persistence.ts`.
 */
export const UPDATE_PROJECT_BLOCKS = `
  mutation UpdateProjectBlocks($id: uuid!, $blocks_json: jsonb!) {
    update_Voice_Studio_projects_by_pk(
      pk_columns: {id: $id}, 
      _set: {blocks_json: $blocks_json}
    ) {
      id
      created_at: crated_at 
    }
  }
`;

export const UPDATE_PROJECT_ASSETS = `
  mutation UpdateProjectAssets($id: uuid!, $image_url: jsonb!) {
    update_Voice_Studio_projects_by_pk(
      pk_columns: {id: $id}, 
      _set: {image_url: $image_url}
    ) {
      id
      image_url
    }
  }
`;


// Uncomment this after testing {BATOL}

export const getProjectById = async (projectId: string): Promise<Project | null> => {
  const query = `
      query GetProjectById($id: uuid!) {
        Voice_Studio_projects_by_pk(id: $id) {
          id
          name
          description
          created_at: crated_at
          user_id
          blocks_json
        }
      }
    `;
  const response = await fetchGraphQL<{ Voice_Studio_projects_by_pk: Project }>(query, { id: projectId });
  if (response.errors) throw new Error(response.errors[0].message);
  return response.data?.Voice_Studio_projects_by_pk || null;
}

export const DELETE_PROJECT_BLOCKS = `
  mutation DeleteProjectBlocks($projectId: uuid!) {
    delete_Voice_Studio_blocks(where: {project_id: {_eq: $projectId}}) {
      affected_rows
    }
  }
`;

export const UPSERT_PROJECT_BLOCKS = `
  mutation UpsertProjectBlocks($blocks: [Voice_Studio_blocks_insert_input!]!) {
    insert_Voice_Studio_blocks(
      objects: $blocks,
      on_conflict: {
        constraint: blocks_pkey,
        update_columns: [content, s3_url, voice, provider]
      }
    ) {
      affected_rows
      returning {
        id
      }
    }
  }
`;

export const GET_ASSETS = `
  query GetAssetsV2($project_id: uuid!) {
  Voice_Studio_Asset(where: { project_id: { _eq: $project_id } }, order_by: { id: desc }) {
    id
    project_id
    image_url
    video_url
    voice_url
  }
}
`;

export const GET_EFFECTS = `
  query GetEffects {
    Voice_Studio_effects {
      id
      name
      kind
      tags
      s3_bucket
      s3_key
      cdn_url
      mime_type
      file_ext
      size_bytes
      duration_ms
      width
      height
      fps
      sample_rate
      channels
      is_public
      license_name
      license_url
      attribution
      created_at
      updated_at
      created_by
      asset_id
  }
}
`;

export const INSERT_EFFECTS_MUTATION = `
mutation InsertEffects($name: String, $kind: String, $s3_bucket: String, $s3_key: String, $cdn_url: String, $mime_type: String, $file_ext: String, $size_bytes: Int, $duration_ms: Int, $width: Int, $height: Int, $fps: Float, $sample_rate: Int, $channels: Int, $license_name: String, $license_url: String, $attribution: String, $created_by: String, $asset_id: String) {
  insert_Voice_Studio_effects(objects: {name: $name, kind: $kind, s3_bucket: $s3_bucket, s3_key: $s3_key, cdn_url: $cdn_url, mime_type: $mime_type, file_ext: $file_ext, size_bytes: $size_bytes, duration_ms: $duration_ms, width: $width, height: $height, fps: $fps, sample_rate: $sample_rate, channels: $channels, license_name: $license_name, license_url: $license_url, attribution: $attribution, created_by: $created_by, asset_id: $asset_id}) {
    affected_rows
    returning {
      id
      name
      kind
      tags
      s3_bucket
      s3_key
      cdn_url
      mime_type
      file_ext
      size_bytes
      duration_ms
      is_public
      created_at
    }
  }
}
`;

export const DELETE_UNUSED_BLOCKS = `
  mutation DeleteUnusedBlocks($projectId: uuid!, $activeBlockIds: [uuid!]!) {
  delete_Voice_Studio_blocks(
    where: {
    project_id: { _eq: $projectId },
    id: { _nin: $activeBlockIds }
  }
  ) {
    affected_rows
  }
}
`;

export const updateProject = async (projectId: string, name: string, description: string, token: string) => {
  const mutation = `
        mutation UpdateProject($id: uuid!, $name: String, $description: String) {
  update_Voice_Studio_projects_by_pk(pk_columns: { id: $id }, _set: { name: $name, description: $description }) {
    id
  }
}
`;
  const variables = {
    id: projectId,
    name: name,
    description: description,
  };
  const response = await executeGraphQL({
    query: mutation,
    variables,
    headers: {
      'Authorization': `Bearer ${token}`
    }
  });
  if (response.errors) throw new Error(response.errors[0].message);
  return response.data;
}

export const deleteProject = async (projectId: string, token: string): Promise<{ id: string }> => {
  const mutation = `
        mutation DeleteProject($id: uuid!) {
  delete_Voice_Studio_projects_by_pk(id: $id) {
    id
  }
}
`;
  const variables = { id: projectId };
  const response = await executeGraphQL<{ delete_Voice_Studio_projects_by_pk: { id: string } }>({
    query: mutation,
    variables,
    headers: {
      'Authorization': `Bearer ${token}`
    }
  });
  if (response.errors) throw new Error(response.errors[0].message);
  if (!response.data?.delete_Voice_Studio_projects_by_pk) throw new Error("Project not found or could not be deleted.");
  return response.data.delete_Voice_Studio_projects_by_pk;
};

// --- Block Functions ---

export const getAllBlocks = async (): Promise<StudioBlock[]> => {
  const query = `
    query GetBlocks {
  Voice_Studio_blocks(order_by: { block_index: asc }) {
    id
    project_id
    block_index
    content
    s3_url
    created_at
  }
}
`;

  try {
    const response = await fetchGraphQL<{ Voice_Studio_blocks: any[] }>(query, {});

    if (response.errors) {
      console.error('GraphQL errors:', response.errors);
      throw new Error(response.errors[0]?.message || 'Unknown GraphQL error');
    }

    if (!response.data) {
      throw new Error('No data received from GraphQL');
    }

    return response.data.Voice_Studio_blocks.map((block: any) => ({
      ...block,
      content: normalizeBlockContent(block.content),
    }));
  } catch (error) {
    console.error('Error fetching all blocks:', error);
    throw error;
  }
};

export const getBlocksByProjectId = async (projectId: string): Promise<StudioBlock[]> => {
  const query = `
    query GetBlocks($projectId: uuid!) {
  Voice_Studio_blocks(where: { project_id: { _eq: $projectId } }, order_by: { block_index: asc }) {
    id
    project_id
    block_index
    content
    s3_url
    created_at
  }
}
`;

  try {
    const response = await fetchGraphQL<{ Voice_Studio_blocks: any[] }>(query, { projectId });

    if (response.errors) {
      console.error('GraphQL errors:', response.errors);
      throw new Error(response.errors[0]?.message || 'Unknown GraphQL error');
    }

    if (!response.data) {
      throw new Error('No data received from GraphQL');
    }

    return response.data.Voice_Studio_blocks.map((block: any) => ({
      ...block,
      content: normalizeBlockContent(block.content),
    }));
  } catch (error) {
    console.error('Error fetching blocks by project ID:', error);
    throw error;
  }
};

export const upsertBlock = async (block: StudioBlock) => {
  // Extract plain text from the content object
  const plainText = block.content?.blocks?.map((b: any) => b.data.text || '').join('\n') || '';

  // Prepare data for the local TTS segment creation API
  const localTtsPayload = {
    project_id: block.project_id,
    user_id: "7ac72fd8-0127-451d-b177-128c0f55e7e7", // Default user ID as specified
    text: plainText,
    voice: block.voice || "ar-TN-ReemNeural",
  };

  try {
    // Send to local Next.js API which forwards to external TTS service
    try {
      const ttsResponse = await fetch('/api/tts/generate-segment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(localTtsPayload),
      });

      if (!ttsResponse.ok) {
        const errText = await ttsResponse.text().catch(() => '');
        console.warn(`TTS job creation warning: ${ttsResponse.status} ${ttsResponse.statusText} ${errText} `);
      } else {
        console.log('TTS job created via local API');
      }
    } catch (ttsError) {
      console.warn('Local TTS API call failed or was blocked:', ttsError);
    }
    // Do not perform manual GraphQL save; backend handles persistence
    return { success: true };
  } catch (error) {
    console.error('Error in upsertBlock:', error);
    throw error;
  }
};


export const deleteBlock = async (blockId: string): Promise<{ id: string }> => {
  const mutation = `
    mutation DeleteBlock($id: uuid!) {
  delete_Voice_Studio_blocks_by_pk(id: $id) {
    id
  }
}
`;
  const variables = { id: blockId };
  const response = await fetchGraphQL<{ delete_Voice_Studio_blocks_by_pk: { id: string } }>(mutation, variables);
  if (response.errors) throw new Error(response.errors[0].message);
  if (!response.data?.delete_Voice_Studio_blocks_by_pk) throw new Error("Block not found or could not be deleted.");
  return response.data.delete_Voice_Studio_blocks_by_pk;
};

// Safer deletion by project_id + block_index (handles local/remote ID mismatch)
export const deleteBlockByIndex = async (projectId: string, blockIndex: string): Promise<number> => {
  const mutation = `
    mutation DeleteBlockByIndex($projectId: uuid!, $blockIndex: String!) {
  delete_Voice_Studio_blocks(where: { project_id: { _eq: $projectId }, block_index: { _eq: $blockIndex } }) {
    affected_rows
  }
}
`;
  const variables = { projectId, blockIndex };
  const response = await fetchGraphQL<{ delete_Voice_Studio_blocks: { affected_rows: number } }>(mutation, variables);
  if (response.errors) throw new Error(response.errors[0].message);
  const affected = response.data?.delete_Voice_Studio_blocks?.affected_rows ?? 0;
  if (affected === 0) throw new Error("Block not found or could not be deleted.");
  return affected;
};

// --- Subscription Function ---

export const subscribeToBlocks = (projectId: string, callback: (blocks: StudioBlock[]) => void, onError?: (error: any) => void) => {
  const { HASURA_GRAPHQL_URL } = getConfig();

  if (!HASURA_GRAPHQL_URL) {
    throw new Error("Hasura environment variables are not configured");
  }

  let wsUrl = HASURA_GRAPHQL_URL;
  if (wsUrl.startsWith('https://')) {
    wsUrl = wsUrl.replace('https://', 'wss://');
  } else {
    wsUrl = wsUrl.replace('http://', 'ws://');
  }

  const subscriptionClient = new SubscriptionClient(wsUrl, {
    reconnect: true,
    lazy: true,
    timeout: 30000,
    connectionParams: () => {
      const token = getClientAuthToken();
      return {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      };
    },
  });

  const subscriptionQuery = `
        subscription GetBlocks($projectId: uuid!) {
  Voice_Studio_blocks(where: { project_id: { _eq: $projectId } }, order_by: { block_index: asc }) {
    block_index
    s3_url
    created_at
    id
    project_id
    content
    voice
    provider
  }
}
`;

  const observable = subscriptionClient.request({
    query: subscriptionQuery,
    variables: { projectId },
  });

  return observable.subscribe({
    next: (result) => {
      if (result.data && result.data.Voice_Studio_blocks) {
        // Normalize content if needed, similar to getAllBlocks
        const blocks = (result.data.Voice_Studio_blocks as any[]).map((block: any) => ({
          ...block,
          content: normalizeBlockContent(block.content)
        }));
        callback(blocks);
      }
    },
    error: (error) => {
      console.error('Subscription error object:', error);
      if (typeof error === 'object') {
        try {
          console.error('Subscription error JSON:', JSON.stringify(error, null, 2));
        } catch (e) {
          console.error('Could not stringify error');
        }
      }
      if (error?.message) console.error('Subscription error message:', error.message);

      if (onError) onError(error);
    },
  });
};
