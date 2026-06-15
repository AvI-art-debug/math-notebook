// ─────────────────────────────────────────────────────────────
//  WsClient — Shared WebSocket helper for Notebook & Monitor
// ─────────────────────────────────────────────────────────────

class WsClient {
  /**
   * @param {'notebook'|'monitor'} role
   */
  constructor(role) {
    this.role = role;
    this.ws = null;
    this.code = null;
    this.listeners = {};
    this.reconnectAttempts = 0;
    this.maxReconnect = 5;
  }

  /**
   * Open a WebSocket connection and join the given session code.
   * @param {string} code — 4-letter session code
   */
  connect(code) {
    this.code = code;
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.ws = new WebSocket(`${protocol}//${location.host}`);

    this.ws.onopen = () => {
      this.reconnectAttempts = 0;
      this.ws.send(JSON.stringify({ type: 'join', role: this.role, code }));
      this.emit('connected');
    };

    this.ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        this.emit(data.type, data);
      } catch (e) {
        console.error('WS parse error:', e);
      }
    };

    this.ws.onclose = () => {
      this.emit('disconnected');
      if (this.reconnectAttempts < this.maxReconnect) {
        this.reconnectAttempts++;
        const delay = 2000 * this.reconnectAttempts;
        console.log(`WS reconnecting in ${delay}ms (attempt ${this.reconnectAttempts}/${this.maxReconnect})...`);
        setTimeout(() => this.connect(this.code), delay);
      }
    };

    this.ws.onerror = (err) => this.emit('error', err);
  }

  /**
   * Send a JSON message over the WebSocket.
   * The session code is automatically attached.
   * @param {object} data
   */
  send(data) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ ...data, code: this.code }));
    }
  }

  /**
   * Register an event listener.
   * Events mirror WebSocket message `type` fields, plus synthetic
   * events: 'connected', 'disconnected', 'error'.
   * @param {string} event
   * @param {function} callback
   */
  on(event, callback) {
    if (!this.listeners[event]) this.listeners[event] = [];
    this.listeners[event].push(callback);
  }

  /**
   * Remove a previously registered listener.
   * @param {string} event
   * @param {function} callback
   */
  off(event, callback) {
    if (!this.listeners[event]) return;
    this.listeners[event] = this.listeners[event].filter((cb) => cb !== callback);
  }

  /**
   * Emit an event to all registered listeners.
   * @param {string} event
   * @param {*} data
   */
  emit(event, data) {
    (this.listeners[event] || []).forEach((cb) => cb(data));
  }

  /**
   * Gracefully close the connection and stop reconnection attempts.
   */
  disconnect() {
    this.maxReconnect = 0;
    if (this.ws) this.ws.close();
  }
}
