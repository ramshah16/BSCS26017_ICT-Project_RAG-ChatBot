(() => {
  "use strict";

  const THEME_STORAGE_KEY = "synapse_theme";
  const CHAT_ENDPOINT = "/chat";

  // DOM Elements
  const rootEl = document.documentElement;
  const sidebarEl = document.getElementById("sidebar");
  const sidebarBackdropEl = document.getElementById("sidebar-backdrop");
  const openSidebarBtn = document.getElementById("open-sidebar-btn");
  const closeSidebarBtn = document.getElementById("close-sidebar-btn");

  const newChatBtn = document.getElementById("new-chat-btn");
  const clearChatBtn = document.getElementById("clear-chat-btn");
  const themeToggleBtn = document.getElementById("theme-toggle-btn");
  const copySessionBtn = document.getElementById("copy-session-btn");

  const sessionListEl = document.getElementById("session-list");
  const sessionIdDisplayEl = document.getElementById("session-id-display");
  const statusIndicatorEl = document.getElementById("status-indicator");
  const statusLabelEl = document.getElementById("status-label");

  const chatTitleEl = document.getElementById("chat-title");
  const messageCounterEl = document.getElementById("message-counter");
  const chatScrollEl = document.getElementById("chat-scroll");
  const welcomeStateEl = document.getElementById("welcome-state");
  const messagesListEl = document.getElementById("messages-list");

  const composerFormEl = document.getElementById("composer-form");
  const chatInputEl = document.getElementById("chat-input");
  const sendBtnEl = document.getElementById("send-btn");
  const charHintEl = document.getElementById("char-hint");

  // Application State (in-memory per page load to match backend session behavior)
  const state = {
    sessions: [],
    activeSessionId: null,
    isRequestInFlight: false,
  };

  /* ------------------------------------------------------------------------
     Utilities
     ------------------------------------------------------------------------ */
  function generateSessionId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return "sess-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  function formatTime(date) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function truncateTitle(text, maxLength = 34) {
    const cleaned = text.replace(/\s+/g, " ").trim();
    if (cleaned.length <= maxLength) return cleaned;
    return cleaned.slice(0, maxLength - 1).trimEnd() + "…";
  }

  function createBotAvatarSvg() {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 32 32");
    svg.setAttribute("fill", "none");
    svg.setAttribute("aria-hidden", "true");

    const circles = [
      { cx: "8", cy: "10", r: "2.8" },
      { cx: "8", cy: "22", r: "2.8" },
      { cx: "17", cy: "16", r: "3.4" },
      { cx: "25", cy: "11", r: "2.4" },
      { cx: "25", cy: "21", r: "2.4" },
    ];
    for (const c of circles) {
      const circle = document.createElementNS(svgNS, "circle");
      circle.setAttribute("cx", c.cx);
      circle.setAttribute("cy", c.cy);
      circle.setAttribute("r", c.r);
      circle.setAttribute("fill", "currentColor");
      svg.appendChild(circle);
    }

    const path = document.createElementNS(svgNS, "path");
    path.setAttribute("d", "M10.5 11.4L14.3 14.2M10.5 20.6L14.3 17.8M20 14.5L23 12.2M20 17.5L23 19.8");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.6");
    path.setAttribute("stroke-linecap", "round");
    svg.appendChild(path);

    return svg;
  }

  function copyToClipboard(text, triggerButton, originalLabel) {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(() => {
      if (!triggerButton) return;
      triggerButton.textContent = "Copied";
      window.setTimeout(() => {
        triggerButton.textContent = originalLabel;
      }, 1500);
    }).catch(() => {});
  }

  /* ------------------------------------------------------------------------
     Safe Markdown-Lite DOM Renderer (no innerHTML with untrusted text)
     ------------------------------------------------------------------------ */
  function appendInlineFormatted(parentEl, text) {
    // Matches `inline code`, **bold**, or *italic*
    const tokenRegex = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;
    let lastIndex = 0;
    let match;

    while ((match = tokenRegex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parentEl.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      }

      const token = match[0];
      if (token.startsWith("`") && token.endsWith("`")) {
        const codeEl = document.createElement("code");
        codeEl.className = "inline-code";
        codeEl.textContent = token.slice(1, -1);
        parentEl.appendChild(codeEl);
      } else if (token.startsWith("**") && token.endsWith("**")) {
        const strongEl = document.createElement("strong");
        strongEl.textContent = token.slice(2, -2);
        parentEl.appendChild(strongEl);
      } else if (token.startsWith("*") && token.endsWith("*")) {
        const emEl = document.createElement("em");
        emEl.textContent = token.slice(1, -1);
        parentEl.appendChild(emEl);
      }

      lastIndex = tokenRegex.lastIndex;
    }

    if (lastIndex < text.length) {
      parentEl.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
  }

  function renderTextBlocks(containerEl, textBlock) {
    const lines = textBlock.split(/\r?\n/);
    let currentList = null;
    let currentListType = null;
    let paragraphLines = [];

    function flushParagraph() {
      if (paragraphLines.length === 0) return;
      const p = document.createElement("p");
      paragraphLines.forEach((line, idx) => {
        if (idx > 0) p.appendChild(document.createElement("br"));
        appendInlineFormatted(p, line);
      });
      containerEl.appendChild(p);
      paragraphLines = [];
    }

    function flushList() {
      if (currentList) {
        containerEl.appendChild(currentList);
        currentList = null;
        currentListType = null;
      }
    }

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        flushParagraph();
        flushList();
        continue;
      }

      const ulMatch = rawLine.match(/^\s*[-*]\s+(.+)$/);
      const olMatch = rawLine.match(/^\s*\d+\.\s+(.+)$/);

      if (ulMatch) {
        flushParagraph();
        if (currentListType !== "ul") {
          flushList();
          currentList = document.createElement("ul");
          currentListType = "ul";
        }
        const li = document.createElement("li");
        appendInlineFormatted(li, ulMatch[1]);
        currentList.appendChild(li);
      } else if (olMatch) {
        flushParagraph();
        if (currentListType !== "ol") {
          flushList();
          currentList = document.createElement("ol");
          currentListType = "ol";
        }
        const li = document.createElement("li");
        appendInlineFormatted(li, olMatch[1]);
        currentList.appendChild(li);
      } else {
        flushList();
        paragraphLines.push(rawLine);
      }
    }

    flushParagraph();
    flushList();
  }

  function renderFormattedContent(targetEl, rawText) {
    targetEl.textContent = "";
    targetEl.classList.add("prose");

    const codeFenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
    let lastIndex = 0;
    let match;

    while ((match = codeFenceRegex.exec(rawText)) !== null) {
      if (match.index > lastIndex) {
        renderTextBlocks(targetEl, rawText.slice(lastIndex, match.index));
      }

      const lang = match[1] || "code";
      const codeBody = match[2].replace(/\n$/, "");

      const wrap = document.createElement("div");
      wrap.className = "code-block-wrap";

      const header = document.createElement("div");
      header.className = "code-block-header";

      const langLabel = document.createElement("span");
      langLabel.textContent = lang;

      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "copy-code-btn";
      copyBtn.textContent = "Copy";
      copyBtn.addEventListener("click", () => copyToClipboard(codeBody, copyBtn, "Copy"));

      header.appendChild(langLabel);
      header.appendChild(copyBtn);

      const pre = document.createElement("pre");
      const code = document.createElement("code");
      code.textContent = codeBody;
      pre.appendChild(code);

      wrap.appendChild(header);
      wrap.appendChild(pre);
      targetEl.appendChild(wrap);

      lastIndex = codeFenceRegex.lastIndex;
    }

    if (lastIndex < rawText.length) {
      renderTextBlocks(targetEl, rawText.slice(lastIndex));
    }
  }

  /* ------------------------------------------------------------------------
     Theme & Mobile Drawer
     ------------------------------------------------------------------------ */
  function initTheme() {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") {
      rootEl.dataset.theme = saved;
      return;
    }
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    rootEl.dataset.theme = prefersDark ? "dark" : "light";
  }

  function toggleTheme() {
    const next = rootEl.dataset.theme === "dark" ? "light" : "dark";
    rootEl.dataset.theme = next;
    localStorage.setItem(THEME_STORAGE_KEY, next);
  }

  function openSidebar() {
    sidebarEl.classList.add("open");
    sidebarBackdropEl.hidden = false;
  }

  function closeSidebar() {
    sidebarEl.classList.remove("open");
    sidebarBackdropEl.hidden = true;
  }

  /* ------------------------------------------------------------------------
     Session Management
     ------------------------------------------------------------------------ */
  function getActiveSession() {
    return state.sessions.find((s) => s.id === state.activeSessionId) || null;
  }

  function createSession(switchTo = true) {
    const session = {
      id: generateSessionId(),
      title: "New Conversation",
      messages: [],
      createdAt: new Date(),
    };
    state.sessions.unshift(session);
    if (switchTo) {
      state.activeSessionId = session.id;
      renderAll();
    } else {
      renderSidebarSessions();
    }
    return session;
  }

  function switchSession(sessionId) {
    if (state.isRequestInFlight) return;
    if (!state.sessions.some((s) => s.id === sessionId)) return;
    state.activeSessionId = sessionId;
    closeSidebar();
    renderAll();
    chatInputEl.focus();
  }

  function deleteSession(sessionId) {
    if (state.isRequestInFlight) return;
    state.sessions = state.sessions.filter((s) => s.id !== sessionId);
    if (state.sessions.length === 0) {
      createSession(true);
      return;
    }
    if (state.activeSessionId === sessionId) {
      state.activeSessionId = state.sessions[0].id;
    }
    renderAll();
  }

  function setStatus(statusState, label) {
    statusIndicatorEl.dataset.state = statusState;
    statusLabelEl.textContent = label;
  }

  /* ------------------------------------------------------------------------
     Rendering
     ------------------------------------------------------------------------ */
  function renderSidebarSessions() {
    sessionListEl.textContent = "";

    state.sessions.forEach((session) => {
      const li = document.createElement("li");
      li.className = "session-item" + (session.id === state.activeSessionId ? " active" : "");

      const selectBtn = document.createElement("button");
      selectBtn.type = "button";
      selectBtn.className = "session-select-btn";
      selectBtn.addEventListener("click", () => switchSession(session.id));

      const iconSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      iconSvg.setAttribute("viewBox", "0 0 24 24");
      iconSvg.setAttribute("fill", "none");
      iconSvg.setAttribute("stroke", "currentColor");
      iconSvg.setAttribute("stroke-width", "1.8");
      iconSvg.setAttribute("stroke-linecap", "round");
      iconSvg.setAttribute("stroke-linejoin", "round");
      iconSvg.setAttribute("class", "session-icon");
      iconSvg.setAttribute("aria-hidden", "true");

      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z");
      iconSvg.appendChild(path);

      const titleSpan = document.createElement("span");
      titleSpan.className = "session-title-text";
      titleSpan.textContent = session.title;

      selectBtn.appendChild(iconSvg);
      selectBtn.appendChild(titleSpan);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "session-delete-btn";
      delBtn.setAttribute("aria-label", "Remove conversation");
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        deleteSession(session.id);
      });

      const delSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      delSvg.setAttribute("viewBox", "0 0 24 24");
      delSvg.setAttribute("fill", "none");
      delSvg.setAttribute("stroke", "currentColor");
      delSvg.setAttribute("stroke-width", "2");
      delSvg.setAttribute("stroke-linecap", "round");
      delSvg.setAttribute("stroke-linejoin", "round");
      delSvg.setAttribute("aria-hidden", "true");

      const delPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
      delPath.setAttribute("d", "M18 6L6 18M6 6l12 12");
      delSvg.appendChild(delPath);
      delBtn.appendChild(delSvg);

      li.appendChild(selectBtn);
      li.appendChild(delBtn);
      sessionListEl.appendChild(li);
    });
  }

  function createMessageElement(msg, retryCallback) {
    const row = document.createElement("div");
    row.className = "message-row " + msg.role + (msg.isError ? " error" : "");

    if (msg.role === "bot") {
      const avatar = document.createElement("div");
      avatar.className = "bot-avatar";
      avatar.appendChild(createBotAvatarSvg());
      row.appendChild(avatar);
    }

    const contentWrap = document.createElement("div");
    contentWrap.className = "message-content-wrap";

    const bubble = document.createElement("div");
    bubble.className = "message-bubble";

    if (msg.isThinking) {
      const thinking = document.createElement("div");
      thinking.className = "thinking-indicator";

      const dots = document.createElement("div");
      dots.className = "neural-dots";
      dots.appendChild(document.createElement("span"));
      dots.appendChild(document.createElement("span"));
      dots.appendChild(document.createElement("span"));

      const label = document.createElement("span");
      label.textContent = "Synthesizing response…";

      thinking.appendChild(dots);
      thinking.appendChild(label);
      bubble.appendChild(thinking);
    } else if (msg.role === "bot") {
      renderFormattedContent(bubble, msg.text);
    } else {
      bubble.textContent = msg.text;
    }

    contentWrap.appendChild(bubble);

    if (!msg.isThinking) {
      const footer = document.createElement("div");
      footer.className = "message-footer";

      const timeEl = document.createElement("span");
      timeEl.textContent = formatTime(msg.timestamp);
      footer.appendChild(timeEl);

      if (msg.role === "bot" && !msg.isError) {
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "msg-action-btn";
        copyBtn.textContent = "Copy";
        copyBtn.addEventListener("click", () => copyToClipboard(msg.text, copyBtn, "Copy"));
        footer.appendChild(copyBtn);
      }

      if (msg.isError && retryCallback) {
        const retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.className = "msg-action-btn retry-btn always-visible";
        retryBtn.textContent = "Retry";
        retryBtn.addEventListener("click", retryCallback);
        footer.appendChild(retryBtn);
      }

      contentWrap.appendChild(footer);
    }

    row.appendChild(contentWrap);
    return row;
  }

  function scrollToBottom() {
    chatScrollEl.scrollTop = chatScrollEl.scrollHeight;
  }

  function renderActiveChat() {
    const session = getActiveSession();
    if (!session) return;

    chatTitleEl.textContent = session.title;
    const count = session.messages.filter((m) => !m.isThinking).length;
    messageCounterEl.textContent = count === 1 ? "1 message" : `${count} messages`;
    sessionIdDisplayEl.textContent = session.id.slice(0, 8);

    const hasMessages = session.messages.length > 0;
    welcomeStateEl.hidden = hasMessages;

    messagesListEl.textContent = "";
    session.messages.forEach((msg) => {
      const retryFn = msg.failedPrompt ? () => retryMessage(session, msg) : null;
      messagesListEl.appendChild(createMessageElement(msg, retryFn));
    });

    scrollToBottom();
  }

  function renderAll() {
    renderSidebarSessions();
    renderActiveChat();
  }

  /* ------------------------------------------------------------------------
     Composer Auto-Resize & Controls
     ------------------------------------------------------------------------ */
  function resizeComposer() {
    chatInputEl.style.height = "auto";
    chatInputEl.style.height = Math.min(chatInputEl.scrollHeight, 168) + "px";
  }

  function updateSendButtonState() {
    const hasText = chatInputEl.value.trim().length > 0;
    sendBtnEl.disabled = state.isRequestInFlight || !hasText;
  }

  function updateCharHint() {
    const len = chatInputEl.value.length;
    if (len > 3200) {
      charHintEl.textContent = `${len} / 4000 characters`;
    } else {
      charHintEl.textContent = "Enter to send · Shift+Enter for newline";
    }
  }

  /* ------------------------------------------------------------------------
     Chat Request Flow
     ------------------------------------------------------------------------ */
  async function requestAnswer(session, promptText, thinkingMsg) {
    state.isRequestInFlight = true;
    setStatus("busy", "Thinking…");
    updateSendButtonState();

    try {
      const response = await fetch(CHAT_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: promptText,
          session_id: session.id,
        }),
      });

      if (!response.ok) {
        throw new Error(`Server returned status ${response.status}`);
      }

      const data = await response.json();
      if (!data || typeof data.answer !== "string") {
        throw new Error("Unexpected response format from server.");
      }

      thinkingMsg.isThinking = false;
      thinkingMsg.isError = false;
      thinkingMsg.text = data.answer;
      thinkingMsg.timestamp = new Date();
      delete thinkingMsg.failedPrompt;

      setStatus("ready", "Assistant Ready");
    } catch (err) {
      thinkingMsg.isThinking = false;
      thinkingMsg.isError = true;
      thinkingMsg.text = `Unable to reach the assistant (${err.message}). Check that the server is running and try again.`;
      thinkingMsg.timestamp = new Date();
      thinkingMsg.failedPrompt = promptText;

      setStatus("error", "Request Failed");
    } finally {
      state.isRequestInFlight = false;
      updateSendButtonState();
      if (state.activeSessionId === session.id) {
        renderActiveChat();
      }
      chatInputEl.focus();
    }
  }

  async function sendMessage(rawPrompt) {
    const message = (rawPrompt !== undefined ? rawPrompt : chatInputEl.value).trim();
    if (!message || state.isRequestInFlight) return;

    const session = getActiveSession();
    if (!session) return;

    if (session.messages.length === 0) {
      session.title = truncateTitle(message);
      renderSidebarSessions();
    }

    session.messages.push({
      role: "user",
      text: message,
      timestamp: new Date(),
    });

    const thinkingMsg = {
      role: "bot",
      text: "",
      isThinking: true,
      timestamp: new Date(),
    };
    session.messages.push(thinkingMsg);

    if (rawPrompt === undefined) {
      chatInputEl.value = "";
      resizeComposer();
      updateCharHint();
    }

    closeSidebar();
    renderActiveChat();
    await requestAnswer(session, message, thinkingMsg);
  }

  async function retryMessage(session, errorMsg) {
    if (state.isRequestInFlight || !errorMsg.failedPrompt) return;
    const promptText = errorMsg.failedPrompt;
    errorMsg.isThinking = true;
    errorMsg.isError = false;
    errorMsg.text = "";
    renderActiveChat();
    await requestAnswer(session, promptText, errorMsg);
  }

  /* ------------------------------------------------------------------------
     Event Wiring
     ------------------------------------------------------------------------ */
  composerFormEl.addEventListener("submit", (e) => {
    e.preventDefault();
    sendMessage();
  });

  chatInputEl.addEventListener("input", () => {
    resizeComposer();
    updateSendButtonState();
    updateCharHint();
  });

  chatInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  newChatBtn.addEventListener("click", () => {
    if (state.isRequestInFlight) return;
    const active = getActiveSession();
    if (active && active.messages.length === 0) {
      closeSidebar();
      chatInputEl.focus();
      return;
    }
    createSession(true);
    closeSidebar();
    chatInputEl.focus();
  });

  clearChatBtn.addEventListener("click", () => {
    if (state.isRequestInFlight) return;
    const active = getActiveSession();
    if (active && active.messages.length === 0) {
      chatInputEl.focus();
      return;
    }
    createSession(true);
    chatInputEl.focus();
  });

  themeToggleBtn.addEventListener("click", toggleTheme);

  copySessionBtn.addEventListener("click", () => {
    const active = getActiveSession();
    if (!active) return;
    copyToClipboard(active.id, sessionIdDisplayEl, active.id.slice(0, 8));
  });

  openSidebarBtn.addEventListener("click", openSidebar);
  closeSidebarBtn.addEventListener("click", closeSidebar);
  sidebarBackdropEl.addEventListener("click", closeSidebar);

  document.querySelectorAll("[data-prompt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const prompt = btn.getAttribute("data-prompt");
      if (prompt) {
        sendMessage(prompt);
      }
    });
  });

  // Initialize App
  initTheme();
  createSession(true);
  updateSendButtonState();
})();
