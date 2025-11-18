// QR Code and Copy-Paste signaling (replaces server.py)

import { generateRandomString } from './utils.js';

let qrCodeLib = null;

/**
 * Load QR code library dynamically
 * @returns {Promise<void>}
 */
async function loadQRCodeLib() {
    if (qrCodeLib) return;
    
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/qrcodejs2@0.0.2/qrcode.min.js';
        script.onload = () => {
            qrCodeLib = window.QRCode;
            resolve();
        };
        script.onerror = () => reject(new Error('Failed to load QR code library'));
        document.head.appendChild(script);
    });
}

/**
 * Generate QR code for signaling data
 * @param {string} data - Data to encode
 * @param {HTMLElement} container - Container element for QR code
 * @returns {Promise<void>}
 */
export async function generateQRCode(data, container) {
    await loadQRCodeLib();
    
    // Clear container
    container.innerHTML = '';
    
    // Create QR code
    new qrCodeLib(container, {
        text: data,
        width: 256,
        height: 256,
        colorDark: '#000000',
        colorLight: '#ffffff',
        correctLevel: qrCodeLib.CorrectLevel.H
    });
}

/**
 * Shorten a URL using a free URL shortener service
 * @param {string} longUrl - The URL to shorten
 * @returns {Promise<string>} - The shortened URL, or original URL if shortening fails
 */
async function shortenURL(longUrl) {
    try {
        // Use is.gd free URL shortener (no API key required)
        const response = await fetch(`https://is.gd/create.php?format=json&url=${encodeURIComponent(longUrl)}`);
        const data = await response.json();
        
        if (data.shorturl) {
            return data.shorturl;
        }
    } catch (error) {
        console.warn('URL shortening failed, using original URL:', error);
    }
    
    // Fallback to original URL if shortening fails
    return longUrl;
}

/**
 * Create shareable link with signaling data
 * @param {string} data - Signaling data to encode
 * @returns {string} - Shareable URL
 */
export function createShareableLink(data) {
    const encoded = btoa(JSON.stringify(data));
    const url = new URL(window.location.href);
    url.hash = url.hash.split('?')[0] + '?signal=' + encoded;
    return url.toString();
}

/**
 * Parse signaling data from URL
 * @returns {Object|null} - Signaling data or null
 */
export function parseSignalingFromURL() {
    // Check search params first
    const urlParams = new URLSearchParams(window.location.search);
    let signalData = urlParams.get('signal');
    
    // If not in search params, check hash fragment
    if (!signalData && window.location.hash) {
        const hashParams = new URLSearchParams(window.location.hash.split('?')[1] || '');
        signalData = hashParams.get('signal');
    }
    
    if (!signalData) return null;
    
    try {
        return JSON.parse(atob(signalData));
    } catch (e) {
        console.error('Error parsing signaling data:', e);
        return null;
    }
}

/**
 * Copy text to clipboard
 * @param {string} text - Text to copy
 * @returns {Promise<boolean>}
 */
export async function copyToClipboard(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch (err) {
        // Fallback for older browsers
        const textArea = document.createElement('textarea');
        textArea.value = text;
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.select();
        try {
            document.execCommand('copy');
            document.body.removeChild(textArea);
            return true;
        } catch (e) {
            document.body.removeChild(textArea);
            return false;
        }
    }
}

/**
 * Show signaling UI for offer
 * @param {Object} offer - WebRTC offer
 * @param {Function} onAnswerReceived - Callback when answer is received
 * @returns {Promise<void>}
 */
