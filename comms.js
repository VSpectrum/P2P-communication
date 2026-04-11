const roomMatch = window.location.hash.match(/^#([A-Za-z0-9]{30})(?:\/invite\/(.+))?$/);
const roomId = roomMatch ? roomMatch[1] : null;
const inviteFromUrl = roomMatch && roomMatch[2] ? roomMatch[2] : null;

const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
const CHAT_LABEL = 'chat';

const savePrefKey = () => `p2p-chat-save:${roomId}`;
const msgsKey = (endpoint) => `p2p-chat-msgs:v2:${endpoint}`;
const msgsKeyLegacy = (endpoint) =>
  roomId ? `p2p-chat-msgs:v1:${roomId}:${endpoint}` : null;

let activeChatDc = null;
let pendingPeerHistoryRows = null;

const persistence = {
  pc: null,
  peerEndpoint: null,
  pollId: null,
  saveEnabled: false,
  rows: [],
  pendingUntilEndpoint: [],
  didPrependStored: false,
  bound: false,
  historyBroadcastSent: false,
};

const CONTROL_PREFIX = '__P2P_JSON__:';

const escapeHtml = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const formatTimeNow = () =>
  new Date().toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hour12: true,
  });

const buildHTMLMessage = (row) => {
  const text = row.text != null ? row.text : row.data;
  const sent = Boolean(row.sent);
  const timeStr = row.time || formatTimeNow();
  const safe = escapeHtml(text);
  return `<div class="message ${sent ? 'sent' : ''}">
        <div class="sender-name"></div>
        <div class="message-text">${safe}</div>
        <div class="message-time ${sent ? 'flex-end' : ''}">${timeStr}</div>
    </div>`;
};

