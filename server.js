import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { generateReply, clearSession } from './src/aiBrain.js';
import {
  loadMemory,
  saveMemory,
  pullFromGitHub,
  pushToGitHub,
  getGitHubStatus
} from './src/memoryStore.js';
import { startWhatsApp, getWhatsAppStatus, logoutWhatsApp } from './src/whatsappBot.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Serve the bot's face image from workspace root
app.get('/ai-face.png', (_req, res) => {
  res.sendFile(path.join(__dirname, 'AI Face.png'));
});

function requireAdmin(req, res, next) {
  const expected = process.env.ADMIN_PASSWORD || 'admin123';
  const provided = req.headers['x-admin-password'] || req.query.password;
  if (provided !== expected) {
    return res.status(401).json({ error: 'Unauthorized: Invalid admin password' });
  }
  next();
}

// Public health & chat endpoints
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, botName: process.env.BOT_NAME || 'JADE AI' });
});

app.post('/api/chat', async (req, res) => {
  const { message, sessionId = 'web_default' } = req.body || {};
  if (!message || typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ error: 'Message is required' });
  }

  const result = await generateReply({
    sessionId: `web_${sessionId}`,
    userMessage: message.trim(),
    source: 'web'
  });

  res.json({
    reply: result.reply,
    learned: Boolean(result.learnedFact)
  });
});

app.post('/api/chat/reset', (req, res) => {
  const { sessionId = 'web_default' } = req.body || {};
  clearSession(`web_${sessionId}`);
  res.json({ ok: true });
});

// Admin Portal routes
app.get('/admin', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.post('/api/admin/login', (req, res) => {
  const expected = process.env.ADMIN_PASSWORD || 'admin123';
  if (req.body?.password === expected) {
    return res.json({ ok: true });
  }
  res.status(401).json({ ok: false, error: 'Wrong password' });
});

app.get('/api/admin/state', requireAdmin, async (_req, res) => {
  const memory = await loadMemory();
  res.json({
    memory,
    github: getGitHubStatus(),
    whatsapp: getWhatsAppStatus()
  });
});

app.put('/api/admin/profile', requireAdmin, async (req, res) => {
  const memory = await loadMemory();
  memory.botProfile = {
    name: req.body.name || memory.botProfile.name,
    personality: req.body.personality ?? memory.botProfile.personality,
    businessInfo: req.body.businessInfo ?? memory.botProfile.businessInfo
  };
  const sync = await saveMemory(memory, 'chore(admin): update bot profile');
  res.json({ ok: true, memory, sync });
});

// Knowledge CRUD
app.post('/api/admin/knowledge', requireAdmin, async (req, res) => {
  const { category = 'General', topic, content } = req.body || {};
  if (!topic?.trim() || !content?.trim()) {
    return res.status(400).json({ error: 'Topic and content are required' });
  }
  const memory = await loadMemory();
  const item = {
    id: `k_${Date.now()}`,
    category: category.trim(),
    topic: topic.trim(),
    content: content.trim(),
    updatedAt: new Date().toISOString()
  };
  memory.knowledge = memory.knowledge || [];
  memory.knowledge.unshift(item);
  const sync = await saveMemory(memory, `feat(knowledge): add ${item.topic.slice(0, 40)}`);
  res.json({ ok: true, item, sync });
});

app.put('/api/admin/knowledge/:id', requireAdmin, async (req, res) => {
  const memory = await loadMemory();
  const idx = (memory.knowledge || []).findIndex((k) => k.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Knowledge item not found' });
  }
  const existing = memory.knowledge[idx];
  memory.knowledge[idx] = {
    ...existing,
    category: req.body.category?.trim() || existing.category,
    topic: req.body.topic?.trim() || existing.topic,
    content: req.body.content?.trim() || existing.content,
    updatedAt: new Date().toISOString()
  };
  const sync = await saveMemory(
    memory,
    `fix(knowledge): update ${memory.knowledge[idx].topic.slice(0, 40)}`
  );
  res.json({ ok: true, item: memory.knowledge[idx], sync });
});

app.delete('/api/admin/knowledge/:id', requireAdmin, async (req, res) => {
  const memory = await loadMemory();
  memory.knowledge = (memory.knowledge || []).filter((k) => k.id !== req.params.id);
  const sync = await saveMemory(memory, `chore(knowledge): remove ${req.params.id}`);
  res.json({ ok: true, sync });
});

// Learned Memories CRUD
app.put('/api/admin/memories/:id', requireAdmin, async (req, res) => {
  const memory = await loadMemory();
  const idx = (memory.learnedMemories || []).findIndex((m) => m.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Memory not found' });
  }
  memory.learnedMemories[idx] = {
    ...memory.learnedMemories[idx],
    fact: req.body.fact?.trim() || memory.learnedMemories[idx].fact,
    status: req.body.status || memory.learnedMemories[idx].status
  };
  const sync = await saveMemory(memory, `chore(memory): update learned memory`);
  res.json({ ok: true, item: memory.learnedMemories[idx], sync });
});

app.delete('/api/admin/memories/:id', requireAdmin, async (req, res) => {
  const memory = await loadMemory();
  memory.learnedMemories = (memory.learnedMemories || []).filter((m) => m.id !== req.params.id);
  const sync = await saveMemory(memory, `chore(memory): delete learned memory`);
  res.json({ ok: true, sync });
});

// GitHub manual sync
app.post('/api/admin/github/push', requireAdmin, async (_req, res) => {
  try {
    const memory = await loadMemory();
    const result = await pushToGitHub(memory, 'chore(memory): manual sync from admin portal');
    res.json({ ok: true, result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/admin/github/pull', requireAdmin, async (_req, res) => {
  try {
    const result = await pullFromGitHub();
    res.json({ ok: true, result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// WhatsApp controls
app.get('/api/admin/whatsapp/status', requireAdmin, (_req, res) => {
  res.json(getWhatsAppStatus());
});

app.post('/api/admin/whatsapp/reconnect', requireAdmin, async (_req, res) => {
  startWhatsApp();
  res.json({ ok: true });
});

app.post('/api/admin/whatsapp/logout', requireAdmin, async (_req, res) => {
  const result = await logoutWhatsApp();
  res.json(result);
});

app.listen(PORT, () => {
  console.log(`\n🚀 JADE AI Bot Server running at http://localhost:${PORT}`);
  console.log(`💬 Website Chat: http://localhost:${PORT}/`);
  console.log(`🛠️  Admin Portal: http://localhost:${PORT}/admin\n`);
  startWhatsApp();
});
