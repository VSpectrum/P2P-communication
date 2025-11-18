// Main communication module - now using modular architecture
import { 
    getPeerConnection, 
    createConnectionAsInitiator, 
    createConnectionAsAnswerer 
} from './js/webrtc-simple.js';
import { 
    addMessage, 
    updateConnectionStatus, 
    showTypingIndicator, 
    hideTypingIndicator,
    setupTypingDetection,
    showError,
    showSuccess,
    loadPersistedMessages,
    persistMessage,
    initUI
} from './js/ui.js';
import { parseSignalingFromURL, isInitiator } from './js/signaling.js';
import { generateKey } from './js/encryption.js';

const room = window.location.hash ? window.location.hash.substr(1) : null;
if (!room) {
    console.error('No room ID found');
}

let messageIdCounter = 0;
let isConnected = false;
let peerConnection = null;

// Initialize UI
initUI();

// Load persisted messages
if (room) {
    loadPersistedMessages(room);
}

// Generate encryption key
generateKey().then(() => {
    console.log('Encryption key generated');
}).catch(err => {
    console.error('Error generating encryption key:', err);
});

// Set up connection
async function setupConnection() {
    try {
        const signalingData = parseSignalingFromURL();
        
        if (signalingData && signalingData.type === 'offer') {
            // We're the answerer
            peerConnection = await createConnectionAsAnswerer();
        } else if (signalingData && signalingData.type === 'answer') {
            // We already sent an offer, handle the answer
            peerConnection = getPeerConnection();
            await peerConnection.handleAnswer(signalingData.data);
        } else if (isInitiator()) {
            // We're the initiator
            peerConnection = await createConnectionAsInitiator();
        }
        
        // Set up peer connection callbacks
        if (peerConnection) {
            peerConnection.onMessage = async (message, timestamp) => {
                const messageId = `msg-${Date.now()}-${messageIdCounter++}`;
                addMessage(message, false, timestamp, messageId);
                await persistMessage(room, message, false, timestamp, messageId);
            };
            
            peerConnection.onChannelOpen = () => {
                isConnected = true;
                updateConnectionStatus(1);
                showSuccess('Connected! You can now chat.');
            };
            
            peerConnection.onChannelClose = () => {
                isConnected = false;
                updateConnectionStatus(0);
                showError('Connection closed');
            };
            
            peerConnection.onChannelError = (error) => {
                console.error('Channel error:', error);
                showError('Connection error occurred');
            };
            
            peerConnection.onStateChange = (state, iceState) => {
                console.log(`Connection state: ${state} / ${iceState}`);
                
                if (state === 'connected' && iceState === 'connected') {
                    isConnected = true;
                    updateConnectionStatus(1);
                } else if (state === 'disconnected' || state === 'failed' || iceState === 'disconnected' || iceState === 'failed') {
                    isConnected = false;
                    updateConnectionStatus(0);
                }
            };
        }
    } catch (error) {
        console.error('Error setting up connection:', error);
        showError(`Failed to set up connection: ${error.message}`);
    }
}

// Set up message sending
function setupMessageSending() {
    const chatButton = document.getElementById("chatInputButton");
    const chatInput = document.getElementById("chatInputText");
    
    if (!chatButton || !chatInput) {
        // Wait for DOM
        setTimeout(setupMessageSending, 100);
        return;
    }
    
    chatButton.addEventListener("click", async () => {
        const inputText = chatInput.textContent.trim();
        if (inputText === "" || !isConnected) {
            if (!isConnected) {
                showError('Not connected. Please wait for connection.');
            }
            return;
        }
        
        try {
            const messageId = `msg-${Date.now()}-${messageIdCounter++}`;
            const timestamp = Date.now();
            
            // Send message
            await peerConnection.sendMessage(inputText, true); // Use encryption
            
            // Add to UI
            addMessage(inputText, true, timestamp, messageId);
            
            // Persist message
            await persistMessage(room, inputText, true, timestamp, messageId);
            
            // Clear input
            chatInput.textContent = "";
            
            // Hide typing indicator
            hideTypingIndicator();
        } catch (error) {
            console.error('Error sending message:', error);
            showError('Failed to send message. Please try again.');
        }
    });
}

// Set up typing detection
setupTypingDetection(() => {
    // Could send typing indicator via data channel
});

// Initialize connection
setupConnection().catch(err => {
    console.error('Error setting up connection:', err);
    showError('Failed to set up connection. Please refresh the page.');
});

// Set up message sending
setupMessageSending();

// Update connection status periodically
setInterval(() => {
    if (peerConnection) {
        const state = peerConnection.connectionState;
        const iceState = peerConnection.iceConnectionState;
        const connected = (state === 'connected' && iceState === 'connected');
        if (connected !== isConnected) {
            isConnected = connected;
            updateConnectionStatus(connected ? 1 : 0);
        }
    } else {
        updateConnectionStatus(0);
    }
}, 2000);

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
    if (peerConnection) {
        peerConnection.close();
    }
});