export async function showOfferUI(offer, onAnswerReceived) {
    const signalingData = {
        type: 'offer',
        data: offer,
        timestamp: Date.now()
    };
    
    const shareableLink = createShareableLink(signalingData);
    
    // Create modal
    const modal = document.createElement('div');
    modal.className = 'signaling-modal';
    modal.innerHTML = `
        <div class="signaling-content">
            <h2>Share this connection</h2>
            <p>Scan the QR code or copy the link below:</p>
            <div id="qr-container">
                <p style="text-align: center; padding: 20px;">Generating QR code...</p>
            </div>
            <div class="signaling-actions">
                <input type="text" id="share-link" value="${shareableLink}" readonly>
                <button id="copy-link-btn">Copy Link</button>
            </div>
            <p class="signaling-hint">Wait for the other person to connect...</p>
            <button id="close-signaling-btn" class="close-btn">Close</button>
        </div>
    `;
    
    document.body.appendChild(modal);
    
    // Shorten URL for QR code (makes it much easier to scan)
    const qrContainer = document.getElementById('qr-container');
    try {
        const shortenedUrl = await shortenURL(shareableLink);
        // Generate QR code with shortened URL
        await generateQRCode(shortenedUrl, qrContainer);
        
        // Update the share link input to show shortened URL if available
        if (shortenedUrl !== shareableLink) {
            const shareLinkInput = document.getElementById('share-link');
            shareLinkInput.value = shortenedUrl;
        }
    } catch (error) {
        console.error('Error shortening URL:', error);
        // Fallback to original URL if shortening fails
        await generateQRCode(shareableLink, qrContainer);
    }
    
    // Copy link button
    document.getElementById('copy-link-btn').addEventListener('click', async () => {
        const shareLinkInput = document.getElementById('share-link');
        const linkToCopy = shareLinkInput.value; // Use the value from input (may be shortened)
        const copied = await copyToClipboard(linkToCopy);
        if (copied) {
            const btn = document.getElementById('copy-link-btn');
            btn.textContent = 'Copied!';
            setTimeout(() => {
                btn.textContent = 'Copy Link';
            }, 2000);
        }
    });
    
    // Close button
    document.getElementById('close-signaling-btn').addEventListener('click', () => {
        clearInterval(checkInterval);
        if (modal.parentNode) {
            document.body.removeChild(modal);
        }
    });
    
    // Listen for answer in URL
    let checkInterval = setInterval(() => {
        const urlData = parseSignalingFromURL();
        if (urlData && urlData.type === 'answer') {
            clearInterval(checkInterval);
            if (modal.parentNode) {
                document.body.removeChild(modal);
            }
            onAnswerReceived(urlData.data);
        }
    }, 1000);
    
    // Cleanup on modal close
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            clearInterval(checkInterval);
            if (modal.parentNode) {
                document.body.removeChild(modal);
            }
        }
    });
}

/**
 * Show signaling UI for answer
 * @param {Object} answer - WebRTC answer
 * @returns {Promise<void>}
 */
export async function showAnswerUI(answer) {
    const signalingData = {
        type: 'answer',
        data: answer,
        timestamp: Date.now()
    };
    
    const shareableLink = createShareableLink(signalingData);
    
    // Update URL with answer
    const url = new URL(window.location.href);
    url.searchParams.set('signal', btoa(JSON.stringify(signalingData)));
    window.history.replaceState({}, '', url);
    
    // Shorten URL before copying (makes it easier to share)
    let linkToCopy = shareableLink;
    try {
        const shortenedUrl = await shortenURL(shareableLink);
        linkToCopy = shortenedUrl;
    } catch (error) {
        console.warn('Could not shorten answer URL:', error);
    }
    
    // Auto-copy to clipboard
    await copyToClipboard(linkToCopy);
    
    // Show notification
    const notification = document.createElement('div');
    notification.className = 'signaling-notification';
    notification.textContent = 'Answer copied to clipboard! Share it with the other person.';
    document.body.appendChild(notification);
    
    setTimeout(() => {
        if (notification.parentNode) {
            document.body.removeChild(notification);
        }
    }, 5000);
}

/**
 * Check if we should initiate connection (no signal in URL = initiator)
 * @returns {boolean}
 */
export function isInitiator() {
    return !parseSignalingFromURL();
}

