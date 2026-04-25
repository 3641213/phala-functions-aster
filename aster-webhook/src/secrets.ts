import dotenv from "dotenv";

dotenv.config();

function getEnv(name: string, defaultValue?: string): string {
  const value = process.env[name] ?? defaultValue;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function getBoolEnv(name: string, defaultValue: boolean): boolean {
  const raw = process.env[name];
  if (!raw) return defaultValue;
  return raw.toLowerCase() === "true";
}

function getNumberEnv(name: string, defaultValue: number): number {
  const raw = process.env[name];
  if (!raw) return defaultValue;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Environment variable ${name} must be a number`);
  }
  return parsed;
}

export const env = {
  nodeEnv: getEnv("NODE_ENV", "development"),
  port: getNumberEnv("PORT", 3002),
  appName: getEnv("APP_NAME", "aster-webhook"),
  appVersion: getEnv("APP_VERSION", "0.1.0"),
  asterApiUrl: getEnv("ASTER_API_URL", "https://fapi3.asterdex.com"),
  asterUserAddress: getEnv("ASTER_USER_ADDRESS", ""),
  asterSignerAddress: getEnv("ASTER_SIGNER_ADDRESS", ""),
  asterSignerPrivateKey: getEnv("ASTER_SIGNER_PRIVATE_KEY", ""),
  webhookSecret: getEnv("WEBHOOK_SECRET", ""),
  useRealAster: getBoolEnv("USE_REAL_ASTER", false),
  asterDefaultLeverage: getNumberEnv("ASTER_DEFAULT_LEVERAGE", 20),
  maxQuantity: getNumberEnv("MAX_QUANTITY", 0.0002),
  clockSkewMs: getNumberEnv("MAX_CLOCK_SKEW_MS", 5000),
  corsAllowedOrigins: getEnv("CORS_ALLOWED_ORIGINS", "http://localhost:3005,http://localhost:3000"),
};

export function validateRuntimeEnv(): void {
  if (!env.webhookSecret) {
    throw new Error("WEBHOOK_SECRET is required");
  }

  if (env.useRealAster) {
    if (!env.asterUserAddress) {
      throw new Error("ASTER_USER_ADDRESS is required when USE_REAL_ASTER=true");
    }
    if (!env.asterSignerAddress) {
      throw new Error("ASTER_SIGNER_ADDRESS is required when USE_REAL_ASTER=true");
    }
    if (!env.asterSignerPrivateKey) {
      throw new Error("ASTER_SIGNER_PRIVATE_KEY is required when USE_REAL_ASTER=true");
    }
  }
}

