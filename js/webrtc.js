// WebRTC connection management with Perfect Negotiation pattern

import { showOfferUI, showAnswerUI, parseSignalingFromURL, isInitiator } from './signaling.js';
import { encrypt, decrypt, generateKey, getKey } from './encryption.js';

const CHANNEL_NAME = 'chat';
const SIGNALING_CHANNEL_NAME = 'signaling';

// Enhanced ICE servers with TURN support
const baseConfig = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        // Add TURN servers here if available
        // { urls: 'turn:your-turn-server.com:3478', username: 'user', credential: 'pass' }
    ]
};

class PeerConnection {
    constructor(peerId, isInitiator = false) {
        this.peerId = peerId;
        this.pc = new RTCPeerConnection(baseConfig);
        this.dataChannel = null;
        this.signalingChannel = null;
        this.isInitiator = isInitiator;
        this.isMakingOffer = false;
        this.isIgnoringOffer = false;
        this.isSettingRemoteAnswerPending = false;
        this.connectionState = 'new';
        this.iceConnectionState = 'new';
        
        this.setupEventHandlers();
    }
    
    setupEventHandlers() {
        // Connection state tracking
        this.pc.onconnectionstatechange = () => {
            this.connectionState = this.pc.connectionState;
            this.onStateChange?.(this.connectionState, this.iceConnectionState);
        };
        
        this.pc.oniceconnectionstatechange = () => {
            this.iceConnectionState = this.pc.iceConnectionState;
            this.onStateChange?.(this.connectionState, this.iceConnectionState);
            
            if (this.iceConnectionState === 'failed') {
                this.pc.restartIce();
            }
        };
        
        // ICE candidate handling
        this.pc.onicecandidate = ({ candidate }) => {
            if (candidate) {
                this.onIceCandidate?.(candidate);
            }
        };
        
        // Data channel handling
        this.pc.ondatachannel = (event) => {
            const channel = event.channel;
            if (channel.label === CHANNEL_NAME) {
                this.setupDataChannel(channel);
            } else if (channel.label === SIGNALING_CHANNEL_NAME) {
                this.setupSignalingChannel(channel);
            }
        };
    }
    
    async createDataChannels() {
        // Create chat data channel
        this.dataChannel = this.pc.createDataChannel(CHANNEL_NAME, {
            ordered: true
        });
        this.setupDataChannel(this.dataChannel);
        
        // Create signaling channel for relaying to other peers
        this.signalingChannel = this.pc.createDataChannel(SIGNALING_CHANNEL_NAME, {
            ordered: true
        });
        this.setupSignalingChannel(this.signalingChannel);
    }
    
    setupDataChannel(channel) {
        channel.onopen = () => {
            console.log(`Data channel ${channel.label} opened for peer ${this.peerId}`);
            this.onChannelOpen?.(this.peerId);
        };
        
        channel.onclose = () => {
            console.log(`Data channel ${channel.label} closed for peer ${this.peerId}`);
            this.onChannelClose?.(this.peerId);
        };
        
        channel.onerror = (error) => {
            console.error(`Data channel error for peer ${this.peerId}:`, error);
            this.onChannelError?.(this.peerId, error);
        };
        
        channel.onmessage = async (event) => {
            if (channel.label === CHANNEL_NAME) {
                try {
                    const message = JSON.parse(event.data);
                    if (message.encrypted && getKey()) {
                        const decrypted = await decrypt(message.data, getKey());
                        this.onMessage?.(this.peerId, decrypted, message.timestamp);
                    } else {
                        this.onMessage?.(this.peerId, message.text || event.data, message.timestamp);
                    }
                } catch (e) {
                    // Legacy format or plain text
                    this.onMessage?.(this.peerId, event.data);
                }
            }
        };
        
        this.dataChannel = channel;
    }
    
    setupSignalingChannel(channel) {
        channel.onopen = () => {
            console.log(`Signaling channel opened for peer ${this.peerId}`);
        };
        
        channel.onmessage = (event) => {
            try {
                const signal = JSON.parse(event.data);
                this.onSignalingMessage?.(signal);
            } catch (e) {
                console.error('Error parsing signaling message:', e);
            }
        };
        
        this.signalingChannel = channel;
    }
    
    // Perfect Negotiation pattern
    async negotiate() {
        try {
            if (this.isInitiator) {
                if (this.pc.signalingState !== 'stable') {
                    this.isIgnoringOffer = true;
                    return;
                }
                this.isIgnoringOffer = false;
                this.isMakingOffer = true;
                
                await this.pc.setLocalDescription();
                const offer = await this.pc.createOffer();
                await this.pc.setLocalDescription(offer);
                
                this.onOffer?.(offer);
            } else {
                const offer = await this.pc.createOffer();
                await this.pc.setLocalDescription(offer);
                this.onOffer?.(offer);
            }
        } catch (err) {
            console.error('Error in negotiate:', err);
            this.onError?.(err);
        }
    }
    
    async handleOffer(offer) {
        try {
            const offerCollision = this.pc.signalingState !== 'stable' && !this.isIgnoringOffer;
            this.isIgnoringOffer = offerCollision;
        
            if (this.isIgnoringOffer) {
                return;
            }
        
            await this.pc.setRemoteDescription(offer);
            await this.pc.setLocalDescription();
            const answer = await this.pc.createAnswer();
            await this.pc.setLocalDescription(answer);
            
            this.onAnswer?.(answer);
        } catch (err) {
            console.error('Error handling offer:', err);
            this.onError?.(err);
        }
    }
    