const loadRowsFromDisk = (endpoint) => {
  try {
    let raw = localStorage.getItem(msgsKey(endpoint));
    if (!raw) {
      const legacyKey = msgsKeyLegacy(endpoint);
      if (legacyKey) {
        raw = localStorage.getItem(legacyKey);
        if (raw) {
          localStorage.setItem(msgsKey(endpoint), raw);
          localStorage.removeItem(legacyKey);
        }
      }
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const saveRowsToDisk = (endpoint, rows) => {
  try {
    localStorage.setItem(msgsKey(endpoint), JSON.stringify(rows));
  } catch (e) {
    console.warn('Could not save chat log', e);
  }
};

const pickRemoteEndpoint = async (pc) => {
  try {
    const stats = await pc.getStats();
    let nominatedHost = null;
    stats.forEach((report) => {
      const pairReady =
        report.type === 'candidate-pair' &&
        report.state === 'succeeded' &&
        (report.nominated || report.selected);
      if (pairReady) {
        const rem = stats.get(report.remoteCandidateId);
        if (rem) {
          const host = rem.address || rem.ip;
          if (host) nominatedHost = host;
        }
      }
    });
    if (nominatedHost) return nominatedHost;
    let fallback = null;
    stats.forEach((report) => {
      if (report.type === 'remote-candidate') {
        const host = report.address || report.ip;
        if (!host || report.candidateType === 'relay') return;
        fallback = host;
      }
    });
    return fallback;
  } catch {
    return null;
  }
};

const startPeerEndpointPolling = (pc) => {
  if (persistence.pollId) clearInterval(persistence.pollId);
  let attempts = 0;
  persistence.pollId = setInterval(async () => {
    attempts += 1;
    const ep = (await pickRemoteEndpoint(pc)) || (attempts > 40 ? 'unknown' : null);
    if (ep) {
      if (persistence.pollId) clearInterval(persistence.pollId);
      persistence.pollId = null;
      onPeerEndpointResolved(ep);
    }
  }, 500);
};

const onPeerEndpointResolved = (endpoint) => {
  if (persistence.peerEndpoint) return;
  persistence.peerEndpoint = endpoint;

  const toggle = document.getElementById('chat-save-toggle');
  const label = document.getElementById('chat-save-toggle-text');
  if (toggle) toggle.disabled = false;
  if (label) label.textContent = 'Save chat';

  const body = document.getElementById('chat-body');
  const fromDisk = loadRowsFromDisk(endpoint);
  const pending = persistence.pendingUntilEndpoint;
  persistence.pendingUntilEndpoint = [];

  if (persistence.saveEnabled) {
    persistence.rows = fromDisk.concat(pending);
    saveRowsToDisk(endpoint, persistence.rows);
    if (fromDisk.length && body && !persistence.didPrependStored) {
      const html = fromDisk.map((row) => buildHTMLMessage(row)).join('');
      body.insertAdjacentHTML('afterbegin', html);
      body.scrollTop = body.scrollHeight;
    }
    persistence.didPrependStored = true;
  } else {
    persistence.rows = [];
    persistence.didPrependStored = false;
    if (inviteFromUrl && fromDisk.length && body) {
      const html = fromDisk.map((row) => buildHTMLMessage(row)).join('');
      body.insertAdjacentHTML('afterbegin', html);
      body.scrollTop = body.scrollHeight;
      persistence.didPrependStored = true;
    }
  }

  if (pendingPeerHistoryRows && !inviteFromUrl) {
    mergeHostRowsFromPeerHistory(pendingPeerHistoryRows);
    pendingPeerHistoryRows = null;
  }

  if (inviteFromUrl) trySendGuestHistoryToHost();
};

const bindChatPersistence = (pc) => {
  if (persistence.bound) return;
  const toggle = document.getElementById('chat-save-toggle');
  const label = document.getElementById('chat-save-toggle-text');
  if (!toggle) return;
  persistence.bound = true;
  persistence.pc = pc;

  toggle.disabled = true;
  if (label) label.textContent = 'Save chat…';

  const syncToggleAria = () => {
    toggle.setAttribute('aria-checked', toggle.checked ? 'true' : 'false');
  };

  const applySavePref = () => {
    persistence.saveEnabled = toggle.checked;
    syncToggleAria();
    localStorage.setItem(savePrefKey(), persistence.saveEnabled ? '1' : '0');

    if (persistence.saveEnabled && persistence.peerEndpoint) {
      persistence.rows = loadRowsFromDisk(persistence.peerEndpoint);
      const body = document.getElementById('chat-body');
      if (body && persistence.rows.length && !persistence.didPrependStored) {
        const html = persistence.rows.map((row) => buildHTMLMessage(row)).join('');
        body.insertAdjacentHTML('afterbegin', html);
        body.scrollTop = body.scrollHeight;
        persistence.didPrependStored = true;
      }
    }

    if (!persistence.saveEnabled) {
      persistence.rows = [];
    }
  };

  toggle.checked = localStorage.getItem(savePrefKey()) === '1';
  persistence.saveEnabled = toggle.checked;
  syncToggleAria();

  toggle.addEventListener('change', applySavePref);
};

const rowFingerprint = (r) =>
  `${r.sent ? '1' : '0'}\u001f${String(r.text ?? r.data ?? '')}\u001f${r.time || ''}`;

const trySendGuestHistoryToHost = () => {
  if (!inviteFromUrl || persistence.historyBroadcastSent) return;
  const dc = activeChatDc;
  if (!dc || dc.readyState !== 'open' || !persistence.peerEndpoint) return;

  const fromDisk = loadRowsFromDisk(persistence.peerEndpoint);
  const toShare = persistence.saveEnabled ? persistence.rows : fromDisk;
  if (!toShare.length) return;

  persistence.historyBroadcastSent = true;
  dc.send(
    CONTROL_PREFIX + JSON.stringify({ type: 'chatHistory', rows: toShare })
  );
};

const mergeHostRowsFromPeerHistory = (incoming) => {
  if (inviteFromUrl) return;
  if (!persistence.peerEndpoint) {
    pendingPeerHistoryRows = incoming;
    return;
  }

  const body = document.getElementById('chat-body');
  if (!body) return;

  const normalized = incoming
    .map((r) => ({
      text: r.text != null ? r.text : r.data,
      sent: Boolean(r.sent),
      time: r.time || formatTimeNow(),
    }))
    .filter((r) => r.text);

  const existingKeys = new Set(persistence.rows.map(rowFingerprint));
  const novel = normalized.filter((r) => !existingKeys.has(rowFingerprint(r)));
  if (!novel.length) return;

  const html = novel.map((row) => buildHTMLMessage(row)).join('');
  body.insertAdjacentHTML('afterbegin', html);
  body.scrollTop = body.scrollHeight;

  persistence.rows = novel.concat(persistence.rows);
  if (persistence.saveEnabled && persistence.peerEndpoint) {
    saveRowsToDisk(persistence.peerEndpoint, persistence.rows);
  }
};

const resetPersistenceForNewSession = (pc) => {
  persistence.peerEndpoint = null;
  persistence.pendingUntilEndpoint = [];
  persistence.didPrependStored = false;
  persistence.rows = [];
  persistence.historyBroadcastSent = false;
  pendingPeerHistoryRows = null;
  if (persistence.pollId) {
    clearInterval(persistence.pollId);
    persistence.pollId = null;
  }
  const toggle = document.getElementById('chat-save-toggle');
  const label = document.getElementById('chat-save-toggle-text');
  if (toggle) toggle.disabled = true;
  if (label) label.textContent = 'Save chat…';
  startPeerEndpointPolling(pc);
};

const b64uEncode = (str) => {
  const b64 = btoa(str);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

const b64uDecodeToString = (s) => {
  let b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  return atob(b64);
};

const encodeSession = (desc) => b64uEncode(JSON.stringify(desc));
const decodeSession = (b64u) => JSON.parse(b64uDecodeToString(b64u));

const waitIceGatheringComplete = (pc) => {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      if (pc.iceGatheringState === 'complete') {
        pc.removeEventListener('icegatheringstatechange', done);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', done);
    setTimeout(resolve, 12000);
  });
};

const handshakeEl = () => document.getElementById('p2p-handshake');
const chatShell = () => document.querySelector('.chat');
const dotYou = () => document.getElementById('p2p-dot-you');
const dotPeer = () => document.getElementById('p2p-dot-peer');

const setYouState = (state) => {
  dotYou()?.setAttribute('data-state', state);
};

const setPeerState = (state) => {
  dotPeer()?.setAttribute('data-state', state);
};

const setStatusHint = (text) => {
  const el = document.getElementById('p2p-status-hint');
  if (el) el.textContent = text || '';
};

const setHandshakeVisible = (visible) => {
  handshakeEl()?.classList.toggle('p2p-handshake--hidden', !visible);
};

const setHandshakeHtml = (html) => {
  const el = handshakeEl();
  if (el) el.innerHTML = html;
};

const setChatEnabled = (enabled) => {
  const shell = chatShell();
  if (shell) shell.classList.toggle('p2p-chat-disabled', !enabled);
  const input = document.getElementById('chatInputText');
  const btn = document.getElementById('chatInputButton');
  if (input) input.contentEditable = enabled ? 'true' : 'false';
  if (btn) btn.disabled = !enabled;
};

const monitorPeerConnection = (pc, hasDcEverBeenLive) => {
  const considerEnd = () => {
    const cs = pc.connectionState;
    const ice = pc.iceConnectionState;
    const wasLive = hasDcEverBeenLive();

    if (ice === 'failed' || cs === 'failed') {
      setPeerState('lost');
      setStatusHint(
        wasLive
          ? 'Peer disconnected. Reload the page to start over.'
          : 'Could not connect. Ask the host for a fresh invite or check your network.'
      );
      setChatEnabled(false);
      return;
    }

    if (
      wasLive &&
      (cs === 'disconnected' || cs === 'closed' || ice === 'disconnected')
    ) {
      setPeerState('lost');
      setStatusHint('Peer disconnected. Reload the page to start over.');
      setChatEnabled(false);
    }
  };
  pc.addEventListener('connectionstatechange', considerEnd);
  pc.addEventListener('iceconnectionstatechange', considerEnd);
};

const appendChatRow = ({ text, sent }) => {
  if (!text) return;
  const time = formatTimeNow();
  const row = { text, sent, time };
  const body = document.getElementById('chat-body');
  if (!body) return;
  body.insertAdjacentHTML('beforeend', buildHTMLMessage(row));
  body.scrollTop = body.scrollHeight;

  if (!persistence.saveEnabled) return;

  if (!persistence.peerEndpoint) {
    persistence.pendingUntilEndpoint.push(row);
    return;
  }
  persistence.rows.push(row);
  saveRowsToDisk(persistence.peerEndpoint, persistence.rows);
};

const messageReceived = (event) => {
  const data = event.data;
  if (data == null || typeof data !== 'string') return;

  if (data.startsWith(CONTROL_PREFIX)) {
    try {
      const obj = JSON.parse(data.slice(CONTROL_PREFIX.length));
      if (
        obj &&
        obj.type === 'chatHistory' &&
        Array.isArray(obj.rows) &&
        !inviteFromUrl
      ) {
        mergeHostRowsFromPeerHistory(obj.rows);
        return;
      }
    } catch {
      /* treat as plain chat below */
    }
  }

  appendChatRow({ text: data, sent: false });
};

const wireChatUi = (dc) => {
  document.getElementById('chatInputText')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      document.getElementById('chatInputButton')?.click();
    }
  });

  document.getElementById('chatInputButton')?.addEventListener('click', () => {
    const chatInput = document.getElementById('chatInputText');
    if (!chatInput || dc.readyState !== 'open') return;
    const inputText = chatInput.textContent.trim();
    if (inputText === '') return;
    dc.send(inputText);
    appendChatRow({ text: inputText, sent: true });
    chatInput.textContent = '';
  });
};

