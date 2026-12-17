import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const LOCAL_MEMORY_FILE = path.join(DATA_DIR, 'knowledge.json');

const DEFAULT_MEMORY = {
  botProfile: {
    name: process.env.BOT_NAME || 'Mr. Jade',
    personality:
      'Friendly, polite, and intelligent assistant fluent in Sinhala (සිංහල), Singlish, and English.',
    businessInfo:
      'Welcome to JADE AI! Update this business description and add your products, prices, and FAQs from the Admin Portal.'
  },
  knowledge: [
    {
      id: 'k_welcome',
      category: 'General',
      topic: 'Introduction',
      content:
        'I am Mr. Jade. Please ask your question.',
      updatedAt: new Date().toISOString()
    }
  ],
  learnedMemories: [],
  lastSyncedAt: null
};

function getGitHubConfig() {
  const token = process.env.GITHUB_TOKEN?.trim();
  const owner = process.env.GITHUB_OWNER?.trim();
  const repo = process.env.GITHUB_REPO?.trim();
  const branch = process.env.GITHUB_BRANCH?.trim() || 'main';
  const filePath = process.env.GITHUB_MEMORY_PATH?.trim() || 'memory/knowledge.json';

  return {
    enabled: Boolean(token && owner && repo),
    token,
    owner,
    repo,
    branch,
    filePath
  };
}

function githubHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'JADE-AI-Bot'
  };
}

async function ensureLocalDir() {
  await fs.mkdir(DATA_DIR, { recursive: true });
}

export async function pullFromGitHub() {
  const cfg = getGitHubConfig();
  if (!cfg.enabled) {
    return { synced: false, reason: 'GitHub credentials not configured' };
  }

  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${cfg.filePath}?ref=${cfg.branch}`;
  const res = await fetch(url, { headers: githubHeaders(cfg.token) });

  if (res.status === 404) {
    return { synced: false, reason: 'Memory file not yet on GitHub' };
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub pull failed (${res.status}): ${errText}`);
  }

  const payload = await res.json();
  const decoded = Buffer.from(payload.content, 'base64').toString('utf8');
  const parsed = JSON.parse(decoded);

  await ensureLocalDir();
  await fs.writeFile(LOCAL_MEMORY_FILE, JSON.stringify(parsed, null, 2), 'utf8');
  return { synced: true, data: parsed, sha: payload.sha };
}

export async function pushToGitHub(memoryData, commitMessage = 'chore(memory): update bot knowledge') {
  const cfg = getGitHubConfig();
  if (!cfg.enabled) {
    return { synced: false, reason: 'GitHub not configured (saved locally)' };
  }

  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${cfg.filePath}`;
  let existingSha;

  const getRes = await fetch(`${url}?ref=${cfg.branch}`, {
    headers: githubHeaders(cfg.token)
  });
  if (getRes.ok) {
    const existing = await getRes.json();
    existingSha = existing.sha;
  }

  const updatedData = {
    ...memoryData,
    lastSyncedAt: new Date().toISOString()
  };

  const body = {
    message: commitMessage,
    content: Buffer.from(JSON.stringify(updatedData, null, 2), 'utf8').toString('base64'),
    branch: cfg.branch
  };
  if (existingSha) {
    body.sha = existingSha;
  }

  const putRes = await fetch(url, {
    method: 'PUT',
    headers: githubHeaders(cfg.token),
    body: JSON.stringify(body)
  });

  if (!putRes.ok) {
    const errText = await putRes.text();
    throw new Error(`GitHub push failed (${putRes.status}): ${errText}`);
  }

  await ensureLocalDir();
  await fs.writeFile(LOCAL_MEMORY_FILE, JSON.stringify(updatedData, null, 2), 'utf8');
  return { synced: true, lastSyncedAt: updatedData.lastSyncedAt };
}

export async function loadMemory() {
  try {
    const gh = await pullFromGitHub();
    if (gh.synced && gh.data) {
      return gh.data;
    }
  } catch (err) {
    console.warn('[MemoryStore] GitHub pull warning:', err.message);
  }

  try {
    const raw = await fs.readFile(LOCAL_MEMORY_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    await ensureLocalDir();
    await fs.writeFile(LOCAL_MEMORY_FILE, JSON.stringify(DEFAULT_MEMORY, null, 2), 'utf8');
    return structuredClone(DEFAULT_MEMORY);
  }
}

export async function saveMemory(data, commitMessage) {
  await ensureLocalDir();
  await fs.writeFile(LOCAL_MEMORY_FILE, JSON.stringify(data, null, 2), 'utf8');

  try {
    const ghResult = await pushToGitHub(data, commitMessage);
    return { localSaved: true, github: ghResult };
  } catch (err) {
    console.error('[MemoryStore] GitHub push error:', err.message);
    return {
      localSaved: true,
      github: { synced: false, reason: err.message }
    };
  }
}

export function getGitHubStatus() {
  const cfg = getGitHubConfig();
  return {
    configured: cfg.enabled,
    owner: cfg.owner || null,
    repo: cfg.repo || null,
    branch: cfg.branch,
    filePath: cfg.filePath
  };
}
