import { defineConfig } from "@playwright/test";

export default defineConfig({
    testDir: "./e2e",
    timeout: 60_000,
    workers: 1,
    use: { baseURL: "http://localhost:3100" },
    webServer: {
        command: "npx next dev -p 3100",
        url: "http://localhost:3100",
        reuseExistingServer: true,
        timeout: 120_000,
        env: {
            FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
            FIREBASE_ADMIN_PROJECT_ID: "demo-seva",
        },
    },
});