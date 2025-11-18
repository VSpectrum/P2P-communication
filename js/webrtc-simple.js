// Simplified WebRTC connection management for 1-on-1 connections

import { showOfferUI, showAnswerUI, parseSignalingFromURL } from './signaling.js';
import { encrypt, decrypt, generateKey, getKey } from './encryption.js';

const CHANNEL_NAME = 'chat';

// Enhanced ICE servers with TURN support
const baseConfig = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        // Add TURN servers here if available
        // { urls: 'turn:your-turn-server.com:3478', username: 'user', credential: 'pass' }
    ]
};

class SimplePeerConnection {
    constructor() {
        this.pc = new RTCPeerConnection(baseConfig);
        this.dataChannel = null;
        this.connectionState = 'new';
        this.iceConnectionState = 'new';
        this.iceCandidates = [];
        this.setupEventHandlers();
    }
    
    setupEventHandlers() {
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
        
        this.pc.onicecandidate = ({ candidate }) => {
            if (candidate) {
                this.iceCandidates.push(candidate);
                this.onIceCandidate?.(candidate);
            }
        };
        
        this.pc.ondatachannel = (event) => {
            const channel = event.channel;
            if (channel.label === CHANNEL_NAME) {
                this.setupDataChannel(channel);
            }
        };
    }
    
    async createDataChannel() {
        this.dataChannel = this.pc.createDataChannel(CHANNEL_NAME, {
            ordered: true
        });
        this.setupDataChannel(this.dataChannel);
    }
    
    setupDataChannel(channel) {
        channel.onopen = () => {
            console.log('Data channel opened');
            this.onChannelOpen?.();
        };
        
        channel.onclose = () => {
            console.log('Data channel closed');
            this.onChannelClose?.();
        };
        
        channel.onerror = (error) => {
            console.error('Data channel error:', error);
            this.onChannelError?.(error);
        };
        
        channel.onmessage = async (event) => {
            try {
                const message = JSON.parse(event.data);
                if (message.encrypted && getKey()) {
                    const decrypted = await decrypt(message.data, getKey());
                    this.onMessage?.(decrypted, message.timestamp);
                } else {
                    this.onMessage?.(message.text || event.data, message.timestamp);
                }
            } catch (e) {
                // Legacy format or plain text
                this.onMessage?.(event.data);
            }
        };
        
        this.dataChannel = channel;
    }
    
    async createOffer() {
        await this.createDataChannel();
        const offer = await this.pc.createOffer();
        await this.pc.setLocalDescription(offer);
        return offer;
    }
    
    async handleOffer(offer) {
        await this.createDataChannel();
        await this.pc.setRemoteDescription(offer);
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        return answer;
    }
    
    async handleAnswer(answer) {
        await this.pc.setRemoteDescription(answer);
        // Add any pending ICE candidates
        for (const candidate of this.iceCandidates) {
            try {
                await this.pc.addIceCandidate(candidate);
            } catch (e) {
                console.error('Error adding ICE candidate:', e);
            }
        }
    }
    
    async addIceCandidate(candidate) {
        try {
            if (this.pc.remoteDescription) {
                await this.pc.addIceCandidate(candidate);
            } else {
                this.iceCandidates.push(candidate);
            }
        } catch (err) {
            console.error('Error adding ICE candidate:', err);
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
    
    close() {
        if (this.dataChannel) {
            this.dataChannel.close();
        }
        this.pc.close();
    }
}

// Export singleton connection
let peerConnection = null;

export function getPeerConnection() {
    if (!peerConnection) {
        peerConnection = new SimplePeerConnection();
    }
    return peerConnection;
}

export async function createConnectionAsInitiator() {
    const pc = getPeerConnection();
    const offer = await pc.createOffer();
    
    // Show QR code UI and wait for answer
    return new Promise((resolve) => {
        showOfferUI(offer, async (answer) => {
            await pc.handleAnswer(answer);
            resolve(pc);
        });
    });
}

export async function createConnectionAsAnswerer() {
    const signalingData = parseSignalingFromURL();
    if (!signalingData || signalingData.type !== 'offer') {
        throw new Error('No offer found in URL');
    }
    
    const pc = getPeerConnection();
    const answer = await pc.handleOffer(signalingData.data);
    
    // Show answer UI
    await showAnswerUI(answer);
    
    return pc;
}

