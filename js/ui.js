// UI management and status indicators

import { sanitizeHTML, formatTime } from './utils.js';
import { saveMessage, loadMessages } from './storage.js';

let typingTimeout = null;
const TYPING_TIMEOUT = 3000;

/**
 * Build HTML message element
 * @param {string} text - Message text
 * @param {boolean} sent - Whether message was sent
 * @param {number} timestamp - Message timestamp
 * @param {string} messageId - Unique message ID
 * @returns {string} - HTML string
 */
export function buildMessageHTML(text, sent = false, timestamp = null, messageId = null) {
    const time = timestamp ? formatTime(new Date(timestamp)) : formatTime(new Date());
    const sanitizedText = sanitizeHTML(text);
    const idAttr = messageId ? `data-message-id="${messageId}"` : '';
    
    return `<div class="message ${sent ? 'sent' : ''}" ${idAttr}>
        <div class="sender-name"></div>
        <div class="message-text">${sanitizedText}</div>
        <div class="message-time ${sent ? "flex-end" : ''}">${time}</div>
        ${sent ? '<div class="message-status" data-status="sending">⏳</div>' : ''}
    </div>`;
}

/**
 * Add message to chat body
 * @param {string} text - Message text
 * @param {boolean} sent - Whether message was sent
 * @param {number} timestamp - Message timestamp
 * @param {string} messageId - Unique message ID
 */
export function addMessage(text, sent = false, timestamp = null, messageId = null) {
    const chatBody = document.getElementById('chat-body');
    if (!chatBody) return;
    
    const messageHTML = buildMessageHTML(text, sent, timestamp, messageId);
    chatBody.insertAdjacentHTML('beforeend', messageHTML);
    scrollToBottom();
    
    // Update message status if sent
    if (sent && messageId) {
        setTimeout(() => {
            updateMessageStatus(messageId, 'sent');
        }, 100);
    }
}

/**
 * Update message delivery status
 * @param {string} messageId - Message ID
 * @param {string} status - Status: 'sending', 'sent', 'delivered', 'read'
 */
export function updateMessageStatus(messageId, status) {
    const message = document.querySelector(`[data-message-id="${messageId}"]`);
    if (!message) return;
    
    const statusEl = message.querySelector('.message-status');
    if (!statusEl) return;
    
    const statusIcons = {
        'sending': '⏳',
        'sent': '✓',
        'delivered': '✓✓',
        'read': '✓✓✓'
    };
    
    statusEl.textContent = statusIcons[status] || '';
    statusEl.setAttribute('data-status', status);
}

/**
 * Scroll chat body to bottom
 */
export function scrollToBottom() {
    const chatBody = document.getElementById('chat-body');
    if (chatBody) {
        chatBody.scrollTop = chatBody.scrollHeight;
    }
}

/**
 * Update connection status indicator
 * @param {number} connectedCount - Number of connected peers
 * @param {Array<string>} peerStates - Array of peer connection states
 */
export function updateConnectionStatus(connectedCount, peerStates = []) {
    const header = document.querySelector('.chat-header');
    if (!header) return;
    
    let statusHTML = '<span class="connection-status">';
    
    if (connectedCount === 0) {
        statusHTML += '<span class="status-indicator disconnected"></span> No connections';
    } else {
        statusHTML += `<span class="status-indicator connected"></span> ${connectedCount} peer${connectedCount !== 1 ? 's' : ''} connected`;
    }
    
    statusHTML += '</span>';
    
    // Update or create status element
    let statusEl = header.querySelector('.connection-status');
    if (statusEl) {
        statusEl.outerHTML = statusHTML;
    } else {
        header.insertAdjacentHTML('beforeend', statusHTML);
    }
}

/**
 * Show typing indicator
 * @param {string} peerId - Peer ID who is typing
 */
export function showTypingIndicator(peerId) {
    const chatBody = document.getElementById('chat-body');
    if (!chatBody) return;
    
    // Remove existing typing indicator
    const existing = chatBody.querySelector('.typing-indicator');
    if (existing) {
        existing.remove();
    }
    
    // Add new typing indicator
    const typingHTML = `
        <div class="typing-indicator">
            <span class="typing-dots">
                <span>.</span><span>.</span><span>.</span>
            </span>
        </div>
    `;
    chatBody.insertAdjacentHTML('beforeend', typingHTML);
    scrollToBottom();
}

