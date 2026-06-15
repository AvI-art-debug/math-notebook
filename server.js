// ─────────────────────────────────────────────────────────────
//  Math Notebook + AI Monitor — Server
//  Node 18+  •  Express  •  WebSocket  •  Gemini 2.5 Flash
// ─────────────────────────────────────────────────────────────

require('dotenv').config();

const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const fs = require('fs');
const path = require('path');
const os = require('os');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${API_KEY}`;
const DATA_DIR = path.join(__dirname, 'data');

// ── Ensure data directory exists ────────────────────────────
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// ── Middleware ───────────────────────────────────────────────
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// CORS — allow any origin for local‑network access
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// ── Session Management ──────────────────────────────────────
const sessions = {}; // { CODE: { monitor, notebook, textCache, question } }

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O to avoid confusion
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  // Ensure uniqueness
  if (sessions[code]) return generateCode();
  return code;
}

function timestamp() {
  return new Date().toISOString();
}

function log(msg) {
  console.log(`[${timestamp()}] ${msg}`);
}

function logError(msg, err) {
  console.error(`[${timestamp()}] ❌ ${msg}`, err?.message || err || '');
}

// ── Session API ─────────────────────────────────────────────
app.get('/api/session/create', (req, res) => {
  const code = generateCode();
  sessions[code] = {
    monitor: null,
    notebook: null,
    textCache: [],
    question: '',
    createdAt: Date.now()
  };
  log(`Session created: ${code}`);
  res.json({ code });
});

app.get('/api/session/:code/validate', (req, res) => {
  const code = req.params.code.toUpperCase();
  const valid = !!sessions[code];
  res.json({ valid, code });
});

// ── WebSocket Server ────────────────────────────────────────
wss.on('connection', (ws) => {
  let assignedCode = null;
  let assignedRole = null;

  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    const { type, code, role } = msg;

    switch (type) {
      // ── Join a session ──────────────────────────────────
      case 'join': {
        const upperCode = (code || '').toUpperCase();
        const session = sessions[upperCode];
        if (!session) {
          ws.send(JSON.stringify({ type: 'error', message: 'Invalid session code' }));
          return;
        }

        assignedCode = upperCode;
        assignedRole = role;
        session[role] = ws;

        log(`${role} joined session ${upperCode}`);

        // Notify the peer that a partner connected
        const peer = role === 'notebook' ? session.monitor : session.notebook;
        if (peer && peer.readyState === 1) {
          peer.send(JSON.stringify({ type: `${role}-joined` }));
        }
        ws.send(JSON.stringify({ type: 'joined', code: upperCode, role }));
        break;
      }

      // ── Canvas image from notebook → monitor ───────────
      case 'canvas-image': {
        const session = sessions[(code || '').toUpperCase()];
        if (!session) return;
        session.question = msg.question || session.question;
        if (session.monitor && session.monitor.readyState === 1) {
          session.monitor.send(JSON.stringify({
            type: 'canvas-image',
            image: msg.image,
            question: msg.question || session.question
          }));
        }
        break;
      }

      // ── Question text update notebook → monitor ────────
      case 'question-update': {
        const session = sessions[(code || '').toUpperCase()];
        if (!session) return;
        session.question = msg.question || '';
        if (session.monitor && session.monitor.readyState === 1) {
          session.monitor.send(JSON.stringify({
            type: 'question-update',
            question: msg.question
          }));
        }
        break;
      }

      // ── Feedback from monitor → notebook ───────────────
      case 'feedback': {
        const session = sessions[(code || '').toUpperCase()];
        if (!session) return;
        if (session.notebook && session.notebook.readyState === 1) {
          session.notebook.send(JSON.stringify({
            type: 'feedback',
            status: msg.status,
            brief: msg.brief || '',
            stepAnalysis: msg.stepAnalysis || []
          }));
        }
        break;
      }

      // ── Hint request from monitor ──────────────────────
      case 'request-hint': {
        const session = sessions[(code || '').toUpperCase()];
        if (!session) return;
        // Forward to monitor (it handles the API call itself)
        if (session.monitor && session.monitor.readyState === 1) {
          session.monitor.send(JSON.stringify({ type: 'request-hint' }));
        }
        break;
      }

      // ── Alternate methods request ──────────────────────
      case 'request-alternate': {
        const session = sessions[(code || '').toUpperCase()];
        if (!session) return;
        if (session.monitor && session.monitor.readyState === 1) {
          session.monitor.send(JSON.stringify({ type: 'request-alternate' }));
        }
        break;
      }

      default:
        log(`Unknown message type: ${type}`);
    }
  });

  ws.on('close', () => {
    if (assignedCode && sessions[assignedCode]) {
      const session = sessions[assignedCode];
      log(`${assignedRole} disconnected from session ${assignedCode}`);

      // Notify peer
      const peerRole = assignedRole === 'notebook' ? 'monitor' : 'notebook';
      const peer = session[peerRole];
      if (peer && peer.readyState === 1) {
        peer.send(JSON.stringify({ type: `${assignedRole}-disconnected` }));
      }

      // Clear slot
      session[assignedRole] = null;

      // If both gone, clean up after a delay
      if (!session.monitor && !session.notebook) {
        setTimeout(() => {
          if (sessions[assignedCode] && !sessions[assignedCode].monitor && !sessions[assignedCode].notebook) {
            delete sessions[assignedCode];
            log(`Session ${assignedCode} cleaned up (both peers gone)`);
          }
        }, 60_000);
      }
    }
  });

  ws.on('error', (err) => {
    logError('WebSocket error', err);
  });
});

// ── Heartbeat (detect stale connections) ────────────────────
const heartbeatInterval = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 30_000);

wss.on('close', () => clearInterval(heartbeatInterval));

// ── Gemini Helper ───────────────────────────────────────────
async function callGemini(contents) {
  if (!API_KEY) {
    throw new Error('GEMINI_API_KEY is not set. Copy .env.example to .env and add your key.');
  }

  const response = await fetch(GEMINI_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents })
  });

  if (!response.ok) {
    const errBody = await response.text();
    throw new Error(`Gemini API ${response.status}: ${errBody}`);
  }

  const json = await response.json();

  // Extract text from first candidate
  const text = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return text;
}

/**
 * Parse a Gemini response that should be JSON.
 * Handles markdown‑fenced code blocks (```json ... ```) gracefully.
 */
function parseGeminiJSON(raw) {
  let cleaned = raw.trim();
  // Strip markdown code fences
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  }
  return JSON.parse(cleaned);
}

// ── POST /api/analyze ───────────────────────────────────────
app.post('/api/analyze', async (req, res) => {
  try {
    const { image, question, previousSteps } = req.body;

    if (!image) return res.status(400).json({ error: 'No image provided' });

    const stepsText = (previousSteps || []).map((s, i) => `Step ${i + 1}: ${s}`).join('\n') || '(none yet)';

    const prompt = `You are a careful and patient math tutor helping a student who is learning mathematics.

