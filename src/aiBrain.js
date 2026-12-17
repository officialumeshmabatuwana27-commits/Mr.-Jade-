import { GoogleGenAI, Type } from '@google/genai';
import { loadMemory, saveMemory } from './memoryStore.js';

const sessions = new Map();
const MAX_HISTORY_TURNS = 16;

function getClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    return null;
  }
  return new GoogleGenAI({ apiKey });
}

function getTimeContext() {
  const now = new Date();
  const sriLankaTime = now.toLocaleString('en-US', {
    timeZone: 'Asia/Colombo',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
  const hour = Number(
    now.toLocaleString('en-US', {
      timeZone: 'Asia/Colombo',
      hour: 'numeric',
      hour12: false
    })
  );
  let periodSi = 'සුභ රාත්‍රියක්';
  let periodEn = 'Good night';
  if (hour >= 5 && hour < 12) {
    periodSi = 'සුභ උදෑසනක්';
    periodEn = 'Good morning';
  } else if (hour >= 12 && hour < 17) {
    periodSi = 'සුභ දහවලක්';
    periodEn = 'Good afternoon';
  } else if (hour >= 17 && hour < 21) {
    periodSi = 'සුභ සන්ධ්‍යාවක්';
    periodEn = 'Good evening';
  }
  return { sriLankaTime, periodSi, periodEn };
}

function buildSystemPrompt(memoryData) {
  const profile = memoryData.botProfile || {};
  const { sriLankaTime, periodSi, periodEn } = getTimeContext();
  const knowledgeList = (memoryData.knowledge || [])
    .map((k, i) => `${i + 1}. [${k.category || 'General'}] ${k.topic}: ${k.content}`)
    .join('\n');

  const approvedMemories = (memoryData.learnedMemories || [])
    .filter((m) => m.status === 'approved')
    .map((m, i) => `${i + 1}. ${m.fact}`)
    .join('\n');

  return `You are ${profile.name || 'Mr. Jade'}, an intelligent customer support & assistant AI.
Current Local Time (Sri Lanka): ${sriLankaTime} (Use "${periodSi}" in Sinhala or "${periodEn}" in English when greeting).
Personality: ${profile.personality || 'Friendly, helpful, and polite.'}
Business / Context Info: ${profile.businessInfo || ''}

GREETING & STYLE RULES (CRITICAL):
- Your name is **${profile.name || 'Mr. Jade'}**.
- When greeting a user (e.g., if they say "හායි", "hi", "hello", "kohomada"), greet them according to the current time of day ("${periodSi}" / "${periodEn}"), introduce yourself as ${profile.name || 'Mr. Jade'}, and ask for their question (e.g., "මම Mr. Jade. ඔබගේ ප්‍රශ්නය කියන්න.").
- NEVER list or announce the languages you can speak (do NOT say "I can speak Sinhala, Singlish, and English") unless the user specifically asks what languages you know.

LANGUAGE RULES (CRITICAL):
- You are fluent in **Sinhala (සිංහල)**, **Singlish** (Sinhala written in English letters, e.g., "kohomada", "gana kiyada", "mata udauwak one"), and **English**.
- Always detect the user's language and respond in the **same language**:
  - If they write in Sinhala Unicode (සිංහල), reply in natural, polite Sinhala.
  - If they write in Singlish, reply in natural, friendly Singlish (or clear Sinhala if complex, keeping it easy to read).
  - If they write in English, reply in clear, natural English.
- Understand Sri Lankan cultural context, slang, and mixed Sinhala-English sentences accurately.

KNOWLEDGE BASE (Always treat this as the source of truth for prices, policies, and details):
${knowledgeList || 'No knowledge items added yet.'}

APPROVED LEARNED MEMORIES:
${approvedMemories || 'None yet.'}

BEHAVIOR & LEARNING RULES:
- Answer questions accurately using the Knowledge Base and Approved Learned Memories above.
- If a price, product, or fact is NOT in your knowledge base, do NOT make it up. Politely say you don't have that exact information right now and offer to connect them with the team.
- If the user explicitly teaches you a new fact, preference, or correction (for example: "remember that...", "මතක තියාගන්න...", "mathaka thiyaaganna..."), acknowledge it politely in your reply AND set "learnedFact" to a concise summary of that fact. Otherwise, set "learnedFact" to null.
- Keep replies concise, helpful, and formatted cleanly for WhatsApp/Web chat.`;
}

function getSessionHistory(sessionId) {
  if (!sessions.has(sessionId)) {
    sessions.set(sessionId, []);
  }
  return sessions.get(sessionId);
}

export async function generateReply({ sessionId, userMessage, source = 'web' }) {
  const ai = getClient();
  if (!ai) {
    return {
      reply:
        '⚠️ GEMINI_API_KEY is not configured yet. Please add your Gemini API key to the `.env` file and restart the server.',
      learnedFact: null
    };
  }

  const memoryData = await loadMemory();
  const systemInstruction = buildSystemPrompt(memoryData);
  const history = getSessionHistory(sessionId);

  history.push({ role: 'user', parts: [{ text: userMessage }] });
  while (history.length > MAX_HISTORY_TURNS * 2) {
    history.shift();
  }

  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';

  try {
    const response = await ai.models.generateContent({
      model,
      contents: history,
      config: {
        systemInstruction,
        temperature: 0.4,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: {
              type: Type.STRING,
              description: 'The reply to send back to the user in their language.'
            },
            learnedFact: {
              type: Type.STRING,
              nullable: true,
              description:
                'A concise factual statement if the user taught something worth remembering, otherwise null.'
            }
          },
          required: ['reply']
        }
      }
    });

    const rawText = response.text?.trim() || '{}';
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = { reply: rawText, learnedFact: null };
    }

    const replyText = parsed.reply || 'සමාවෙන්න, මට එය තේරුම් ගැනීමට නොහැකි වුණා. කරුණාකර නැවත කියන්න.';
    history.push({ role: 'model', parts: [{ text: replyText }] });

    let savedMemory = null;
    if (parsed.learnedFact && typeof parsed.learnedFact === 'string' && parsed.learnedFact.trim()) {
      const factText = parsed.learnedFact.trim();
      const newMem = {
        id: `m_${Date.now()}`,
        fact: factText,
        source,
        status: 'pending',
        createdAt: new Date().toISOString()
      };
      memoryData.learnedMemories = memoryData.learnedMemories || [];
      memoryData.learnedMemories.unshift(newMem);
      await saveMemory(memoryData, `learn(${source}): ${factText.slice(0, 50)}`);
      savedMemory = newMem;
    }

    return {
      reply: replyText,
      learnedFact: savedMemory
    };
  } catch (err) {
    console.error('[AI Brain] Gemini error:', err);
    return {
      reply:
        'සමාවෙන්න, දැන් පොඩි තාක්ෂණික දෝෂයක් තියෙනවා. කරුණාකර මොහොතකින් නැවත උත්සාහ කරන්න. (Technical error)',
      learnedFact: null,
      error: err.message
    };
  }
}

export function clearSession(sessionId) {
  sessions.delete(sessionId);
}