/**
 * Hide typing indicator
 */
export function hideTypingIndicator() {
    const chatBody = document.getElementById('chat-body');
    if (!chatBody) return;
    
    const typingIndicator = chatBody.querySelector('.typing-indicator');
    if (typingIndicator) {
        typingIndicator.remove();
    }
}

/**
 * Handle typing detection
 * @param {Function} onTyping - Callback when user is typing
 */
export function setupTypingDetection(onTyping) {
    const chatInput = document.getElementById('chatInputText');
    if (!chatInput) return;
    
    let lastTypingTime = 0;
    
    chatInput.addEventListener('input', () => {
        const now = Date.now();
        if (now - lastTypingTime > 1000) {
            onTyping();
            lastTypingTime = now;
        }
        
        // Clear existing timeout
        if (typingTimeout) {
            clearTimeout(typingTimeout);
        }
        
        // Set timeout to stop typing indicator
        typingTimeout = setTimeout(() => {
            // Typing stopped
        }, TYPING_TIMEOUT);
    });
}

/**
 * Show error message
 * @param {string} message - Error message
 */
export function showError(message) {
    const errorEl = document.createElement('div');
    errorEl.className = 'error-message';
    errorEl.textContent = message;
    document.body.appendChild(errorEl);
    
    setTimeout(() => {
        if (errorEl.parentNode) {
            errorEl.classList.add('fade-out');
            setTimeout(() => {
                if (errorEl.parentNode) {
                    document.body.removeChild(errorEl);
                }
            }, 300);
        }
    }, 5000);
}

/**
 * Show success message
 * @param {string} message - Success message
 */
export function showSuccess(message) {
    const successEl = document.createElement('div');
    successEl.className = 'success-message';
    successEl.textContent = message;
    document.body.appendChild(successEl);
    
    setTimeout(() => {
        if (successEl.parentNode) {
            successEl.classList.add('fade-out');
            setTimeout(() => {
                if (successEl.parentNode) {
                    document.body.removeChild(successEl);
                }
            }, 300);
        }
    }, 3000);
}

/**
 * Load and display persisted messages
 * @param {string} roomId - Room ID
 */
export async function loadPersistedMessages(roomId) {
    try {
        const messages = await loadMessages(roomId);
        const chatBody = document.getElementById('chat-body');
        if (!chatBody) return;
        
        chatBody.innerHTML = '';
        
        for (const msg of messages) {
            addMessage(msg.text, msg.sent, msg.timestamp, msg.id);
        }
        
        scrollToBottom();
    } catch (error) {
        console.error('Error loading persisted messages:', error);
    }
}

/**
 * Save message to storage
 * @param {string} roomId - Room ID
 * @param {string} text - Message text
 * @param {boolean} sent - Whether message was sent
 * @param {number} timestamp - Message timestamp
 * @param {string} messageId - Unique message ID
 */
export async function persistMessage(roomId, text, sent, timestamp, messageId) {
    try {
        await saveMessage(roomId, {
            id: messageId,
            text,
            sent,
            timestamp: timestamp || Date.now()
        });
    } catch (error) {
        console.error('Error persisting message:', error);
    }
}

/**
 * Clear chat UI
 */
export function clearChat() {
    const chatBody = document.getElementById('chat-body');
    if (chatBody) {
        chatBody.innerHTML = '';
    }
}

/**
 * Initialize UI
 */
export function initUI() {
    // Ensure chat body exists
    const chatBody = document.getElementById('chat-body');
    if (!chatBody) {
        console.error('Chat body not found');
        return;
    }
    
    // Set up input handlers
    const chatInput = document.getElementById('chatInputText');
    const chatButton = document.getElementById('chatInputButton');
    
    if (chatInput && chatButton) {
        // Enter key handler
        chatInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                chatButton.click();
            }
        });
        
        // Placeholder handling for contenteditable
        chatInput.addEventListener('focus', () => {
            if (chatInput.textContent.trim() === '') {
                chatInput.textContent = '';
            }
        });
        
        chatInput.addEventListener('blur', () => {
            if (chatInput.textContent.trim() === '') {
                // Could add placeholder styling
            }
        });
    }
}

