/* =============================================
   MATH NOTEBOOK — Drawing Engine & Sync
   Complete phone-side drawing + WebSocket logic
   ============================================= */

(function () {
  'use strict';

  // ─── Constants ───────────────────────────────────────
  const LINE_HEIGHT = 32;       // Matches CSS ruled-line spacing
  const LINES_PER_SEND = 3;    // Auto-send after this many lines
  const PAUSE_TIMEOUT = 2500;  // ms – send on pause
  const CANVAS_HEIGHT = 3200;  // Tall canvas for scrolling
  const PAPER_BG = '#faf8f0';
  const RULED_COLOR = '#c5d5e4';
  const MARGIN_COLOR = '#e85d5d';
  const MARGIN_X = 40;
  const SENT_FLASH_DURATION = 1200;

  // ─── DOM Elements ────────────────────────────────────
  const $canvas = document.getElementById('drawing-canvas');
  const $container = document.getElementById('canvas-container');
  const $statusBar = document.getElementById('status-bar');
  const $sessionCode = document.getElementById('session-code');
  const $lineCounter = document.getElementById('line-counter');
  const $lineBars = document.querySelectorAll('.line-bar');
  const $lineLabel = document.getElementById('line-label');
  const $connectionDot = document.getElementById('connection-dot');
  const $feedbackDot = document.getElementById('feedback-dot');
  const $questionBox = document.getElementById('question-box');
  const $questionInput = document.getElementById('question-input');
  const $joinOverlay = document.getElementById('join-overlay');
  const $codeInput = document.getElementById('code-input');
  const $joinBtn = document.getElementById('join-btn');
  const $joinError = document.getElementById('join-error');
  const $toolbar = document.getElementById('toolbar');
  const $penTool = document.getElementById('pen-tool');
  const $eraserTool = document.getElementById('eraser-tool');
  const $thicknessSlider = document.getElementById('thickness-slider');
  const $colorBtns = document.querySelectorAll('.color-btn');
  const $undoBtn = document.getElementById('undo-btn');
  const $clearBtn = document.getElementById('clear-btn');
  const $newPageBtn = document.getElementById('new-page-btn');
  const $analyzeBtn = document.getElementById('analyze-btn');
  const $sentFlash = document.getElementById('sent-flash');

  const ctx = $canvas.getContext('2d');

  // ─── Drawing State ───────────────────────────────────
  let isDrawing = false;
  let currentStroke = [];
  let strokes = [];
  let currentBatch = [];
  let tool = 'pen';
  let penColor = '#1a1a2e';
  let penWidth = 2;
  let palmRejection = true;

  // ─── Smart Send State ────────────────────────────────
  let batchMinY = Infinity;
  let batchMaxY = -Infinity;
  let pauseTimer = null;
  let lineCount = 0;

  // ─── WebSocket / Session State ───────────────────────
  let wsClient = null;
  let sessionCode = null;
  let isConnected = false;

  // ─── Canvas Setup ────────────────────────────────────

  function initCanvas() {
    const containerWidth = $container.clientWidth;
    const dpr = window.devicePixelRatio || 1;

    $canvas.style.width = containerWidth + 'px';
    $canvas.style.height = CANVAS_HEIGHT + 'px';

    $canvas.width = containerWidth * dpr;
    $canvas.height = CANVAS_HEIGHT * dpr;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    drawRuledLines();
    redrawStrokes();
  }

  function drawRuledLines() {
    const w = parseInt($canvas.style.width);
    const h = parseInt($canvas.style.height);

    // Ruled horizontal lines
    ctx.strokeStyle = RULED_COLOR;
    ctx.lineWidth = 0.5;
    for (let y = LINE_HEIGHT; y < h; y += LINE_HEIGHT) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Margin vertical line
    ctx.strokeStyle = MARGIN_COLOR;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.moveTo(MARGIN_X, 0);
    ctx.lineTo(MARGIN_X, h);
    ctx.stroke();
    ctx.globalAlpha = 1.0;
  }

  function clearCanvas() {
    const w = parseInt($canvas.style.width);
    const h = parseInt($canvas.style.height);
    ctx.clearRect(0, 0, w, h);
  }

  function redrawCanvas() {
    clearCanvas();
    drawRuledLines();
    redrawStrokes();
  }

  function redrawStrokes() {
    strokes.forEach(function (stroke) {
      if (stroke.points.length === 0) return;

      ctx.beginPath();
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      stroke.points.forEach(function (p, i) {
        if (i === 0) {
          ctx.moveTo(p.x, p.y);
        } else if (i >= 2) {
          var prev = stroke.points[i - 1];
          ctx.quadraticCurveTo(prev.x, prev.y, (prev.x + p.x) / 2, (prev.y + p.y) / 2);
        } else {
          ctx.lineTo(p.x, p.y);
        }
      });
      ctx.stroke();
    });
  }

  // ─── Drawing Engine (Pointer Events) ─────────────────

  function getCanvasPoint(e) {
    const rect = $canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  }

  function startDraw(e) {
    // Palm rejection: ignore non-primary touches
    if (palmRejection && e.pointerType === 'touch' && !e.isPrimary) return;

    // Prevent default to stop scrolling while drawing
    e.preventDefault();
    isDrawing = true;
    document.body.classList.add('drawing');

    const point = getCanvasPoint(e);
    point.pressure = e.pressure || 0.5;
    currentStroke = [point];

    ctx.beginPath();
    ctx.strokeStyle = tool === 'eraser' ? PAPER_BG : penColor;
    ctx.lineWidth = tool === 'eraser' ? 20 : penWidth * (0.5 + point.pressure);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.moveTo(point.x, point.y);

    // Draw a dot for single taps
    ctx.fillStyle = tool === 'eraser' ? PAPER_BG : penColor;
    ctx.beginPath();
    ctx.arc(point.x, point.y, (tool === 'eraser' ? 10 : penWidth * (0.5 + point.pressure) / 2), 0, Math.PI * 2);
    ctx.fill();

    // Restart path for strokes
    ctx.beginPath();
    ctx.moveTo(point.x, point.y);
  }

  function draw(e) {
    if (!isDrawing) return;
    if (palmRejection && e.pointerType === 'touch' && !e.isPrimary) return;

    e.preventDefault();

    const point = getCanvasPoint(e);
    point.pressure = e.pressure || 0.5;
    currentStroke.push(point);

    // Pressure-sensitive width
    const width = tool === 'eraser' ? 20 : penWidth * (0.5 + point.pressure);

    ctx.strokeStyle = tool === 'eraser' ? PAPER_BG : penColor;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Smooth line with quadratic bezier
    if (currentStroke.length >= 3) {
      var prev = currentStroke[currentStroke.length - 3];
      var mid = currentStroke[currentStroke.length - 2];
      var curr = point;

      ctx.quadraticCurveTo(mid.x, mid.y, (mid.x + curr.x) / 2, (mid.y + curr.y) / 2);
    } else {
      ctx.lineTo(point.x, point.y);
    }

    ctx.stroke();
  }

  function endDraw(e) {
    if (!isDrawing) return;
    isDrawing = false;
    document.body.classList.remove('drawing');

    if (currentStroke.length > 0) {
      var strokeData = {
        points: currentStroke.slice(),
        color: tool === 'eraser' ? PAPER_BG : penColor,
        width: penWidth,
        tool: tool
      };
      strokes.push(strokeData);
      currentBatch.push(strokeData);
      currentStroke = [];

      checkSmartSend();
      resetPauseTimer();
    }
  }

  // Attach pointer events
  $canvas.addEventListener('pointerdown', startDraw, { passive: false });
  $canvas.addEventListener('pointermove', draw, { passive: false });
  $canvas.addEventListener('pointerup', endDraw);
  $canvas.addEventListener('pointerleave', endDraw);
  $canvas.addEventListener('pointercancel', endDraw);

  // Prevent context menu on long press
  $canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // ─── Smart Send Logic ────────────────────────────────

  function checkSmartSend() {
    // Track vertical span of current batch
    currentBatch.forEach(function (stroke) {
      stroke.points.forEach(function (p) {
        batchMinY = Math.min(batchMinY, p.y);
        batchMaxY = Math.max(batchMaxY, p.y);
      });
    });

    var verticalSpan = batchMaxY - batchMinY;
    var linesWritten = Math.min(3, Math.floor(verticalSpan / LINE_HEIGHT) + 1);
    updateLineCounter(linesWritten);

    if (verticalSpan >= LINE_HEIGHT * LINES_PER_SEND) {
      triggerSend();
    }
  }

  function resetPauseTimer() {
    // Disabled: We now only send on Analyze button click or 3 lines written
  }

  function triggerSend() {
    clearTimeout(pauseTimer);

    // Capture the canvas as an image
    var image = $canvas.toDataURL('image/png');
    var question = $questionInput.value.trim();

    // Send via WebSocket
    if (wsClient && isConnected) {
      wsSend({
        type: 'canvas-image',
        image: image,
        question: question,
        timestamp: Date.now()
      });
    }

    // Reset batch tracking
    currentBatch = [];
    batchMinY = Infinity;
    batchMaxY = -Infinity;
    updateLineCounter(0);
    showSentFlash();
  }

  // ─── Line Counter UI ────────────────────────────────

  function updateLineCounter(count) {
    lineCount = count;
    $lineBars.forEach(function (bar, i) {
      bar.classList.remove('filled', 'complete');
      if (i < count) {
        bar.classList.add(count >= 3 ? 'complete' : 'filled');
      }
    });

    $lineLabel.textContent = count >= 3 ? '✓' : count;
    $lineLabel.classList.toggle('complete', count >= 3);
  }

  // ─── Sent Flash ──────────────────────────────────────

  function showSentFlash() {
    $sentFlash.classList.add('show');
    setTimeout(function () {
      $sentFlash.classList.remove('show');
    }, SENT_FLASH_DURATION);
  }

  // ─── Question Box ────────────────────────────────────

  function autoExpandTextarea() {
    $questionInput.style.height = 'auto';
    var scrollHeight = $questionInput.scrollHeight;
    var maxHeight = 72; // 3 rows approx
    $questionInput.style.height = Math.min(scrollHeight, maxHeight) + 'px';

    // Update canvas container top offset
    var qHeight = $questionBox.offsetHeight;
    var statusH = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--status-height'));
    $container.style.top = (statusH + qHeight) + 'px';
  }

  let questionDebounce = null;
  $questionInput.addEventListener('input', function () {
    autoExpandTextarea();

    // Debounced send of question text
    clearTimeout(questionDebounce);
    questionDebounce = setTimeout(function () {
      if (wsClient && isConnected) {
        wsSend({
          type: 'question-update',
          question: $questionInput.value.trim()
        });
      }
    }, 500);
  });

  // ─── Toolbar Actions ─────────────────────────────────

  // Pen / Eraser toggle
  $penTool.addEventListener('click', function () {
    tool = 'pen';
    $penTool.classList.add('active');
    $eraserTool.classList.remove('active');
    $canvas.classList.remove('eraser-cursor');
  });

  $eraserTool.addEventListener('click', function () {
    tool = 'eraser';
    $eraserTool.classList.add('active');
    $penTool.classList.remove('active');
    $canvas.classList.add('eraser-cursor');
  });

  // Thickness slider
  $thicknessSlider.addEventListener('input', function () {
    penWidth = parseInt(this.value);
  });

  // Color picker
  $colorBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      $colorBtns.forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      penColor = btn.dataset.color;

      // Switch to pen when picking color
      tool = 'pen';
      $penTool.classList.add('active');
      $eraserTool.classList.remove('active');
      $canvas.classList.remove('eraser-cursor');
    });
  });

  // Undo
  $undoBtn.addEventListener('click', function () {
    if (strokes.length === 0) return;

    strokes.pop();

    // Also remove from currentBatch if it was there
    if (currentBatch.length > 0) {
      currentBatch.pop();
    }

    redrawCanvas();

    // Haptic feedback if available
    if (navigator.vibrate) navigator.vibrate(15);
  });

  // Clear
  $clearBtn.addEventListener('click', function () {
    if (strokes.length === 0) return;

    // Confirm before clearing
    if (strokes.length > 5) {
      var confirmed = confirm('Clear all your work?');
      if (!confirmed) return;
    }

    strokes = [];
    currentBatch = [];
    batchMinY = Infinity;
    batchMaxY = -Infinity;
    clearTimeout(pauseTimer);
    updateLineCounter(0);
    redrawCanvas();

    if (navigator.vibrate) navigator.vibrate([15, 50, 15]);
  });

  // Analyze
  if ($analyzeBtn) {
    $analyzeBtn.addEventListener('click', function () {
      if (currentBatch.length > 0) {
        triggerSend();
      }
    });
  }

  // New Page
  $newPageBtn.addEventListener('click', function () {
    // Calculate next page start position
    var currentScroll = $container.scrollTop;
    var canvasH = parseInt($canvas.style.height);
    var viewportH = $container.clientHeight;

    // Snap to next "page" (viewport-sized chunk)
    var nextPageY = Math.ceil((currentScroll + viewportH) / viewportH) * viewportH;

    // Extend canvas if needed
    if (nextPageY + viewportH > canvasH) {
      var newHeight = nextPageY + viewportH + 800;
      var dpr = window.devicePixelRatio || 1;

      $canvas.style.height = newHeight + 'px';
      $canvas.height = newHeight * dpr;
      $canvas.width = parseInt($canvas.style.width) * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redrawCanvas();
    }

    // Add visual divider
    addPageDivider(nextPageY);

    // Smooth scroll to new page
    $container.scrollTo({
      top: nextPageY,
      behavior: 'smooth'
    });

    // Reset batch for the new page
    currentBatch = [];
    batchMinY = Infinity;
    batchMaxY = -Infinity;
    updateLineCounter(0);
    clearTimeout(pauseTimer);

    if (navigator.vibrate) navigator.vibrate(25);
  });

  function addPageDivider(y) {
    var divider = document.createElement('div');
    divider.className = 'page-divider';
    divider.style.top = y + 'px';
    $container.appendChild(divider);

    // Also draw it on canvas
    var w = parseInt($canvas.style.width);
    ctx.save();
    ctx.strokeStyle = MARGIN_COLOR;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.4;
    ctx.setLineDash([8, 4]);
    ctx.beginPath();
    ctx.moveTo(w * 0.1, y);
    ctx.lineTo(w * 0.9, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1.0;
    ctx.restore();
  }

  // ─── Feedback Dot ────────────────────────────────────

  function setFeedback(status) {
    $feedbackDot.classList.remove('correct', 'mistake', 'analyzing');
    if (status === 'correct') {
      $feedbackDot.classList.add('correct');
    } else if (status === 'mistake') {
      $feedbackDot.classList.add('mistake');
    } else if (status === 'analyzing') {
      $feedbackDot.classList.add('analyzing');
    }
  }

  // ─── Connection Dot ──────────────────────────────────

  function setConnectionStatus(status) {
    $connectionDot.classList.remove('connected', 'connecting');
    if (status === 'connected') {
      $connectionDot.classList.add('connected');
      isConnected = true;
    } else if (status === 'connecting') {
      $connectionDot.classList.add('connecting');
      isConnected = false;
    } else {
      isConnected = false;
    }
  }

  // ─── WebSocket ───────────────────────────────────────

  function wsSend(data) {
    if (wsClient && wsClient.readyState === WebSocket.OPEN) {
      data.code = sessionCode; // Attach session code to every message
      wsClient.send(JSON.stringify(data));
    }
  }

  function connectWebSocket(code) {
    var protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    var wsUrl = protocol + '//' + location.host + '?session=' + code + '&role=notebook';

    setConnectionStatus('connecting');

    wsClient = new WebSocket(wsUrl);

    wsClient.addEventListener('open', function () {
      setConnectionStatus('connected');
      sessionCode = code;
      $sessionCode.textContent = code.toUpperCase();

      // Identify ourselves
      wsSend({
        type: 'join',
        role: 'notebook',
        code: code
      });
    });

    wsClient.addEventListener('message', function (event) {
      try {
        var msg = JSON.parse(event.data);
        handleWSMessage(msg);
      } catch (err) {
        console.warn('WS message parse error:', err);
      }
    });

    wsClient.addEventListener('close', function () {
      setConnectionStatus('disconnected');

      // Auto-reconnect after 3 seconds
      setTimeout(function () {
        if (sessionCode) {
          connectWebSocket(sessionCode);
        }
      }, 3000);
    });

    wsClient.addEventListener('error', function (err) {
      console.error('WebSocket error:', err);
      setConnectionStatus('disconnected');
    });
  }

  function handleWSMessage(msg) {
    switch (msg.type) {
      case 'feedback':
        setFeedback(msg.status);
        // Optional haptic on mistake
        if (msg.status === 'mistake' && navigator.vibrate) {
          navigator.vibrate([100, 50, 100]);
        }
        break;

      case 'session-joined':
        // Server confirmed join
        setConnectionStatus('connected');
        break;

      case 'monitor-connected':
        // Monitor came online
        setFeedback('correct');
        setTimeout(function () { setFeedback(''); }, 2000);
        break;

      case 'error':
        console.error('Server error:', msg.message);
        break;

      default:
        break;
    }
  }

  // ─── Session Join ────────────────────────────────────

  function showJoinError(msg) {
    $joinError.textContent = msg;
    $joinError.style.opacity = '1';
    setTimeout(function () {
      $joinError.style.opacity = '0';
    }, 4000);
  }

  $codeInput.addEventListener('input', function () {
    this.value = this.value.toUpperCase().replace(/[^A-Z]/g, '');
    if (this.value.length === 4) {
      $joinBtn.focus();
    }
  });

  // Allow Enter key to submit
  $codeInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      $joinBtn.click();
    }
  });

  $joinBtn.addEventListener('click', function () {
    var code = $codeInput.value.trim().toUpperCase();

    if (code.length !== 4) {
      showJoinError('Please enter a 4-letter code');
      return;
    }

    $joinBtn.disabled = true;
    $joinBtn.textContent = 'Connecting…';

    // Validate session code
    validateSession(code)
      .then(function (valid) {
        if (valid) {
          // Connect WebSocket and hide overlay
          connectWebSocket(code);
          $joinOverlay.classList.add('hidden');

          // Initialize canvas after overlay is hidden
          setTimeout(function () {
            initCanvas();
            autoExpandTextarea();
          }, 100);
        } else {
          showJoinError('Invalid session code. Try again.');
          $joinBtn.disabled = false;
          $joinBtn.textContent = 'Connect';
        }
      })
      .catch(function (err) {
        // If server isn't running, connect anyway for dev/demo
        console.warn('Validation request failed, connecting anyway:', err.message);
        connectWebSocket(code);
        $joinOverlay.classList.add('hidden');

        setTimeout(function () {
          initCanvas();
          autoExpandTextarea();
        }, 100);

        $joinBtn.disabled = false;
        $joinBtn.textContent = 'Connect';
      });
  });

  function validateSession(code) {
    return fetch('/api/session/' + code + '/validate')
      .then(function (res) {
        if (!res.ok) return false;
        return res.json().then(function (data) {
          return data.valid === true;
        });
      });
  }

  // ─── Window Resize ───────────────────────────────────

  let resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (!$joinOverlay.classList.contains('hidden')) return;
      initCanvas();
    }, 200);
  });

  // Prevent pinch-zoom on iOS
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
  document.addEventListener('gesturechange', function (e) { e.preventDefault(); });
  document.addEventListener('gestureend', function (e) { e.preventDefault(); });

  // Prevent double-tap zoom
  let lastTouchEnd = 0;
  document.addEventListener('touchend', function (e) {
    var now = Date.now();
    if (now - lastTouchEnd <= 300) {
      e.preventDefault();
    }
    lastTouchEnd = now;
  }, false);

  // ─── Init ────────────────────────────────────────────

  // Focus the code input on load
  setTimeout(function () {
    $codeInput.focus();
  }, 600);

})();
