// End-to-end encryption using Web Crypto API

const ALGORITHM = 'AES-GCM';
const KEY_LENGTH = 256;
const IV_LENGTH = 12;

let encryptionKey = null;

/**
 * Generate encryption key
 * @returns {Promise<CryptoKey>}
 */
export async function generateKey() {
    if (encryptionKey) return encryptionKey;
    
    encryptionKey = await crypto.subtle.generateKey(
        {
            name: ALGORITHM,
            length: KEY_LENGTH
        },
        true,
        ['encrypt', 'decrypt']
    );
    
    return encryptionKey;
}

/**
 * Export key as base64 string for sharing
 * @param {CryptoKey} key - Key to export
 * @returns {Promise<string>}
 */
export async function exportKey(key) {
    const exported = await crypto.subtle.exportKey('raw', key);
    const exportedArrayBuffer = new Uint8Array(exported);
    return btoa(String.fromCharCode(...exportedArrayBuffer));
}

/**
 * Import key from base64 string
 * @param {string} keyData - Base64 encoded key
 * @returns {Promise<CryptoKey>}
 */
export async function importKey(keyData) {
    const keyBuffer = Uint8Array.from(atob(keyData), c => c.charCodeAt(0));
    return await crypto.subtle.importKey(
        'raw',
        keyBuffer,
        {
            name: ALGORITHM,
            length: KEY_LENGTH
        },
        true,
        ['encrypt', 'decrypt']
    );
}

/**
 * Encrypt message
 * @param {string} message - Message to encrypt
 * @param {CryptoKey} key - Encryption key
 * @returns {Promise<string>} - Base64 encoded encrypted message with IV
 */
export async function encrypt(message, key) {
    const encoder = new TextEncoder();
    const data = encoder.encode(message);
    
    const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
    
    const encrypted = await crypto.subtle.encrypt(
        {
            name: ALGORITHM,
            iv: iv
        },
        key,
        data
    );
    
    // Combine IV and encrypted data
    const combined = new Uint8Array(iv.length + encrypted.byteLength);
    combined.set(iv);
    combined.set(new Uint8Array(encrypted), iv.length);
    
    return btoa(String.fromCharCode(...combined));
}

/**
 * Decrypt message
 * @param {string} encryptedData - Base64 encoded encrypted message with IV
 * @param {CryptoKey} key - Decryption key
 * @returns {Promise<string>} - Decrypted message
 */
export async function decrypt(encryptedData, key) {
    const combined = Uint8Array.from(atob(encryptedData), c => c.charCodeAt(0));
    
    const iv = combined.slice(0, IV_LENGTH);
    const encrypted = combined.slice(IV_LENGTH);
    
    const decrypted = await crypto.subtle.decrypt(
        {
            name: ALGORITHM,
            iv: iv
        },
        key,
        encrypted
    );
    
    const decoder = new TextDecoder();
    return decoder.decode(decrypted);
}

/**
 * Set encryption key (for key exchange)
 * @param {CryptoKey} key - Key to set
 */
export function setKey(key) {
    encryptionKey = key;
}

/**
 * Get current encryption key
 * @returns {CryptoKey|null}
 */
export function getKey() {
    return encryptionKey;
}

