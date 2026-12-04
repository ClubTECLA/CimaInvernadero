import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

const KEY_VERSION = "v1";

export function gatewayCredentialEncryptionKey() {
  const configured = process.env.GATEWAY_CREDENTIAL_ENCRYPTION_KEY?.trim();
  if (configured) {
    if (!/^[0-9a-f]{64}$/i.test(configured)) return null;
    return Buffer.from(configured, "hex");
  }

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) return null;
  return Buffer.from(hkdfSync(
    "sha256",
    Buffer.from(jwtSecret),
    Buffer.from("TECLA gateway credentials"),
    Buffer.from("AES-256-GCM key v1"),
    32,
  ));
}

export function hashGatewayCredential(apiKey) {
  return createHash("sha256").update(apiKey).digest("hex");
}

function credentialContext(gatewayId) {
  return Buffer.from(`tecla-gateway-credential:${KEY_VERSION}:${gatewayId}`);
}

export function encryptGatewayCredential(apiKey, gatewayId) {
  const key = gatewayCredentialEncryptionKey();
  if (!key || !Number.isInteger(Number(gatewayId)) || Number(gatewayId) < 1) {
    throw new Error("No se pudo preparar el cifrado de la credencial del gateway");
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(credentialContext(gatewayId));
  const ciphertext = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  return [KEY_VERSION, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptGatewayCredential(encrypted, gatewayId) {
  const key = gatewayCredentialEncryptionKey();
  const parts = typeof encrypted === "string" ? encrypted.split(".") : [];
  if (!key || parts.length !== 4 || parts[0] !== KEY_VERSION ||
      !parts.slice(1).every((part) => /^[A-Za-z0-9_-]+$/.test(part))) {
    throw new Error("La credencial cifrada no es válida o no se puede descifrar");
  }
  const iv = Buffer.from(parts[1], "base64url");
  const authTag = Buffer.from(parts[2], "base64url");
  const ciphertext = Buffer.from(parts[3], "base64url");
  if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
    throw new Error("La credencial cifrada está incompleta");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(credentialContext(gatewayId));
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
