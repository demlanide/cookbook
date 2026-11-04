// Imported first by the entry point so .env is loaded before any module reads process.env.
// In production the environment provides these settings and there is no .env file.
try {
  process.loadEnvFile('.env');
} catch {
  // no .env file
}