    async handleAnswer(answer) {
        try {
            await this.pc.setRemoteDescription(answer);
        } catch (err) {
            console.error('Error handling answer:', err);
            this.onError?.(err);
        }
    }
    
    async addIceCandidate(candidate) {
        try {
            if (this.pc.remoteDescription) {
                await this.pc.addIceCandidate(candidate);
            } else {
                // Store candidate if remote description not set yet
                if (!this.pendingIceCandidates) {
                    this.pendingIceCandidates = [];
                }
                this.pendingIceCandidates.push(candidate);
            }
        } catch (err) {
            console.error('Error adding ICE candidate:', err);
        }
    }
    
    async flushPendingIceCandidates() {
        if (this.pendingIceCandidates) {
            for (const candidate of this.pendingIceCandidates) {
                await this.addIceCandidate(candidate);
            }
            this.pendingIceCandidates = [];
        }
    }
    
    async sendMessage(text, encrypted = false) {
        if (!this.dataChannel || this.dataChannel.readyState !== 'open') {
            throw new Error('Data channel not open');
        }
        
        let messageData;
        if (encrypted && getKey()) {
            const encryptedData = await encrypt(text, getKey());
            messageData = JSON.stringify({
                encrypted: true,
                data: encryptedData,
                timestamp: Date.now()
            });
        } else {
            messageData = JSON.stringify({
                text: text,
                timestamp: Date.now()
            });
        }
        
        this.dataChannel.send(messageData);
    }
    
    sendSignalingMessage(signal) {
        if (this.signalingChannel && this.signalingChannel.readyState === 'open') {
            this.signalingChannel.send(JSON.stringify(signal));
        }
    }
    
    close() {
        if (this.dataChannel) {
            this.dataChannel.close();
        }
        if (this.signalingChannel) {
            this.signalingChannel.close();
        }
        this.pc.close();
    }
}

// Connection manager
class ConnectionManager {
    constructor() {
        this.connections = new Map();
        this.localPeerId = generateRandomString(16);
        this.callbacks = {
            onMessage: null,
            onPeerConnected: null,
            onPeerDisconnected: null,
            onError: null,
            onStateChange: null
        };
    }
    
    setCallbacks(callbacks) {
        this.callbacks = { ...this.callbacks, ...callbacks };
    }
    
    async createConnection(peerId, isInitiator = false) {
        if (this.connections.has(peerId)) {
            return this.connections.get(peerId);
        }
        
        const connection = new PeerConnection(peerId, isInitiator);
        
        // Set up callbacks
        connection.onMessage = (peerId, message, timestamp) => {
            this.callbacks.onMessage?.(peerId, message, timestamp);
        };
        
        connection.onPeerConnected = (peerId) => {
            this.callbacks.onPeerConnected?.(peerId);
        };
        
        connection.onPeerDisconnected = (peerId) => {
            this.callbacks.onPeerDisconnected?.(peerId);
        };
        
        connection.onError = (error) => {
            this.callbacks.onError?.(error);
        };
        
        connection.onStateChange = (state, iceState) => {
            this.callbacks.onStateChange?.(peerId, state, iceState);
        };
        
        connection.onOffer = async (offer) => {
            await showOfferUI(offer, (answer) => {
                connection.handleAnswer(answer);
            });
        };
        
        connection.onAnswer = async (answer) => {
            await showAnswerUI(answer);
        };
        
        connection.onIceCandidate = (candidate) => {
            // Handle ICE candidate (can be sent via signaling)
            this.onIceCandidate?.(peerId, candidate);
        };
        
        this.connections.set(peerId, connection);
        
        if (isInitiator) {
            await connection.createDataChannels();
            await connection.negotiate();
        }
        
        return connection;
    }
    
    async handleSignaling(signal) {
        const { type, data, peerId } = signal;
        
        if (type === 'offer') {
            let connection = this.connections.get(peerId);
            if (!connection) {
                connection = await this.createConnection(peerId, false);
            }
            await connection.createDataChannels();
            await connection.handleOffer(data);
        } else if (type === 'answer') {
            const connection = this.connections.get(peerId);
            if (connection) {
                await connection.handleAnswer(data);
                await connection.flushPendingIceCandidates();
            }
        } else if (type === 'ice') {
            const connection = this.connections.get(peerId);
            if (connection) {
                await connection.addIceCandidate(data);
            }
        }
    }
    
    async sendMessage(message, encrypted = false) {
        const promises = [];
        for (const [peerId, connection] of this.connections) {
            if (connection.dataChannel && connection.dataChannel.readyState === 'open') {
                promises.push(connection.sendMessage(message, encrypted).catch(err => {
                    console.error(`Error sending to ${peerId}:`, err);
                }));
            }
        }
        await Promise.all(promises);
    }
    
    getConnectedPeers() {
        return Array.from(this.connections.entries())
            .filter(([_, conn]) => conn.dataChannel && conn.dataChannel.readyState === 'open')
            .map(([peerId, _]) => peerId);
    }
    
    closeConnection(peerId) {
        const connection = this.connections.get(peerId);
        if (connection) {
            connection.close();
            this.connections.delete(peerId);
        }
    }
    
    closeAll() {
        for (const [peerId, connection] of this.connections) {
            connection.close();
        }
        this.connections.clear();
    }
}

// Export singleton instance
export const connectionManager = new ConnectionManager();

// Helper function to generate random peer ID
function generateRandomString(length) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjklmnpqrstuvwxyz23456789';
    const randomBytes = new Uint8Array(length);
    window.crypto.getRandomValues(randomBytes);
    return Array.from(randomBytes, byte => chars.charAt(byte % chars.length)).join('');
}