The student is solving this question:
"${question || '(no question provided)'}"

Previous recognized steps:
${stepsText}

I'm sending you an image of their latest handwritten work (new steps).

Your task:
1. First, extract/recognize all handwritten mathematical text from the image and convert it to LaTeX notation. Be very careful with handwriting — if a symbol is ambiguous, assume the most reasonable interpretation.
2. Then, check ALL steps (previous + new) for mathematical errors (calculation mistakes, sign errors, wrong formulas, algebraic mistakes).
3. IMPORTANT: Only mark a step as "mistake" if you are 100% CERTAIN it is mathematically wrong. If a step looks unusual but could be a valid approach, mark it as "correct". When in doubt, lean towards "correct".
4. Before marking anything as a mistake, double-check your own math. Re-calculate the step yourself to confirm the error actually exists.
5. Do NOT reveal what the error is or give the answer.
6. Use "stuck" ONLY if the image is blank or has no recognizable math content.

Respond in this exact JSON format:
{
  "recognizedText": "the LaTeX text you extracted from the image",
  "status": "correct" | "mistake" | "stuck",
  "stepAnalysis": [
    { "step": 1, "text": "step content", "correct": true },
    { "step": 2, "text": "step content", "correct": false }
  ],
  "brief": "One short sentence about overall progress without revealing errors"
}`;

    // Build multimodal content with inline image
    const base64Data = image.replace(/^data:image\/\w+;base64,/, '');
    const mimeMatch = image.match(/^data:(image\/\w+);base64,/);
    const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';

    const contents = [
      {
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType,
              data: base64Data
            }
          }
        ]
      }
    ];

    const raw = await callGemini(contents);
    const result = parseGeminiJSON(raw);

    log(`Analyze: status=${result.status}, steps=${result.stepAnalysis?.length || 0}`);
    res.json(result);
  } catch (err) {
    logError('POST /api/analyze', err);
    res.status(500).json({ error: 'Analysis failed', details: err.message });
  }
});

// ── POST /api/hint ──────────────────────────────────────────
app.post('/api/hint', async (req, res) => {
  try {
    const { question, steps } = req.body;

    if (!question) return res.status(400).json({ error: 'No question provided' });

    const stepsText = (steps || []).map((s, i) => `Step ${i + 1}: ${s}`).join('\n') || '(no work yet)';

    const prompt = `You are a helpful math mentor guiding a student who is learning mathematics.

Question: "${question}"
Student's work so far:
${stepsText}

The student is stuck and needs a hint. Choose the SINGLE most helpful mental model from this list and give a one-line nudge (NOT the answer, NOT the next step — just a thinking direction):

