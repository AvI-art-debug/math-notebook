/* =============================================
   UNIFIED LAPTOP MODE ENGINE
   Combines drawing, zoom box, and AI chat.
   ============================================= */

(function () {
  'use strict';

  // ─── Constants & DOM ─────────────────────────────────
  const PAPER_LINE_HEIGHT = 32;
  const PAPER_MARGIN_X = 40;
  const ZOOM_SCALE = 0.2; // 5x reduction (e.g. 160px movement -> 32px)
  
  const $paperCanvas = document.getElementById('paper-canvas');
  const $zoomCanvas = document.getElementById('zoom-canvas');
  const $paperContainer = document.getElementById('paper-container');
  const $zoomWrapper = document.getElementById('zoom-canvas-wrapper');
  
  const $questionInput = document.getElementById('question-input');
  const $chatThread = document.getElementById('chat-thread');
  const $statusBadge = document.getElementById('status-badge');
  const $hintBtn = document.getElementById('hint-btn');
  const $alternateBtn = document.getElementById('alternate-btn');
  const $errorlogBtn = document.getElementById('errorlog-btn');
  
  const paperCtx = $paperCanvas.getContext('2d');
  const zoomCtx = $zoomCanvas.getContext('2d');
  
  let currentLineIndex = 1; // Start drawing at line 1 (y = 32 to 64)
  let strokes = []; // all strokes on paper
  let zoomStrokes = []; // strokes currently in zoom window
  let currentZoomStroke = []; 
  let isDrawing = false;
  let linesSinceLastAnalysis = 0;
  let currentZoomScrollX = 0;
  
  let tool = 'pen';
  let penColor = '#1a1a2e';
  
  let autoSendTimer = null;
  const AUTO_SEND_DELAY = 3000;
  
  // ─── Setup Canvases ──────────────────────────────────
  function initCanvases() {
    const dpr = window.devicePixelRatio || 1;
    
    // Paper Canvas
    const paperW = $paperContainer.clientWidth;
    const paperH = 3200; // Tall
    $paperCanvas.style.width = paperW + 'px';
    $paperCanvas.style.height = paperH + 'px';
    $paperCanvas.width = paperW * dpr;
    $paperCanvas.height = paperH * dpr;
    paperCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawPaperBackground();
    
    // Zoom Canvas
    const zoomW = paperW / ZOOM_SCALE;
    const zoomH = $zoomWrapper.clientHeight;
    $zoomCanvas.style.width = zoomW + 'px';
    $zoomCanvas.style.height = zoomH + 'px';
    $zoomCanvas.width = zoomW * dpr;
    $zoomCanvas.height = zoomH * dpr;
    zoomCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    
    redrawPaper();
  }

  function drawPaperBackground() {
    const w = parseInt($paperCanvas.style.width);
    const h = parseInt($paperCanvas.style.height);
    
    paperCtx.clearRect(0, 0, w, h);

    // Active line highlight
    paperCtx.fillStyle = 'rgba(96, 165, 250, 0.1)';
    const activeY = currentLineIndex * PAPER_LINE_HEIGHT;
    paperCtx.fillRect(0, activeY, w, PAPER_LINE_HEIGHT);
  }

  // ─── Drawing Engine (Zoom Box) ───────────────────────
  function getPos(e) {
    const rect = $zoomCanvas.getBoundingClientRect();
    const clientX = e.clientX || (e.touches && e.touches[0].clientX);
    const clientY = e.clientY || (e.touches && e.touches[0].clientY);
    
    // Calculate scaling ratios in case CSS layout forcefully squeezed the canvas
    // zoomW and zoomH are the logical CSS pixel dimensions we requested.
    const logicalWidth = parseFloat($zoomCanvas.style.width);
    const logicalHeight = parseFloat($zoomCanvas.style.height);
    
    const scaleX = logicalWidth / rect.width;
    const scaleY = logicalHeight / rect.height;

    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY
    };
  }

  function startDrawing(e) {
    e.preventDefault();
    isDrawing = true;
    const pos = getPos(e);
    currentZoomStroke = [pos];
    
    zoomCtx.beginPath();
    zoomCtx.moveTo(pos.x, pos.y);
    zoomCtx.lineWidth = tool === 'eraser' ? 20 : 3;
    zoomCtx.lineCap = 'round';
    zoomCtx.lineJoin = 'round';
    if (tool === 'eraser') {
      zoomCtx.globalCompositeOperation = 'destination-out';
      zoomCtx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      zoomCtx.globalCompositeOperation = 'source-over';
      zoomCtx.strokeStyle = penColor;
    }
    
    clearTimeout(autoSendTimer);
  }

  function draw(e) {
    if (!isDrawing) return;
    e.preventDefault();
    const pos = getPos(e);
    currentZoomStroke.push(pos);
    
    zoomCtx.lineTo(pos.x, pos.y);
    zoomCtx.stroke();
    
    // Live preview on paper
    renderStrokeToPaper(currentZoomStroke, true);
  }

  function stopDrawing() {
    if (!isDrawing) return;
    isDrawing = false;
    
    if (currentZoomStroke.length > 1) {
      // Save permanently to strokes array with mapped coordinates
      const mappedStroke = currentZoomStroke.map(p => mapToPaper(p));
      strokes.push({
        points: mappedStroke,
        tool: tool,
        color: tool === 'eraser' ? 'rgba(0,0,0,1)' : penColor,
        width: tool === 'eraser' ? 20 * ZOOM_SCALE : 3 * ZOOM_SCALE
      });
      
      zoomStrokes.push({
        points: currentZoomStroke,
        tool: tool,
        color: tool === 'eraser' ? 'rgba(0,0,0,1)' : penColor,
        width: tool === 'eraser' ? 20 : 3
      });
      
      redrawPaper();
    }
  }

  // ─── Mapping Zoom Box -> Paper ───────────────────────
  // We want the zoom box's middle vertically to map to the middle of the active line.
  // We want the left edge to map to slightly right of the margin.
  function mapToPaper(p) {
    const zoomW = $zoomCanvas.clientWidth;
    const zoomH = $zoomCanvas.clientHeight;
    
    // Active line bounds on paper
    const activeYTop = currentLineIndex * PAPER_LINE_HEIGHT;
    
    // Center of zoom box -> center of line
    const yOffset = p.y - (zoomH / 2);
    const scaledY = activeYTop + (PAPER_LINE_HEIGHT / 2) + (yOffset * ZOOM_SCALE);
    
    // X mapping
    const scaledX = PAPER_MARGIN_X + 10 + (p.x * ZOOM_SCALE);
    
    return { x: scaledX, y: scaledY };
  }

  function renderStrokeToPaper(zoomStroke, isPreview = false) {
    if (!isPreview) redrawPaper(); // clean before preview
    if (isPreview) {
      const mapped = zoomStroke.map(mapToPaper);
      paperCtx.beginPath();
      paperCtx.lineWidth = tool === 'eraser' ? 20 * ZOOM_SCALE : 3 * ZOOM_SCALE;
      paperCtx.lineCap = 'round';
      paperCtx.lineJoin = 'round';
      
      if (tool === 'eraser') {
        paperCtx.globalCompositeOperation = 'destination-out';
        paperCtx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        paperCtx.globalCompositeOperation = 'source-over';
        paperCtx.strokeStyle = penColor;
      }
      
      if (mapped.length > 0) {
        paperCtx.moveTo(mapped[0].x, mapped[0].y);
        for (let i = 1; i < mapped.length; i++) {
          paperCtx.lineTo(mapped[i].x, mapped[i].y);
        }
        paperCtx.stroke();
      }
      paperCtx.globalCompositeOperation = 'source-over';
    }
  }

  function redrawPaper() {
    drawPaperBackground();
    for (const stroke of strokes) {
      paperCtx.beginPath();
      paperCtx.lineWidth = stroke.width;
      paperCtx.lineCap = 'round';
      paperCtx.lineJoin = 'round';
      
      if (stroke.tool === 'eraser') {
        paperCtx.globalCompositeOperation = 'destination-out';
        paperCtx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        paperCtx.globalCompositeOperation = 'source-over';
        paperCtx.strokeStyle = stroke.color;
      }
      
      const pts = stroke.points;
      if (pts.length > 0) {
        paperCtx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          paperCtx.lineTo(pts[i].x, pts[i].y);
        }
        paperCtx.stroke();
      }
    }
    paperCtx.globalCompositeOperation = 'source-over';
  }

  function redrawZoomBox() {
    const w = parseInt($zoomCanvas.style.width);
    const h = parseInt($zoomCanvas.style.height);
    zoomCtx.clearRect(0, 0, w, h);
    
    for (const stroke of zoomStrokes) {
      zoomCtx.beginPath();
      zoomCtx.lineWidth = stroke.width;
      zoomCtx.lineCap = 'round';
      zoomCtx.lineJoin = 'round';
      
      if (stroke.tool === 'eraser') {
        zoomCtx.globalCompositeOperation = 'destination-out';
        zoomCtx.strokeStyle = 'rgba(0,0,0,1)';
      } else {
        zoomCtx.globalCompositeOperation = 'source-over';
        zoomCtx.strokeStyle = stroke.color;
      }
      
      const pts = stroke.points;
      if (pts.length > 0) {
        zoomCtx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          zoomCtx.lineTo(pts[i].x, pts[i].y);
        }
        zoomCtx.stroke();
      }
    }
    zoomCtx.globalCompositeOperation = 'source-over';
  }

  // ─── Line Navigation ─────────────────────────────────
  function nextLine() {
    currentLineIndex++;
    linesSinceLastAnalysis++;
    redrawPaper();
    resetZoomBox();
    
    // Scroll paper down to keep active line in view
    const activeY = currentLineIndex * PAPER_LINE_HEIGHT;
    const viewCenter = $paperContainer.clientHeight / 2;
    if (activeY > viewCenter) {
      $paperContainer.scrollTo({
        top: activeY - viewCenter,
        behavior: 'smooth'
      });
    }
    
    // Auto-analyze every 3 lines
    if (linesSinceLastAnalysis >= 3) {
      linesSinceLastAnalysis = 0;
      analyzeCanvas();
    }
  }

  window.addEventListener('keydown', (e) => {
    // If typing in input, ignore
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    
    if (e.key === 'Control' || e.key === 'Enter') {
      nextLine();
    }
  });

  // ─── Tools ───────────────────────────────────────────
  document.getElementById('pen-tool').addEventListener('click', function() {
    tool = 'pen';
    document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
    this.classList.add('active');
  });

  document.getElementById('eraser-tool').addEventListener('click', function() {
    tool = 'eraser';
    document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
    this.classList.add('active');
  });

  document.querySelectorAll('.color-btn').forEach(btn => {
    btn.addEventListener('click', function() {
      document.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
      this.classList.add('active');
      penColor = this.dataset.color;
      document.getElementById('pen-tool').click();
    });
  });

  document.getElementById('undo-btn').addEventListener('click', () => {
    if (strokes.length > 0) {
      strokes.pop();
    }
    if (zoomStrokes.length > 0) {
      zoomStrokes.pop();
    }
    redrawPaper();
    redrawZoomBox();
  });

  document.getElementById('clear-btn').addEventListener('click', () => {
    resetZoomBox();
  });

  // ─── AI Integration ──────────────────────────────────
  let previousSteps = [];

  function addChatMessage(text, type = 'system') {
    const msg = document.createElement('div');
    msg.className = `chat-message ${type}`;
    msg.textContent = text;
    $chatThread.appendChild(msg);
    $chatThread.scrollTo(0, $chatThread.scrollHeight);
  }

  function updateStatus(status) {
    $statusBadge.className = '';
    if (status === 'analyzing') {
      $statusBadge.classList.add('status-analyzing');
      $statusBadge.innerHTML = '⏳ Analyzing...';
    } else if (status === 'correct') {
      $statusBadge.classList.add('status-correct');
      $statusBadge.innerHTML = '✅ Looking Good';
    } else if (status === 'mistake') {
      $statusBadge.classList.add('status-mistake');
      $statusBadge.innerHTML = '❌ Mistake Detected';
    } else {
      $statusBadge.classList.add('status-waiting');
      $statusBadge.innerHTML = '⏳ Waiting';
    }
  }

  async function analyzeCanvas() {
    if (strokes.length === 0) return;
    updateStatus('analyzing');
    
    const image = $paperCanvas.toDataURL('image/png');
    const question = $questionInput.value.trim();

    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image, question, previousSteps })
      });
      
      const data = await res.json();
      updateStatus(data.status);
      
      if (data.status === 'mistake') {
        addChatMessage("⚠️ Wait! Check your signs or calculations in the last step.", "mistake");
      } else if (data.status === 'correct' && data.recognizedText) {
        addChatMessage(data.recognizedText, "correct");
        if (!previousSteps.includes(data.recognizedText)) {
          previousSteps.push(data.recognizedText);
        }
      }
    } catch (err) {
      console.error(err);
      updateStatus('waiting');
    }
  }

  $hintBtn.addEventListener('click', async () => {
    addChatMessage("Asking for a hint...", "system");
    $hintBtn.disabled = true;
    try {
      const res = await fetch('/api/hint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: $questionInput.value,
          steps: previousSteps
        })
      });
      const data = await res.json();
      addChatMessage(`${data.emoji} [${data.model}] ${data.nudge}`, "hint-msg");
    } catch (err) {
      addChatMessage("Failed to get hint.", "mistake");
    } finally {
      $hintBtn.disabled = false;
    }
  });

  $alternateBtn.addEventListener('click', async () => {
    addChatMessage("Looking for alternate approaches...", "system");
    $alternateBtn.disabled = true;
    try {
      const res = await fetch('/api/alternate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: $questionInput.value,
          steps: previousSteps
        })
      });
      const data = await res.json();
      if (data.alternates && data.alternates.length > 0) {
        addChatMessage(`Alternate: ${data.alternates[0].name} — ${data.alternates[0].idea}`, "hint-msg");
      }
    } catch (err) {
      addChatMessage("Failed to get alternates.", "mistake");
    } finally {
      $alternateBtn.disabled = false;
    }
  });

  document.getElementById('analyze-btn').addEventListener('click', () => {
    linesSinceLastAnalysis = 0;
    analyzeCanvas();
  });

  // ─── Reset Zoom Box (MISSING FUNCTION - was causing silent crash) ──
  function resetZoomBox() {
    zoomStrokes = [];
    currentZoomScrollX = 0;
    $zoomCanvas.style.left = '0px';
    const w = parseInt($zoomCanvas.style.width);
    const h = parseInt($zoomCanvas.style.height);
    zoomCtx.clearRect(0, 0, w, h);
  }

  // ─── Scrolling Logic ────────────────────────────────
  // Uses direct canvas positioning (position:absolute + left) — works
  // regardless of any CSS overflow:hidden on the wrapper.
  const $scrollLeftBtn = document.getElementById('scroll-left-btn');
  const $scrollRightBtn = document.getElementById('scroll-right-btn');

  // Make sure canvas is absolutely positioned inside the wrapper
  $zoomCanvas.style.position = 'absolute';
  $zoomCanvas.style.top = '0';
  $zoomCanvas.style.left = '0';

  $scrollLeftBtn.addEventListener('click', () => {
    currentZoomScrollX = Math.max(0, currentZoomScrollX - 600);
    $zoomCanvas.style.left = `-${currentZoomScrollX}px`;
  });

  $scrollRightBtn.addEventListener('click', () => {
    const canvasW = parseFloat($zoomCanvas.style.width) || 3000;
    const maxScroll = Math.max(0, canvasW - $zoomWrapper.clientWidth);
    currentZoomScrollX = Math.min(maxScroll, currentZoomScrollX + 600);
    $zoomCanvas.style.left = `-${currentZoomScrollX}px`;
  });

  // Keyboard support for arrow keys
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      currentZoomScrollX = Math.max(0, currentZoomScrollX - 600);
      $zoomCanvas.style.left = `-${currentZoomScrollX}px`;
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const canvasW = parseFloat($zoomCanvas.style.width) || 3000;
      const maxScroll = Math.max(0, canvasW - $zoomWrapper.clientWidth);
      currentZoomScrollX = Math.min(maxScroll, currentZoomScrollX + 600);
      $zoomCanvas.style.left = `-${currentZoomScrollX}px`;
    }
  });

  // ─── Settings API Key ────────────────────────────────
  const $settingsBtn = document.getElementById('settings-btn');
  const $settingsOverlay = document.getElementById('settings-overlay');
  const $closeSettingsBtn = document.getElementById('close-settings-btn');
  const $saveSettingsBtn = document.getElementById('save-settings-btn');
  const $apiKeyInput = document.getElementById('api-key-input');

  $settingsBtn.addEventListener('click', () => {
    $apiKeyInput.value = localStorage.getItem('gemini_api_key') || '';
    $settingsOverlay.classList.remove('hidden');
  });

  $closeSettingsBtn.addEventListener('click', () => {
    $settingsOverlay.classList.add('hidden');
  });

  $saveSettingsBtn.addEventListener('click', () => {
    const key = $apiKeyInput.value.trim();
    if (key) localStorage.setItem('gemini_api_key', key);
    $settingsOverlay.classList.add('hidden');
    addChatMessage("API Key saved to localStorage (not server config, requires backend logic if using fetch). For now, make sure .env is set.", "system");
  });

  // ─── Event Listeners ─────────────────────────────────
  $zoomCanvas.addEventListener('mousedown', startDrawing);
  $zoomCanvas.addEventListener('mousemove', draw);
  window.addEventListener('mouseup', stopDrawing);
  
  $zoomCanvas.addEventListener('touchstart', startDrawing, {passive: false});
  $zoomCanvas.addEventListener('touchmove', draw, {passive: false});
  window.addEventListener('touchend', stopDrawing);

  window.addEventListener('resize', initCanvases);
  initCanvases();

})();