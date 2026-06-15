/* ═══════════════════════════════════════════════════════
   MATH MONITOR — Dashboard Logic
   ═══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  // ── State ────────────────────────────────────────────
  let sessionCode = null;
  let wsClient = null;
  let allSteps = [];          // { step: 1, text: '...', correct: true }
  let recognizedTexts = [];   // raw LaTeX strings for context
  let snapshotHistory = [];   // { id, imageData, timestamp, status }
  let currentQuestion = '';
  let isAnalyzing = false;
  let analysisDebounceTimer = null;

  // ── DOM References ───────────────────────────────────
  const dom = {
    // Top bar
    sessionCodeDisplay:  document.getElementById('session-code-display'),
    connectionStatus:    document.getElementById('connection-status'),
    statusDot:           null, // set after query
    statusLabel:         null,
    settingsBtn:         document.getElementById('settings-btn'),

    // Settings
    settingsPanel:       document.getElementById('settings-panel'),
    apiKeyInput:         document.getElementById('api-key-input'),
    toggleKeyVis:        document.getElementById('toggle-key-vis'),
    saveKeyBtn:          document.getElementById('save-key-btn'),
    keySaveStatus:       document.getElementById('key-save-status'),

    // Setup overlay
    setupOverlay:        document.getElementById('setup-overlay'),
    generatedCode:       document.getElementById('generated-code'),
    generateBtn:         document.getElementById('generate-btn'),
    setupApiKey:         document.getElementById('setup-api-key'),

    // Dashboard
    dashboard:           document.getElementById('dashboard'),

    // Question
    questionDisplay:     document.getElementById('question-display'),

    // Preview
    previewImage:        document.getElementById('preview-image'),
    noPreview:           document.getElementById('no-preview'),

    // Analysis
    statusCard:          document.getElementById('status-card'),
    statusIcon:          document.getElementById('status-icon'),
    statusText:          document.getElementById('status-text'),
    stepsContainer:      document.getElementById('steps-container'),

    // Action buttons
    hintBtn:             document.getElementById('hint-btn'),
    alternateBtn:        document.getElementById('alternate-btn'),
    errorlogBtn:         document.getElementById('errorlog-btn'),

    // Result panels
    hintResult:          document.getElementById('hint-result'),
    hintEmoji:           document.getElementById('hint-emoji'),
    hintModel:           document.getElementById('hint-model'),
    hintPrinciple:       document.getElementById('hint-principle'),
    hintNudge:           document.getElementById('hint-nudge'),

    alternateResult:     document.getElementById('alternate-result'),
    alternateCurrent:    document.getElementById('alternate-current'),
    alternateMethods:    document.getElementById('alternate-methods'),

    // History
    historyScroll:       document.getElementById('history-scroll'),

    // Toast
    toastContainer:      document.getElementById('toast-container'),
  };

  // Grab sub-elements
  dom.statusDot = dom.connectionStatus.querySelector('.status-dot');
  dom.statusLabel = dom.connectionStatus.querySelector('.status-label');


  // ═══════════════════════════════════════════════════════
  // UTILITIES
  // ═══════════════════════════════════════════════════════

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function showToast(message, type = 'info', duration = 3000) {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    dom.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('toast-exit');
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  function formatTime(date) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function generateId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }


  // ═══════════════════════════════════════════════════════
  // API KEY MANAGEMENT
  // ═══════════════════════════════════════════════════════

  function getApiKey() {
    return localStorage.getItem('gemini-api-key') || '';
  }

  function setApiKey(key) {
    localStorage.setItem('gemini-api-key', key);
  }

  function validateKeyFormat(key) {
    if (!key || key.trim().length === 0) return false;
    return key.trim().startsWith('AI');
  }

  function loadApiKey() {
    const key = getApiKey();
    if (key) {
      dom.apiKeyInput.value = key;
      dom.setupApiKey.value = key;
    }
  }

  function saveApiKeyFromInput(inputEl) {
    const key = inputEl.value.trim();
    if (!key) {
      showToast('Please enter an API key', 'error');
      return false;
    }
    if (!validateKeyFormat(key)) {
      showToast('API key should start with "AI"', 'error');
      return false;
    }
    setApiKey(key);
    // Sync both inputs
    dom.apiKeyInput.value = key;
    dom.setupApiKey.value = key;
    showToast('API key saved!', 'success');
    return true;
  }


  // ═══════════════════════════════════════════════════════
  // SETTINGS PANEL
  // ═══════════════════════════════════════════════════════

  let settingsOpen = false;

  dom.settingsBtn.addEventListener('click', () => {
    settingsOpen = !settingsOpen;
    dom.settingsPanel.classList.toggle('settings-open', settingsOpen);
  });

  dom.toggleKeyVis.addEventListener('click', () => {
    const isPassword = dom.apiKeyInput.type === 'password';
    dom.apiKeyInput.type = isPassword ? 'text' : 'password';
    dom.toggleKeyVis.textContent = isPassword ? '🙈' : '👁️';
  });

  dom.saveKeyBtn.addEventListener('click', () => {
    if (saveApiKeyFromInput(dom.apiKeyInput)) {
      dom.keySaveStatus.textContent = '✓ Saved';
      dom.keySaveStatus.classList.add('visible');
      setTimeout(() => dom.keySaveStatus.classList.remove('visible'), 2000);
    }
  });


  // ═══════════════════════════════════════════════════════
  // CONNECTION STATUS
  // ═══════════════════════════════════════════════════════

  function setConnectionStatus(state, label) {
    dom.connectionStatus.className = `status-${state}`;
    dom.statusLabel.textContent = label || state;
  }


  // ═══════════════════════════════════════════════════════
  // SESSION SETUP
  // ═══════════════════════════════════════════════════════

  function showSetup() {
    dom.setupOverlay.classList.remove('overlay-hidden');
    dom.dashboard.classList.add('dashboard-hidden');
  }

  function hideSetup() {
    dom.setupOverlay.classList.add('overlay-hidden');
    dom.dashboard.classList.remove('dashboard-hidden');
  }

  dom.generateBtn.addEventListener('click', async () => {
    // Save API key from setup if entered
    const setupKey = dom.setupApiKey.value.trim();
    if (setupKey) {
      if (!saveApiKeyFromInput(dom.setupApiKey)) return;
    }

    dom.generateBtn.disabled = true;
    dom.generateBtn.textContent = 'Generating...';

    try {
      const res = await fetch('/api/session/create');
      if (!res.ok) throw new Error(`Server error: ${res.status}`);

      const data = await res.json();
      sessionCode = data.code || data.sessionCode || data.session_code;

      if (!sessionCode) throw new Error('No session code received');

      dom.generatedCode.textContent = sessionCode;
      dom.sessionCodeDisplay.textContent = sessionCode;

      showToast(`Session code: ${sessionCode}`, 'success');

      // Connect WebSocket
      connectWebSocket(sessionCode);

    } catch (err) {
      console.error('Failed to create session:', err);
      showToast('Failed to generate code. Is the server running?', 'error');
    } finally {
      dom.generateBtn.disabled = false;
      dom.generateBtn.innerHTML = '<span class="btn-spark">✦</span> Generate Code';
    }
  });


  // ═══════════════════════════════════════════════════════
  // WEBSOCKET CONNECTION
  // ═══════════════════════════════════════════════════════

  function connectWebSocket(code) {
    if (wsClient && wsClient.readyState === WebSocket.OPEN) {
      wsClient.close();
    }

    // Determine WS URL
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${location.host}/ws?code=${encodeURIComponent(code)}&role=monitor`;

    setConnectionStatus('waiting', 'Connecting...');

    // Use the global WsClient if available, otherwise raw WebSocket
    if (typeof WsClient !== 'undefined') {
      wsClient = new WsClient('monitor');
      wsClient.on('connected', handleWsOpen);
      wsClient.on('disconnected', handleWsClose);
      wsClient.on('error', handleWsError);
      
      // Map other events to handleWsMessage format
      wsClient.on('notebook-joined', data => handleWsMessage(data));
      wsClient.on('notebook-disconnected', data => handleWsMessage(data));
      wsClient.on('canvas-image', data => handleWsMessage(data));
      wsClient.on('question-update', data => handleWsMessage(data));
      wsClient.on('joined', data => console.log('Monitor joined session', data));
      
      wsClient.connect(code);
    }
  }

  function handleWsOpen() {
    console.log('[WS] Connected');
    setConnectionStatus('connected', 'Connected');
    showToast('Connected to server', 'success');
  }

  function handleWsClose() {
    console.log('[WS] Disconnected');
    setConnectionStatus('disconnected', 'Disconnected');
    showToast('Disconnected from server', 'error');
  }

  function handleWsError(err) {
    console.error('[WS] Error:', err);
    setConnectionStatus('disconnected', 'Error');
  }

  function handleWsMessage(data) {
    console.log('[WS] Message:', data.type, data);

    switch (data.type) {
      case 'notebook-joined':
        onNotebookJoined(data);
        break;

      case 'notebook-disconnected':
        onNotebookDisconnected(data);
        break;

      case 'canvas-image':
        onCanvasImage(data);
        break;

      case 'question-update':
        onQuestionUpdate(data);
        break;

      default:
        console.log('[WS] Unknown message type:', data.type);
    }
  }


  // ═══════════════════════════════════════════════════════
  // WS MESSAGE HANDLERS
  // ═══════════════════════════════════════════════════════

  function onNotebookJoined(data) {
    hideSetup();
    setConnectionStatus('connected', 'Notebook Connected');
    showToast('📱 Student notebook connected!', 'success');
    enableActionButtons(false); // enable once we have data
  }

  function onNotebookDisconnected(data) {
    setConnectionStatus('disconnected', 'Notebook Disconnected');
    showToast('⚠️ Student notebook disconnected', 'error');
    enableActionButtons(false);
  }

  function onQuestionUpdate(data) {
    const question = data.question || data.text || '';
    currentQuestion = question;
    dom.questionDisplay.textContent = question || 'Waiting for question...';
    dom.questionDisplay.classList.toggle('empty', !question);

    // Reset analysis state for new question
    allSteps = [];
    recognizedTexts = [];
    renderSteps([]);
    updateStatus('waiting', 'Waiting for input...');
    enableActionButtons(false);
  }

  function onCanvasImage(data) {
    const imageData = data.image || data.imageData || data.data;
    if (!imageData) return;

    // Display preview
    dom.previewImage.src = imageData;
    dom.previewImage.style.display = 'block';
    dom.noPreview.style.display = 'none';

    // Add to history
    addToHistory(imageData);

    // Debounce analysis (wait 800ms after last image)
    if (analysisDebounceTimer) clearTimeout(analysisDebounceTimer);
    analysisDebounceTimer = setTimeout(() => {
      triggerAnalysis(imageData);
    }, 800);
  }


  // ═══════════════════════════════════════════════════════
  // AI ANALYSIS PIPELINE
  // ═══════════════════════════════════════════════════════

  async function triggerAnalysis(imageData) {
    if (isAnalyzing) return;
    isAnalyzing = true;

    updateStatus('analyzing', 'Analyzing...');

    try {
      const apiKey = getApiKey();
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image: imageData,
          question: currentQuestion,
          previousSteps: recognizedTexts,
          apiKey: apiKey,
        }),
      });

      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`Analysis failed (${res.status}): ${errBody}`);
      }

      const result = await res.json();
      handleAnalysisResult(result);

    } catch (err) {
      console.error('Analysis error:', err);
      updateStatus('mistake', 'Analysis failed — click to retry');
      showToast('Analysis failed: ' + err.message, 'error');

      // Allow retry by clicking status card
      dom.statusCard.style.cursor = 'pointer';
      dom.statusCard.onclick = () => {
        dom.statusCard.style.cursor = '';
        dom.statusCard.onclick = null;
        const lastSnapshot = snapshotHistory[snapshotHistory.length - 1];
        if (lastSnapshot) triggerAnalysis(lastSnapshot.imageData);
      };
    } finally {
      isAnalyzing = false;
    }
  }

  function handleAnalysisResult(result) {
    // Parse steps from result
    const steps = result.steps || [];
    const overallCorrect = result.correct !== undefined
      ? result.correct
      : steps.every(s => s.correct);

    // Update steps cache
    steps.forEach((s, i) => {
      const stepNum = allSteps.length + i + 1;
      allSteps.push({
        step: stepNum,
        text: s.text || s.latex || s.content || `Step ${stepNum}`,
        correct: s.correct !== undefined ? s.correct : true,
      });
    });

    // Update recognized texts
    if (result.recognizedText) {
      recognizedTexts.push(result.recognizedText);
    } else if (result.latex) {
      recognizedTexts.push(result.latex);
    } else {
      const texts = steps.map(s => s.text || s.latex || '').filter(Boolean);
      recognizedTexts.push(...texts);
    }

    // Update UI
    renderSteps(allSteps);

    if (overallCorrect) {
      updateStatus('correct', 'All steps correct');
    } else {
      const errorStep = allSteps.find(s => !s.correct);
      const errText = errorStep
        ? `Mistake detected at Step ${errorStep.step}`
        : 'Mistake detected in recent steps';
      updateStatus('mistake', errText);
    }

    // Enable action buttons
    enableActionButtons(true);

    // Send feedback to notebook
    sendFeedback(overallCorrect ? 'correct' : 'mistake', result);

    // Update last snapshot status
    if (snapshotHistory.length > 0) {
      snapshotHistory[snapshotHistory.length - 1].status = overallCorrect ? 'correct' : 'mistake';
      refreshHistoryStatuses();
    }
  }

  function sendFeedback(status, result) {
    if (!wsClient) return;
    try {
      wsClient.send({
        type: 'feedback',
        status: status,
        steps: allSteps,
        message: result.message || '',
      });
    } catch (e) {
      console.warn('Failed to send feedback:', e);
    }
  }


  // ═══════════════════════════════════════════════════════
  // STATUS & STEPS RENDERING
  // ═══════════════════════════════════════════════════════

  function updateStatus(status, text) {
    const card = dom.statusCard;
    const icon = dom.statusIcon;
    const label = dom.statusText;

    // Remove all status classes
    card.className = '';

    switch (status) {
      case 'correct':
        card.className = 'status-correct';
        icon.textContent = '✅';
        label.textContent = text || 'All steps correct';
        break;
      case 'mistake':
        card.className = 'status-mistake';
        icon.textContent = '❌';
        label.textContent = text || 'Mistake detected in recent steps';
        break;
      case 'analyzing':
        card.className = 'status-analyzing';
        icon.textContent = '⏳';
        label.textContent = text || 'Analyzing...';
        break;
      case 'waiting':
      default:
        card.className = 'status-waiting';
        icon.textContent = '⏳';
        label.textContent = text || 'Waiting for input...';
        break;
    }
  }

  function renderSteps(steps) {
    if (steps.length === 0) {
      dom.stepsContainer.innerHTML = '<div class="steps-empty">No steps recognized yet</div>';
      return;
    }

    dom.stepsContainer.innerHTML = steps.map((s, i) => `
      <div class="step-item ${s.correct ? 'correct' : 'error'}" style="animation-delay: ${i * 60}ms">
        <span class="step-num">Step ${s.step}</span>
        <span class="step-text">${escapeHtml(s.text)}</span>
        <span class="step-status">${s.correct ? '✅' : '❌'}</span>
      </div>
    `).join('');

    // Scroll to bottom
    dom.stepsContainer.scrollTop = dom.stepsContainer.scrollHeight;
  }


  // ═══════════════════════════════════════════════════════
  // ACTION BUTTONS
  // ═══════════════════════════════════════════════════════

  function enableActionButtons(enabled) {
    dom.hintBtn.disabled = !enabled;
    dom.alternateBtn.disabled = !enabled;
    dom.errorlogBtn.disabled = !enabled;
  }

  // ── Hint Button ──────────────────────────────────────
  dom.hintBtn.addEventListener('click', async () => {
    if (dom.hintBtn.disabled) return;

    dom.hintBtn.disabled = true;
    dom.hintBtn.classList.add('loading');
    const originalIcon = dom.hintBtn.querySelector('.btn-icon').textContent;
    dom.hintBtn.querySelector('.btn-icon').textContent = '⏳';

    try {
      const apiKey = getApiKey();
      const res = await fetch('/api/hint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: currentQuestion,
          recognizedTexts: recognizedTexts,
          steps: allSteps,
          apiKey: apiKey,
        }),
      });

      if (!res.ok) throw new Error(`Hint request failed: ${res.status}`);

      const hint = await res.json();
      showHintResult(hint);

    } catch (err) {
      console.error('Hint error:', err);
      showToast('Failed to get hint: ' + err.message, 'error');
    } finally {
      dom.hintBtn.disabled = false;
      dom.hintBtn.classList.remove('loading');
      dom.hintBtn.querySelector('.btn-icon').textContent = originalIcon;
    }
  });

  function showHintResult(hint) {
    dom.hintEmoji.textContent = hint.emoji || '💡';
    dom.hintModel.textContent = hint.model || 'Gemini';
    dom.hintPrinciple.textContent = hint.principle || '';
    dom.hintNudge.textContent = hint.nudge || hint.hint || hint.message || 'Think about the next step...';
    dom.hintResult.classList.remove('hidden');

    // Scroll into view
    dom.hintResult.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // ── Alternate Button ─────────────────────────────────
  dom.alternateBtn.addEventListener('click', async () => {
    if (dom.alternateBtn.disabled) return;

    dom.alternateBtn.disabled = true;
    dom.alternateBtn.classList.add('loading');
    const originalIcon = dom.alternateBtn.querySelector('.btn-icon').textContent;
    dom.alternateBtn.querySelector('.btn-icon').textContent = '⏳';

    try {
      const apiKey = getApiKey();
      const res = await fetch('/api/alternate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: currentQuestion,
          recognizedTexts: recognizedTexts,
          steps: allSteps,
          apiKey: apiKey,
        }),
      });

      if (!res.ok) throw new Error(`Alternate request failed: ${res.status}`);

      const data = await res.json();
      showAlternateResult(data);

    } catch (err) {
      console.error('Alternate error:', err);
      showToast('Failed to get alternates: ' + err.message, 'error');
    } finally {
      dom.alternateBtn.disabled = false;
      dom.alternateBtn.classList.remove('loading');
      dom.alternateBtn.querySelector('.btn-icon').textContent = originalIcon;
    }
  });

  function showAlternateResult(data) {
    // Current approach
    dom.alternateCurrent.textContent = data.currentApproach
      ? `Current approach: ${data.currentApproach}`
      : 'Current approach identified';

    // Methods
    const methods = data.methods || data.alternatives || [];
    dom.alternateMethods.innerHTML = methods.map(m => `
      <div class="alt-method-card ${m.recommended ? 'recommended' : ''}">
        <div class="alt-method-name">${escapeHtml(m.name || 'Method')}</div>
        <div class="alt-method-idea">${escapeHtml(m.idea || m.description || '')}</div>
        <div class="alt-method-badges">
          ${m.speed ? `<span class="badge badge-speed">⚡ ${escapeHtml(m.speed)}</span>` : ''}
          ${m.elegance ? `<span class="badge badge-elegance">${'⭐'.repeat(Math.min(m.elegance, 5))}</span>` : ''}
          ${m.recommended ? '<span class="badge badge-recommended">✓ Recommended</span>' : ''}
        </div>
      </div>
    `).join('');

    dom.alternateResult.classList.remove('hidden');
    dom.alternateResult.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // ── Error Log Button ─────────────────────────────────
  dom.errorlogBtn.addEventListener('click', async () => {
    if (dom.errorlogBtn.disabled) return;

    const question = currentQuestion || dom.questionDisplay.textContent;

    try {
      await navigator.clipboard.writeText(question);
      showToast('Question copied to clipboard!', 'success');
    } catch (err) {
      console.warn('Clipboard write failed:', err);
      showToast('Could not copy to clipboard', 'error');
    }

    // Open error log page in new tab
    window.open('/error-log.html', '_blank');
  });

  // ── Close Result Panels ──────────────────────────────
  document.querySelectorAll('.close-result').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.target;
      const panel = document.getElementById(targetId);
      if (panel) panel.classList.add('hidden');
    });
  });


  // ═══════════════════════════════════════════════════════
  // HISTORY PANEL
  // ═══════════════════════════════════════════════════════

  function addToHistory(imageData) {
    const snapshot = {
      id: generateId(),
      imageData: imageData,
      timestamp: new Date(),
      status: 'analyzing',
    };

    snapshotHistory.push(snapshot);
    renderHistoryItem(snapshot);
  }

  function renderHistoryItem(snapshot) {
    // Remove empty state if present
    const emptyEl = dom.historyScroll.querySelector('.history-empty');
    if (emptyEl) emptyEl.remove();

    const thumb = document.createElement('div');
    thumb.className = 'history-thumb';
    thumb.dataset.id = snapshot.id;
    thumb.innerHTML = `
      <img src="${snapshot.imageData}" alt="Snapshot">
      <div class="history-thumb-overlay">
        <span class="history-time">${formatTime(snapshot.timestamp)}</span>
        <span class="history-status-icon" data-snapshot-id="${snapshot.id}">⏳</span>
      </div>
    `;

    // Click to view full-size
    thumb.addEventListener('click', () => {
      dom.previewImage.src = snapshot.imageData;
      dom.previewImage.style.display = 'block';
      dom.noPreview.style.display = 'none';
    });

    dom.historyScroll.appendChild(thumb);

    // Scroll to newest
    dom.historyScroll.scrollLeft = dom.historyScroll.scrollWidth;
  }

  function refreshHistoryStatuses() {
    snapshotHistory.forEach(snap => {
      const iconEl = dom.historyScroll.querySelector(`[data-snapshot-id="${snap.id}"]`);
      if (iconEl) {
        switch (snap.status) {
          case 'correct':  iconEl.textContent = '✅'; break;
          case 'mistake':  iconEl.textContent = '❌'; break;
          case 'analyzing': iconEl.textContent = '⏳'; break;
          default: iconEl.textContent = '⏳';
        }
      }
    });
  }

  // Initialize empty history
  function initHistory() {
    dom.historyScroll.innerHTML = '<div class="history-empty">Snapshots will appear here as the student writes</div>';
  }


  // ═══════════════════════════════════════════════════════
  // KEYBOARD SHORTCUTS
  // ═══════════════════════════════════════════════════════

  document.addEventListener('keydown', (e) => {
    // Ctrl/Cmd + K → toggle settings
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      dom.settingsBtn.click();
    }

    // Escape → close result panels or settings
    if (e.key === 'Escape') {
      if (!dom.hintResult.classList.contains('hidden')) {
        dom.hintResult.classList.add('hidden');
      } else if (!dom.alternateResult.classList.contains('hidden')) {
        dom.alternateResult.classList.add('hidden');
      } else if (settingsOpen) {
        dom.settingsBtn.click();
      }
    }

    // 1, 2, 3 → action buttons (when not typing)
    if (!['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
      if (e.key === '1') dom.hintBtn.click();
      if (e.key === '2') dom.alternateBtn.click();
      if (e.key === '3') dom.errorlogBtn.click();
    }
  });


  // ═══════════════════════════════════════════════════════
  // INITIALIZATION
  // ═══════════════════════════════════════════════════════

  function init() {
    loadApiKey();
    showSetup();
    initHistory();
    updateStatus('waiting', 'Waiting for input...');
    setConnectionStatus('waiting', 'Waiting...');

    console.log(
      '%c🧠 Math Monitor%c — AI Dashboard Ready',
      'color: #60a5fa; font-weight: bold; font-size: 14px;',
      'color: #94a3b8; font-size: 12px;'
    );
  }

  // Auto-save API key when leaving setup
  dom.setupApiKey.addEventListener('change', () => {
    const key = dom.setupApiKey.value.trim();
    if (key && validateKeyFormat(key)) {
      setApiKey(key);
      dom.apiKeyInput.value = key;
    }
  });

  // Start
  init();

})();