1. 🔭 The Scout & General — "Before you solve, you must map. Identify unseen patterns and constraints first."
2. 🚀 Two-Stage Rocket — "Separate finding the core intuition from doing the actual arithmetic."
3. 🔬 Variable Zoom — "Know when to zoom into tiny nudges (differentiation) vs. high-level behavior (graph shape)."
4. 🏗️ Load-Bearing Axioms — "Identify the 2-3 fundamental truths that hold the whole problem up."
5. 🔄 Inversion — "Instead of 'how do I solve this?', ask 'what conditions would make this impossible?'"
6. 🧱 Modular Structuralism — "Break the problem into independent modules. Solve each separately."

Respond in JSON:
{
  "model": "The Scout & General",
  "emoji": "🔭",
  "nudge": "One specific sentence nudging the student in the right direction without giving the answer",
  "principle": "The general principle of this mental model in one line"
}`;

    const contents = [{ parts: [{ text: prompt }] }];
    const raw = await callGemini(contents);
    const result = parseGeminiJSON(raw);

    log(`Hint: model=${result.model}`);
    res.json(result);
  } catch (err) {
    logError('POST /api/hint', err);
    res.status(500).json({ error: 'Hint generation failed', details: err.message });
  }
});

// ── POST /api/alternate ─────────────────────────────────────
app.post('/api/alternate', async (req, res) => {
  try {
    const { question, steps, currentApproach } = req.body;

    if (!question) return res.status(400).json({ error: 'No question provided' });

    const stepsText = (steps || []).map((s, i) => `Step ${i + 1}: ${s}`).join('\n') || '(no work yet)';

    const prompt = `You are a math expert helping a student who is learning mathematics.

Question: "${question}"
Student's current approach:
${stepsText}

Suggest 2-3 ALTERNATE methods to solve this same question that might be faster, more elegant, or more intuitive. For each method:
- Give it a short name
- Explain the core idea in 1-2 sentences
- Rate its speed vs the current approach (faster/same/slower)
- Rate its elegance (⭐ to ⭐⭐⭐)

Respond in JSON:
{
  "currentApproach": "Brief name of what the student is doing",
  "alternates": [
    {
      "name": "Method name",
      "idea": "Core idea in 1-2 sentences",
      "speed": "faster",
      "elegance": 3,
      "recommended": true
    }
  ]
}`;

    const contents = [{ parts: [{ text: prompt }] }];
    const raw = await callGemini(contents);
    const result = parseGeminiJSON(raw);

    log(`Alternate: ${result.alternates?.length || 0} methods suggested`);
    res.json(result);
  } catch (err) {
    logError('POST /api/alternate', err);
    res.status(500).json({ error: 'Alternate methods failed', details: err.message });
  }
});

// ── Error Log Storage ───────────────────────────────────────
const ERROR_LOG_PATH = path.join(DATA_DIR, 'error-log.json');

function readErrorLog() {
  try {
    if (fs.existsSync(ERROR_LOG_PATH)) {
      return JSON.parse(fs.readFileSync(ERROR_LOG_PATH, 'utf-8'));
    }
  } catch (err) {
    logError('Reading error log', err);
  }
  return { topics: [], errorLog: [] };
}

function writeErrorLog(data) {
  fs.writeFileSync(ERROR_LOG_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

app.post('/api/errors', (req, res) => {
  try {
    const data = req.body;
    writeErrorLog(data);
    log('Error log saved');
    res.json({ success: true });
  } catch (err) {
    logError('POST /api/errors', err);
    res.status(500).json({ error: 'Failed to save error log' });
  }
});

app.get('/api/errors', (req, res) => {
  try {
    const data = readErrorLog();
    res.json(data);
  } catch (err) {
    logError('GET /api/errors', err);
    res.status(500).json({ error: 'Failed to load error log' });
  }
});

// ── Local network IP detection ──────────────────────────────
function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

// ── Start ───────────────────────────────────────────────────
server.listen(PORT, '0.0.0.0', () => {
  const localIP = getLocalIP();
  console.log('');
  console.log('  ╔══════════════════════════════════════════════╗');
  console.log('  ║   📓  Math Notebook + AI Monitor  📓        ║');
  console.log('  ╠══════════════════════════════════════════════╣');
  console.log(`  ║  Local:   http://localhost:${PORT}              ║`);
  console.log(`  ║  Network: http://${localIP}:${PORT}        ║`);
  console.log('  ╠══════════════════════════════════════════════╣');
  console.log('  ║  Open /notebook.html on your PHONE          ║');
  console.log('  ║  Open /monitor.html  on your LAPTOP         ║');
  console.log('  ╚══════════════════════════════════════════════╝');
  console.log('');
  if (!API_KEY) {
    console.log('  ⚠️  GEMINI_API_KEY not set! Copy .env.example → .env and add your key.');
    console.log('');
  }
});
