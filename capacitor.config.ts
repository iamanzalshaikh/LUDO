import type { CapacitorConfig } from "@capacitor/cli";

// The APK opens your deployed game, so set CAP_SERVER_URL before `npm run android:sync`.
const url = process.env.CAP_SERVER_URL;

const config: CapacitorConfig = {
  appId: "com.ludoroyale.game",
  appName: "Ludo Royale",
  webDir: "capacitor-www",
  backgroundColor: "#04231a",
  android: { adjustMarginsForEdgeToEdge: "auto" },
  server: url ? { url, cleartext: url.startsWith("http://"), errorPath: "index.html" } : undefined,
};

export default config;