const attachDataChannel = (dc, pc, dcLiveRef) => {
  activeChatDc = dc;
  bindChatPersistence(pc);
  dc.onmessage = (event) => {
    if (event.target.label === CHAT_LABEL) messageReceived(event);
  };
  dc.onopen = () => {
    dcLiveRef.live = true;
    setPeerState('live');
    setStatusHint('End-to-end in this browser session.');
    setHandshakeHtml('');
    setHandshakeVisible(false);
    setChatEnabled(true);
    resetPersistenceForNewSession(pc);
  };
  dc.onclose = () => {
    if (activeChatDc === dc) activeChatDc = null;
    if (persistence.pollId) {
      clearInterval(persistence.pollId);
      persistence.pollId = null;
    }
    setPeerState('lost');
    setStatusHint('Data channel closed — peer may have left or the network dropped.');
    setChatEnabled(false);
  };
  wireChatUi(dc);
};

const runHost = async () => {
  setHandshakeVisible(true);
  setHandshakeHtml('<p class="p2p-status">Creating invite link…</p>');
  setChatEnabled(false);
  setYouState('live');
  setPeerState('waiting');
  setStatusHint('Share the invite; we connect when you paste the response token.');

  const pc = new RTCPeerConnection(ICE);
  const dcLiveRef = { live: false };
  monitorPeerConnection(pc, () => dcLiveRef.live);
  const dc = pc.createDataChannel(CHAT_LABEL, { ordered: true });
  attachDataChannel(dc, pc, dcLiveRef);

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitIceGatheringComplete(pc);

  const inviteB64 = encodeSession(pc.localDescription);
  const inviteUrl = `${location.origin}${location.pathname}#${roomId}/invite/${inviteB64}`;

  setHandshakeHtml(`
    <p class="p2p-status">Share the invite link. When your peer sends a <strong>response token</strong>, paste it below.</p>
    <label class="p2p-label" for="p2p-invite-url">Invite link</label>
    <div class="p2p-row">
      <input id="p2p-invite-url" readonly class="p2p-input" value="">
      <button type="button" id="p2p-copy-invite" class="p2p-btn">Copy</button>
    </div>
    <label class="p2p-label" for="p2p-answer-paste">Response token (from guest)</label>
    <textarea id="p2p-answer-paste" class="p2p-textarea" rows="4" placeholder="Paste the token from your peer…"></textarea>
    <button type="button" id="p2p-apply-answer" class="p2p-btn p2p-btn-primary">Apply token</button>
  `);

  const urlInput = document.getElementById('p2p-invite-url');
  if (urlInput) urlInput.value = inviteUrl;

  document.getElementById('p2p-copy-invite')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      const fb = document.createElement('p');
      fb.className = 'p2p-status p2p-ok';
      fb.textContent = 'Link copied.';
      handshakeEl()?.appendChild(fb);
    } catch {
      urlInput?.select();
      document.execCommand('copy');
    }
  });

  document.getElementById('p2p-apply-answer')?.addEventListener('click', async () => {
    const ta = document.getElementById('p2p-answer-paste');
    const raw = ta?.value?.trim();
    if (!raw) return;
    try {
      setPeerState('connecting');
      setStatusHint('Finishing handshake…');
      await pc.setRemoteDescription(decodeSession(raw));
    } catch (e) {
      setPeerState('waiting');
      setStatusHint('Token failed — check with your peer and try again.');
      const fb = document.createElement('p');
      fb.className = 'p2p-status p2p-err';
      fb.textContent = `Could not apply token: ${e.message}`;
      handshakeEl()?.appendChild(fb);
    }
  });
};

