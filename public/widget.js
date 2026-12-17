(function () {
  const scriptEl = document.currentScript;
  const serverUrl =
    (scriptEl && scriptEl.getAttribute('data-server')) || window.location.origin;

  const sessionKey = 'jade_ai_session_id';
  let sessionId = localStorage.getItem(sessionKey);
  if (!sessionId) {
    sessionId = 'web_' + Math.random().toString(36).slice(2, 11);
    localStorage.setItem(sessionKey, sessionId);
  }

  const style = document.createElement('style');
  style.textContent = `
    #jade-widget-btn {
      position: fixed; bottom: 22px; right: 22px; z-index: 99999;
      width: 64px; height: 64px; border-radius: 50%; border: 3px solid #10b981;
      background: #0f172a; box-shadow: 0 10px 25px rgba(0,0,0,0.3);
      cursor: pointer; padding: 0; overflow: hidden; transition: transform .2s ease;
    }
    #jade-widget-btn:hover { transform: scale(1.07); }
    #jade-widget-btn img { width: 100%; height: 100%; object-fit: cover; display: block; }

    #jade-widget-box {
      position: fixed; bottom: 98px; right: 22px; z-index: 99999;
      width: 370px; max-width: calc(100vw - 32px); height: 520px; max-height: calc(100vh - 130px);
      background: #ffffff; border-radius: 18px; box-shadow: 0 18px 45px rgba(15,23,42,0.28);
      display: none; flex-direction: column; overflow: hidden;
      font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
      border: 1px solid #e2e8f0;
    }
    #jade-widget-box.open { display: flex; }

    .jade-header {
      background: linear-gradient(135deg, #0f172a, #065f46); color: #fff;
      padding: 14px 16px; display: flex; align-items: center; gap: 12px;
    }
    .jade-header img {
      width: 42px; height: 42px; border-radius: 50%; object-fit: cover;
      border: 2px solid #34d399;
    }
    .jade-header-info { flex: 1; }
    .jade-header-info h4 { margin: 0; font-size: 15px; font-weight: 600; }
    .jade-header-info span { font-size: 12px; color: #a7f3d0; }
    .jade-close {
      background: none; border: none; color: #cbd5e1; font-size: 22px;
      cursor: pointer; line-height: 1;
    }

    .jade-messages {
      flex: 1; padding: 14px; overflow-y: auto; background: #f8fafc;
      display: flex; flex-direction: column; gap: 10px;
    }
    .jade-msg {
      max-width: 82%; padding: 10px 13px; border-radius: 14px;
      font-size: 14px; line-height: 1.45; white-space: pre-wrap; word-wrap: break-word;
    }
    .jade-msg.bot {
      align-self: flex-start; background: #ffffff; color: #0f172a;
      border: 1px solid #e2e8f0; border-bottom-left-radius: 4px;
    }
    .jade-msg.user {
      align-self: flex-end; background: #059669; color: #ffffff;
      border-bottom-right-radius: 4px;
    }

    .jade-input-row {
      display: flex; gap: 8px; padding: 12px; background: #fff;
      border-top: 1px solid #e2e8f0;
    }
    .jade-input-row input {
      flex: 1; padding: 10px 12px; border: 1px solid #cbd5e1; border-radius: 10px;
      font-size: 14px; outline: none;
    }
    .jade-input-row input:focus { border-color: #059669; }
    .jade-input-row button {
      background: #059669; color: #fff; border: none; border-radius: 10px;
      padding: 0 16px; font-weight: 600; cursor: pointer;
    }
    .jade-input-row button:disabled { opacity: 0.6; cursor: not-allowed; }
  `;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.id = 'jade-widget-btn';
  btn.title = 'Chat with JADE AI';
  btn.innerHTML = `<img src="${serverUrl}/ai-face.png" alt="JADE AI" />`;

  function getTimeGreeting() {
    const h = new Date().getHours();
    if (h >= 5 && h < 12) return 'Good morning!';
    if (h >= 12 && h < 17) return 'Good afternoon!';
    if (h >= 17 && h < 21) return 'Good evening!';
    return 'Good night!';
  }

  const box = document.createElement('div');
  box.id = 'jade-widget-box';
  box.innerHTML = `
    <div class="jade-header">
      <img src="${serverUrl}/ai-face.png" alt="Mr. Jade" />
      <div class="jade-header-info">
        <h4>Mr. Jade</h4>
        <span>Online</span>
      </div>
      <button class="jade-close" aria-label="Close">&times;</button>
    </div>
    <div class="jade-messages" id="jade-messages">
      <div class="jade-msg bot">${getTimeGreeting()} I am Mr. Jade. Please ask your question.</div>
    </div>
    <form class="jade-input-row" id="jade-form">
      <input type="text" id="jade-input" placeholder="Type your question..." autocomplete="off" />
      <button type="submit" id="jade-send">Send</button>
    </form>
  `;

  document.body.appendChild(btn);
  document.body.appendChild(box);

  const messagesEl = box.querySelector('#jade-messages');
  const form = box.querySelector('#jade-form');
  const input = box.querySelector('#jade-input');
  const sendBtn = box.querySelector('#jade-send');
  const closeBtn = box.querySelector('.jade-close');

  btn.addEventListener('click', () => {
    box.classList.toggle('open');
    if (box.classList.contains('open')) input.focus();
  });
  closeBtn.addEventListener('click', () => box.classList.remove('open'));

  function appendMsg(text, role) {
    const div = document.createElement('div');
    div.className = `jade-msg ${role}`;
    div.textContent = text;
    messagesEl.appendChild(div);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return div;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;

    appendMsg(text, 'user');
    input.value = '';
    sendBtn.disabled = true;

    const typingEl = appendMsg('Typing...', 'bot');
    try {
      const res = await fetch(`${serverUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, sessionId })
      });
      const data = await res.json();
      typingEl.textContent = data.reply || 'Error getting response.';
    } catch {
      typingEl.textContent = 'Server connection error. Please try again.';
    } finally {
      sendBtn.disabled = false;
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  });
})();