const runGuest = async (inviteB64) => {
  setHandshakeVisible(true);
  setHandshakeHtml('<p class="p2p-status">Joining…</p>');
  setChatEnabled(false);
  setYouState('live');
  setPeerState('connecting');
  setStatusHint('Send the response token to the host, then wait here.');

  let offer;
  try {
    offer = decodeSession(inviteB64);
  } catch (e) {
    setPeerState('lost');
    setStatusHint('This invite link looks broken.');
    setHandshakeHtml(`<p class="p2p-status p2p-err">Invalid invite in URL (${e.message}).</p>`);
    return;
  }

  const pc = new RTCPeerConnection(ICE);
  const dcLiveRef = { live: false };
  monitorPeerConnection(pc, () => dcLiveRef.live);
  pc.ondatachannel = (event) => {
    if (event.channel.label === CHAT_LABEL) attachDataChannel(event.channel, pc, dcLiveRef);
  };

  try {
    await pc.setRemoteDescription(offer);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitIceGatheringComplete(pc);
  } catch (e) {
    setPeerState('lost');
    setStatusHint('Handshake failed.');
    setHandshakeHtml(`<p class="p2p-status p2p-err">Handshake failed: ${e.message}</p>`);
    return;
  }

  const token = encodeSession(pc.localDescription);

  setHandshakeHtml(`
    <p class="p2p-status p2p-ok">Send this <strong>response token</strong> to the host (they paste it on the room page).</p>
    <label class="p2p-label" for="p2p-guest-token">Response token</label>
    <textarea id="p2p-guest-token" readonly class="p2p-textarea" rows="6"></textarea>
    <button type="button" id="p2p-copy-token" class="p2p-btn p2p-btn-primary">Copy token</button>
  `);

  const taTok = document.getElementById('p2p-guest-token');
  if (taTok) taTok.textContent = token;

  document.getElementById('p2p-copy-token')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(token);
      const fb = document.createElement('p');
      fb.className = 'p2p-status p2p-ok';
      fb.textContent = 'Token copied.';
      handshakeEl()?.appendChild(fb);
    } catch {
      taTok?.select();
      document.execCommand('copy');
    }
  });
};

if (!roomId) {
  setYouState('live');
  setPeerState('idle');
  setStatusHint('Open a valid room link.');
  setHandshakeHtml('<p class="p2p-status p2p-err">Missing room id.</p>');
} else if (inviteFromUrl) {
  runGuest(inviteFromUrl);
} else {
  runHost();
}
